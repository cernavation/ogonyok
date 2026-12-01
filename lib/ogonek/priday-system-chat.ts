import type { ChatAttachment, ChatMessage, ChatMessageMedia, ChatThreadState, ChatThreads } from './types.ts'

export const PRIDAY_CHAT_ID = 'priday-official'
export const PRIDAY_WELCOME_MSG_ID = 'priday-welcome'
export const OFFICIAL_BROADCAST_BADGE_LABEL = 'Обновление Winlog'
export const FOUNDER_USERNAME = 'cernavation'

export function isFounderUser(username?: string | null): boolean {
  return String(username || '').trim().replace(/^@+/, '').toLowerCase() === FOUNDER_USERNAME
}

export const PRIDAY_THREAD_PEER_META = {
  name: 'Winlog',
  username: 'winlog.life',
  avatarColor: '#d76737',
  verified: true,
  initials: 'W',
} as const

export const PRIDAY_WELCOME_TEXT =
  'Привет! Это официальный чат Winlog 🔥 Сюда будут прилетать важные новости, уведомления о новых подписчиках и друзьях, а ещё поздравления с твоими рекордами. Если есть вопросы - жми на кнопки ниже или просто пиши прямо сюда, сообщение улетит в поддержку.'

export type PridayQuickActionId = 'essence' | 'streak_eval' | 'add_friends' | 'support'

export interface PridayQuickAction {
  id: PridayQuickActionId
  label: string
  replyText: string
  isSupport?: boolean
}

export const PRIDAY_QUICK_ACTIONS: readonly PridayQuickAction[] = [
  {
    id: 'essence',
    label: 'В чём суть Winlog?',
    replyText:
      'Winlog - твой личный дневник силы в формате 5+5. Каждый вечер ты фиксируешь 5 поводов для гордости (от мелких побед до больших прорывов) и 5 благодарностей. Так мозг учится замечать прогресс и держать внутреннюю опору даже в сложные дни.',
  },
  {
    id: 'streak_eval',
    label: 'Как работает стрик и оценка дня?',
    replyText:
      'Стрик растёт каждый раз, когда ты закрываешь день записями гордости и благодарности. В Winlog он не сгорает при пропуске (если сам не включишь жёсткий режим в Настройках). А оценка дня помогает честно видеть динамику своей недели и месяца.',
  },
  {
    id: 'add_friends',
    label: 'Как добавить друзей?',
    replyText:
      'Залетай в "Поиск", находи человека по нику или имени и жми "Читать". Как только он подпишется в ответ - вы сразу станете друзьями: откроются общие группы, чаты без ограничений и личные записи для друзей.',
  },
  {
    id: 'support',
    label: 'Связаться с поддержкой',
    replyText:
      'Принято! Напиши свой вопрос или идею следующим сообщением прямо сюда - команда увидит его и ответит, как только разберёмся.',
    isSupport: true,
  },
] as const

export const PRIDAY_SUPPORT_CUSTOM_REPLY =
  'Спасибо за сообщение! Передали его команде Winlog — скоро посмотрим и обязательно вернёмся с ответом ✊'

export const PRIDAY_AUTO_REPLY_COOLDOWN_MS = 10 * 60 * 1000

/**
 * Проверяет, нужно ли отправлять автоответ поддержки: не чаще одного раза в 10 минут,
 * чтобы серия сообщений подряд от одного пользователя не спамила автоответами.
 */
export function shouldSendSupportAutoReply(
  recentRecords: Array<{
    sender?: string | null
    authorId?: string | null
    kind?: string | null
    actorMeta?: { kind?: string | null } | null
    created_at?: string | null
    createdAtISO?: string | null
  }>,
  nowMs = Date.now(),
  windowMs = PRIDAY_AUTO_REPLY_COOLDOWN_MS,
): boolean {
  for (const row of recentRecords || []) {
    const isPriday = row?.sender === 'priday' || row?.authorId === PRIDAY_CHAT_ID
    const kind = row?.kind || row?.actorMeta?.kind || ''
    if (!isPriday || kind !== 'support_reply') continue
    const rawTs = row?.created_at || row?.createdAtISO
    if (!rawTs) continue
    const ts = new Date(rawTs).getTime()
    if (!Number.isFinite(ts)) continue
    const diff = nowMs - ts
    if (diff >= -60_000 && diff < windowMs) {
      return false
    }
  }
  return true
}

/**
 * Рассчитывает натуральную задержку печатания ответа Priday (1.8-2.5 сек).
 */
export function computePridayTypingDelayMs(replyText: string): number {
  const len = (replyText || '').trim().length
  return Math.min(2500, Math.max(1800, Math.round(1700 + len * 3)))
}

export interface StreakMilestoneCelebration {
  days: number
  tier: 10 | 50 | 100
  title: string
  text: string
}

/**
 * Возвращает поздравление Priday для юбилейных дней, кратных 10, 50 или 100.
 */
export function buildStreakMilestoneCelebration(days: number): StreakMilestoneCelebration | null {
  const safeDays = Math.floor(Number(days))
  if (!Number.isFinite(safeDays) || safeDays < 10 || safeDays % 10 !== 0) {
    return null
  }
  if (safeDays % 100 === 0) {
    return {
      days: safeDays,
      tier: 100,
      title: `Юбилей · ${safeDays} дней 🔥`,
      text: `Легенда! ${safeDays} дней в Winlog 🔥 Это уже не привычка, а твой характер.`,
    }
  }
  if (safeDays % 50 === 0) {
    return {
      days: safeDays,
      tier: 50,
      title: `Рубеж ${safeDays} дней 🔥`,
      text: `Мощный рубеж - ${safeDays} дней в Winlog закрыто! Твой ритм держится уверенно.`,
    }
  }
  return {
    days: safeDays,
    tier: 10,
    title: `${safeDays} дней подряд 🔥`,
    text: `Круглая цифра в Winlog: ${safeDays} дней подряд! Так держать.`,
  }
}

export function isPridayChat(threadId?: string | null): boolean {
  return threadId === PRIDAY_CHAT_ID
}

export function isDeletableChat(threadId?: string | null): boolean {
  return !isPridayChat(threadId)
}

export function matchPridayQuickAction(text: string): PridayQuickAction | null {
  const normalized = (text || '').trim().toLowerCase()
  if (!normalized) return null
  return PRIDAY_QUICK_ACTIONS.find((a) => a.label.toLowerCase() === normalized) || null
}

export function buildPridayWelcomeMessage(createdAtISO?: string): ChatMessage {
  return {
    id: PRIDAY_WELCOME_MSG_ID,
    dbId: null,
    authorId: PRIDAY_CHAT_ID,
    text: PRIDAY_WELCOME_TEXT,
    createdAtISO: createdAtISO || '2026-01-01T09:00:00.000Z',
    attachment: null,
    reactions: [],
    read: true,
    system: false,
    type: 'text',
    status: 'read',
    actorMeta: { kind: 'welcome' },
  }
}

export function buildPridayFollowText(username?: string | null, displayName?: string | null): string {
  const clean = (username || '').replace(/^@+/, '').trim()
  if (clean) return `@${clean} подписался на тебя`
  const fallback = (displayName || '').trim() || 'Новый участник'
  return `${fallback} подписался на тебя`
}

export function buildPridayMutualText(username?: string | null, displayName?: string | null): string {
  const clean = (username || '').replace(/^@+/, '').trim()
  const handle = clean ? `@${clean}` : (displayName || 'участником')
  return `Вы с ${handle} теперь друзья! Теперь вы можете писать друг другу и добавлять в группы`
}

export function mapPridayRecordToChatMessage(row: any): ChatMessage | null {
  if (!row || typeof row !== 'object') return null
  const isUserSender =
    row.sender === 'user' || row.type === 'priday_support_user'
  const meta =
    row.meta && typeof row.meta === 'object'
      ? row.meta
      : row.metadata && typeof row.metadata === 'object'
      ? row.metadata
      : row.data && typeof row.data === 'object'
      ? row.data
      : row.payload && typeof row.payload === 'object'
      ? row.payload
      : {}

  const kind: NonNullable<ChatMessage['actorMeta']>['kind'] =
    row.kind ||
    (row.type === 'priday_follow'
      ? 'follow'
      : row.type === 'priday_mutual'
      ? 'mutual'
      : row.type === 'priday_milestone'
      ? 'milestone'
      : row.type === 'priday_support_user'
      ? 'support_user'
      : row.type === 'priday_support_reply'
      ? 'support_reply'
      : 'welcome')

  const rawBody = typeof row.body === 'string' && row.body.trim()
    ? row.body
    : typeof row.message === 'string'
    ? row.message
    : ''

  const rawAttachments: ChatMessageMedia[] = (
    Array.isArray(row.attachments)
      ? row.attachments
      : Array.isArray(meta.attachments)
      ? meta.attachments
      : []
  ).filter((item: any): item is ChatMessageMedia => Boolean(item && typeof item === 'object' && typeof item.url === 'string' && item.url.trim()))

  const explicitMedia =
    row.media && typeof row.media === 'object' && typeof row.media.url === 'string' && row.media.url.trim()
      ? (row.media as ChatMessageMedia)
      : meta.media && typeof meta.media === 'object' && typeof meta.media.url === 'string' && meta.media.url.trim()
      ? (meta.media as ChatMessageMedia)
      : null

  const rawMediaUrl =
    typeof row.media_url === 'string' && row.media_url.trim()
      ? row.media_url.trim()
      : typeof meta.media_url === 'string' && meta.media_url.trim()
      ? meta.media_url.trim()
      : typeof meta.mediaUrl === 'string' && meta.mediaUrl.trim()
      ? meta.mediaUrl.trim()
      : explicitMedia?.url || rawAttachments[0]?.url || null

  const normalizedMedia: ChatMessageMedia | null =
    explicitMedia ||
    rawAttachments[0] ||
    (rawMediaUrl
      ? {
          type: 'image',
          url: rawMediaUrl,
          name: 'Фото',
        }
      : null)

  const normalizedAttachments =
    rawAttachments.length > 0 ? rawAttachments : normalizedMedia ? [normalizedMedia] : null

  const cardAttachment: ChatAttachment | null =
    (row.attachment && typeof row.attachment === 'object' ? row.attachment : null) ||
    (meta.attachment && typeof meta.attachment === 'object' ? meta.attachment : null)

  if (!rawBody && !normalizedMedia && !normalizedAttachments?.length && !cardAttachment) {
    return null
  }

  const milestoneDay =
    typeof meta.day_number === 'number'
      ? meta.day_number
      : typeof meta.milestoneDay === 'number'
        ? meta.milestoneDay
        : null
  const milestoneTier =
    meta.tier === 10 || meta.tier === 50 || meta.tier === 100
      ? meta.tier
      : null

  const normalizedBody = kind === 'welcome' ? PRIDAY_WELCOME_TEXT : rawBody
  const derivedType =
    normalizedMedia?.type === 'image'
      ? 'image'
      : normalizedMedia?.type === 'video'
      ? 'video'
      : normalizedMedia?.type === 'audio'
      ? 'voice'
      : normalizedMedia?.type === 'file'
      ? 'file'
      : cardAttachment
      ? 'pride_card'
      : 'text'

  return {
    id: String(row.client_id || meta.clientId || `priday-${row.id || Date.now().toString(36)}`),
    dbId: row.id ? String(row.id) : null,
    authorId: isUserSender ? 'me' : PRIDAY_CHAT_ID,
    text: normalizedBody,
    createdAtISO: row.created_at || new Date().toISOString(),
    attachment: cardAttachment,
    reactions: [],
    read: isUserSender ? true : Boolean(row.is_read),
    system: false,
    type: derivedType,
    media: normalizedMedia,
    mediaUrl: normalizedMedia?.url || rawMediaUrl || null,
    attachments: normalizedAttachments,
    status: isUserSender || row.is_read ? 'read' : 'sent',
    actorMeta: {
      actorId: meta.actorId || meta.actor_id || null,
      actorUsername: meta.actorUsername || meta.actor_username || null,
      actorDisplayName: meta.actorDisplayName || meta.actor_display_name || null,
      milestoneDay,
      milestoneTier,
      kind,
    },
  }
}

export function mapOfficialBroadcastToChatMessage(
  row: any,
  options?: {
    lastReadOfficialAt?: string | null
    userCreatedAt?: string | null
    myUserId?: string | null
    forceRead?: boolean
  }
): ChatMessage | null {
  if (!row || typeof row !== 'object' || !row.id) return null
  const text = typeof row.text === 'string' ? row.text : ''
  const rawAttachments: ChatMessageMedia[] = Array.isArray(row.attachments)
    ? row.attachments.filter((item: any): item is ChatMessageMedia => Boolean(item && typeof item === 'object' && typeof item.url === 'string' && item.url.trim()))
    : []
  const mediaUrl =
    typeof row.media_url === 'string' && row.media_url.trim()
      ? row.media_url.trim()
      : typeof row.mediaUrl === 'string' && row.mediaUrl.trim()
      ? row.mediaUrl.trim()
      : rawAttachments[0]?.url || null
  if (!text.trim() && !mediaUrl && rawAttachments.length === 0) return null

  const createdAtISO = row.created_at || new Date().toISOString()
  const createdMs = new Date(createdAtISO).getTime()

  let isRead = Boolean(options?.forceRead)
  if (!isRead && options?.myUserId && row.author_id === options.myUserId) {
    isRead = true
  } else if (!isRead) {
    const lastReadIso = options?.lastReadOfficialAt
    const userCreatedIso = options?.userCreatedAt
    if (lastReadIso) {
      const lastReadMs = new Date(lastReadIso).getTime()
      if (Number.isFinite(lastReadMs) && Number.isFinite(createdMs)) {
        isRead = createdMs <= lastReadMs
      }
    } else if (userCreatedIso) {
      const userCreatedMs = new Date(userCreatedIso).getTime()
      if (Number.isFinite(userCreatedMs) && Number.isFinite(createdMs)) {
        isRead = createdMs < userCreatedMs
      }
    }
  }

  const normalizedMedia: ChatMessageMedia | null = mediaUrl
    ? {
        type: 'image',
        url: mediaUrl,
        name: OFFICIAL_BROADCAST_BADGE_LABEL,
      }
    : rawAttachments[0] ?? null
  const normalizedAttachments =
    rawAttachments.length > 0 ? rawAttachments : normalizedMedia ? [normalizedMedia] : null

  return {
    id: `official-broadcast-${String(row.id)}`,
    dbId: String(row.id),
    authorId: PRIDAY_CHAT_ID,
    text,
    createdAtISO,
    attachment: null,
    reactions: [],
    read: isRead,
    system: false,
    type: normalizedMedia ? 'image' : 'text',
    media: normalizedMedia,
    mediaUrl: normalizedMedia?.url || mediaUrl || null,
    attachments: normalizedAttachments,
    status: isRead ? 'read' : 'sent',
    actorMeta: {
      actorId: row.author_id ? String(row.author_id) : null,
      actorUsername: 'winlog.life',
      actorDisplayName: 'Winlog',
      kind: 'official_broadcast',
    },
  }
}

export function ensurePridayThreadInThreads(
  threads: ChatThreads | undefined | null
): ChatThreads {
  const safe: ChatThreads = { ...(threads ?? {}) }
  const existing: ChatThreadState | undefined = safe[PRIDAY_CHAT_ID]

  if (!existing) {
    const welcome = buildPridayWelcomeMessage(new Date().toISOString())
    safe[PRIDAY_CHAT_ID] = {
      messages: [welcome],
      readAtISO: null,
      muted: false,
      pinned: false,
      draft: '',
      peerMeta: { ...PRIDAY_THREAD_PEER_META },
    }
    return safe
  }

  const rawMsgs = Array.isArray(existing.messages) ? existing.messages : []
  const msgs = rawMsgs.map((m) =>
    m && (m.id === PRIDAY_WELCOME_MSG_ID || m.actorMeta?.kind === 'welcome')
      ? { ...m, text: PRIDAY_WELCOME_TEXT }
      : m
  )
  const hasWelcome = msgs.some((m) => m.id === PRIDAY_WELCOME_MSG_ID || m.actorMeta?.kind === 'welcome')
  const nextMessages = hasWelcome
    ? msgs
    : [buildPridayWelcomeMessage(msgs[0]?.createdAtISO || new Date().toISOString()), ...msgs]

  safe[PRIDAY_CHAT_ID] = {
    ...existing,
    messages: nextMessages,
    peerMeta: { ...PRIDAY_THREAD_PEER_META },
  }
  return safe
}
