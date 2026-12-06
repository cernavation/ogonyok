import { normalizeTelegramPrefs } from '../ogonek/telegram-prefs.ts'
import {
  buildAbsoluteWinlogUrl,
  buildDailyReminderMarkup,
  buildDailyReminderText,
  callTelegramBotApi,
  extractDayRowDateKey,
  getAppBaseUrl,
  getLocalClockInTimezone,
  getTelegramBotToken,
  resolveReminderTimeHHMM,
  TELEGRAM_CHAT_ID_REGEX,
  type FetchLike,
} from './telegram.ts'
import { shouldSilenceForQuietHours } from './telegram-notify.ts'

export interface TelegramCronReport {
  ok: boolean
  success: boolean
  checked: number
  sentReminders: number
  sentSnoozed: number
  sentStreakGuards: number
  skippedAlreadyLogged: number
}

export interface TelegramCronDeps {
  supabase: any
  token?: string | null
  fetchImpl?: FetchLike
  now?: Date
  baseUrl?: string
  forceAll?: boolean
}

async function safeUpdateProfileDates(
  supabase: any,
  userId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId)
  if (!error) return

  const fallback = { ...patch }
  let changed = false
  for (const col of [
    'telegram_last_reminded_date',
    'telegram_last_streak_guard_date',
    'telegram_snooze_until',
  ]) {
    if (col in fallback && new RegExp(col, 'i').test(error.message || '')) {
      delete fallback[col]
      changed = true
    }
  }
  if (changed && Object.keys(fallback).length > 0) {
    await supabase.from('profiles').update(fallback).eq('id', userId)
  }
}

async function hasUserLoggedDayForLocalDate(
  supabase: any,
  userId: string,
  todayLocal: string,
  timezone: string,
): Promise<boolean> {
  const { data: daysRows, error } = await supabase
    .from('days')
    .select('id, user_id, day_number, day_date, date_iso, closed_at, created_at, status')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })
    .limit(5)

  if (!error && Array.isArray(daysRows)) {
    return daysRows.some((row: any) => extractDayRowDateKey(row, timezone) === todayLocal)
  }

  const { data: viewRows } = await supabase
    .from('diary_days')
    .select('id, user_id, day_number, day_date, closed_at, created_at')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })
    .limit(5)

  return (viewRows || []).some((row: any) => extractDayRowDateKey(row, timezone) === todayLocal)
}

export async function runTelegramRemindersCron(
  deps: TelegramCronDeps,
): Promise<TelegramCronReport> {
  const token = getTelegramBotToken(deps.token)
  const supabase = deps.supabase
  const now = deps.now ?? new Date()
  const baseUrl = (deps.baseUrl || getAppBaseUrl()).replace(/\/+$/, '')
  const forceAll = Boolean(deps.forceAll)

  if (!token || !supabase) {
    return {
      ok: false,
      success: false,
      checked: 0,
      sentReminders: 0,
      sentSnoozed: 0,
      sentStreakGuards: 0,
      skippedAlreadyLogged: 0,
    }
  }

  const { data: users, error: userError } = await supabase
    .from('profiles')
    .select('*')
    .not('telegram_chat_id', 'is', null)

  if (userError || !Array.isArray(users)) {
    throw new Error(userError?.message || 'Failed to load profiles for cron')
  }

  let checked = 0
  let sentReminders = 0
  let sentSnoozed = 0
  let sentStreakGuards = 0
  let skippedAlreadyLogged = 0

  const apiOpts = { token, fetchImpl: deps.fetchImpl, timeoutMs: 5500 }

  for (const u of users as any[]) {
    const chatId = String(u.telegram_chat_id || '').trim()
    if (!chatId || !TELEGRAM_CHAT_ID_REGEX.test(chatId)) continue

    checked += 1

    const prefs = normalizeTelegramPrefs(u.telegram_prefs, u.privacy)
    const { timeHHMM, dateStr: todayLocal, timezone } = getLocalClockInTimezone(
      u.timezone,
      now,
    )

    const snoozeMs = u.telegram_snooze_until ? Date.parse(String(u.telegram_snooze_until)) : NaN
    const hasDueSnooze = Number.isFinite(snoozeMs) && snoozeMs <= now.getTime()

    const remindersEnabled =
      (typeof u.telegram_reminder_enabled === 'boolean'
        ? u.telegram_reminder_enabled
        : typeof u.privacy?.telegram_reminder_enabled === 'boolean'
        ? u.privacy.telegram_reminder_enabled
        : true) && prefs.dailyReminder !== false

    const targetTime = resolveReminderTimeHHMM(u)
    const upperWindow = targetTime > '23:55' ? targetTime : '23:55'
    const isInScheduleWindow =
      remindersEnabled &&
      u.telegram_last_reminded_date !== todayLocal &&
      (forceAll || (timeHHMM >= targetTime && timeHHMM <= upperWindow))

    const isInStreakGuardWindow =
      prefs.streakGuard === true &&
      timeHHMM >= '23:00' &&
      u.telegram_last_streak_guard_date !== todayLocal

    if (!hasDueSnooze && !isInScheduleWindow && !isInStreakGuardWindow) {
      continue
    }

    const loggedToday = await hasUserLoggedDayForLocalDate(
      supabase,
      String(u.id),
      todayLocal,
      timezone,
    )

    let countedAlreadyLoggedForUser = false
    const markAlreadyLogged = () => {
      if (!countedAlreadyLoggedForUser) {
        countedAlreadyLoggedForUser = true
        skippedAlreadyLogged += 1
      }
    }

    const disableNotification = shouldSilenceForQuietHours(u, now)
    const streak = Math.max(0, Number(u.streak_count ?? u.streak ?? 0))
    let sentReminderThisTick = false

    // Проверка 1: Отложенные snooze
    if (hasDueSnooze) {
      if (loggedToday) {
        markAlreadyLogged()
        await safeUpdateProfileDates(supabase, String(u.id), {
          telegram_snooze_until: null,
        })
      } else {
        const res = await callTelegramBotApi(
          'sendMessage',
          {
            chat_id: chatId,
            text: buildDailyReminderText({
              displayName: u.display_name,
              username: u.username,
              streak,
            }),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            disable_notification: disableNotification,
            reply_markup: buildDailyReminderMarkup(baseUrl),
          },
          apiOpts,
        )

        if (res.ok) {
          sentSnoozed += 1
          sentReminderThisTick = true
          await safeUpdateProfileDates(supabase, String(u.id), {
            telegram_snooze_until: null,
            telegram_last_reminded_date: todayLocal,
          })
        }
      }
    }

    // Проверка 2: Основное расписание
    if (!hasDueSnooze && isInScheduleWindow) {
      if (loggedToday) {
        markAlreadyLogged()
      } else {
        const res = await callTelegramBotApi(
          'sendMessage',
          {
            chat_id: chatId,
            text: buildDailyReminderText({
              displayName: u.display_name,
              username: u.username,
              streak,
            }),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            disable_notification: disableNotification,
            reply_markup: buildDailyReminderMarkup(baseUrl),
          },
          apiOpts,
        )

        if (res.ok) {
          sentReminders += 1
          sentReminderThisTick = true
          await safeUpdateProfileDates(supabase, String(u.id), {
            telegram_last_reminded_date: todayLocal,
          })
        }
      }
    }

    // Проверка 3: Защита стрика за 1 час до полуночи (streakGuard)
    if (!sentReminderThisTick && isInStreakGuardWindow) {
      if (loggedToday) {
        markAlreadyLogged()
      } else {
        const guardText =
          streak > 0
            ? `⏳ До полуночи остался час — не потеряй серию в <b>${streak} дн.</b>!`
            : '⏳ До полуночи остался час — успей записать сегодняшний день в Winlog!'

        const res = await callTelegramBotApi(
          'sendMessage',
          {
            chat_id: chatId,
            text: guardText,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            disable_notification: disableNotification,
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: 'Записать сейчас ↗',
                    url: buildAbsoluteWinlogUrl('/feed?compose=1', baseUrl),
                  },
                ],
              ],
            },
          },
          apiOpts,
        )

        if (res.ok) {
          sentStreakGuards += 1
          await safeUpdateProfileDates(supabase, String(u.id), {
            telegram_last_streak_guard_date: todayLocal,
          })
        }
      }
    }
  }

  return {
    ok: true,
    success: true,
    checked,
    sentReminders,
    sentSnoozed,
    sentStreakGuards,
    skippedAlreadyLogged,
  }
}
