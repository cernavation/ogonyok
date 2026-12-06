import type { ViewId } from './types'

/**
 * ЕДИНЫЙ МОДУЛЬ МАРШРУТИЗАЦИИ WINLOG (ЭТАП 3)
 *
 * Единственный источник правды для генерации и парсинга всех чистых URL:
 *  - Лента:        /feed, /feed/friends (?group=...), /feed/following
 *  - Поиск:        /explore
 *  - Чаты:         /messages, /messages/winlog, /messages/g/<groupUuid>, /messages/<chatKey>
 *  - Профиль:      /profile, /u/<username>
 *  - Разделы:      /vault, /premium, /stats, /leaderboard, /intents, /settings
 *  - Инвайты/Аутх: /invite/<code>, /login, /register, /legal
 *
 * Обратная совместимость: /app?..., /chats, /chats/[id] парсятся и тихо
 * нормализуются на канонический чистый URL.
 */

export const PRIDAY_INTERNAL_CHAT_ID = 'priday-official'
export const WINLOG_CHAT_SLUG = 'winlog'
export const SAVED_INTERNAL_CHAT_ID = 'saved-messages'
export const SAVED_CHAT_SLUG = 'saved'

export type FeedTabSlug = 'mine' | 'friends' | 'following'

export type InitialAppRoute = {
  view: ViewId
  feedTab?: FeedTabSlug
  groupId?: string | null
  chatId?: string | null
  targetUserId?: string | null
  highlightDay?: number | null
  authorId?: string | null
  storyId?: string | null
  exploreQuery?: string | null
  exploreTab?: 'people' | 'posts' | null
  settingsSection?: string | null
  messagesTab?: string | null
  toast?: string | null
  wizard?: boolean
  tour?: boolean
  compose?: boolean
  modal?: string | null
  milestone?: number | null
}

export type ParsedAppRoute = InitialAppRoute & {
  isAppRoute: boolean
  isLegacy: boolean
  canonicalUrl: string
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const ROUTE_PATHS = {
  feed: '/feed',
  feedFriends: '/feed/friends',
  feedFollowing: '/feed/following',
  explore: '/explore',
  messages: '/messages',
  messagesWinlog: `/messages/${WINLOG_CHAT_SLUG}`,
  messagesSaved: `/messages/${SAVED_CHAT_SLUG}`,
  profile: '/profile',
  vault: '/vault',
  premium: '/premium',
  stats: '/stats',
  leaderboard: '/leaderboard',
  intents: '/intents',
  settings: '/settings',
  login: '/login',
  register: '/register',
  legal: '/legal',
  landing: '/ru',
} as const

export function getCanonicalAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = window.location.hostname.toLowerCase()
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.vercel.app')) {
      return window.location.origin
    }
  }
  return 'https://winlog.life'
}

export function normalizeGroupSlug(groupId?: string | null): string {
  if (!groupId || typeof groupId !== 'string') return ''
  return groupId
    .trim()
    .replace(/^group:(group-)?/i, '')
    .replace(/^group-/i, '')
}

export function normalizeChatIdFromSlug(slug?: string | null): string | null {
  if (!slug || typeof slug !== 'string') return null
  const decoded = decodeURIComponent(slug).trim()
  if (!decoded || decoded === 'undefined' || decoded === 'null') return null
  const lower = decoded.toLowerCase()
  if (lower === WINLOG_CHAT_SLUG || lower === PRIDAY_INTERNAL_CHAT_ID) {
    return PRIDAY_INTERNAL_CHAT_ID
  }
  if (lower === SAVED_CHAT_SLUG || lower === SAVED_INTERNAL_CHAT_ID) {
    return SAVED_INTERNAL_CHAT_ID
  }
  if (decoded.startsWith('req-')) {
    return `req:${decoded.slice(4)}`
  }
  return decoded
}

export function buildFeedUrl(options?: {
  tab?: FeedTabSlug | null
  groupId?: string | null
  highlightDay?: number | null
  authorId?: string | null
  storyId?: string | null
  wizard?: boolean
  tour?: boolean
  compose?: boolean
}): string {
  const tab = options?.tab || 'mine'
  const base =
    tab === 'friends'
      ? ROUTE_PATHS.feedFriends
      : tab === 'following'
      ? ROUTE_PATHS.feedFollowing
      : ROUTE_PATHS.feed

  const params = new URLSearchParams()
  if (tab === 'friends' && options?.groupId) {
    const cleanGroup = normalizeGroupSlug(options.groupId)
    if (cleanGroup) params.set('group', cleanGroup)
  }
  if (options?.highlightDay != null && Number.isFinite(Number(options.highlightDay))) {
    params.set('highlightDay', String(options.highlightDay))
  }
  if (options?.authorId) {
    params.set('authorId', options.authorId)
  }
  if (options?.storyId) {
    params.set('story', options.storyId)
  }
  if (options?.wizard) {
    params.set('wizard', '1')
  }
  if (options?.tour) {
    params.set('tour', '1')
  }
  if (options?.compose) {
    params.set('compose', '1')
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function buildChatUrl(
  threadId?: string | null,
  options?: {
    username?: string | null
    toast?: string | null
    tab?: string | null
  }
): string {
  let base: string = ROUTE_PATHS.messages
  const cleanId = typeof threadId === 'string' ? threadId.trim() : ''

  if (cleanId) {
    if (cleanId === PRIDAY_INTERNAL_CHAT_ID || cleanId === WINLOG_CHAT_SLUG) {
      base = ROUTE_PATHS.messagesWinlog
    } else if (cleanId === SAVED_INTERNAL_CHAT_ID || cleanId === SAVED_CHAT_SLUG) {
      base = ROUTE_PATHS.messagesSaved
    } else if (cleanId.startsWith('group-') || cleanId.startsWith('group:')) {
      const gid = normalizeGroupSlug(cleanId)
      base = gid ? `${ROUTE_PATHS.messages}/g/${encodeURIComponent(gid)}` : ROUTE_PATHS.messages
    } else if (cleanId.startsWith('req:')) {
      base = `${ROUTE_PATHS.messages}/req-${encodeURIComponent(cleanId.slice(4))}`
    } else if (options?.username) {
      const uname = options.username.trim().replace(/^@+/, '')
      base = uname
        ? `${ROUTE_PATHS.messages}/@${encodeURIComponent(uname)}`
        : `${ROUTE_PATHS.messages}/${encodeURIComponent(cleanId)}`
    } else {
      base = `${ROUTE_PATHS.messages}/${encodeURIComponent(cleanId)}`
    }
  }

  const params = new URLSearchParams()
  if (options?.tab) {
    params.set('tab', options.tab)
  }
  if (options?.toast) {
    params.set('toast', options.toast)
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function buildExploreUrl(options?: {
  q?: string | null
  tab?: 'people' | 'posts' | null
  toast?: string | null
}): string {
  const params = new URLSearchParams()
  const cleanQ = typeof options?.q === 'string' ? options.q.trim() : ''
  if (cleanQ) {
    params.set('q', cleanQ)
  }
  if (options?.tab === 'posts' || options?.tab === 'people') {
    params.set('tab', options.tab)
  }
  if (options?.toast) {
    params.set('toast', options.toast)
  }
  const qs = params.toString()
  return qs ? `${ROUTE_PATHS.explore}?${qs}` : ROUTE_PATHS.explore
}

export function buildSettingsUrl(options?: {
  section?: string | null
  toast?: string | null
}): string {
  const params = new URLSearchParams()
  const cleanSection = typeof options?.section === 'string' ? options.section.trim() : ''
  if (cleanSection) {
    params.set('section', cleanSection)
  }
  if (options?.toast) {
    params.set('toast', options.toast)
  }
  const qs = params.toString()
  return qs ? `${ROUTE_PATHS.settings}?${qs}` : ROUTE_PATHS.settings
}

export function buildGroupChatUrl(groupId: string, toast?: string | null): string {
  const gid = normalizeGroupSlug(groupId)
  if (!gid) return ROUTE_PATHS.messages
  const base = `${ROUTE_PATHS.messages}/g/${encodeURIComponent(gid)}`
  return toast ? `${base}?toast=${encodeURIComponent(toast)}` : base
}

export function buildProfilePath(
  targetUserIdOrHandle?: string | null,
  options?: {
    username?: string | null
    toast?: string | null
  }
): string {
  const cleanUsername = options?.username ? options.username.trim().replace(/^@+/, '') : ''
  const cleanTarget = targetUserIdOrHandle ? targetUserIdOrHandle.trim().replace(/^@+/, '') : ''

  let base: string = ROUTE_PATHS.profile
  if (cleanUsername) {
    base = `/u/${encodeURIComponent(cleanUsername)}`
  } else if (cleanTarget && cleanTarget.toLowerCase() !== 'me') {
    base = `/u/${encodeURIComponent(cleanTarget)}`
  }

  if (options?.toast) {
    return `${base}?toast=${encodeURIComponent(options.toast)}`
  }
  return base
}

export function buildPublicProfileUrl(usernameOrId?: string | null, username?: string | null): string {
  const origin = getCanonicalAppOrigin()
  const cleanUsername = username ? username.trim().replace(/^@+/, '') : ''
  const cleanTarget = usernameOrId ? usernameOrId.trim().replace(/^@+/, '') : ''
  const handle = cleanUsername || cleanTarget
  if (!handle) return origin
  return `${origin}/u/${encodeURIComponent(handle)}`
}

export function buildStoryShareUrl(storyId: string): string {
  const cleanId = encodeURIComponent((storyId || '').trim())
  return `https://winlog.life/feed?story=${cleanId}`
}

export function buildAppPath(
  view: ViewId,
  options?: {
    targetUserId?: string | null
    username?: string | null
    chatId?: string | null
    feedTab?: FeedTabSlug | null
    groupId?: string | null
    highlightDay?: number | null
    authorId?: string | null
    storyId?: string | null
    exploreQuery?: string | null
    exploreTab?: 'people' | 'posts' | null
    settingsSection?: string | null
    messagesTab?: string | null
    toast?: string | null
    wizard?: boolean
    tour?: boolean
  }
): string {
  switch (view) {
    case 'home':
      return buildFeedUrl({
        tab: options?.feedTab,
        groupId: options?.groupId,
        highlightDay: options?.highlightDay,
        authorId: options?.authorId,
        storyId: options?.storyId,
        wizard: options?.wizard,
        tour: options?.tour,
      })
    case 'explore':
      return buildExploreUrl({
        q: options?.exploreQuery,
        tab: options?.exploreTab,
        toast: options?.toast,
      })
    case 'messages':
      return buildChatUrl(options?.chatId, {
        username: options?.username,
        toast: options?.toast,
        tab: options?.messagesTab,
      })
    case 'profile':
      return buildProfilePath(options?.targetUserId, {
        username: options?.username,
        toast: options?.toast,
      })
    case 'vault':
      return ROUTE_PATHS.vault
    case 'premium':
      return ROUTE_PATHS.premium
    case 'analytics':
      return ROUTE_PATHS.stats
    case 'leaderboard':
      return ROUTE_PATHS.leaderboard
    case 'intentions':
      return ROUTE_PATHS.intents
    case 'settings':
      return buildSettingsUrl({
        section: options?.settingsSection,
        toast: options?.toast,
      })
    case 'landing':
      return ROUTE_PATHS.landing
    default:
      return ROUTE_PATHS.feed
  }
}

export function isAppPathname(pathname?: string | null): boolean {
  if (!pathname) return false
  const clean = pathname.split('?')[0]
  return (
    clean === '/feed' ||
    clean.startsWith('/feed/') ||
    clean === '/explore' ||
    clean === '/messages' ||
    clean.startsWith('/messages/') ||
    clean === '/profile' ||
    clean.startsWith('/u/') ||
    clean === '/vault' ||
    clean === '/premium' ||
    clean === '/stats' ||
    clean === '/leaderboard' ||
    clean === '/intents' ||
    clean === '/settings' ||
    clean === '/app' ||
    clean === '/chats' ||
    clean.startsWith('/chats/')
  )
}

export function isMessagesRoute(pathname?: string | null, search?: string | null): boolean {
  const path = (pathname || '').toLowerCase()
  const qs = (search || '').toLowerCase()
  return (
    path === '/messages' ||
    path.startsWith('/messages/') ||
    path === '/chats' ||
    path.startsWith('/chats/') ||
    qs.includes('view=messages')
  )
}

export function getSafeAuthRedirect(rawRedirect?: string | null, defaultUrl: string = ROUTE_PATHS.feed): string {
  if (!rawRedirect || typeof rawRedirect !== 'string') return defaultUrl
  const trimmed = rawRedirect.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return defaultUrl
  const pathOnly = trimmed.split('?')[0]
  if (isAppPathname(pathOnly) || pathOnly.startsWith('/invite/')) {
    return trimmed
  }
  return defaultUrl
}

function parseOptionalInt(raw: string | null): number | null {
  if (!raw) return null
  const num = Number(raw)
  return Number.isFinite(num) ? num : null
}

/**
 * Парсит как новые чистые пути (/feed/friends, /messages/winlog, /u/cernavation),
 * так и любые старые ссылки (/app?view=..., /chats/...).
 */
export function parseAppRoute(pathname: string, search = ''): ParsedAppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/'
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)

  const storyId = params.get('story')
  const highlightDay = parseOptionalInt(params.get('highlightDay'))
  const authorId = params.get('authorId')
  const groupFromQuery = params.get('group') || params.get('groupId')
  const toast = params.get('toast')
  const wizard = params.get('wizard') === '1'
  const tour = params.get('tour') === '1'
  const compose = params.get('compose') === '1'
  const modal = params.get('modal')
  const milestone = parseOptionalInt(params.get('milestone') || params.get('number'))

  // 1. Новые чистые маршруты
  if (cleanPath === '/feed' || cleanPath === '/feed/friends' || cleanPath === '/feed/following') {
    const queryTab = params.get('tab')
    const feedTab: FeedTabSlug =
      cleanPath === '/feed/friends' || queryTab === 'friends'
        ? 'friends'
        : cleanPath === '/feed/following' || queryTab === 'following'
        ? 'following'
        : 'mine'
    return {
      isAppRoute: true,
      isLegacy: Boolean(queryTab),
      view: 'home',
      feedTab,
      groupId: groupFromQuery,
      highlightDay,
      authorId,
      storyId,
      toast,
      wizard,
      tour,
      compose,
      modal,
      milestone,
      canonicalUrl: buildFeedUrl({
        tab: feedTab,
        groupId: groupFromQuery,
        highlightDay,
        authorId,
        storyId,
        wizard,
        tour,
        compose,
      }),
    }
  }

  if (cleanPath === '/explore') {
    const rawQ = params.get('q')
    const exploreQuery = rawQ && rawQ.trim() ? rawQ.trim() : null
    const rawTab = params.get('tab')
    const exploreTab: 'people' | 'posts' | null =
      rawTab === 'posts' || rawTab === 'people'
        ? rawTab
        : exploreQuery?.startsWith('#')
          ? 'posts'
          : null
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'explore',
      exploreQuery,
      exploreTab,
      toast,
      canonicalUrl: buildExploreUrl({ q: exploreQuery, tab: exploreTab, toast }),
    }
  }

  if (cleanPath === '/messages') {
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'messages',
      chatId: null,
      toast,
      canonicalUrl: buildChatUrl(null, { toast }),
    }
  }

  if (cleanPath.startsWith('/messages/g/')) {
    const rawGroup = cleanPath.slice('/messages/g/'.length)
    const groupSlug = normalizeGroupSlug(decodeURIComponent(rawGroup))
    const chatId = groupSlug ? `group-${groupSlug}` : null
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'messages',
      chatId,
      toast,
      canonicalUrl: buildChatUrl(chatId, { toast }),
    }
  }

  if (cleanPath.startsWith('/messages/')) {
    const rawSlug = cleanPath.slice('/messages/'.length)
    const chatId = normalizeChatIdFromSlug(rawSlug)
    const rawMsgTab = params.get('tab')
    const messagesTab = rawMsgTab === 'inbox' ? 'inbox' : null
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'messages',
      chatId,
      messagesTab,
      toast,
      canonicalUrl: buildChatUrl(chatId, { toast, tab: messagesTab }),
    }
  }

  if (cleanPath === '/profile') {
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'profile',
      targetUserId: null,
      toast,
      canonicalUrl: buildProfilePath(null, { toast }),
    }
  }

  if (cleanPath.startsWith('/u/')) {
    const rawHandle = cleanPath.slice('/u/'.length)
    const handle = decodeURIComponent(rawHandle).trim().replace(/^@+/, '')
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'profile',
      targetUserId: handle || null,
      toast,
      canonicalUrl: buildProfilePath(handle || null, { toast }),
    }
  }

  if (cleanPath === '/vault') {
    return { isAppRoute: true, isLegacy: false, view: 'vault', toast, canonicalUrl: ROUTE_PATHS.vault }
  }
  if (cleanPath === '/premium') {
    return { isAppRoute: true, isLegacy: false, view: 'premium', toast, canonicalUrl: ROUTE_PATHS.premium }
  }
  if (cleanPath === '/stats') {
    return { isAppRoute: true, isLegacy: false, view: 'analytics', toast, canonicalUrl: ROUTE_PATHS.stats }
  }
  if (cleanPath === '/leaderboard') {
    return { isAppRoute: true, isLegacy: false, view: 'leaderboard', toast, canonicalUrl: ROUTE_PATHS.leaderboard }
  }
  if (cleanPath === '/intents') {
    return { isAppRoute: true, isLegacy: false, view: 'intentions', toast, canonicalUrl: ROUTE_PATHS.intents }
  }
  if (cleanPath === '/settings') {
    const rawSection = params.get('section')
    const settingsSection = rawSection && rawSection.trim() ? rawSection.trim() : null
    return {
      isAppRoute: true,
      isLegacy: false,
      view: 'settings',
      settingsSection,
      toast,
      canonicalUrl: buildSettingsUrl({ section: settingsSection, toast }),
    }
  }

  // 2. Legacy /chats и /chats/[id]
  if (cleanPath === '/chats') {
    return {
      isAppRoute: true,
      isLegacy: true,
      view: 'messages',
      chatId: null,
      toast,
      canonicalUrl: buildChatUrl(null, { toast }),
    }
  }

  if (cleanPath.startsWith('/chats/')) {
    const rawChat = cleanPath.slice('/chats/'.length)
    const decoded = decodeURIComponent(rawChat).trim()
    const chatId = decoded === 'priday-official' ? PRIDAY_INTERNAL_CHAT_ID : decoded || null
    return {
      isAppRoute: true,
      isLegacy: true,
      view: 'messages',
      chatId,
      toast,
      canonicalUrl: buildChatUrl(chatId, { toast }),
    }
  }

  // 3. Legacy /app?view=...
  if (cleanPath === '/app') {
    const rawView = (params.get('view') || 'home') as ViewId
    const rawTab = params.get('tab')
    const feedTab: FeedTabSlug =
      rawTab === 'friends' ? 'friends' : rawTab === 'following' ? 'following' : 'mine'

    if (storyId) {
      return {
        isAppRoute: true,
        isLegacy: true,
        view: 'home',
        feedTab: 'mine',
        storyId,
        toast,
        canonicalUrl: buildFeedUrl({ storyId }),
      }
    }

    if (rawView === 'messages') {
      const chatParam = params.get('chat') || params.get('thread')
      const chatId = normalizeChatIdFromSlug(chatParam)
      return {
        isAppRoute: true,
        isLegacy: true,
        view: 'messages',
        chatId,
        toast,
        canonicalUrl: buildChatUrl(chatId, { toast }),
      }
    }

    if (rawView === 'profile') {
      const targetUserId = params.get('userId') || params.get('user') || params.get('u')
      const targetUuidOrHandle = targetUserId ? targetUserId.trim().replace(/^@+/, '') : null
      return {
        isAppRoute: true,
        isLegacy: true,
        view: 'profile',
        targetUserId: targetUuidOrHandle,
        toast,
        canonicalUrl: buildProfilePath(targetUuidOrHandle, { toast }),
      }
    }

    const validViews: ViewId[] = [
      'home',
      'explore',
      'messages',
      'profile',
      'vault',
      'analytics',
      'leaderboard',
      'settings',
      'intentions',
      'premium',
    ]
    const resolvedView: ViewId = validViews.includes(rawView) ? rawView : 'home'

    return {
      isAppRoute: true,
      isLegacy: true,
      view: resolvedView,
      feedTab,
      groupId: groupFromQuery,
      highlightDay,
      authorId,
      storyId,
      toast,
      wizard,
      tour,
      modal,
      milestone,
      canonicalUrl: buildAppPath(resolvedView, {
        feedTab,
        groupId: groupFromQuery,
        highlightDay,
        authorId,
        storyId,
        toast,
        wizard,
        tour,
      }),
    }
  }

  return {
    isAppRoute: false,
    isLegacy: false,
    view: 'home',
    canonicalUrl: cleanPath,
  }
}

export function looksLikeUuid(value?: string | null): boolean {
  return Boolean(value && UUID_REGEX.test(value.trim()))
}
