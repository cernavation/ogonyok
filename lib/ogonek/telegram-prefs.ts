export type TelegramNotificationPrefKey =
  | 'dailyReminder'
  | 'streakGuard'
  | 'friendPosts'
  | 'mentions'
  | 'tagUsage'
  | 'comments'
  | 'reactions'
  | 'directMessages'
  | 'followers'
  | 'officialNews'

export type TelegramPrefs = {
  dailyReminder: boolean
  streakGuard: boolean
  friendPosts: boolean
  mentions: boolean
  tagUsage: boolean
  comments: boolean
  reactions: boolean
  directMessages: boolean
  followers: boolean
  officialNews: boolean
  quietModeSilent: boolean
  quietHoursEnabled?: boolean
  quietHoursFrom?: string
  quietHoursTo?: string
}

export const DEFAULT_TELEGRAM_PREFS: TelegramPrefs = {
  dailyReminder: true,
  streakGuard: true,
  friendPosts: true,
  mentions: true,
  tagUsage: true,
  comments: true,
  reactions: false,
  directMessages: true,
  followers: true,
  officialNews: true,
  quietModeSilent: true,
  quietHoursEnabled: false,
  quietHoursFrom: '23:00',
  quietHoursTo: '08:00',
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidHHMM(value: unknown): value is string {
  return typeof value === 'string' && HHMM_RE.test(value.trim())
}

export function normalizeHHMM(value: unknown, fallback = '21:00'): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  if (HHMM_RE.test(trimmed)) return trimmed
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed)
  if (!match) return fallback
  const hh = Math.min(23, Math.max(0, Number(match[1])))
  const mm = Math.min(59, Math.max(0, Number(match[2])))
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function normalizeTelegramPrefs(raw: unknown, privacyRaw?: unknown): TelegramPrefs {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const priv = privacyRaw && typeof privacyRaw === 'object' ? (privacyRaw as Record<string, unknown>) : {}
  const privDnd = priv.dnd && typeof priv.dnd === 'object' ? (priv.dnd as Record<string, unknown>) : {}

  const boolOrDefault = (key: keyof TelegramPrefs, fallback: boolean): boolean => {
    if (typeof src[key] === 'boolean') return src[key] as boolean
    return fallback
  }

  const quietEnabled =
    typeof src.quietHoursEnabled === 'boolean'
      ? src.quietHoursEnabled
      : typeof privDnd.enabled === 'boolean'
      ? privDnd.enabled
      : DEFAULT_TELEGRAM_PREFS.quietHoursEnabled

  const quietFrom = normalizeHHMM(
    src.quietHoursFrom ?? privDnd.from,
    DEFAULT_TELEGRAM_PREFS.quietHoursFrom || '23:00',
  )
  const quietTo = normalizeHHMM(
    src.quietHoursTo ?? privDnd.to,
    DEFAULT_TELEGRAM_PREFS.quietHoursTo || '08:00',
  )

  return {
    dailyReminder: boolOrDefault('dailyReminder', DEFAULT_TELEGRAM_PREFS.dailyReminder),
    streakGuard: boolOrDefault('streakGuard', DEFAULT_TELEGRAM_PREFS.streakGuard),
    friendPosts: boolOrDefault('friendPosts', DEFAULT_TELEGRAM_PREFS.friendPosts),
    mentions: boolOrDefault('mentions', DEFAULT_TELEGRAM_PREFS.mentions),
    tagUsage: boolOrDefault('tagUsage', DEFAULT_TELEGRAM_PREFS.tagUsage),
    comments: boolOrDefault('comments', DEFAULT_TELEGRAM_PREFS.comments),
    reactions: boolOrDefault('reactions', DEFAULT_TELEGRAM_PREFS.reactions),
    directMessages: boolOrDefault('directMessages', DEFAULT_TELEGRAM_PREFS.directMessages),
    followers: boolOrDefault('followers', DEFAULT_TELEGRAM_PREFS.followers),
    officialNews: boolOrDefault('officialNews', DEFAULT_TELEGRAM_PREFS.officialNews),
    quietModeSilent: boolOrDefault('quietModeSilent', DEFAULT_TELEGRAM_PREFS.quietModeSilent),
    quietHoursEnabled: Boolean(quietEnabled),
    quietHoursFrom: quietFrom,
    quietHoursTo: quietTo,
  }
}

export function isTimeWithinQuietWindow(
  currentHHMM: string,
  fromHHMM: string,
  toHHMM: string,
): boolean {
  if (!isValidHHMM(currentHHMM) || !isValidHHMM(fromHHMM) || !isValidHHMM(toHHMM)) {
    return false
  }
  if (fromHHMM === toHHMM) return false
  if (fromHHMM < toHHMM) {
    return currentHHMM >= fromHHMM && currentHHMM < toHHMM
  }
  // Ночное окно через полночь, например 23:00 -> 08:00
  return currentHHMM >= fromHHMM || currentHHMM < toHHMM
}

export const TELEGRAM_EVENT_PREF_OPTIONS: ReadonlyArray<{
  key: Exclude<TelegramNotificationPrefKey, 'dailyReminder' | 'streakGuard'>
  label: string
  description: string
}> = [
  {
    key: 'friendPosts',
    label: 'Публикации друзей',
    description: 'Когда друзья или участники группы делятся новым днём',
  },
  {
    key: 'mentions',
    label: 'Упоминания @',
    description: 'Когда тебя отмечают через @username в записях и комментариях',
  },
  {
    key: 'tagUsage',
    label: 'Использование моих #тегов',
    description: 'Когда кто-то публикует запись с твоим зарегистрированным #тегом',
  },
  {
    key: 'directMessages',
    label: 'Новые сообщения и запросы',
    description: 'Входящие личные сообщения и запросы на переписку (если ты не на сайте)',
  },
  {
    key: 'comments',
    label: 'Комментарии',
    description: 'Новые комментарии под твоими днями и ответы на твои комментарии',
  },
  {
    key: 'reactions',
    label: 'Огоньки 🔥',
    description: 'Когда кто-то ставит огонёк на твою запись или комментарий',
  },
  {
    key: 'followers',
    label: 'Новые подписчики и друзья',
    description: 'Подписки на твой профиль, взаимная дружба и принятые приглашения',
  },
  {
    key: 'officialNews',
    label: 'Новости Winlog',
    description: 'Важные обновления и официальные объявления от команды',
  },
]
