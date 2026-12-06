import {
  isTimeWithinQuietWindow,
  normalizeTelegramPrefs,
  type TelegramNotificationPrefKey,
} from '../ogonek/telegram-prefs.ts'
import {
  buildAbsoluteWinlogUrl,
  getAppBaseUrl,
  getLocalClockInTimezone,
  sendTelegramPush,
  TELEGRAM_CHAT_ID_REGEX,
  type FetchLike,
} from './telegram.ts'

export type TelegramNotifyEventType = TelegramNotificationPrefKey

export interface TelegramProfileRow {
  id: string
  username?: string | null
  display_name?: string | null
  telegram_chat_id?: string | null
  telegram_reminder_enabled?: boolean | null
  telegram_prefs?: unknown
  timezone?: string | null
  last_seen_at?: string | null
  privacy?: Record<string, unknown> | null
}

export interface TelegramNotifyPayload {
  text: string
  url?: string | null
  buttonLabel?: string | null
  actorUserId?: string | null
  disableNotification?: boolean
  recipientProfile?: TelegramProfileRow | null
  skipBlockCheck?: boolean
}

export interface TelegramNotifyDeps {
  supabase: any
  token?: string | null
  fetchImpl?: FetchLike
  now?: Date
  baseUrl?: string
}

export interface TelegramNotifyResult {
  sent: boolean
  reason?:
    | 'invalid_or_self'
    | 'missing_supabase'
    | 'no_profile'
    | 'no_chat_id'
    | 'pref_disabled'
    | 'blocked'
    | 'recipient_online'
    | 'telegram_error'
  disableNotification?: boolean
}

const ONLINE_SILENCE_WINDOW_MS = 90_000

export function shouldSilenceForQuietHours(
  profile: Pick<TelegramProfileRow, 'telegram_prefs' | 'timezone' | 'privacy'>,
  now: Date = new Date(),
): boolean {
  const prefs = normalizeTelegramPrefs(profile.telegram_prefs, profile.privacy)
  if (!prefs.quietModeSilent || !prefs.quietHoursEnabled) return false
  const { timeHHMM } = getLocalClockInTimezone(profile.timezone, now)
  return isTimeWithinQuietWindow(
    timeHHMM,
    prefs.quietHoursFrom || '23:00',
    prefs.quietHoursTo || '08:00',
  )
}

export function isRecipientCurrentlyOnline(
  lastSeenAt?: string | null,
  now: Date = new Date(),
): boolean {
  if (!lastSeenAt || typeof lastSeenAt !== 'string') return false
  const seenMs = Date.parse(lastSeenAt)
  if (!Number.isFinite(seenMs)) return false
  const deltaMs = now.getTime() - seenMs
  return deltaMs >= -60_000 && deltaMs < ONLINE_SILENCE_WINDOW_MS
}

async function fetchRecipientProfile(
  supabase: any,
  targetUserId: string,
): Promise<TelegramProfileRow | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, username, display_name, telegram_chat_id, telegram_reminder_enabled, telegram_prefs, timezone, last_seen_at, privacy',
    )
    .eq('id', targetUserId)
    .maybeSingle()

  if (!error) return (data as TelegramProfileRow | null) ?? null

  if (/telegram_prefs|last_seen_at/i.test(error.message || '')) {
    const fallback = await supabase
      .from('profiles')
      .select('id, username, display_name, telegram_chat_id, telegram_reminder_enabled, timezone, privacy')
      .eq('id', targetUserId)
      .maybeSingle()
    return (fallback?.data as TelegramProfileRow | null) ?? null
  }

  return null
}

async function hasMutualBlock(
  supabase: any,
  userA: string,
  userB: string,
): Promise<boolean> {
  try {
    const { data } = await supabase
      .from('blocks')
      .select('id')
      .or(
        `and(blocker_id.eq.${userA},blocked_id.eq.${userB}),and(blocker_id.eq.${userB},blocked_id.eq.${userA})`,
      )
      .limit(1)
      .maybeSingle()
    return Boolean(data?.id)
  } catch {
    return false
  }
}

export async function notifyUserInTelegram(
  targetUserId: string,
  eventType: TelegramNotifyEventType,
  payload: TelegramNotifyPayload,
  deps: TelegramNotifyDeps,
): Promise<TelegramNotifyResult> {
  const cleanTargetId = String(targetUserId || '').trim()
  const cleanActorId = payload.actorUserId ? String(payload.actorUserId).trim() : null
  const cleanText = String(payload.text || '')
    .replace(/\u2014/g, '-')
    .trim()

  if (!cleanTargetId || !cleanText || (cleanActorId && cleanActorId === cleanTargetId)) {
    return { sent: false, reason: 'invalid_or_self' }
  }

  const supabase = deps.supabase
  if (!supabase && !payload.recipientProfile) {
    return { sent: false, reason: 'missing_supabase' }
  }

  const now = deps.now ?? new Date()
  const profile =
    payload.recipientProfile ||
    (await fetchRecipientProfile(supabase, cleanTargetId).catch(() => null))

  if (!profile) {
    return { sent: false, reason: 'no_profile' }
  }

  const chatId = String(profile.telegram_chat_id || '').trim()
  if (!chatId || !TELEGRAM_CHAT_ID_REGEX.test(chatId)) {
    return { sent: false, reason: 'no_chat_id' }
  }

  const prefs = normalizeTelegramPrefs(profile.telegram_prefs, profile.privacy)
  if (!prefs[eventType]) {
    return { sent: false, reason: 'pref_disabled' }
  }

  if (cleanActorId && !payload.skipBlockCheck && supabase) {
    const blocked = await hasMutualBlock(supabase, cleanTargetId, cleanActorId)
    if (blocked) {
      return { sent: false, reason: 'blocked' }
    }
  }

  if (eventType === 'directMessages' && isRecipientCurrentlyOnline(profile.last_seen_at, now)) {
    return { sent: false, reason: 'recipient_online' }
  }

  const disableNotification = Boolean(
    payload.disableNotification || shouldSilenceForQuietHours(profile, now),
  )

  const baseUrl = (deps.baseUrl || getAppBaseUrl()).replace(/\/+$/, '')
  const replyMarkup = payload.url
    ? {
        inline_keyboard: [
          [
            {
              text: payload.buttonLabel || 'Открыть ↗',
              url: buildAbsoluteWinlogUrl(payload.url, baseUrl),
            },
          ],
        ],
      }
    : undefined

  const res = await sendTelegramPush(chatId, cleanText, {
    parseMode: 'HTML',
    disableNotification,
    replyMarkup,
    token: deps.token,
    fetchImpl: deps.fetchImpl,
  })

  if (!res.sent) {
    return { sent: false, reason: 'telegram_error', disableNotification }
  }

  return { sent: true, disableNotification }
}

export async function notifyUsersBatchInTelegram(
  items: Array<{
    targetUserId: string
    eventType: TelegramNotifyEventType
    payload: TelegramNotifyPayload
  }>,
  deps: TelegramNotifyDeps,
  options?: { batchSize?: number; delayMs?: number },
): Promise<{ sent: number; skipped: number }> {
  const batchSize = Math.max(1, options?.batchSize ?? 20)
  const delayMs = Math.max(0, options?.delayMs ?? 300)
  let sent = 0
  let skipped = 0

  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize)
    const results = await Promise.allSettled(
      chunk.map((item) => notifyUserInTelegram(item.targetUserId, item.eventType, item.payload, deps)),
    )
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value.sent) sent += 1
      else skipped += 1
    }
    if (i + batchSize < items.length && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return { sent, skipped }
}
