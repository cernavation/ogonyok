import crypto from 'node:crypto'
import { normalizeHHMM } from '../ogonek/telegram-prefs.ts'
import { isRichTextHtml, richTextToPlainText } from '../ogonek/rich-text.ts'

export const DEFAULT_TELEGRAM_BOT_USERNAME = 'winlog_life_bot'
export const DEFAULT_TELEGRAM_TIMEZONE = 'Europe/Chisinau'
export const WINLOG_CANONICAL_ORIGIN = 'https://winlog.life'
export const TELEGRAM_CHAT_ID_REGEX = /^-?\d{5,20}$/

export type FetchLike = typeof fetch

export interface TelegramInlineButton {
  text: string
  url?: string
  callback_data?: string
}

export interface TelegramReplyMarkup {
  inline_keyboard: TelegramInlineButton[][]
}

export interface TelegramApiResponse<T = any> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
}

export function getTelegramBotToken(override?: string | null): string {
  return (override ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim()
}

export function getTelegramBotUsername(): string {
  return (
    process.env.TELEGRAM_BOT_USERNAME ||
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ||
    DEFAULT_TELEGRAM_BOT_USERNAME
  )
    .replace(/^@+/, '')
    .trim()
}

export function getAppBaseUrl(): string {
  const candidate = (process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || '').trim()
  if (candidate && /^https?:\/\//i.test(candidate) && !/localhost|127\.0\.0\.1/i.test(candidate)) {
    return candidate.replace(/\/+$/, '')
  }
  return WINLOG_CANONICAL_ORIGIN
}

export function buildAbsoluteWinlogUrl(pathOrUrl?: string | null, baseUrl = getAppBaseUrl()): string {
  const clean = (pathOrUrl || '').trim()
  if (!clean) return baseUrl
  if (/^https?:\/\//i.test(clean)) return clean
  return `${baseUrl}${clean.startsWith('/') ? clean : `/${clean}`}`
}

/**
 * Детерминированный секрет webhook:
 * - если задан TELEGRAM_WEBHOOK_SECRET в env -> используем его
 * - иначе вычисляем sha256(TELEGRAM_BOT_TOKEN + ':winlog-webhook').slice(0, 48)
 */
export function getTelegramWebhookSecret(tokenOverride?: string | null): string | null {
  const explicit = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim()
  if (explicit) return explicit
  const token = getTelegramBotToken(tokenOverride)
  if (!token) return null
  return crypto.createHash('sha256').update(`${token}:winlog-webhook`).digest('hex').slice(0, 48)
}

/**
 * Детерминированный секрет cron-ручки:
 * - если задан CRON_SECRET в env -> используем его
 * - иначе вычисляем sha256(TELEGRAM_BOT_TOKEN + ':winlog-cron').slice(0, 48)
 */
export function getTelegramCronSecret(tokenOverride?: string | null): string | null {
  const explicit = (process.env.CRON_SECRET || '').trim()
  if (explicit) return explicit
  const token = getTelegramBotToken(tokenOverride)
  if (!token) return null
  return crypto.createHash('sha256').update(`${token}:winlog-cron`).digest('hex').slice(0, 48)
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function isAuthorizedCronRequest(request: Request, tokenOverride?: string | null): boolean {
  const expected = getTelegramCronSecret(tokenOverride)
  if (!expected) return false

  const authHeader = (request.headers.get('authorization') || '').trim()
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader)
  const bearer = bearerMatch ? bearerMatch[1].trim() : ''

  let querySecret = ''
  try {
    querySecret = (new URL(request.url).searchParams.get('secret') || '').trim()
  } catch {}

  if (bearer && safeTimingEqual(bearer, expected)) return true
  if (querySecret && safeTimingEqual(querySecret, expected)) return true
  return false
}

export function escapeTelegramHtml(input: string | null | undefined): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function sanitizeTelegramSnippet(input: string | null | undefined, maxLen = 140): string {
  const raw = String(input ?? '')
  const isTiptapDocument = /^\s*<(?:p|div|h[1-6]|ul|ol|blockquote|pre)\b[^>]*>/i.test(raw)
  const normalized = isTiptapDocument && isRichTextHtml(raw) ? richTextToPlainText(raw) : raw
  const collapsed = normalized
    .replace(/\u2014/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  if (!collapsed) return ''
  const sliced = collapsed.length > maxLen ? `${collapsed.slice(0, maxLen - 1).trimEnd()}…` : collapsed
  return escapeTelegramHtml(sliced)
}

export function resolveSafeTimezone(tz?: string | null): string {
  const candidate = typeof tz === 'string' && tz.trim() ? tz.trim() : DEFAULT_TELEGRAM_TIMEZONE
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date())
    return candidate
  } catch {
    return DEFAULT_TELEGRAM_TIMEZONE
  }
}

export function getLocalClockInTimezone(
  tz?: string | null,
  now: Date = new Date(),
): { timeHHMM: string; dateStr: string; timezone: string } {
  const zone = resolveSafeTimezone(tz)
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const rawHour = timeParts.find((p) => p.type === 'hour')?.value ?? '00'
  const mm = timeParts.find((p) => p.type === 'minute')?.value ?? '00'
  const hh = rawHour === '24' ? '00' : rawHour.padStart(2, '0')

  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const y = dateParts.find((p) => p.type === 'year')?.value ?? '1970'
  const m = dateParts.find((p) => p.type === 'month')?.value ?? '01'
  const d = dateParts.find((p) => p.type === 'day')?.value ?? '01'

  return {
    timeHHMM: `${hh}:${mm.padStart(2, '0')}`,
    dateStr: `${y}-${m}-${d}`,
    timezone: zone,
  }
}

export function formatTimeAfterMinutesInTimezone(
  tz?: string | null,
  minutes = 10,
  now: Date = new Date(),
): string {
  const future = new Date(now.getTime() + minutes * 60_000)
  return getLocalClockInTimezone(tz, future).timeHHMM
}

export function extractDayRowDateKey(
  row: {
    day_date?: string | null
    date_iso?: string | null
    closed_at?: string | null
    created_at?: string | null
    status?: string | null
  },
  tz?: string | null,
): string | null {
  if (!row || row.status === 'missed') return null

  if (typeof row.day_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(row.day_date.trim())) {
    return row.day_date.trim().slice(0, 10)
  }

  const formatTimestamp = (raw?: string | null): string | null => {
    if (!raw || typeof raw !== 'string') return null
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
    // Midday UTC ISO (dateKeyToMiddayISO) encodes exact calendar day across timezones
    if (/^\d{4}-\d{2}-\d{2}T12:00:00(?:\.000)?Z$/i.test(trimmed)) {
      return trimmed.slice(0, 10)
    }
    const parsed = new Date(trimmed)
    if (!Number.isFinite(parsed.getTime())) {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed)
      return m ? m[1] : null
    }
    return getLocalClockInTimezone(tz, parsed).dateStr
  }

  return (
    formatTimestamp(row.closed_at) ||
    formatTimestamp(row.date_iso) ||
    formatTimestamp(row.created_at)
  )
}

export function resolveReminderTimeHHMM(profile: {
  telegram_reminder_time?: string | null
  privacy?: { telegram_reminder_time?: string | null } | null
  reminder_times?: unknown
}): string {
  const raw =
    profile.telegram_reminder_time ||
    profile.privacy?.telegram_reminder_time ||
    (Array.isArray(profile.reminder_times) ? profile.reminder_times[0] : null)
  return normalizeHHMM(raw, '21:00')
}

export function buildDailyReminderMarkup(baseUrl = getAppBaseUrl()): TelegramReplyMarkup {
  return {
    inline_keyboard: [
      [{ text: 'Записать сейчас ↗', url: `${baseUrl}/feed?compose=1` }],
      [
        { text: 'Уже записал ✓', callback_data: 'cb:done' },
        { text: 'Через 10 мин', callback_data: 'cb:snooze:10' },
        { text: 'Через 30 мин', callback_data: 'cb:snooze:30' },
      ],
    ],
  }
}

export function buildDailyReminderText(options: {
  displayName?: string | null
  username?: string | null
  streak?: number
}): string {
  const rawName = (options.displayName || '').trim() || (options.username ? `@${options.username}` : '')
  const safeName = rawName ? `, ${escapeTelegramHtml(rawName)}` : ''
  const streak = Math.max(0, Number(options.streak || 0))
  const streakLine =
    streak > 0
      ? `Текущий стрик: <b>${streak} дн.</b> Не прерывай серию.`
      : 'Самое время зафиксировать 1–5 гордостей и благодарностей за сегодня.'

  return `✦ <b>Winlog: время подвести итог дня</b>\n\nПривет${safeName}! ${streakLine}`
}

export async function callTelegramBotApi<T = any>(
  method: string,
  payload: Record<string, unknown>,
  options?: {
    token?: string | null
    fetchImpl?: FetchLike
    timeoutMs?: number
  },
): Promise<TelegramApiResponse<T>> {
  const token = getTelegramBotToken(options?.token)
  const fetchFn = options?.fetchImpl || (typeof fetch === 'function' ? fetch : null)
  if (!token || !fetchFn) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN or fetch unavailable' }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 6000)

  try {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    const data = (await res.json().catch(() => ({ ok: res.ok }))) as TelegramApiResponse<T>
    return {
      ok: Boolean(res.ok && data?.ok !== false),
      result: data?.result,
      description: data?.description || (!res.ok ? res.statusText : undefined),
      error_code: data?.error_code ?? (!res.ok ? res.status : undefined),
    }
  } catch (err) {
    return {
      ok: false,
      description: err instanceof Error ? err.message : String(err),
    }
  } finally {
    clearTimeout(timer)
  }
}

export function runBackgroundTask(task: () => Promise<void>): void {
  void (async () => {
    try {
      await task()
    } catch {
      // Фоновые Telegram-уведомления никогда не должны ронять основной поток
    }
  })()
}

/**
 * Optional non-blocking Telegram delivery helper for urgent founder support alerts.
 * Silently no-ops if TELEGRAM_BOT_TOKEN or target chatId is missing or fails.
 */
export async function sendTelegramPush(
  chatId: string | null | undefined,
  text: string,
  options?: {
    parseMode?: 'HTML'
    disableNotification?: boolean
    replyMarkup?: TelegramReplyMarkup
    token?: string | null
    fetchImpl?: FetchLike
  },
): Promise<{ sent: boolean; description?: string }> {
  const target = (chatId || '').trim()
  const cleanText = (text || '').trim()
  if (!target || !cleanText) {
    return { sent: false }
  }

  const payload: Record<string, unknown> = {
    chat_id: target,
    text: cleanText.slice(0, 3800),
    disable_web_page_preview: true,
    ...(options?.parseMode ? { parse_mode: options.parseMode } : {}),
    ...(options?.disableNotification ? { disable_notification: true } : {}),
    ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
  }

  const res = await callTelegramBotApi('sendMessage', payload, {
    token: options?.token,
    fetchImpl: options?.fetchImpl,
    timeoutMs: 4000,
  })
  return { sent: res.ok, description: res.description }
}
