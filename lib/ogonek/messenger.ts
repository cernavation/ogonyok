/**
 * ЭТАП 13 — ВСТРОЕННЫЙ МЕССЕНДЖЕР И БЫСТРЫЕ ЧАТЫ С ДРУЗЬЯМИ.
 *
 * Чистый модуль без DOM-зависимостей: собирает демо-переписки круга друзей,
 * описывает быстрые ответы, реакции и умеет превращать живые данные Priday
 * (гордость дня, целый день, кадр сторис, верифицированную ачивку) в
 * компактную карточку-вложение для чата. Благодаря этому любую карточку
 * гордости или сторис можно переслать другу в один клик.
 *
 * Компоненты `messages-view.tsx` и `messenger/*` используют эти функции,
 * чтобы раздел «Чаты» был настоящим мессенджером, а не заглушкой.
 */

import { FRIEND_PROFILES, getFriend, type FriendProfile } from './friends.ts'
import { BUILTIN_EMOJIS } from './reactions.ts'
import { richTextToPlainText } from './rich-text.ts'
import { getStoryBackground } from './stories.ts'
import {
  getGratitudeText,
  type ChatAttachment,
  type ChatAttachmentKind,
  type ChatFolder,
  type ChatGroupMeta,
  type ChatLinkPreview,
  type ChatMessage,
  type ChatMessageType,
  type ChatPoll,
  type ChatMessageForward,
  type ChatMessageMedia,
  type ChatMessageReply,
  type ChatTag,
  type ChatThreadState,
  type ChatThreads,
  type Day,
  type StorySlide,
  type VisibilityLevel,
} from './types.ts'
import { normalizeVisibility } from './visibility.ts'
import {
  PRIDAY_CHAT_ID,
  PRIDAY_THREAD_PEER_META,
  PRIDAY_WELCOME_MSG_ID,
  PRIDAY_WELCOME_TEXT,
  isPridayChat,
  isDeletableChat,
  ensurePridayThreadInThreads,
} from './priday-system-chat.ts'

export {
  PRIDAY_CHAT_ID,
  PRIDAY_THREAD_PEER_META,
  isPridayChat,
  isDeletableChat,
  ensurePridayThreadInThreads,
}

/** Идентификатор автора-пользователя в переписке */
export const MY_CHAT_ID = 'me'

/** Сколько символов влезает в одно сообщение */
export const CHAT_MESSAGE_LIMIT = 32768

/* ────────────────────────────────────────────────────────────────────────
   Быстрые ответы и реакции
   ──────────────────────────────────────────────────────────────────────── */

/** Быстрые ответы под полем ввода — как в Telegram, но с огоньком */
export const QUICK_REPLIES: readonly string[] = [
  'Держим огонь 🔥',
  'Горжусь тобой! 💪',
  'Иду рядом 🤝',
  'Что нового на пути?',
  'Так держать! ⚡',
  'Обнимаю 🫂',
  'Увидимся на марафоне!',
]

export type ChatReactionMeta = { id: string; char: string; label: string }

/** Лёгкий набор реакций именно для чата (быстро, под рукой) */
const CHAT_REACTION_IDS = ['fire', 'heart', 'muscle', 'clap', 'rocket', 'tada', 'pray', 'sun', 'brain', 'target']

export const CHAT_REACTIONS: ChatReactionMeta[] = CHAT_REACTION_IDS.map((id) =>
  BUILTIN_EMOJIS.find((e) => e.id === id)
)
  .filter((e): e is (typeof BUILTIN_EMOJIS)[number] => Boolean(e))
  .map((e) => ({ id: e.id, char: e.char, label: e.label }))

/* ────────────────────────────────────────────────────────────────────────
   Время и форматирование
   ──────────────────────────────────────────────────────────────────────── */

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Ключ дня в локальном формате YYYY-MM-DD */
export function chatDayKey(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** Время сообщения «14:32» */
export function formatChatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/**
 * Метка последнего сообщения в списке диалогов:
 * сегодня — «14:32», вчера — «вчера», иначе — «12 окт».
 */
export function formatThreadStamp(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const todayKey = chatDayKey(now.toISOString())
  const key = chatDayKey(iso)
  if (key === todayKey) return formatChatTime(iso)

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (key === chatDayKey(yesterday.toISOString())) return 'вчера'

  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

/** Заголовок-разделитель дня в ленте сообщений */
export function formatChatDayLabel(iso: string, now: Date = new Date()): string {
  const key = chatDayKey(iso)
  if (!key) return ''
  const todayKey = chatDayKey(now.toISOString())
  if (key === todayKey) return 'Сегодня'

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (key === chatDayKey(yesterday.toISOString())) return 'Вчера'

  const d = new Date(iso)
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

/** «5 минут назад», «2 ч назад» — для статуса «печатает» и подсказок */
export function formatChatAge(iso: string, now: Date = new Date()): string {
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return 'только что'
  const diffMin = Math.max(0, Math.round((now.getTime() - t) / 60_000))
  if (diffMin < 1) return 'только что'
  if (diffMin < 60) return `${diffMin} мин назад`
  const hours = Math.round(diffMin / 60)
  if (hours < 24) return `${hours} ч назад`
  const days = Math.round(hours / 24)
  return `${days} дн назад`
}

/* ────────────────────────────────────────────────────────────────────────
   Симметричные ключи диалогов
   ──────────────────────────────────────────────────────────────────────── */

/**
 * Единая детерминированная функция получения ключа диалога между двумя пользователями.
 * Сортирует ID участников по алфавиту, гарантируя, что оба участника
 * читают и пишут в один и тот же thread_key (например, 'alexey_elon').
 */
export function getDirectThreadKey(userId1: string, userId2: string): string {
  if (!userId1 && !userId2) return ''
  if (!userId1) return userId2
  if (!userId2) return userId1
  return [userId1, userId2].sort().join('_')
}

/* ────────────────────────────────────────────────────────────────────────
   Работа с тредами
   ──────────────────────────────────────────────────────────────────────── */

export const EMPTY_THREAD: Omit<ChatThreadState, 'messages'> & { messages: ChatMessage[] } = {
  messages: [],
  readAtISO: null,
  muted: false,
  pinned: false,
  draft: '',
}

/** Пустой тред (чтобы не создавать дубликаты объекта) */
export function emptyThread(): ChatThreadState {
  return { ...EMPTY_THREAD, messages: [] }
}

export function threadOf(threads: ChatThreads | null | undefined, friendId: string | null | undefined): ChatThreadState {
  if (!threads || !friendId) return emptyThread()
  const found = threads[friendId]
  if (!found) return emptyThread()
  return {
    ...found,
    messages: Array.isArray(found.messages) ? found.messages : [],
  }
}

/** Последнее (по времени) сообщение треда */
export function lastMessage(thread: ChatThreadState | undefined | null): ChatMessage | null {
  if (!thread) return null
  const list = Array.isArray(thread.messages) ? thread.messages : []
  return list.length > 0 ? list[list.length - 1] ?? null : null
}

/** Сколько сообщений собеседника я ещё не прочитал */
export function unreadCount(thread: ChatThreadState | undefined | null): number {
  if (!thread) return 0
  const since = thread.readAtISO ? new Date(thread.readAtISO).getTime() : 0
  const list = Array.isArray(thread.messages) ? thread.messages : []
  return list.filter((m) => {
    if (!m || m.authorId === MY_CHAT_ID) return false
    if (m.read === true) return false
    const ts = m.createdAtISO ? new Date(m.createdAtISO).getTime() : 0
    return ts > since
  }).length
}

/** Суммарное число непрочитанных по всем перепискам */
export function totalUnread(threads: ChatThreads | undefined | null): number {
  if (!threads || typeof threads !== 'object') return 0
  return Object.values(threads).reduce((sum, t) => sum + unreadCount(t), 0)
}

/** Время последней активности треда (для сортировки), 0 — пусто */
export function lastActivityMs(thread: ChatThreadState | undefined | null): number {
  const last = lastMessage(thread)
  if (!last || !last.createdAtISO) return 0
  const t = new Date(last.createdAtISO).getTime()
  return Number.isFinite(t) ? t : 0
}

/**
 * Сортирует id друзей по живому диалогу: закреплённые сверху, затем по
 * времени последнего сообщения (свежие — вперёд).
 */
export function sortThreadIds(threads: ChatThreads | undefined | null, ids: string[] | undefined | null): string[] {
  if (!ids || !Array.isArray(ids)) return []
  const safeThreads = threads || {}
  return [...ids].sort((a, b) => {
    const pa = safeThreads[a]?.pinned ? 1 : 0
    const pb = safeThreads[b]?.pinned ? 1 : 0
    if (pa !== pb) return pb - pa
    const ta = lastActivityMs(safeThreads[a])
    const tb = lastActivityMs(safeThreads[b])
    if (ta !== tb) return tb - ta
    return (a || '').localeCompare(b || '')
  })
}

/** Встроенные папки по умолчанию (Telegram Web Folders) */
export const DEFAULT_CHAT_FOLDERS: ChatFolder[] = [
  { id: 'all', title: 'Все', isBuiltIn: true, type: 'all', chatIds: [] },
  { id: 'direct', title: 'Личные', icon: '👤', isBuiltIn: true, type: 'direct', chatIds: [] },
  { id: 'groups', title: 'Группы', icon: '👥', isBuiltIn: true, type: 'groups', chatIds: [] },
  { id: 'unread', title: 'Непрочитанные', icon: '💬', isBuiltIn: true, type: 'unread', chatIds: [] },
  { id: 'pinned', title: 'Закреплённые', icon: '📌', isBuiltIn: true, type: 'custom', chatIds: [] },
  { id: 'archived', title: 'Архив', icon: '📦', isBuiltIn: true, type: 'custom', chatIds: [] },
]

/** Дефолтные настройки мессенджера */
export const DEFAULT_CHAT_SETTINGS = {
  soundEnabled: true,
  notificationPreview: true,
  autoTranslate: false,
  targetLanguage: 'ru',
  autoTranscribeVoice: false,
  autoDownloadMedia: true,
  fontSize: 'base' as const,
  sendOnEnter: true,
  whoCanMessageMe: 'all' as const,
  whoCanSeeOnline: 'all' as const,
}

/** Проверка, является ли тред групповым чатом */
export function isGroupThread(thread: ChatThreadState | undefined | null, id: string | undefined | null): boolean {
  if (!id) return false
  return Boolean(thread?.groupMeta || (typeof id === 'string' && id.startsWith('group-')))
}

/** Фильтрация тредов по папке или тегу */
export function filterThreadsByFolder(
  threads: ChatThreads | undefined | null,
  ids: string[] | undefined | null,
  folderId: string = 'all',
  customFolders: ChatFolder[] = []
): string[] {
  if (!ids || !Array.isArray(ids)) return []
  const safeThreads = threads || {}
  if (folderId === 'archived') {
    return ids.filter((id) => safeThreads[id]?.archived)
  }

  // Для остальных папок архивированные чаты по умолчанию скрыты
  const baseIds = ids.filter((id) => !safeThreads[id]?.archived)

  if (folderId === 'all') return baseIds
  if (folderId === 'direct') {
    return baseIds.filter((id) => !isGroupThread(safeThreads[id], id))
  }
  if (folderId === 'groups') {
    return baseIds.filter((id) => isGroupThread(safeThreads[id], id))
  }
  if (folderId === 'unread') {
    return baseIds.filter((id) => unreadCount(safeThreads[id]) > 0)
  }
  if (folderId === 'pinned') {
    return baseIds.filter((id) => Boolean(safeThreads[id]?.pinned))
  }
  if (folderId.startsWith('tag:')) {
    const tagId = folderId.slice(4)
    return baseIds.filter((id) => (safeThreads[id]?.tagIds ?? []).includes(tagId))
  }
  // Кастомная папка
  const allFolders = [...DEFAULT_CHAT_FOLDERS, ...(customFolders || [])]
  const target = allFolders.find((f) => f.id === folderId)
  if (!target) return baseIds
  return baseIds.filter((id) => target.chatIds?.includes(id) || target.rules?.tagIds?.some((t) => (safeThreads[id]?.tagIds ?? []).includes(t)))
}

/** Подсчёт непрочитанных сообщений для папки */
export function unreadCountForFolder(
  threads: ChatThreads | undefined | null,
  ids: string[] | undefined | null,
  folderId: string,
  customFolders: ChatFolder[] = []
): number {
  const safeThreads = threads || {}
  const filtered = filterThreadsByFolder(safeThreads, ids, folderId, customFolders)
  return filtered.reduce((sum, id) => sum + unreadCount(safeThreads[id]), 0)
}

/** Заголовок треда для списка: имя друга, группы или id (БЕЗ сырых UUID в UI!) */
export function threadTitle(friendOrId: FriendProfile | string | undefined | null, thread?: ChatThreadState | null): string {
  if (typeof friendOrId === 'string' && isPridayChat(friendOrId)) return 'Winlog'
  if (thread?.groupMeta?.title) return thread.groupMeta.title
  if (thread?.peerMeta?.name && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(thread.peerMeta.name)) {
    return thread.peerMeta.name
  }
  if (thread?.peerMeta?.username && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(thread.peerMeta.username)) {
    return `@${thread.peerMeta.username}`
  }
  if (!friendOrId) return 'Чат'
  if (typeof friendOrId === 'object' && 'name' in friendOrId) return friendOrId.name
  const f = getFriend(friendOrId)
  if (f) return f.name

  const idStr = String(friendOrId).trim()
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idStr)
  if (isUuid) return 'Собеседник'
  if (idStr.includes('_') && idStr.length > 25) return 'Диалог'
  return thread?.groupMeta?.title || idStr
}

/* ────────────────────────────────────────────────────────────────────────
   Карточки-вложения: гордость, день, сторис, ачивка
   ──────────────────────────────────────────────────────────────────────── */

const PRIDE_THEMES: Array<{ from: string; to: string; accent: string; emoji: string }> = [
  { from: '#1a0f0a', to: '#5a2410', accent: '#ff8a3d', emoji: '💪' },
  { from: '#0a1420', to: '#123a5a', accent: '#66ffd9', emoji: '🔥' },
  { from: '#1a1405', to: '#6b5210', accent: '#ffd76a', emoji: '🏆' },
  { from: '#120a24', to: '#3d1a6b', accent: '#c4a6ff', emoji: '🎯' },
  { from: '#0a1a10', to: '#14532d', accent: '#4ade80', emoji: '🌱' },
  { from: '#240a17', to: '#6b1846', accent: '#f91880', emoji: '❤️' },
]

function themeFor(index: number) {
  return PRIDE_THEMES[((index % PRIDE_THEMES.length) + PRIDE_THEMES.length) % PRIDE_THEMES.length]
}

function dayLabelOf(day: Day): string {
  if (!day.dateISO) return `День #${day.id}`
  const d = new Date(day.dateISO)
  if (Number.isNaN(d.getTime())) return `День #${day.id}`
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

export type AttachmentAuthorMeta = {
  name?: string | null
  username?: string | null
  avatarUrl?: string | null
  avatarColor?: string | null
  verified?: boolean
}

/** Карточка конкретной гордости дня — её и пересылают другу (сохраняет ПОЛНЫЙ текст без обрезания) */
export function buildPrideAttachment(
  day: Day,
  index: number,
  authorMeta?: AttachmentAuthorMeta | null
): ChatAttachment {
  const pride = day.prides[index]
  const theme = themeFor(index)
  const text = (richTextToPlainText(pride?.text) || richTextToPlainText(day.title) || 'Гордость дня').trim()
  const scale = pride?.scale && pride.scale > 0 ? pride.scale : null

  return {
    kind: 'pride',
    title: text || 'Гордость дня',
    subtitle: `Гордость №${index + 1}${scale ? ` · ${scale}/10` : ''} · ${dayLabelOf(day)}`,
    emoji: theme.emoji,
    from: theme.from,
    to: theme.to,
    accent: theme.accent,
    dayId: day.id,
    prideIndex: index,
    author: authorMeta?.name ?? null,
    authorUsername: authorMeta?.username ?? null,
    authorAvatar: authorMeta?.avatarUrl ?? null,
    authorAvatarColor: authorMeta?.avatarColor ?? null,
    authorVerified: Boolean(authorMeta?.verified),
    rating: scale,
    dayDateISO: day.dateISO ?? null,
    photo: day.photos?.[0] ?? null,
    visibility: normalizeVisibility(pride?.visibility ?? day.visibility),
  }
}

/** Карточка конкретной благодарности дня — её и пересылают в чат */
export function buildGratitudeAttachment(
  day: Day,
  index: number,
  authorMeta?: AttachmentAuthorMeta | null
): ChatAttachment {
  const g = day.gratitudes[index]
  const text = (richTextToPlainText(getGratitudeText(g)) || 'Благодарность дня').trim()
  const theme = {
    from: '#1a1006',
    to: '#4a2608',
    accent: '#ffa654',
    emoji: '🙏',
  }

  return {
    kind: 'gratitude',
    title: text || 'Благодарность дня',
    subtitle: `Благодарность №${index + 1} · ${dayLabelOf(day)}`,
    emoji: theme.emoji,
    from: theme.from,
    to: theme.to,
    accent: theme.accent,
    dayId: day.id,
    prideIndex: null,
    author: authorMeta?.name ?? null,
    authorUsername: authorMeta?.username ?? null,
    authorAvatar: authorMeta?.avatarUrl ?? null,
    authorAvatarColor: authorMeta?.avatarColor ?? null,
    authorVerified: Boolean(authorMeta?.verified),
    dayDateISO: day.dateISO ?? null,
    photo: day.photos?.[0] ?? null,
    visibility: normalizeVisibility(day.visibility),
  }
}

/** Карточка всего дня летописи */
export function buildDayAttachment(
  day: Day,
  authorMeta?: AttachmentAuthorMeta | null
): ChatAttachment {
  const theme = themeFor(day.id)
  const gratitudes = (day.gratitudes || []).map(getGratitudeText).filter(Boolean)
  const prides = day.prides || []
  const fullPrides = prides
    .map((p, idx) => `${idx + 1}. ${(richTextToPlainText(p.text) || '').trim()}${p.scale ? ` (${p.scale}/10)` : ''}`)
    .filter(Boolean)
    .join('\n')

  return {
    kind: 'day',
    title: fullPrides || richTextToPlainText(day.title) || 'Запись дня',
    subtitle: `День #${day.id} · ${prides.length} гордостей${
      gratitudes.length ? ` · ${gratitudes.length} благодарностей` : ''
    }`,
    emoji: '🔥',
    from: theme.from,
    to: theme.to,
    accent: theme.accent,
    dayId: day.id,
    prideIndex: null,
    author: authorMeta?.name ?? null,
    authorUsername: authorMeta?.username ?? null,
    authorAvatar: authorMeta?.avatarUrl ?? null,
    authorAvatarColor: authorMeta?.avatarColor ?? null,
    authorVerified: Boolean(authorMeta?.verified),
    dayDateISO: day.dateISO ?? null,
    photo: day.photos?.[0] ?? null,
    visibility: normalizeVisibility(day.visibility),
    authorId: day.user_id || day.userId || null,
    groupId: day.groupId ?? null,
    groupName: day.groupName ?? null,
    targetTab: day.groupId || day.visibility === 'friends' || day.visibility === 'group' ? 'friends' : undefined,
    actionLabel: 'Перейти к дню →',
  }
}

/** Карточка кадра сторис (своей или друга) */
export function buildStoryAttachment(input: {
  storyId: string
  authorName: string
  username: string
  slide: StorySlide
  slideIndex?: number
  totalSlides?: number
  photo?: string | null
  visibility?: VisibilityLevel
}): ChatAttachment {
  const { slide } = input
  const index = input.slideIndex ?? 0
  const total = input.totalSlides ?? 1
  return {
    kind: 'story',
    title: slide.headline || slide.kicker || 'Сторис',
    subtitle: `Сторис ${index + 1}/${total} · @${input.username}`,
    emoji: slide.emoji || '✨',
    from: slide.from,
    to: slide.to,
    accent: slide.accent,
    dayId: null,
    prideIndex: null,
    storyId: input.storyId,
    author: input.authorName,
    photo: input.photo ?? slide.photo ?? null,
    visibility: normalizeVisibility(input.visibility),
  }
}

/** Карточка верифицированной ачивки профиля */
export function buildAchievementAttachment(input: {
  id: string
  title: string
  topic: string
  emoji: string
  from: string
  to: string
  accent: string
  visibility?: VisibilityLevel
}): ChatAttachment {
  return {
    kind: 'achievement',
    title: input.title,
    subtitle: input.topic,
    emoji: input.emoji,
    from: input.from,
    to: input.to,
    accent: input.accent,
    dayId: null,
    prideIndex: null,
    storyId: input.id,
    author: null,
    photo: null,
    visibility: normalizeVisibility(input.visibility),
  }
}

/** Короткая подпись типа вложения для превью в списке диалогов */
export function attachmentKindLabel(kind: ChatAttachment['kind']): string {
  switch (kind) {
    case 'pride':
      return 'Карточка гордости'
    case 'gratitude':
      return 'Карточка благодарности'
    case 'day':
      return 'Карточка дня'
    case 'story':
      return 'Сторис'
    case 'achievement':
      return 'Ачивка'
    default:
      return 'Вложение'
  }
}

/** Текстовая выжимка сообщения — для списка диалогов */
export function summarizeMessage(message: ChatMessage | null): string {
  if (!message) return 'Начни переписку — скажи, что ты рядом 🤝'
  const text = (message.text ?? '').trim()
  if (message.media) {
    if (message.media.type === 'image') return text ? `📷 ${text}` : '📷 Фотография'
    if (message.media.type === 'audio') return '🎤 Голосовое сообщение'
    if (message.media.type === 'file') return `📎 ${message.media.name || 'Файл'}`
    if (message.media.type === 'sticker') return '✨ Стикер'
  }
  if (message.attachment) {
    const label = attachmentKindLabel(message.attachment.kind)
    return text ? `${text} · ${label}` : `${label}: ${message.attachment.title}`
  }
  return text || '…'
}

/** Уникальное действие вложения: сравнивать карточки в подборках */
export function attachmentKey(attachment: ChatAttachment): string {
  return [attachment.kind, attachment.storyId ?? '', attachment.dayId ?? '', attachment.prideIndex ?? '', attachment.title].join('::')
}

/* ────────────────────────────────────────────────────────────────────────
   Живой собеседник: автоответ друга
   ──────────────────────────────────────────────────────────────────────── */

const AUTO_REPLIES: string[] = [
  'Вот это огонь! Уважаю 🔥',
  'Прочитал — мурашки. Так держать!',
  'Сильно. Я тоже держу серию, идём рядом 🤝',
  'Спасибо, что делишься! Это заряжает.',
  'Красиво! Сохранил себе на память ✨',
  'Горжусь тобой. Правда.',
  'Договорились — держим огонь вместе!',
  'Обнял. До завтра на пути 💪',
]

const ATTACHMENT_REPLIES: string[] = [
  'Ого, какая карточка! Перечитаю на утреннем кофе ☕',
  'Сохранил — буду вспоминать, когда будет тяжело 🔥',
  'Это вдохновляет. Отвечу тем же сегодня 💪',
  'Красота! Отправил себе в заметки ✨',
]

function hashCode(input: string): number {
  let h = 0
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

export type AutoReply = {
  text: string
  /** Эмодзи-реакция друга на последнее сообщение (id встроенного смайлика) */
  reactionId?: string
}

/**
 * Подбирает живую реплику друга на отправленное сообщение.
 * Детерминированно зависит от текста и друга — без «магии» и одинаковых фраз.
 */
export function pickAutoReply(
  friend: FriendProfile,
  userText: string,
  hasAttachment: boolean
): AutoReply {
  if (!hasAttachment && userText) {
    const low = userText.toLowerCase()
    if (/(привет|здорово|хай)/.test(low)) {
      return { text: `Привет! Рад тебя слышать, @${friend.username} на связи 😄` }
    }
    if (/(спасибо|благодар)/.test(low)) {
      return { text: 'Тебе спасибо — ты тоже часть моего пути 🙏', reactionId: 'pray' }
    }
    if (/\?/.test(userText)) {
      return { text: 'Хороший вопрос. Давай держаться вместе и разберёмся 🤝' }
    }
  }

  const pool = hasAttachment ? ATTACHMENT_REPLIES : AUTO_REPLIES
  const seed = hashCode(`${friend.id}:${userText}:${hasAttachment ? 'a' : 't'}`)
  const text = pool[seed % pool.length]
  const reactionId = hasAttachment ? 'fire' : CHAT_REACTION_IDS[seed % CHAT_REACTION_IDS.length]
  return { text, reactionId }
}

/* ────────────────────────────────────────────────────────────────────────
   Создание сообщений и демо-переписки
   ──────────────────────────────────────────────────────────────────────── */

let chatSeq = 0

/** Уникальный id сообщения чата */
export function makeChatMessageId(): string {
  chatSeq += 1
  return `msg-${Date.now().toString(36)}-${chatSeq.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** Ссылка из текста сообщения */
export function extractUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i)
  return match ? match[0] : null
}

/** Создание превью ссылки в стиле Telegram */
export function buildLinkPreview(url: string): ChatLinkPreview {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\./, '')
    if (/^\/invite\/g\/[a-z0-9]{8,32}\/?$/i.test(u.pathname)) {
      return {
        url,
        title: 'Приглашение в группу · Winlog',
        description: 'Нажми, чтобы открыть приглашение и вступить в групповой чат.',
        siteName: 'Winlog',
        domain: host,
      }
    }
    if (/^\/invite\/[a-z0-9]{8,32}\/?$/i.test(u.pathname)) {
      return {
        url,
        title: 'Приглашение в друзья · Winlog',
        description: 'Нажми, чтобы открыть приглашение и добавиться в друзья.',
        siteName: 'Winlog',
        domain: host,
      }
    }
    let title = host
    let desc = `Перейти на ${host}`
    if (host.includes('github.com')) {
      title = 'GitHub · Где создаётся лучший софт'
      desc = 'Хостинг репозиториев, открытый код и совместная разработка.'
    } else if (host.includes('t.me') || host.includes('telegram.org')) {
      title = 'Telegram Messenger'
      desc = 'Быстрый, приватный и защищённый мессенджер.'
    } else if (host.includes('youtube.com') || host.includes('youtu.be')) {
      title = 'YouTube Видео'
      desc = 'Смотрите видео, делитесь с друзьями и вдохновляйтесь.'
    } else if (host.includes('winlog.life') || host.includes('ogonek.app') || host.includes('priday.life') || host.includes('localhost')) {
      title = 'Winlog — CRM твоей жизни'
      desc = 'Дневник 5 гордостей и благодарностей каждый день. Стрик не сгорает!'
    } else if (host.includes('supabase.com')) {
      title = 'Supabase | Open Source Firebase Alternative'
      desc = 'Postgres база данных, Auth, Realtime и Storage.'
    }
    return { url, title, description: desc, siteName: host }
  } catch {
    return { url, title: url, siteName: 'Ссылка' }
  }
}

export type ChatSticker = {
  id: string
  emoji: string
  title: string
  color: string
}

/** Набор стикеров Priday (крупные анимированные/выразительные эмодзи) */
export const STICKER_PACK: ChatSticker[] = [
  { id: 'st-fire', emoji: '🔥', title: 'Огонь!', color: '#ff7a18' },
  { id: 'st-muscle', emoji: '💪', title: 'Сила и мощь', color: '#ffad5a' },
  { id: 'st-rocket', emoji: '🚀', title: 'На взлёт', color: '#1d9bf0' },
  { id: 'st-crown', emoji: '👑', title: 'Победитель', color: '#ffd700' },
  { id: 'st-heart', emoji: '❤️', title: 'С любовью', color: '#f4212e' },
  { id: 'st-clap', emoji: '👏', title: 'Браво!', color: '#00ba7c' },
  { id: 'st-target', emoji: '🎯', title: 'В яблочко', color: '#7856ff' },
  { id: 'st-tada', emoji: '🎉', title: 'Празднуем', color: '#ff8a3d' },
  { id: 'st-pray', emoji: '🙏', title: 'Благодарю', color: '#ffa654' },
  { id: 'st-sparkles', emoji: '✨', title: 'Магия дня', color: '#f59e0b' },
  { id: 'st-lightning', emoji: '⚡', title: 'Энергия 100%', color: '#eab308' },
  { id: 'st-cool', emoji: '😎', title: 'На стиле', color: '#06b6d4' },
]

/** Категории эмодзи панели Telegram */
export const EMOJI_CATEGORIES = [
  { id: 'recent', label: 'Недавние', icon: '🕒' },
  { id: 'smileys', label: 'Смайлики', icon: '😀' },
  { id: 'gestures', label: 'Люди и жесты', icon: '👋' },
  { id: 'animals', label: 'Природа и животные', icon: '🐻' },
  { id: 'food', label: 'Еда и напитки', icon: '🍔' },
  { id: 'activity', label: 'Спорт и активности', icon: '⚽' },
  { id: 'travel', label: 'Места и транспорт', icon: '🚗' },
  { id: 'objects', label: 'Символы и объекты', icon: '💡' },
]

export const POPULAR_EMOJIS: string[] = ['🔥', '❤️', '😂', '👏', '💯', '🙌', '💪', '✨', '🚀']

export const EMOJI_SETS: Record<string, string[]> = {
  smileys: [
    '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '🥹', '😊',
    '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙',
    '😚', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎',
    '🥸', '🤩', '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁',
    '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡',
    '🤬', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓',
    '🤗', '🤔', '🫣', '🤭', '🫢', '🫡', '🤫', '🫠', '🤐',
  ],
  gestures: [
    '👋', '🤚', '🖐', '✋', '🖖', '🫱', '🫲', '🫳', '🫴', '👌',
    '🤌', '🤏', '✌️', '🤞', '🫰', '🤟', '🤘', '🤙', '👈', '👉',
    '👆', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜',
    '👏', '🙌', '🫶', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳',
    '💪', '🦾', '🦿', '🦵', '🦶', '👂', '🦻', '👃', '🧠', '🫀',
  ],
  animals: [
    '🔥', '✨', '⚡️', '🌟', '⭐️', '☀️', '🌱', '🌿', '🍀', '🌲',
    '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯',
    '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🦅', '🦉',
    '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪱', '🐛', '🦋', '🐌',
  ],
  food: [
    '☕️', '🍵', '🧃', '🥤', '🧋', '🍺', '🍻', '🍷', '🥂', '🥃',
    '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍒',
    '🥑', '🥦', '🥕', '🌽', '🌶', '🥐', '🥯', '🍞', '🥖', '🥨',
    '🧀', '🥚', '🍳', '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🌭',
    '🍔', '🍟', '🍕', '🥪', '🥙', '🧆', '🌮', '🌯', '🥗', '🥘',
  ],
  activity: [
    '⚽️', '🏀', '🏈', '⚾️', '🥎', '🎾', '🏐', '🏉', '🥏', '🎱',
    '🪀', '🏓', '🏸', '🏒', '🏑', '🥍', '🏏', '🪃', '🥅', '⛳️',
    '🪁', '🏹', '🎣', '🤿', '🥊', '🥋', '🎽', '🛹', '🛼', '🛷',
    '⛸', '🥌', '🎿', '⛷', '🏂', '🪂', '🏋️', '🤼', '🤸', '🤺',
    '⛹️', '🏊', '🚴', '🚵', '🏃', '🧗', '🏆', '🥇', '🥈', '🥉', '🎯',
  ],
  travel: [
    '🚗', '🚕', '🚙', '🚌', '🚎', '🏎', '🚓', '🚑', '🚒', '🚐',
    '🛻', '🚚', '🚛', '🚜', '🛵', '🏍', '🛺', '🚲', '🛴', '🚀',
    '🛸', '🚁', '🛶', '⛵️', '🚤', '🛳', '⛴', '🚢', '✈️', '🛫',
    '🌍', '🌎', '🌏', '🗺', '🏔', '⛰', '🌋', '🗻', '🏕', '🏖',
  ],
  objects: [
    '💯', '💡', '🕯', '🔦', '⏰', '⏱', '🧭', '📱', '💻', '⌨️', '🖥',
    '🔋', '🔌', '💎', '🔑', '🔒', '❤️', '🧡', '💛', '💚', '💙',
    '💜', '🖤', '🤍', '🤎', '💔', '❤️‍🔥', '❤️‍🩹', '❣️', '💕', '💞',
    '💓', '💗', '💖', '💘', '💝', '🎁', '🎉', '🎊', '🎈', '🪄',
  ],
}

export const EMOJI_KEYWORDS: Record<string, string> = {
  '🔥': 'огонь огонек пламя жара топ круто мощь fire flame hot lit priday',
  '❤️': 'сердце сердечко любовь люблю лайк нравится красное heart love like red',
  '🤍': 'белое сердце любовь чистота лайк white heart love pure',
  '🖤': 'черное сердце стиль рок black heart',
  '🧡': 'оранжевое сердце priday тепло orange heart',
  '💛': 'желтое сердце дружба золото yellow heart',
  '💚': 'зеленое сердце природа green heart',
  '💙': 'синее сердце доверие blue heart',
  '💜': 'фиолетовое сердце магия purple heart',
  '🤎': 'коричневое сердце brown heart',
  '💔': 'разбитое сердце боль грусть broken heart sad',
  '❤️‍🔥': 'пылающее сердце огонь любовь страсть heart on fire passion',
  '❤️‍🩹': 'исцеление забота поддержка сердце mending heart care',
  '❣️': 'сердце восклицание любовь heart exclamation',
  '💕': 'два сердца любовь романтика two hearts',
  '💞': 'сердца кружатся любовь revolving hearts',
  '💓': 'биение сердца волнение beating heart',
  '💗': 'растущее сердце любовь growing heart',
  '💖': 'искрящееся сердце блеск sparkling heart',
  '💘': 'стрела любви купидон сердце heart arrow',
  '💝': 'сердце подарок лента heart ribbon gift',
  '😀': 'улыбка радость смех весело happy smile grin joy',
  '😃': 'улыбка радость счастлив smile happy cheerful',
  '😄': 'смех улыбка радость счастливый laugh happy grin',
  '😁': 'ухмылка улыбка зубы радость grin happy',
  '😆': 'смех хохот хаха хихи lol haha laugh xd',
  '😅': 'неловкий смех фух пронесло улыбка sweat smile phew haha',
  '😂': 'смех смешно слезы радости хаха ржач lol lmao haha funny tears joy',
  '🤣': 'ржач смех катаюсь по полу хаха смешно rofl lmao lol haha funny',
  '🥹': 'слезы умиления трогательно мило благодарность holding back tears touched cute',
  '😊': 'улыбка румянец мило тепло хорошо smile blush warm sweet',
  '😇': 'ангел нимб добро святой angel halo innocent good',
  '🙂': 'легкая улыбка ок норм slight smile ok',
  '🙃': 'перевернутый смайл сарказм ирония upside down sarcasm',
  '😉': 'подмигивание намек шутка wink flirt joke',
  '😌': 'спокойствие облегчение дзен умиротворение relieved calm peace',
  '😍': 'влюблен восторг сердечки обожаю класс love heart eyes adore wow',
  '🥰': 'любовь тепло сердечки мило люблю in love hearts cute warm',
  '😘': 'поцелуй чмок воздушный люблю kiss blow love',
  '😗': 'поцелуй чмок kiss',
  '😙': 'поцелуй улыбка kiss smile',
  '😚': 'поцелуй стеснение kiss blush',
  '😋': 'вкусно ням вкуснятина язык yum delicious tasty',
  '😛': 'язык шутка прикол tongue playful',
  '😝': 'язык весело прикол жмурится tongue wink playful',
  '😜': 'подмигнул язык безумие шутка crazy wink tongue',
  '🤪': 'безумие сумасшедший фан прикол zany crazy silly fun',
  '🤨': 'подозрение сомнение бровь эээ raised eyebrow hmm suspect',
  '🧐': 'монокль анализ раздумья детектив monocle inspect think',
  '🤓': 'ботан очки умный учеба гик nerd glasses smart geek',
  '😎': 'круто очки стиль босс топ супер класс cool sunglasses swag boss',
  '🥸': 'маскировка очки усы шпион disguise glasses mustache',
  '🤩': 'восторг звезды вау супер восхищение star struck wow amazed',
  '🥳': 'праздник день рождения ура вечеринка поздравляю party birthday celebrate',
  '😏': 'ухмылка хитрый намек уверен smirk sly',
  '😒': 'недоволен скука косой взгляд unamused meh',
  '😞': 'грусть разочарование печаль disappointed sad',
  '😔': 'печаль задумчивый грустно pensive sad',
  '😟': 'беспокойство тревога волнуюсь worried anxious',
  '😕': 'растерянность непонимание confused',
  '🙁': 'грусть недоволен frown sad',
  '😣': 'терплю напряжение трудно persevere struggle',
  '😖': 'растерян смущен досада confounded',
  '😫': 'устал измотан ой tired exhausted',
  '😩': 'усталость о нет тяжело weary exhausted',
  '🥺': 'щенячьи глаза пожалуйста мило прошу pleading puppy eyes please',
  '😢': 'слеза грусть плачу печаль cry tear sad',
  '😭': 'рыдаю слезы плачу горе о боже sob cry tears loud',
  '😤': 'фыркает пар победа решимость злюсь triumph huff angry',
  '😠': 'злость сердит гнев angry mad',
  '😡': 'ярость бесит злой красный rage furious angry',
  '🤬': 'мат ругань цензура ярость swearing angry curse',
  '🤯': 'взрыв мозга шок вау офигеть mind blown shocked wow',
  '😳': 'смущение шок краснею ого flushed embarrassed shocked',
  '🥵': 'жарко жара пот горячо hot heat sweat',
  '🥶': 'холодно замерз мороз лед cold freezing ice',
  '😱': 'крик ужас шок страх о нет scream shock fear omg',
  '😨': 'страх испуг боюсь fearful scared',
  '😰': 'тревога пот волнение anxious sweat',
  '😥': 'грусть облегчение фух sad relieved',
  '😓': 'устал пот тяжело downcast sweat',
  '🤗': 'обнимашки объятия тепло спасибо hug hugs warm',
  '🤔': 'думаю размышляю вопрос хм идея think thinking hmm ponder',
  '🫣': 'подглядываю страшно любопытно peeking shy scared',
  '🤭': 'хихи прикрыл рот ой секрет giggling oops secret',
  '🫢': 'ой удивление прикрыл рот gasp surprised',
  '🫡': 'честь отдаю салют понял уважение salute respect yes sir',
  '🤫': 'тише тсс секрет молчание shh quiet secret',
  '🫠': 'таю жара неловко плыву melting awkward',
  '🤐': 'молчу рот на замке секрет zipper mouth quiet secret',
  '👋': 'привет пока рука машу hello hi bye wave',
  '🤚': 'стоп рука ладонь raised hand stop',
  '🖐': 'ладонь пять рука hand five',
  '✋': 'стоп дай пять рука hand stop high five',
  '🖖': 'привет спок вулкан салют vulcan spock',
  '🫱': 'рука вправо hand right',
  '🫲': 'рука влево hand left',
  '🫳': 'рука вниз бросить palm down',
  '🫴': 'рука вверх дай держи palm up offer',
  '👌': 'ок отлично супер идеально окей ok okay perfect good',
  '🤌': 'шедевр италия вопрос что pinched fingers',
  '🤏': 'чуть чуть немного мало pinch small little',
  '✌️': 'мир победа виктория привет класс peace victory two',
  '🤞': 'удача надеюсь скрестил пальцы luck crossed fingers hope',
  '🫰': 'сердечко пальцами деньги любовь finger heart snap',
  '🤟': 'люблю рок жест love you rock',
  '🤘': 'рок метал круто коза rock on metal',
  '🤙': 'позвони салют шака чилл круто call me shaka chill cool',
  '👈': 'влево туда указатель left point',
  '👉': 'вправо сюда смотри указатель right point look',
  '👆': 'вверх выше смотри up above point',
  '👇': 'вниз ниже смотри ссылка down below point',
  '☝️': 'внимание один факт вверх index point one',
  '👍': 'класс лайк ок хорошо да супер круто молодец thumbs up like good ok top yes cool',
  '👎': 'дизлайк плохо нет минус отстой thumbs down bad no dislike',
  '✊': 'кулак сила борьба солидарность fist power',
  '👊': 'кулак привет бро удар бамп fist bump bro',
  '🤛': 'кулак влево бро fist left',
  '🤜': 'кулак вправо бро fist right',
  '👏': 'аплодисменты хлопаю браво молодцы круто овации clap applause bravo',
  '🙌': 'ура руки вверх праздник успех поддержка топ praise celebrate hands hooray',
  '🫶': 'сердце руками любовь спасибо поддержка heart hands love thanks',
  '👐': 'объятия открытые руки open hands hug',
  '🤲': 'ладони просьба бережно palms together',
  '🤝': 'рукопожатие договор сделка друг согласие спасибо handshake deal agree friend',
  '🙏': 'спасибо пожалуйста молитва благодарю благодарность прошу please thanks thank you pray namaste',
  '✍️': 'пишу заметка дневник подпись автограф write writing journal note',
  '💅': 'ногти маникюр стиль чилл настроение nails slay mood',
  '🤳': 'селфи фото телефон камера selfie photo',
  '💪': 'сила мышцы бицепс мощь спорт тренировка зал кач сильный strong muscle power gym workout flex',
  '🦾': 'протез киборг сила робот технология mechanical arm cyber power',
  '🦿': 'протез нога киборг mechanical leg',
  '🦵': 'нога спорт leg',
  '🦶': 'стопа шаг foot',
  '👂': 'ухо слух слышу ear listen',
  '🦻': 'слух ухо ear',
  '👃': 'нос запах нюх nose smell',
  '🧠': 'мозг ум интеллект идея думать осознанность brain mind smart think',
  '🫀': 'сердце орган пульс жизнь анатомия heart beat life',
  '✨': 'блеск искра сияние магия круто супер звезды чисто sparkles magic shine stars',
  '⚡️': 'молния энергия быстро ток заряд вспышка буст lightning bolt energy fast power flash',
  '🌟': 'звезда сияние успех топ glowing star shine success',
  '⭐️': 'звезда рейтинг отлично фаворит star favorite top',
  '☀️': 'солнце тепло утро день свет лето ясно sun morning bright warm',
  '🌱': 'росток рост начало природа жизнь весна seedling grow plant sprout',
  '🌿': 'трава листья природа эколог herb leaf nature',
  '🍀': 'клевер удача везение фортуна четыре листа clover lucky fortune',
  '🌲': 'елка лес дерево природа зима pine tree forest nature',
  '🐶': 'собака пес щенок друг друг человека dog puppy pet',
  '🐱': 'кот кошка котик мяу cat kitty pet',
  '🐭': 'мышь мышка пи пи mouse',
  '🐹': 'хомяк щеки мило hamster cute',
  '🐰': 'кролик заяц милый уши rabbit bunny',
  '🦊': 'лиса лисичка хитрый оранжевый fox orange',
  '🐻': 'медведь мишка бурый сила bear',
  '🐼': 'панда мишка китай мило бамбук panda cute',
  '🐨': 'коала австралия сон мило koala',
  '🐯': 'тигр полоски дикий хищник tiger wild',
  '🦁': 'лев царь смелость сила грива lion king brave',
  '🐮': 'корова муу молоко cow moo',
  '🐷': 'свинья хрюшка поросенок pig oink',
  '🐸': 'лягушка жаба ква мем frog toad meme',
  '🐵': 'обезьяна мартышка прикол monkey ape',
  '🐔': 'курица петух птица chicken',
  '🐧': 'пингвин холод зима мило penguin',
  '🐦': 'птица птичка щебет bird tweet',
  '🦅': 'орел свобода полет eagle freedom',
  '🦉': 'сова мудрость ночь учеба owl wise night',
  '🦇': 'летучая мышь ночь бэтмен хэллоуин bat night',
  '🐺': 'волк стая одиночка ауф лес wolf pack forest',
  '🐗': 'кабан вепрь лес boar',
  '🐴': 'лошадь конь скачка horse',
  '🦄': 'единорог магия мечта стартап чудо unicorn magic startup dream',
  '🐝': 'пчела мед труд жужжит bee honey work',
  '🪱': 'червяк земля worm',
  '🐛': 'гусеница жук баг ошибка bug caterpillar',
  '🦋': 'бабочка легкость трансформация красота butterfly',
  '🐌': 'улитка медленно ползет шаг за шагом snail slow',
  '☕️': 'кофе кофейня утро бодрость эспрессо капучино латте кружка coffee morning cafe espresso',
  '🍵': 'чай зеленый матча тепло покой tea matcha green warm',
  '🧃': 'сок коробка напиток juice drink',
  '🥤': 'стакан напиток кола сода drink soda',
  '🧋': 'бабл ти боба коктейль boba bubble tea',
  '🍺': 'пиво кружка бар пятница beer pub cheers',
  '🍻': 'пиво чокаемся тост друзья cheers beers party',
  '🍷': 'вино бокал вечер романтика wine red glass',
  '🥂': 'шампанское тост праздник ура чокаемся champagne cheers toast celebrate',
  '🥃': 'виски ром стакан лед whiskey drink',
  '🍎': 'яблоко красное фрукт здоровье apple fruit red',
  '🍐': 'груша фрукт pear fruit',
  '🍊': 'апельсин мандарин оранжевый цитрус новый год orange tangerine citrus',
  '🍋': 'лимон кислый желтый чай lemon sour yellow',
  '🍌': 'банан фрукт желтый калий banana fruit',
  '🍉': 'арбуз лето сочный ягода watermelon summer',
  '🍇': 'виноград фрукт фиолетовый grapes',
  '🍓': 'клубника ягода лето вкусно strawberry berry',
  '🫐': 'черника голубика ягода blueberry berry',
  '🍒': 'вишня черешня ягода пара cherry berry',
  '🥑': 'авокадо пп завтрак зож зеленый avocado healthy breakfast',
  '🥦': 'брокколи овощи зож спорт broccoli green healthy',
  '🥕': 'морковь овощ оранжевый зрение carrot vegetable',
  '🌽': 'кукуруза попкорн овощ corn',
  '🌶': 'перец острый чили огонь жжет chili pepper spicy hot',
  '🥐': 'круассан завтрак париж выпечка кофе croissant breakfast',
  '🥯': 'бейгл бублик завтрак bagel',
  '🍞': 'хлеб тост пекарня bread toast',
  '🥖': 'багет хлеб франция baguette bread',
  '🥨': 'брецель крендель соль соленый pretzel',
  '🧀': 'сыр вкуснятина желтый мышь cheese',
  '🥚': 'яйцо завтрак белок egg breakfast',
  '🍳': 'яичница глазунья завтрак сковорода готовка fried egg breakfast',
  '🥞': 'блины оладьи завтрак панкейки мед pancakes breakfast',
  '🧇': 'вафли завтрак десерт бельгия waffles breakfast',
  '🥓': 'бекон мясо завтрак bacon',
  '🥩': 'стейк мясо ужин белок говядина steak meat protein',
  '🍗': 'курица ножка ужин еда chicken leg',
  '🍖': 'мясо кость ужин еда meat',
  '🌭': 'хот дог сосиска булка фастфуд hot dog food',
  '🍔': 'бургер гамбургер фастфуд обед еда burger food lunch',
  '🍟': 'картошка фри фастфуд еда fries fast food',
  '🍕': 'пицца сыр италия ужин вечеринка еда pizza food party',
  '🥪': 'сэндвич бутерброд перекус обед sandwich lunch',
  '🥙': 'шаурма пита кебаб лаваш pita kebab wrap',
  '🧆': 'фалафель еда falafel',
  '🌮': 'тако мексика еда острое taco mexican food',
  '🌯': 'буррито шаурма ролл еда burrito wrap',
  '🥗': 'салат овощи зож зелень пп обед salad healthy green',
  '🥘': 'паэлья рагу сковорода еда ужин pan dinner food',
  '⚽️': 'футбол мяч спорт игра гол soccer football ball sport',
  '🏀': 'баскетбол мяч бросок нба спорт basketball nba sport',
  '🏈': 'американский футбол мяч спорт football nfl',
  '⚾️': 'бейсбол мяч спорт baseball',
  '🥎': 'софтбол мяч спорт softball',
  '🎾': 'теннис ракетка мяч корт спорт tennis sport',
  '🏐': 'волейбол мяч пляж спорт volleyball',
  '🏉': 'регби мяч спорт rugby',
  '🥏': 'фрисби тарелка парк игра frisbee',
  '🎱': 'бильярд шар восьмерка игра pool billiards 8ball',
  '🪀': 'йо йо игрушка yoyo',
  '🏓': 'пинг понг настольный теннис ракетка ping pong table tennis',
  '🏸': 'бадминтон волан ракетка badminton',
  '🏒': 'хоккей шайба клюшка лед hockey ice',
  '🏑': 'хоккей на траве клюшка field hockey',
  '🥍': 'лакросс спорт lacrosse',
  '🏏': 'крикет бита спорт cricket',
  '🪃': 'бумеранг возврат австралия boomerang',
  '🥅': 'ворота гол футбол хоккей goal net',
  '⛳️': 'гольф лунка флаг спорт golf flag',
  '🪁': 'воздушный змей ветер небо лето kite wind',
  '🏹': 'лук стрела цель стрельба archery bow arrow',
  '🎣': 'рыбалка удочка рыба отдых fishing',
  '🤿': 'дайвинг маска море океан под водой diving snorkel',
  '🥊': 'бокс перчатка бой тренировка удар сила boxing glove fight workout',
  '🥋': 'каратэ дзюдо кимоно боевые искусства спорт martial arts karate judo',
  '🎽': 'майка бег марафон спорт running shirt marathon',
  '🛹': 'скейт скейтборд катание улица трюки skateboard skate',
  '🛼': 'ролики катание спорт roller skate',
  '🛷': 'санки зима снег горка sled snow',
  '⛸': 'коньки лед каток зима ice skate',
  '🥌': 'керлинг лед спорт curling',
  '🎿': 'лыжи зима горы снег спорт ski winter mountains',
  '⛷': 'лыжник горы зима снег skier snow',
  '🏂': 'сноуборд зима горы снег спорт snowboard',
  '🪂': 'парашют прыжок небо экстрим полет parachute skydiving',
  '🏋️': 'штанга зал тренировка качалка фитнес спорт вес weightlifter gym workout fitness',
  '🤼': 'борьба спорт рестлинг wrestling',
  '🤸': 'гимнастика акробатика колесо спорт gymnastics cartwheel',
  '🤺': 'фехтование шпага спорт fencing',
  '⛹️': 'баскетболист дриблинг мяч basketball player',
  '🏊': 'плавание бассейн море вода кроль спорт swim pool water',
  '🚴': 'велосипед велик поездка кардио спорт bike cycling ride',
  '🚵': 'горный велосипед маунтинбайк горы вело mountain bike',
  '🏃': 'бег пробежка марафон кардио быстро спорт темп run running jog cardio marathon',
  '🧗': 'скалолазание горы вершина подъем спорт climbing mountain climb',
  '🏆': 'кубок победа чемпион награда топ трофей лучший trophy winner champion prize',
  '🥇': 'первое место золото медаль чемпион победа 1 gold medal first winner',
  '🥈': 'второе место серебро медаль 2 silver medal second',
  '🥉': 'третье место бронза медаль 3 bronze medal third',
  '🎯': 'цель мишень фокус точно попадание результат план target aim goal focus bullseye',
  '🚗': 'машина авто автомобиль поездка дорога тачка car auto drive road',
  '🚕': 'такси машина желтая поездка taxi cab',
  '🚙': 'внедорожник джип машина suv car',
  '🚌': 'автобус транспорт город поездка bus',
  '🚎': 'троллейбус транспорт trolleybus',
  '🏎': 'гонка болид формула скорость быстро race car f1 fast',
  '🚓': 'полиция мигалка машина police car',
  '🚑': 'скорая помощь медицина машина ambulance',
  '🚒': 'пожарная машина огонь fire truck',
  '🚐': 'минивэн фургон поездка van',
  '🛻': 'пикап грузовик pickup truck',
  '🚚': 'доставка грузовик посылка delivery truck',
  '🚛': 'фура грузовик логистика semi truck',
  '🚜': 'трактор ферма поле tractor',
  '🛵': 'скутер мопед доставка scooter moped',
  '🏍': 'мотоцикл байк скорость гонка motorcycle bike',
  '🛺': 'тук тук рикша путешествие auto rickshaw',
  '🚲': 'велосипед велик прогулка экология bicycle bike',
  '🛴': 'самокат город поездка kick scooter',
  '🚀': 'ракета старт запуск рост космос поехали вверх прорыв rocket launch space boost up',
  '🛸': 'нло тарелка космос инопланетяне ufo alien space',
  '🚁': 'вертолет полет небо helicopter fly',
  '🛶': 'каноэ лодка река весла поход canoe boat',
  '⛵️': 'парусник яхта море ветер лодка sailboat yacht sea',
  '🚤': 'катер лодка скорость вода море speedboat',
  '🛳': 'лайнер круиз корабль море мореплавание cruise ship',
  '⛴': 'паром корабль река ferry ship',
  '🚢': 'корабль судно океан груз ship ocean',
  '✈️': 'самолет полет путешествие отпуск небо билет перелет airplane flight travel trip',
  '🛫': 'вылет взлет самолет аэропорт отпуск departure takeoff flight',
  '🌍': 'земля мир глобус планета европа африка earth world globe planet',
  '🌎': 'земля мир глобус планета америка earth world globe',
  '🌏': 'земля мир глобус планета азия earth world globe',
  '🗺': 'карта мир путешествие маршрут план world map travel',
  '🏔': 'горы снег вершина поход природа пик mountain snow peak',
  '⛰': 'гора вершина природа поход mountain',
  '🌋': 'вулкан лава огонь взрыв природа volcano eruption',
  '🗻': 'фудзи гора япония снег вершина mount fuji',
  '🏕': 'кемпинг палатка костер лес поход отдых camping tent forest',
  '🏖': 'пляж море зонт песок отпуск лето летоморе beach sea vacation summer',
  '💯': 'сто 100 сотка идеально круто факт база абсолютно hundred perfect top legit',
  '💡': 'идея лампочка свет инсайт мысль озарение решение эврика idea light bulb insight',
  '🕯': 'свеча уют вечер свет тепло candle cozy',
  '🔦': 'фонарик свет темнота поиск flashlight light search',
  '⏰': 'будильник время утро подъем дедлайн таймер alarm clock time morning deadline',
  '⏱': 'секундомер таймер время спорт темп stopwatch timer',
  '🧭': 'компас направление путь навигация ориентир compass direction',
  '📱': 'телефон смартфон айфон связь звонок приложение mobile phone smartphone iphone',
  '💻': 'ноутбук компьютер макбук работа код разработка программирование laptop computer code dev work',
  '⌨️': 'клавиатура печать код текст keyboard typing',
  '🖥': 'монитор компьютер экран рабочий стол desktop monitor screen',
  '🔋': 'батарея заряд энергия 100 процентов ресурс battery charge power energy',
  '🔌': 'вилка розетка зарядка питание plug power',
  '💎': 'бриллиант алмаз ценность редкость люкс топ качество diamond gem rare luxury',
  '🔑': 'ключ доступ секрет решение дверь открытие key access secret unlock',
  '🔒': 'замок безопасность приватность защита закрыто тайна lock privacy security private',
  '🎁': 'подарок сюрприз праздник день рождения бонус gift present bonus surprise',
  '🎉': 'праздник хлопушка ура поздравляю успех победа салют party celebration congrats hooray',
  '🎊': 'конфетти праздник вечеринка ура confetti party',
  '🎈': 'шарик воздух праздник день рождения шары balloon party birthday',
  '🪄': 'волшебная палочка магия чудо фокус эффект magic wand sparkle',
}

export function normalizeEmojiSearchQuery(input: string): string {
  return input.trim().toLowerCase().replace(/ё/g, 'е')
}

export function searchEmojis(
  query: string,
  category: string,
  recents: readonly string[],
  emojiSets: Record<string, string[]> = EMOJI_SETS
): string[] {
  const q = normalizeEmojiSearchQuery(query)
  if (!q) {
    if (category === 'recent') {
      return recents.length > 0 ? [...recents] : [...POPULAR_EMOJIS]
    }
    return emojiSets[category] ?? emojiSets.smileys ?? [...POPULAR_EMOJIS]
  }

  const all = Array.from(new Set([...POPULAR_EMOJIS, ...recents, ...Object.values(emojiSets).flat()]))
  const terms = q.split(/\s+/).filter(Boolean)
  return all.filter((emoji) => {
    const keywords = normalizeEmojiSearchQuery(EMOJI_KEYWORDS[emoji] || '')
    const glyphMatch = emoji.toLowerCase().includes(q)
    if (glyphMatch) return true
    return terms.every((term) => keywords.includes(term))
  })
}

/** Собирает сообщение с валидными полями */
export function makeChatMessage(input: {
  authorId: string
  text: string
  attachment?: ChatAttachment | null
  createdAtISO?: string
  read?: boolean
  system?: boolean
  type?: ChatMessageType
  replyTo?: ChatMessageReply | null
  forwardFrom?: ChatMessageForward | null
  editedAtISO?: string | null
  status?: 'sending' | 'sent' | 'read'
  pinned?: boolean
  silent?: boolean
  scheduledForISO?: string | null
  transcript?: string | null
  translations?: Record<string, string>
  poll?: ChatPoll | null
  labels?: string[]
  deletedForAll?: boolean
  media?: ChatMessageMedia | null
  mediaUrl?: string | null
  attachments?: ChatMessageMedia[] | null
  linkPreview?: ChatLinkPreview | null
  call_meta?: { durationSeconds?: number; isVideo?: boolean; status?: string } | null
  actorMeta?: ChatMessage['actorMeta']
}): ChatMessage {
  const text = (input.text ?? '').trim().slice(0, CHAT_MESSAGE_LIMIT)
  const normalizedMedia: ChatMessageMedia | null =
    input.media ??
    (input.mediaUrl
      ? { type: 'image', url: input.mediaUrl, name: 'Фото' }
      : Array.isArray(input.attachments) && input.attachments.length > 0
        ? input.attachments[0]
        : null)
  const normalizedAttachments =
    Array.isArray(input.attachments) && input.attachments.length > 0
      ? input.attachments
      : normalizedMedia
        ? [normalizedMedia]
        : null
  const linkUrl = !input.linkPreview && !input.attachment && !normalizedMedia ? extractUrl(text) : null
  const linkPreview = input.linkPreview ?? (linkUrl ? buildLinkPreview(linkUrl) : null)

  let derivedType: ChatMessageType = input.type ?? 'text'
  if (input.system) derivedType = 'system'
  else if (input.poll) derivedType = 'poll'
  else if (normalizedMedia?.type === 'image') derivedType = 'image'
  else if (normalizedMedia?.type === 'video') derivedType = 'video'
  else if (normalizedMedia?.type === 'audio') derivedType = 'voice'
  else if (normalizedMedia?.type === 'file') derivedType = 'file'
  else if (normalizedMedia?.type === 'sticker') derivedType = 'sticker'
  else if (input.attachment?.kind === 'pride' || input.attachment?.kind === 'day') derivedType = 'pride_card'

  return {
    id: makeChatMessageId(),
    authorId: input.authorId,
    text,
    createdAtISO: input.createdAtISO ?? new Date().toISOString(),
    attachment: input.attachment ?? null,
    reactions: [],
    read: input.read ?? false,
    system: input.system ?? false,
    type: derivedType,
    replyTo: input.replyTo ?? null,
    forwardFrom: input.forwardFrom ?? null,
    editedAtISO: input.editedAtISO ?? null,
    silent: input.silent ?? false,
    scheduledForISO: input.scheduledForISO ?? null,
    transcript: input.transcript ?? null,
    translations: input.translations ?? {},
    poll: input.poll ?? null,
    labels: input.labels ?? [],
    deletedForAll: input.deletedForAll ?? false,
    status: input.status ?? (input.authorId === 'me' ? 'sent' : 'read'),
    pinned: input.pinned ?? false,
    media: normalizedMedia,
    mediaUrl: input.mediaUrl ?? normalizedMedia?.url ?? null,
    attachments: normalizedAttachments,
    linkPreview,
    call_meta: input.call_meta ?? null,
    actorMeta: input.actorMeta ?? null,
  }
}

/** Минуты назад → ISO (для демо-переписок) */
function minutesAgo(minutes: number, now: Date): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString()
}

/**
 * Живые демо-переписки для первого запуска: несколько диалогов с разной
 * свежестью, непрочитанными сообщениями и пересланной карточкой сторис.
 */
export function buildDemoThreads(now: Date = new Date()): ChatThreads {
  return {}
}

/* ────────────────────────────────────────────────────────────────────────
   Валидация переписок из хранилища
   ──────────────────────────────────────────────────────────────────────── */

const CHAT_ATTACHMENT_KINDS: ChatAttachmentKind[] = ['pride', 'gratitude', 'day', 'story', 'achievement']

export function sanitizeChatAttachment(value: unknown): ChatAttachment | null {
  if (!value || typeof value !== 'object') return null
  const a = value as Partial<ChatAttachment>
  const kind =
    typeof a.kind === 'string' && (CHAT_ATTACHMENT_KINDS as string[]).includes(a.kind)
      ? (a.kind as ChatAttachmentKind)
      : null
  if (!kind) return null

  return {
    kind,
    title: typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 600) : 'Карточка',
    subtitle: typeof a.subtitle === 'string' ? a.subtitle.slice(0, 240) : '',
    emoji: typeof a.emoji === 'string' && a.emoji.trim() ? a.emoji.trim().slice(0, 8) : '✨',
    from: typeof a.from === 'string' && a.from ? a.from.slice(0, 40) : '#1a0f0a',
    to: typeof a.to === 'string' && a.to ? a.to.slice(0, 40) : '#5a2410',
    accent: typeof a.accent === 'string' && a.accent ? a.accent.slice(0, 40) : '#ff8a3d',
    dayId: typeof a.dayId === 'number' && Number.isFinite(a.dayId) ? a.dayId : null,
    prideIndex:
      typeof a.prideIndex === 'number' && Number.isFinite(a.prideIndex) ? a.prideIndex : null,
    storyId: typeof a.storyId === 'string' && a.storyId ? a.storyId.slice(0, 80) : null,
    author: typeof a.author === 'string' && a.author ? a.author.slice(0, 80) : null,
    authorUsername: typeof a.authorUsername === 'string' && a.authorUsername ? a.authorUsername.slice(0, 80) : null,
    authorAvatar: typeof a.authorAvatar === 'string' && a.authorAvatar ? a.authorAvatar.slice(0, 2000) : null,
    authorAvatarColor: typeof a.authorAvatarColor === 'string' && a.authorAvatarColor ? a.authorAvatarColor.slice(0, 40) : null,
    authorVerified: Boolean(a.authorVerified),
    rating: typeof a.rating === 'number' && Number.isFinite(a.rating) ? a.rating : null,
    dayDateISO: typeof a.dayDateISO === 'string' && a.dayDateISO ? a.dayDateISO : null,
    photo: typeof a.photo === 'string' && a.photo ? a.photo.slice(0, 2000) : null,
    visibility: normalizeVisibility(a.visibility),
    authorId: typeof a.authorId === 'string' && a.authorId ? a.authorId.slice(0, 80) : null,
    groupId: typeof a.groupId === 'string' && a.groupId ? a.groupId.slice(0, 80) : null,
    groupName: typeof a.groupName === 'string' && a.groupName ? a.groupName.slice(0, 120) : null,
    targetTab: a.targetTab === 'friends' || a.targetTab === 'following' ? a.targetTab : undefined,
    actionLabel: typeof a.actionLabel === 'string' && a.actionLabel ? a.actionLabel.slice(0, 60) : null,
  }
}

function sanitizeChatMessages(value: unknown, _validFriendIds?: Set<string>): ChatMessage[] {
  if (!Array.isArray(value)) return []
  const result: ChatMessage[] = []
  const seen = new Set<string>()

  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const m = raw as Partial<ChatMessage>
    const text = typeof m.text === 'string' ? m.text.trim().slice(0, CHAT_MESSAGE_LIMIT) : ''
    const attachment = sanitizeChatAttachment(m.attachment)
    const rawMediaUrl = typeof (m as any).mediaUrl === 'string' && (m as any).mediaUrl.trim() ? (m as any).mediaUrl.trim() : null
    const rawAttachments = Array.isArray((m as any).attachments)
      ? (m as any).attachments.filter((att: any) => att && typeof att === 'object' && typeof att.url === 'string' && att.url.trim())
      : []
    const media =
      m.media && typeof m.media === 'object' && typeof (m.media as any).url === 'string' && (m.media as any).url.trim()
        ? (m.media as any)
        : rawMediaUrl
          ? { type: 'image', url: rawMediaUrl, name: 'Фото' }
          : rawAttachments[0] ?? null
    const poll = m.poll && typeof m.poll === 'object' ? (m.poll as any) : null
    if (!text && !attachment && !media && rawAttachments.length === 0 && !poll) continue

    const id = typeof m.id === 'string' && m.id ? m.id.slice(0, 80) : `msg-${result.length}`
    if (seen.has(id)) continue
    seen.add(id)

    const rawAuthor = typeof m.authorId === 'string' ? m.authorId : ''
    const authorId = rawAuthor || MY_CHAT_ID

    const reactions = Array.isArray(m.reactions)
      ? m.reactions
          .filter((r): r is NonNullable<typeof r> => !!r && typeof r === 'object')
          .map((r) => {
            const by = typeof r.by === 'string' && r.by ? r.by : MY_CHAT_ID
            return { emojiId: typeof r.emojiId === 'string' ? r.emojiId.slice(0, 40) : '', by }
          })
          .filter((r) => r.emojiId)
      : []

    result.push({
      id,
      dbId: typeof (m as any).dbId === 'string' ? (m as any).dbId : null,
      authorId,
      text,
      createdAtISO:
        typeof m.createdAtISO === 'string' && m.createdAtISO ? m.createdAtISO : new Date().toISOString(),
      attachment,
      reactions,
      read: Boolean(m.read),
      system: Boolean(m.system),
      type: typeof m.type === 'string' ? (m.type as any) : undefined,
      replyTo: m.replyTo && typeof m.replyTo === 'object' ? (m.replyTo as any) : null,
      forwardFrom: m.forwardFrom && typeof m.forwardFrom === 'object' ? (m.forwardFrom as any) : null,
      editedAtISO: typeof m.editedAtISO === 'string' ? m.editedAtISO : null,
      deletedForAll: Boolean(m.deletedForAll),
      poll,
      labels: Array.isArray(m.labels) ? m.labels : undefined,
      status: m.status === 'sending' || m.status === 'sent' || m.status === 'read' ? m.status : 'read',
      pinned: Boolean(m.pinned),
      media,
      mediaUrl: rawMediaUrl || media?.url || null,
      attachments: rawAttachments.length > 0 ? rawAttachments : media ? [media] : null,
      linkPreview: m.linkPreview && typeof m.linkPreview === 'object' ? (m.linkPreview as any) : null,
      actorMeta: (m as any).actorMeta && typeof (m as any).actorMeta === 'object' ? (m as any).actorMeta : null,
    })
  }

  return result
}

/**
 * Полное пустое состояние мессенджера для безопасного сброса при повреждении кэша.
 */
export type MessengerState = {
  chatThreads: ChatThreads
  chatActiveFriendId: string | null
  chatFolders: ChatFolder[]
  chatActiveFolderId: string
  chatTags: ChatTag[]
  chatSettings: typeof DEFAULT_CHAT_SETTINGS
}

export function emptyMessengerState(): MessengerState {
  return {
    chatThreads: {},
    chatActiveFriendId: null,
    chatFolders: [...DEFAULT_CHAT_FOLDERS],
    chatActiveFolderId: 'all',
    chatTags: [],
    chatSettings: { ...DEFAULT_CHAT_SETTINGS },
  }
}

/**
 * Валидирует id открытого диалога, отсекая undefined, null и пробелы.
 */
export function sanitizeChatActiveFriendId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null
  return trimmed
}

/**
 * Валидирует переписки из локального хранилища. Отбрасывает «мёртвых»
 * собеседников, пустые сообщения, битые вложения и ключи со значениями 'undefined'/'null'.
 * Позволяет намеренно начатый (ещё пустой) диалог — тред сохраняется.
 */
export function sanitizeChatThreads(value: unknown, fallback: ChatThreads = {}): ChatThreads {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback

  const result: ChatThreads = {}

  for (const [friendId, rawThread] of Object.entries(value as Record<string, unknown>)) {
    if (
      !friendId ||
      typeof friendId !== 'string' ||
      friendId === 'undefined' ||
      friendId === 'null' ||
      !friendId.trim()
    ) {
      continue
    }

    const cleanId = friendId.trim()
    if (cleanId === 'ilonmusk-seed' || cleanId === 'cernavation-seed') continue
    if (!rawThread || typeof rawThread !== 'object' || Array.isArray(rawThread)) continue
    const t = rawThread as Partial<ChatThreadState>
    const isGroup = cleanId.startsWith('group-') || Boolean((t as any)?.groupMeta)
    if (!isGroup && !getFriend(cleanId) && cleanId.includes('unknown')) continue

    const rawMessages = sanitizeChatMessages(t.messages)
    const messages =
      cleanId === PRIDAY_CHAT_ID
        ? rawMessages.map((m) =>
            m.id === PRIDAY_WELCOME_MSG_ID || m.actorMeta?.kind === 'welcome'
              ? { ...m, text: PRIDAY_WELCOME_TEXT }
              : m
          )
        : rawMessages

    result[cleanId] = {
      messages,
      readAtISO: typeof t.readAtISO === 'string' && t.readAtISO ? t.readAtISO : null,
      muted: Boolean(t.muted),
      pinned: Boolean(t.pinned),
      draft: typeof t.draft === 'string' ? t.draft.slice(0, CHAT_MESSAGE_LIMIT) : '',
      archived: Boolean(t.archived),
      pinnedMessageId: typeof t.pinnedMessageId === 'string' ? t.pinnedMessageId : null,
      peerMeta:
        cleanId === PRIDAY_CHAT_ID
          ? { ...PRIDAY_THREAD_PEER_META }
          : t.peerMeta && typeof t.peerMeta === 'object'
          ? (t.peerMeta as any)
          : undefined,
      groupMeta:
        cleanId === PRIDAY_CHAT_ID
          ? null
          : t.groupMeta && typeof t.groupMeta === 'object'
          ? (t.groupMeta as any)
          : null,
    }
  }

  return Object.keys(result).length > 0 ? result : fallback
}
