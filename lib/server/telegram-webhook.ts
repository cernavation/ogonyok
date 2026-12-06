import {
  buildAbsoluteWinlogUrl,
  callTelegramBotApi,
  escapeTelegramHtml,
  extractDayRowDateKey,
  formatTimeAfterMinutesInTimezone,
  getAppBaseUrl,
  getLocalClockInTimezone,
  getTelegramBotToken,
  resolveReminderTimeHHMM,
  type FetchLike,
} from './telegram.ts'

export interface TelegramUpdate {
  update_id?: number
  message?: {
    message_id?: number
    chat?: { id: number | string }
    text?: string
    from?: {
      id?: number | string
      first_name?: string
      username?: string
    }
  }
  callback_query?: {
    id: string
    data?: string
    from?: {
      id?: number | string
      first_name?: string
      username?: string
    }
    message?: {
      message_id?: number
      chat?: { id: number | string }
    }
  }
}

export interface WebhookDeps {
  supabase: any
  token?: string | null
  fetchImpl?: FetchLike
  now?: Date
  baseUrl?: string
  unlinkedStartTextBuilder?: (chatId: string) => string
}

async function safeUpdateProfile(
  supabase: any,
  matchCol: 'id' | 'telegram_chat_id',
  matchVal: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.from('profiles').update(patch).eq(matchCol, matchVal)
  if (!error) return

  // Defensive fallback if additive columns (migration 144) are not applied yet
  const fallback = { ...patch }
  let changed = false
  for (const col of [
    'telegram_username',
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
    await supabase.from('profiles').update(fallback).eq(matchCol, matchVal)
  }
}

async function hasUserLoggedDayToday(
  supabase: any,
  userId: string,
  todayLocal: string,
  timezone?: string | null,
): Promise<boolean> {
  const { data: daysRows, error } = await supabase
    .from('days')
    .select('id, day_number, day_date, date_iso, closed_at, created_at, status')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })
    .limit(5)

  if (!error && Array.isArray(daysRows)) {
    return daysRows.some((row: any) => extractDayRowDateKey(row, timezone) === todayLocal)
  }

  const { data: viewRows } = await supabase
    .from('diary_days')
    .select('id, day_number, day_date, closed_at, created_at')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })
    .limit(5)

  return (viewRows || []).some((row: any) => extractDayRowDateKey(row, timezone) === todayLocal)
}

export async function handleTelegramWebhookUpdate(
  update: TelegramUpdate,
  deps: WebhookDeps,
): Promise<{
  ok: boolean
  handled: string
  linked?: boolean
  userId?: string
}> {
  const token = getTelegramBotToken(deps.token)
  if (!token) {
    return { ok: false, handled: 'missing_token' }
  }

  const supabase = deps.supabase
  const now = deps.now ?? new Date()
  const baseUrl = (deps.baseUrl || getAppBaseUrl()).replace(/\/+$/, '')
  const apiOpts = { token, fetchImpl: deps.fetchImpl }

  // 1. Обработка inline-кнопок под ежедневным напоминанием (callback_query)
  if (update?.callback_query) {
    const cb = update.callback_query
    const cbData = String(cb.data || '').trim()
    const chatId = String(cb.message?.chat?.id ?? cb.from?.id ?? '').trim()
    const messageId = cb.message?.message_id

    await callTelegramBotApi(
      'answerCallbackQuery',
      { callback_query_id: cb.id },
      apiOpts,
    )

    if (!chatId) {
      return { ok: true, handled: 'callback_no_chat' }
    }

    const profileRes = supabase
      ? await supabase
          .from('profiles')
          .select('id, username, timezone')
          .eq('telegram_chat_id', chatId)
          .maybeSingle()
      : { data: null }
    const profile = profileRes?.data || null
    const tz = profile?.timezone || 'Europe/Chisinau'
    const { dateStr: todayLocal } = getLocalClockInTimezone(tz, now)

    if (cbData === 'cb:done') {
      if (supabase && profile?.id) {
        await safeUpdateProfile(supabase, 'id', String(profile.id), {
          telegram_last_reminded_date: todayLocal,
          telegram_snooze_until: null,
        })
      }

      if (messageId) {
        await callTelegramBotApi(
          'editMessageText',
          {
            chat_id: chatId,
            message_id: messageId,
            text: 'Красавчик! Напоминание на сегодня отключено. Увидимся завтра.',
            parse_mode: 'HTML',
          },
          apiOpts,
        )
      }
      return { ok: true, handled: 'cb:done', userId: profile?.id ? String(profile.id) : undefined }
    }

    if (cbData === 'cb:snooze:10' || cbData === 'cb:snooze:30') {
      const minutes = cbData === 'cb:snooze:30' ? 30 : 10
      const snoozeUntilISO = new Date(now.getTime() + minutes * 60_000).toISOString()
      const targetHHMM = formatTimeAfterMinutesInTimezone(tz, minutes, now)

      if (supabase && profile?.id) {
        await safeUpdateProfile(supabase, 'id', String(profile.id), {
          telegram_snooze_until: snoozeUntilISO,
        })
      }

      if (messageId) {
        await callTelegramBotApi(
          'editMessageText',
          {
            chat_id: chatId,
            message_id: messageId,
            text: `Принято, напомню снова через ${minutes} мин (в ${targetHHMM}).`,
            parse_mode: 'HTML',
          },
          apiOpts,
        )
      }
      return {
        ok: true,
        handled: `cb:snooze:${minutes}`,
        userId: profile?.id ? String(profile.id) : undefined,
      }
    }

    return { ok: true, handled: 'callback_unknown' }
  }

  // 2. Обработка текстовых команд
  const message = update?.message
  if (!message || !message.chat || !message.text) {
    return { ok: true, handled: 'ignored_non_text' }
  }

  const chatId = String(message.chat.id)
  const text = message.text.trim()
  const tgUsername = message.from?.username
    ? String(message.from.username).replace(/^@+/, '').trim()
    : null

  const parts = text.split(/\s+/)
  const cmd = (parts[0] || '').split('@')[0].toLowerCase()
  const code = parts[1]?.trim() || ''

  // 2a. /start wlg_<token> или /start ogk_<token>
  if (cmd === '/start' && code && (code.startsWith('wlg_') || code.startsWith('ogk_')) && supabase) {
    const nowISO = now.toISOString()
    let { data: linkRecord } = await supabase
      .from('telegram_links')
      .select('*')
      .eq('code', code)
      .is('used_at', null)
      .gt('expires_at', nowISO)
      .maybeSingle()

    if (!linkRecord) {
      const legacyRes = await supabase
        .from('telegram_links')
        .select('*')
        .eq('token', code)
        .eq('used', false)
        .gt('expires_at', nowISO)
        .maybeSingle()
      linkRecord = legacyRes?.data || null
    }

    if (linkRecord?.user_id) {
      const userId = String(linkRecord.user_id)
      const updatePatch: Record<string, unknown> = {
        telegram_chat_id: chatId,
        telegram_reminder_enabled: true,
      }
      if (tgUsername) {
        updatePatch.telegram_username = tgUsername
      }

      await safeUpdateProfile(supabase, 'id', userId, updatePatch)

      await supabase
        .from('telegram_links')
        .update({ used_at: nowISO })
        .eq('id', linkRecord.id)

      const { data: linkedProfile } = await supabase
        .from('profiles')
        .select('username, display_name')
        .eq('id', userId)
        .maybeSingle()

      const accountLabel = linkedProfile?.username
        ? `@${escapeTelegramHtml(linkedProfile.username)}`
        : linkedProfile?.display_name
        ? escapeTelegramHtml(linkedProfile.display_name)
        : 'Winlog'

      await callTelegramBotApi(
        'sendMessage',
        {
          chat_id: chatId,
          text: `Готово! Аккаунт ${accountLabel} подключён к Winlog.\n\nТвой Chat ID: <code>${escapeTelegramHtml(chatId)}</code>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: 'Открыть Winlog ↗', url: buildAbsoluteWinlogUrl('/feed', baseUrl) }]],
          },
        },
        apiOpts,
      )

      return { ok: true, handled: 'start_link', linked: true, userId }
    }
  }

  // 2b. Обычный /start (без кода) или /id
  if (cmd === '/start' || cmd === '/id') {
    const linkedRes = supabase
      ? await supabase
          .from('profiles')
          .select('id, username, display_name, streak_count, streak, telegram_username')
          .eq('telegram_chat_id', chatId)
          .maybeSingle()
      : { data: null }
    const linkedProfile = linkedRes?.data || null

    if (linkedProfile?.id) {
      if (supabase && tgUsername && tgUsername !== linkedProfile.telegram_username) {
        await safeUpdateProfile(supabase, 'id', String(linkedProfile.id), {
          telegram_username: tgUsername,
        })
      }

      const streak = Math.max(0, Number(linkedProfile.streak_count ?? linkedProfile.streak ?? 0))
      const handle = linkedProfile.username
        ? `@${escapeTelegramHtml(linkedProfile.username)}`
        : escapeTelegramHtml(linkedProfile.display_name || 'Winlog')

      await callTelegramBotApi(
        'sendMessage',
        {
          chat_id: chatId,
          text: `Привязан аккаунт ${handle}\nТекущий стрик: <b>${streak} дн.</b>\n\nТвой Chat ID: <code>${escapeTelegramHtml(chatId)}</code> (нажми на цифры, чтобы скопировать)`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: 'Открыть Winlog ↗', url: buildAbsoluteWinlogUrl('/feed', baseUrl) },
                { text: 'Настройки ↗', url: buildAbsoluteWinlogUrl('/settings?section=telegram', baseUrl) },
              ],
            ],
          },
        },
        apiOpts,
      )

      return { ok: true, handled: cmd === '/id' ? 'id_linked' : 'start_linked', userId: String(linkedProfile.id) }
    }

    const fallbackText = deps.unlinkedStartTextBuilder
      ? deps.unlinkedStartTextBuilder(chatId)
      : `Твой Chat ID для Winlog: <code>${escapeTelegramHtml(chatId)}</code> — скопируй и вставь его в Настройки → Уведомления на winlog.life`

    await callTelegramBotApi(
      'sendMessage',
      {
        chat_id: chatId,
        text: fallbackText,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Настройки уведомлений ↗', url: buildAbsoluteWinlogUrl('/settings?section=telegram', baseUrl) }],
          ],
        },
      },
      apiOpts,
    )

    return { ok: true, handled: cmd === '/id' ? 'id_unlinked' : 'start_unlinked' }
  }

  // 2c. /status
  if (cmd === '/status') {
    const profileRes = supabase
      ? await supabase
          .from('profiles')
          .select('id, username, display_name, streak_count, streak, timezone, telegram_reminder_time, telegram_reminder_enabled, reminder_times, privacy')
          .eq('telegram_chat_id', chatId)
          .maybeSingle()
      : { data: null }
    const profile = profileRes?.data || null

    if (!profile?.id) {
      await callTelegramBotApi(
        'sendMessage',
        {
          chat_id: chatId,
          text: `Аккаунт Winlog ещё не привязан к этому Telegram.\nТвой Chat ID: <code>${escapeTelegramHtml(chatId)}</code>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: 'Подключить в Настройках ↗', url: buildAbsoluteWinlogUrl('/settings?section=telegram', baseUrl) }],
            ],
          },
        },
        apiOpts,
      )
      return { ok: true, handled: 'status_unlinked' }
    }

    const { dateStr: todayLocal, timezone } = getLocalClockInTimezone(profile.timezone, now)
    const loggedToday = await hasUserLoggedDayToday(supabase, String(profile.id), todayLocal, timezone)
    const streak = Math.max(0, Number(profile.streak_count ?? profile.streak ?? 0))
    const reminderTime = resolveReminderTimeHHMM(profile)
    const reminderEnabled =
      typeof profile.telegram_reminder_enabled === 'boolean'
        ? profile.telegram_reminder_enabled
        : typeof profile.privacy?.telegram_reminder_enabled === 'boolean'
        ? profile.privacy.telegram_reminder_enabled
        : true

    const handle = profile.username ? `@${escapeTelegramHtml(profile.username)}` : 'профиль'
    const dayLine = loggedToday ? 'Сегодняшний день уже записан ✓' : 'Сегодняшний день ещё не записан'
    const reminderLine = reminderEnabled
      ? `Ближайшее напоминание: <b>${reminderTime}</b> (${escapeTelegramHtml(timezone)})`
      : 'Ежедневные напоминания: выключены'

    await callTelegramBotApi(
      'sendMessage',
      {
        chat_id: chatId,
        text: `✦ <b>Статус Winlog</b> (${handle})\n\nСтрик: <b>${streak} дн.</b>\n${dayLine}\n${reminderLine}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Записать день ↗', url: buildAbsoluteWinlogUrl('/feed?compose=1', baseUrl) }],
          ],
        },
      },
      apiOpts,
    )

    return { ok: true, handled: 'status', userId: String(profile.id) }
  }

  // 2d. /settings
  if (cmd === '/settings') {
    await callTelegramBotApi(
      'sendMessage',
      {
        chat_id: chatId,
        text: 'Открой настройки уведомлений и напоминаний Winlog:',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Настройки уведомлений ↗', url: buildAbsoluteWinlogUrl('/settings?section=telegram', baseUrl) }],
          ],
        },
      },
      apiOpts,
    )
    return { ok: true, handled: 'settings' }
  }

  return { ok: true, handled: 'unhandled_text' }
}
