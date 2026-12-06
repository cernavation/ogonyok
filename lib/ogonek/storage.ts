import { regulateAchievement, isAchievementCategoryId } from './achievement-regulation.ts'
import { sanitizeSubmission } from './achievement-moderation.ts'
import { DEFAULT_AUTH_STATE, sanitizeAuthState } from './accounts.ts'
import {
  DEFAULT_ACCENT,
  DEFAULT_FEED_DENSITY,
  DEFAULT_FONT_SCALE,
  DEFAULT_THEME,
  isAccentId,
  isFeedDensityId,
  isFontScaleId,
  isThemeId,
  readPersistedAppearance,
} from './appearance.ts'
import { EVIDENCE_ITEMS } from './data.ts'
import {
  DEFAULT_FOLLOWING_IDS,
  DEFAULT_FRIEND_IDS,
  DEFAULT_INCOMING_FRIEND_REQUEST_IDS,
  DEFAULT_OUTGOING_FRIEND_REQUEST_IDS,
  FRIEND_PROFILES,
} from './friends.ts'
import { COMMUNITY_POST_IDS, COMMUNITY_USER_IDS } from './explore-content.ts'
import { sanitizeMorningFocusHistory, migrateIntentionsToHistory, buildDemoMorningFocus } from './morning-focus.ts'
import { DEFAULT_MONTHLY_KPIS, sanitizeMonthlyKpis } from './kpi.ts'
import { buildDemoThreads, sanitizeChatThreads, DEFAULT_CHAT_FOLDERS, DEFAULT_CHAT_SETTINGS } from './messenger.ts'
import { DEFAULT_CUSTOM_EMOJIS } from './reactions.ts'
import { DEFAULT_PRIVACY, sanitizePrivacySettings } from './privacy.ts'
import { DEFAULT_SECURITY_STATE, sanitizeSecurityState } from './security.ts'
import { DEFAULT_STREAK_SETTINGS, sanitizeStreakSettings } from './streak.ts'
import {
  buildDemoMyStories,
  MAX_STORY_TEXT_LENGTH,
  sanitizeAmbientEmojis,
  sanitizeStoryCanvasData,
} from './stories.ts'
import { normalizeVisibility } from './visibility.ts'
import { normalizeTelegramPrefs } from './telegram-prefs.ts'
import type {
  AchievementEvidenceFile,
  AchievementEvidenceRequirement,
  AchievementRegulation,
  AchievementStatus,
  AccentId,
  ChatThreads,
  Comment,
  CommentPersona,
  CommentsByTarget,
  ComposerDraft,
  CustomEmoji,
  Day,
  EvidenceItem,
  FeedDensityId,
  FontScaleId,
  MyReactions,
  MyStory,
  OgonekProfile,
  OgonekStoreState,
  ProfileSocialLink,
  ProfileSocialPlatform,
  ReactionCounts,
  ThemeMode,
  VerifiedAchievement,
} from './types'

export const STORAGE_KEY = 'ogonek.v2'
export const CURRENT_SCHEMA_VERSION = 5

export interface StorageAdapter {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

class BrowserLocalStorageAdapter implements StorageAdapter {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  }

  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(key, value)
    } catch (err: unknown) {
      if (err instanceof Error && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
        console.warn('Storage quota exceeded. Attempting to clear composer drafts.')
        try {
          // Attempt to strip large drafts if quota is exceeded
          const parsed = JSON.parse(value) as Partial<OgonekStoreState>
          parsed.composerDraft = null
          window.localStorage.setItem(key, JSON.stringify(parsed))
        } catch {
          // Failed fallback
        }
      }
    }
  }

  removeItem(key: string): void {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Ignore
    }
  }
}

export const defaultStorageAdapter: StorageAdapter = new BrowserLocalStorageAdapter()

/** Безопасно валидирует массив кастомных смайликов из хранилища */
export function sanitizeCustomEmojis(value: unknown): CustomEmoji[] {
  if (!Array.isArray(value)) return DEFAULT_CUSTOM_EMOJIS
  const seen = new Set<string>()
  const result: CustomEmoji[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const obj = raw as Partial<CustomEmoji>
    if (typeof obj.char !== 'string' || obj.char.trim() === '') continue
    const id = typeof obj.id === 'string' && obj.id ? obj.id : `emoji-${obj.char.trim()}-${result.length}`
    if (seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      char: obj.char.trim().slice(0, 8),
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 40) : 'Мой смайлик',
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
    })
  }
  return result.length > 0 ? result : DEFAULT_CUSTOM_EMOJIS
}

/** Валидирует карту реакций: target → emojiId → count (>0) */
export function sanitizeReactions(value: unknown): ReactionCounts {
  if (!value || typeof value !== 'object') return {}
  const result: ReactionCounts = {}
  for (const [target, counts] of Object.entries(value as Record<string, unknown>)) {
    if (!counts || typeof counts !== 'object') continue
    const clean: Record<string, number> = {}
    for (const [emojiId, count] of Object.entries(counts as Record<string, unknown>)) {
      if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
        clean[emojiId] = Math.round(count)
      }
    }
    if (Object.keys(clean).length > 0) result[target] = clean
  }
  return result
}

/** Валидирует карту «мои реакции»: target → [emojiId] */
export function sanitizeMyReactions(value: unknown): MyReactions {
  if (!value || typeof value !== 'object') return {}
  const result: MyReactions = {}
  for (const [target, ids] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(ids)) continue
    const clean = ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
    if (clean.length > 0) result[target] = Array.from(new Set(clean))
  }
  return result
}

/**
 * Валидирует дерево комментариев поддержки: target → плоский список.
 * Повреждённые элементы отбрасываются, тексты обрезаются по длине.
 */
export function sanitizeComments(value: unknown): CommentsByTarget {
  if (!value || typeof value !== 'object') return {}
  const result: CommentsByTarget = {}

  for (const [target, list] of Object.entries(value as Record<string, unknown>)) {
    if (!target || !Array.isArray(list)) continue
    const seen = new Set<string>()
    const cleaned: Comment[] = []

    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue
      const c = raw as Partial<Comment>
      const text = typeof c.text === 'string' ? c.text.trim() : ''
      const gifUrl = typeof c.gifUrl === 'string' && c.gifUrl.trim() ? c.gifUrl.trim().slice(0, 1000) : null
      if (!text && !gifUrl) continue

      const persona: CommentPersona = c.persona === 'support' ? 'support' : 'me'
      const rawAuthor = typeof c.author === 'string' ? c.author.trim() : ''
      if (
        persona === 'support' ||
        (typeof c.template === 'string' && c.template.trim().length > 0) ||
        rawAuthor === 'Priday поддержки' ||
        rawAuthor === 'Огонёк поддержки' ||
        rawAuthor === 'Winlog поддержки'
      ) {
        continue
      }

      const id = typeof c.id === 'string' && c.id ? c.id : `cm-${target}-${cleaned.length}`
      if (seen.has(id)) continue
      seen.add(id)

      const cleanReactions = Array.isArray(c.reactions)
        ? c.reactions
            .filter(
              (r: any) =>
                r &&
                typeof r.emoji === 'string' &&
                r.emoji.trim().length > 0 &&
                typeof r.count === 'number' &&
                r.count > 0
            )
            .map((r: any) => ({
              emoji: String(r.emoji).slice(0, 16),
              count: Math.max(1, Math.round(r.count)),
              reactedByMe: Boolean(r.reactedByMe),
            }))
        : undefined

      cleaned.push({
        id,
        parentId: typeof c.parentId === 'string' && c.parentId ? c.parentId : null,
        authorId: typeof c.authorId === 'string' && c.authorId ? c.authorId : null,
        author: rawAuthor ? rawAuthor.slice(0, 60) : 'Пользователь',
        username: typeof c.username === 'string' ? c.username : null,
        avatarUrl: typeof c.avatarUrl === 'string' ? c.avatarUrl : null,
        avatarColor: typeof c.avatarColor === 'string' ? c.avatarColor : null,
        verified: Boolean(c.verified),
        postAuthorId: typeof c.postAuthorId === 'string' && c.postAuthorId ? c.postAuthorId : null,
        initials:
          typeof c.initials === 'string' && c.initials.trim()
            ? c.initials.trim().slice(0, 3)
            : 'П',
        text: text.slice(0, 32768),
        gifUrl,
        createdAt:
          typeof c.createdAt === 'string' && c.createdAt
            ? c.createdAt
            : new Date().toISOString(),
        likes:
          typeof c.likes === 'number' && Number.isFinite(c.likes) && c.likes > 0
            ? Math.round(c.likes)
            : 0,
        likedByMe: Boolean(c.likedByMe),
        reactions: cleanReactions && cleanReactions.length > 0 ? cleanReactions : undefined,
        isMine: Boolean(c.isMine),
      })
    }

    if (cleaned.length > 0) result[target] = cleaned
  }

  return result
}

/** Валидирует список ID друзей, на которых подписан пользователь */
export function sanitizeFollowingIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const clean = value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  return Array.from(new Set(clean))
}

/**
 * ЭТАП 7 — СТОРИС ДРУЗЕЙ.
 * Валидирует список просмотренных сторис (id друзей) и личные кадры пользователя.
 */
export function sanitizeViewedStoryIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const clean = value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  return Array.from(new Set(clean))
}

/**
 * ЭТАП 11 — СИСТЕМА ДРУЗЕЙ.
 * Валидирует взаимных друзей, заявки и скрытые рекомендации.
 */
export function sanitizeFriendIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const clean = value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  return Array.from(new Set(clean))
}

/** Валидирует список id заявок в друзья (входящих/исходящих) */
export function sanitizeFriendRequestIds(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback]
  const clean = value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  return Array.from(new Set(clean))
}

/** Валидирует список скрытых пользователем рекомендаций */
export function sanitizeDismissedSuggestions(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const clean = value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  return Array.from(new Set(clean))
}

/**
 * ЭТАП 13 — МЕССЕНДЖЕР.
 * Валидирует id открытого диалога.
 */
export function sanitizeChatActiveFriendId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null
  return trimmed
}

/**
 * ЭТАП 14 — СУПЕР-НАСТРОЙКИ.
 * Валидирует оформление приложения: тема, акцент, размер шрифта, плотность.
 */
export function sanitizeTheme(value: unknown): ThemeMode {
  return isThemeId(value) ? value : DEFAULT_THEME
}

export function sanitizeAccent(value: unknown): AccentId {
  return isAccentId(value) ? value : DEFAULT_ACCENT
}

export function sanitizeFontScale(value: unknown): FontScaleId {
  return isFontScaleId(value) ? value : DEFAULT_FONT_SCALE
}

export function sanitizeFeedDensity(value: unknown): FeedDensityId {
  return isFeedDensityId(value) ? value : DEFAULT_FEED_DENSITY
}

/**
 * ЭТАП 12 — ГЛОБАЛЬНЫЙ ХАБ ИССЛЕДОВАНИЯ.
 * Валидирует подписки на участников сообщества (`exploreFollowingIds`).
 */
export function sanitizeExploreFollowingIds(value: unknown): string[] {
  const valid = new Set(COMMUNITY_USER_IDS)
  if (!Array.isArray(value)) return []
  const clean = value.filter((id): id is string => typeof id === 'string' && valid.has(id))
  return Array.from(new Set(clean))
}

/** Валидирует id публикаций сообщества (лайки/сохранения) */
export function sanitizeExplorePostIds(value: unknown): string[] {
  const valid = new Set(COMMUNITY_POST_IDS)
  if (!Array.isArray(value)) return []
  const clean = value.filter((id): id is string => typeof id === 'string' && valid.has(id))
  return Array.from(new Set(clean))
}

/** Валидирует недавние поисковые запросы хаба (свежие — в начале, максимум 8) */
export function sanitizeExploreRecentSearches(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const query = raw.trim().slice(0, 60)
    if (!query) continue
    const key = query.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(query)
    if (result.length >= 8) break
  }
  return result
}

export function sanitizeMyStories(value: unknown): MyStory[] {
  if (!Array.isArray(value)) return []
  const result: MyStory[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const s = raw as Partial<MyStory>
    const canvasData = sanitizeStoryCanvasData(s.canvasData)
    const rawHeadline = typeof s.headline === 'string' ? s.headline.trim().slice(0, MAX_STORY_TEXT_LENGTH) : ''
    const hasCanvasContent = Boolean(canvasData && canvasData.items.length > 0)
    const headline = rawHeadline || (hasCanvasContent ? 'Сторис' : '')
    if (!headline) continue
    const id =
      typeof s.id === 'string' && s.id ? s.id.slice(0, 80) : `my-story-${result.length}`
    if (seen.has(id)) continue
    seen.add(id)
    const lifetimeHours =
      s.lifetimeHours === 12 || s.lifetimeHours === 24 || s.lifetimeHours === 48
        ? s.lifetimeHours
        : undefined
    result.push({
      id,
      dbId: typeof s.dbId === 'string' && s.dbId ? s.dbId.slice(0, 80) : null,
      createdAtISO: typeof s.createdAtISO === 'string' ? s.createdAtISO : new Date().toISOString(),
      updatedAtISO: typeof s.updatedAtISO === 'string' ? s.updatedAtISO : null,
      expires_at: typeof s.expires_at === 'string' ? s.expires_at : undefined,
      expiresAtISO: typeof s.expiresAtISO === 'string' ? s.expiresAtISO : undefined,
      lifetimeHours,
      emoji: typeof s.emoji === 'string' && s.emoji.trim() ? s.emoji.trim().slice(0, 12) : '✨',
      kicker:
        typeof s.kicker === 'string' && s.kicker.trim() ? s.kicker.trim().slice(0, 60) : 'СТОРИС',
      headline,
      detail: typeof s.detail === 'string' ? s.detail.slice(0, MAX_STORY_TEXT_LENGTH) : '',
      from: typeof s.from === 'string' && s.from ? s.from.slice(0, 40) : '#261109',
      to: typeof s.to === 'string' && s.to ? s.to.slice(0, 40) : '#08080a',
      accent: typeof s.accent === 'string' && s.accent ? s.accent.slice(0, 40) : '#d76737',
      sourceDayId:
        typeof s.sourceDayId === 'number' && Number.isFinite(s.sourceDayId)
          ? s.sourceDayId
          : null,
      sourcePrideIndex:
        typeof s.sourcePrideIndex === 'number' && Number.isFinite(s.sourcePrideIndex)
          ? s.sourcePrideIndex
          : null,
      backgroundId: typeof s.backgroundId === 'string' && s.backgroundId ? s.backgroundId.slice(0, 60) : undefined,
      background: typeof s.background === 'string' && s.background ? s.background.slice(0, 120) : null,
      ambientEmojis: sanitizeAmbientEmojis(s.ambientEmojis),
      canvasData,
      photo: typeof s.photo === 'string' && s.photo ? s.photo.slice(0, 2000) : null,
      visibility: normalizeVisibility(s.visibility),
    })
  }
  return result
}

/** Допустимые платформы соцсетей профиля */
const PROFILE_PLATFORMS: ProfileSocialPlatform[] = [
  'website',
  'telegram',
  'instagram',
  'github',
  'youtube',
  'x',
  'linkedin',
  'custom',
]

/** Безопасно валидирует ссылки на соцсети профиля */
export function sanitizeSocialLinks(value: unknown): ProfileSocialLink[] {
  if (!Array.isArray(value)) return []
  const result: ProfileSocialLink[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const obj = raw as Partial<ProfileSocialLink>
    const url = typeof obj.url === 'string' ? obj.url.trim().slice(0, 300) : ''
    if (!url) continue
    const platform: ProfileSocialPlatform =
      typeof obj.platform === 'string' && (PROFILE_PLATFORMS as string[]).includes(obj.platform)
        ? (obj.platform as ProfileSocialPlatform)
        : 'custom'
    const id =
      typeof obj.id === 'string' && obj.id ? obj.id : `link-${result.length}-${platform}`
    if (seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      platform,
      label:
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim().slice(0, 40)
          : platform,
      url,
    })
  }
  return result
}

export const DEFAULT_PROFILE: OgonekProfile = {
  displayName: '',
  username: '',
  bio: '',
  country: '',
  city: '',
  website: '',
  phone: null,
  joinedLabel: '',
  avatarImage: null,
  avatarColor: 'linear-gradient(145deg, #7f95a3 0%, #7f95a3 35%, #d9ae8b 36%, #d9ae8b 66%, #29384b 67%)',
  bannerImage: null,
  coverUrl: null,
  bannerPreset: 'night-peaks',
  socialLinks: [],
  monthlyGoal: '',
  monthlyGoalUpdatedAtISO: '',
  verified: false,
  inviteCode: null,
  usernameChangedAtISO: null,
  level: 1,
  levelChangesUsed: 0,
  levelChangedAtISO: null,
  showDifficultyLevel: false,
  levelHistory: [],
  telegramChatId: null,
  telegramReminderTime: '21:00',
  telegramReminderEnabled: false,
  timezone: null,
  reminderTimes: ['21:00'],
  inLeaderboard: true,
  age: null,
  isAnonymous: false,
  subscription_tier: 'free',
  privacy: {},
  tour_completed: false,
  onboarding_completed: false,
}

/** Валидирует и восстанавливает профиль пользователя из хранилища */
export function sanitizeProfile(value: unknown): OgonekProfile {
  if (!value || typeof value !== 'object') return DEFAULT_PROFILE
  const p = value as Partial<OgonekProfile>

  const str = (v: unknown, fallback: string, max = 400): string =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback

  const image = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, 2000) : null

  const cleanUsername = str(p.username, '', 40).replace(/^@/, '')
  const defaultTier = cleanUsername.toLowerCase() === 'cernavation' ? 'ultra' : 'free'

  const rawInviteCode = (p as any)?.inviteCode ?? (p as any)?.invite_code
  const cleanInviteCode =
    typeof rawInviteCode === 'string' && /^[a-z0-9]{8,32}$/i.test(rawInviteCode.trim())
      ? rawInviteCode.trim().toLowerCase()
      : null

  return {
    displayName: str(p.displayName, '', 80),
    username: cleanUsername,
    bio: typeof p.bio === 'string' ? p.bio.slice(0, 400) : '',
    country: typeof p.country === 'string' ? p.country.slice(0, 80) : '',
    city: typeof p.city === 'string' ? p.city.slice(0, 80) : '',
    website: typeof p.website === 'string' ? p.website.slice(0, 300) : '',
    phone: typeof p.phone === 'string' && p.phone.trim() ? p.phone.trim().slice(0, 40) : null,
    joinedLabel: str(p.joinedLabel, '', 40),
    avatarImage: image(p.avatarImage),
    avatarColor: str(p.avatarColor, DEFAULT_PROFILE.avatarColor, 300),
    bannerImage: image(p.bannerImage),
    coverUrl: image(p.coverUrl ?? p.bannerImage),
    bannerPreset: str(p.bannerPreset, 'night-peaks', 40),
    socialLinks: sanitizeSocialLinks(p.socialLinks),
    monthlyGoal:
      typeof p.monthlyGoal === 'string' ? p.monthlyGoal.slice(0, 200) : '',
    monthlyGoalUpdatedAtISO:
      typeof p.monthlyGoalUpdatedAtISO === 'string' ? p.monthlyGoalUpdatedAtISO.slice(0, 40) : '',
    verified: p.verified === true,
    inviteCode: cleanInviteCode,
    usernameChangedAtISO: typeof p.usernameChangedAtISO === 'string' ? p.usernameChangedAtISO : null,
    level: typeof p.level === 'number' && p.level >= 1 && p.level <= 5 ? p.level : 1,
    difficultyLevel: typeof p.difficultyLevel === 'number' && p.difficultyLevel >= 1 && p.difficultyLevel <= 5
      ? p.difficultyLevel
      : typeof p.level === 'number' && p.level >= 1 && p.level <= 5
      ? p.level
      : 1,
    levelChangesUsed: typeof p.levelChangesUsed === 'number' && Number.isFinite(p.levelChangesUsed)
      ? Math.max(0, Math.floor(p.levelChangesUsed))
      : 0,
    levelChangedAtISO: typeof p.levelChangedAtISO === 'string' ? p.levelChangedAtISO : null,
    showDifficultyLevel: typeof p.showDifficultyLevel === 'boolean' ? p.showDifficultyLevel : false,
    levelHistory: Array.isArray(p.levelHistory) ? p.levelHistory : [],
    telegramChatId: typeof p.telegramChatId === 'string' ? p.telegramChatId : null,
    telegramUsername:
      typeof p.telegramUsername === 'string' && p.telegramUsername.trim()
        ? p.telegramUsername.trim().replace(/^@+/, '').slice(0, 64)
        : null,
    telegramPrefs: normalizeTelegramPrefs(p.telegramPrefs, p.privacy),
    telegramReminderTime:
      typeof p.telegramReminderTime === 'string' && /^\d{2}:\d{2}$/.test(p.telegramReminderTime)
        ? p.telegramReminderTime
        : '21:00',
    telegramReminderEnabled: typeof p.telegramReminderEnabled === 'boolean' ? p.telegramReminderEnabled : false,
    timezone: typeof p.timezone === 'string' ? p.timezone.slice(0, 80) : null,
    reminderTimes: Array.isArray(p.reminderTimes) ? p.reminderTimes : ['21:00'],
    inLeaderboard: typeof p.inLeaderboard === 'boolean' ? p.inLeaderboard : true,
    age: typeof p.age === 'number' && Number.isFinite(p.age) && p.age >= 1 && p.age <= 150 ? Math.round(p.age) : null,
    isAnonymous: typeof p.isAnonymous === 'boolean' ? p.isAnonymous : (typeof (p as any)?.is_anonymous === 'boolean' ? (p as any).is_anonymous : false),
    subscription_tier: p.subscription_tier === 'pro' || p.subscription_tier === 'premium' || p.subscription_tier === 'ultra' ? p.subscription_tier : defaultTier,
    subscription_expires_at: typeof p.subscription_expires_at === 'string' ? p.subscription_expires_at : (typeof (p as any)?.subscription_valid_until === 'string' ? (p as any).subscription_valid_until : null),
    subscription_valid_until: typeof (p as any)?.subscription_valid_until === 'string' ? (p as any).subscription_valid_until : (typeof p.subscription_expires_at === 'string' ? p.subscription_expires_at : null),
    privacy: typeof p.privacy === 'object' && p.privacy !== null ? p.privacy : {},
    tour_completed: typeof p.tour_completed === 'boolean' ? p.tour_completed : Boolean((p as any)?.onboarding_completed),
    onboarding_completed: typeof p.onboarding_completed === 'boolean' ? p.onboarding_completed : Boolean((p as any)?.tour_completed),
  }
}

const ACHIEVEMENT_STATUSES: AchievementStatus[] = ['draft', 'submitted', 'verified', 'rejected']

function sanitizeEvidenceFiles(value: unknown): AchievementEvidenceFile[] {
  if (!Array.isArray(value)) return []
  const result: AchievementEvidenceFile[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const f = raw as Partial<AchievementEvidenceFile>
    const ref = typeof f.ref === 'string' ? f.ref.trim().slice(0, 2000) : ''
    if (!ref) continue
    const id = typeof f.id === 'string' && f.id ? f.id.slice(0, 80) : `ev-${result.length}`
    if (seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      requirementId: typeof f.requirementId === 'string' ? f.requirementId.slice(0, 60) : '',
      fileName: typeof f.fileName === 'string' && f.fileName.trim() ? f.fileName.trim().slice(0, 160) : 'evidence',
      ref,
      mime: typeof f.mime === 'string' ? f.mime.slice(0, 100) : 'application/octet-stream',
      size: typeof f.size === 'number' && Number.isFinite(f.size) && f.size >= 0 ? Math.round(f.size) : 0,
      addedAtISO: typeof f.addedAtISO === 'string' ? f.addedAtISO : new Date().toISOString(),
    })
  }
  return result
}

function sanitizeRequirements(value: unknown): AchievementEvidenceRequirement[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((r): r is AchievementEvidenceRequirement => !!r && typeof r === 'object')
    .map((r, index) => ({
      id: typeof r.id === 'string' && r.id ? r.id.slice(0, 60) : `req-${index + 1}`,
      title: typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 120) : 'Файл-доказательство',
      purpose: typeof r.purpose === 'string' ? r.purpose.trim().slice(0, 400) : '',
      formats: Array.isArray(r.formats)
        ? r.formats.filter((x): x is string => typeof x === 'string').slice(0, 6)
        : ['PDF', 'JPG', 'PNG'],
      required: Boolean(r.required),
      example: typeof r.example === 'string' ? r.example.trim().slice(0, 300) : '',
    }))
}

function sanitizeRegulationValue(
  value: unknown,
  categoryId: VerifiedAchievement['categoryId'],
  topic: string
): AchievementRegulation | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<AchievementRegulation>
  const requirements = sanitizeRequirements(v.requirements)
  if (requirements.length === 0) return null

  const strictness: AchievementRegulation['strictness'] =
    v.strictness === 'forensic' || v.strictness === 'basic' || v.strictness === 'strict'
      ? v.strictness
      : 'strict'

  return {
    categoryId,
    interpretedTopic:
      typeof v.interpretedTopic === 'string' && v.interpretedTopic.trim()
        ? v.interpretedTopic.trim().slice(0, 200)
        : topic.slice(0, 200),
    summary: typeof v.summary === 'string' ? v.summary.slice(0, 600) : '',
    requirements,
    verifier: typeof v.verifier === 'string' ? v.verifier.slice(0, 200) : 'Команда верификации Winlog',
    freshnessRule: typeof v.freshnessRule === 'string' ? v.freshnessRule.slice(0, 300) : '',
    rejectionCriteria: Array.isArray(v.rejectionCriteria)
      ? v.rejectionCriteria.filter((x): x is string => typeof x === 'string').slice(0, 8)
      : [],
    strictness,
    aiGenerated: Boolean(v.aiGenerated),
  }
}

/** Валидирует массив верифицированных ачивок из хранилища */
export function sanitizeVerifiedAchievements(value: unknown): VerifiedAchievement[] {
  if (!Array.isArray(value)) return []
  const result: VerifiedAchievement[] = []
  const seen = new Set<string>()

  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const a = raw as Partial<VerifiedAchievement>
    if (!isAchievementCategoryId(a.categoryId)) continue

    const id = typeof a.id === 'string' && a.id ? a.id.slice(0, 80) : `va-${result.length}`
    if (seen.has(id)) continue
    seen.add(id)

    const topic = typeof a.topic === 'string' ? a.topic.slice(0, 300) : ''
    const title =
      typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 120) : 'Ачивка'
    const status: AchievementStatus =
      typeof a.status === 'string' && (ACHIEVEMENT_STATUSES as string[]).includes(a.status)
        ? (a.status as AchievementStatus)
        : 'draft'

    result.push({
      id,
      categoryId: a.categoryId,
      title,
      topic,
      achievedAtISO: typeof a.achievedAtISO === 'string' ? a.achievedAtISO : new Date().toISOString(),
      status,
      regulation: sanitizeRegulationValue(a.regulation, a.categoryId, topic),
      evidence: sanitizeEvidenceFiles(a.evidence),
      submittedAtISO: typeof a.submittedAtISO === 'string' ? a.submittedAtISO : null,
      verifiedAtISO: typeof a.verifiedAtISO === 'string' ? a.verifiedAtISO : null,
      reviewerNote: typeof a.reviewerNote === 'string' ? a.reviewerNote.slice(0, 600) : null,
      submission: sanitizeSubmission(a.submission),
      createdAtISO: typeof a.createdAtISO === 'string' ? a.createdAtISO : new Date().toISOString(),
    })
  }

  return result
}

/**
 * Демонстрационные верифицированные ачивки для ДЕМО-режима.
 * Повторяют реальные достижения профиля Алексея Черна:
 * регламенты построены тем же движком, что и в интерфейсе.
 */
function buildDemoAchievements(now: Date = new Date()): VerifiedAchievement[] {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()

  const marathonTopic = 'Финишировал полный марафон 42,2 км босиком на официальном забеге'
  const businessTopic = 'Получил первую реальную оплату подписки Winlog'
  const streakTopic = '719 дней подряд вёл дневник гордости без единого пропуска'

  return [
    {
      id: 'va-marathon',
      categoryId: 'sport-record',
      title: '42,2 км босиком',
      topic: marathonTopic,
      achievedAtISO: daysAgo(140),
      status: 'verified',
      regulation: regulateAchievement('sport-record', marathonTopic, true),
      evidence: [
        {
          id: 'va-marathon-ev-1',
          requirementId: 'sport-protocol',
          fileName: 'protocol-42km.pdf',
          ref: 'https://results.example.org/marathon/protocol.pdf',
          mime: 'application/pdf',
          size: 284_512,
          addedAtISO: daysAgo(139),
        },
        {
          id: 'va-marathon-ev-2',
          requirementId: 'sport-barefoot-video',
          fileName: 'finish-barefoot.mp4',
          ref: 'https://videos.example.org/finish-barefoot',
          mime: 'video/mp4',
          size: 18_400_000,
          addedAtISO: daysAgo(139),
        },
      ],
      submittedAtISO: daysAgo(138),
      verifiedAtISO: daysAgo(135),
      reviewerNote: 'Протокол и видео совпадают: дистанция полная, обуви нет. Легендарный статус подтверждён.',
      submission: {
        id: 'sub-marathon',
        trackingCode: 'OGN-42KMBD',
        status: 'officially-verified',
        description:
          'Финишировал полный марафон 42,2 км босиком на официальном забеге. Приложены протокол организатора и видео финиша.',
        contactEmail: 'alexei@memernity.com',
        submittedAtISO: daysAgo(138),
        decidedAtISO: daysAgo(135),
        moderatorNote: 'Протокол и видео совпадают: дистанция полная, обуви нет. Золотой бейдж выдан.',
        channel: 'email',
        delivery: 'sent',
        recipient: 'moderation@winlog.life',
        evidenceCount: 2,
        history: [
          {
            id: 'rev-mar-0',
            atISO: daysAgo(138),
            status: 'on-moderation',
            note: 'Пакет доказательств отправлен модератору (Email (Resend)).',
            actor: 'Winlog · автоотправка',
          },
          {
            id: 'rev-mar-1',
            atISO: daysAgo(136),
            status: 'on-moderation',
            note: 'Первичная сверка протокола с базой результатов организатора.',
            actor: 'Модератор Winlog',
          },
          {
            id: 'rev-mar-2',
            atISO: daysAgo(135),
            status: 'officially-verified',
            note: 'Протокол и видео совпадают: дистанция полная, обуви нет.',
            actor: 'Модератор Winlog',
          },
        ],
      },
      createdAtISO: daysAgo(140),
    },
    {
      id: 'va-memernity',
      categoryId: 'business',
      title: 'Первая выручка Winlog',
      topic: businessTopic,
      achievedAtISO: daysAgo(30),
      status: 'submitted',
      regulation: regulateAchievement('business', businessTopic, true),
      evidence: [
        {
          id: 'va-memernity-ev-1',
          requirementId: 'biz-revenue',
          fileName: 'stripe-first-payment.png',
          ref: 'https://payments.example.org/stripe/first-payment',
          mime: 'image/png',
          size: 512_300,
          addedAtISO: daysAgo(1),
        },
      ],
      submittedAtISO: daysAgo(1),
      verifiedAtISO: null,
      reviewerNote: null,
      submission: {
        id: 'sub-memernity',
        trackingCode: 'OGN-STRIPE',
        status: 'on-moderation',
        description:
          'Первая реальная оплата подписки Winlog от клиента. Скриншот дашборда Stripe с суммой и датой приложен.',
        contactEmail: 'alexei@winlog.life',
        submittedAtISO: daysAgo(1),
        decidedAtISO: null,
        moderatorNote: null,
        channel: 'webhook',
        delivery: 'sent',
        recipient: 'moderation@winlog.life',
        evidenceCount: 1,
        history: [
          {
            id: 'rev-mem-0',
            atISO: daysAgo(1),
            status: 'on-moderation',
            note: 'Пакет доказательств отправлен модератору (Webhook).',
            actor: 'Winlog · автоотправка',
          },
        ],
      },
      createdAtISO: daysAgo(30),
    },
    {
      id: 'va-streak',
      categoryId: 'discipline',
      title: '719 дней дисциплины',
      topic: streakTopic,
      achievedAtISO: now.toISOString(),
      status: 'draft',
      regulation: regulateAchievement('discipline', streakTopic, true),
      evidence: [],
      submittedAtISO: null,
      verifiedAtISO: null,
      reviewerNote: null,
      submission: null,
      createdAtISO: now.toISOString(),
    },
  ]
}

export const DEFAULT_VERIFIED_ACHIEVEMENTS: VerifiedAchievement[] = []

/** Друзья, чьи сторис уже «просмотрены» в демо — кружочки гаснут в серый */
export const DEFAULT_VIEWED_STORY_IDS: string[] = ['fr-timofeev', 'fr-lanskaya']

/** Демо-кадры личной истории пользователя */
export const DEFAULT_MY_STORIES: MyStory[] = buildDemoMyStories()

/** ЭТАП 13: демо-переписки, чтобы раздел «Чаты» был живым с первого запуска */
export const DEFAULT_CHAT_THREADS: ChatThreads = buildDemoThreads()

/** ЭТАП 10: демо-история утренних фокусов за последние дни */
const DEMO_MORNING_FOCUS = buildDemoMorningFocus(new Date().toISOString().split('T')[0])

const isDemoEnv = typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_DEMO_MODE === '1'

export const DEFAULT_STORE_STATE: OgonekStoreState = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  days: [],
  verifiedAchievements: isDemoEnv ? buildDemoAchievements() : [],
  morningIntentions: {},
  morningFocusHistory: {},
  composerDraft: null,
  evidenceItems: [],
  evidenceFavorites: [],
  soundEnabled: true,
  soundVolume: 0.8,
  unreadChatCount: 0,
  unreadNotificationsCount: 0,
  notifications: [],
  pinEnabled: false,
  isDemo: false,
  customEmojis: DEFAULT_CUSTOM_EMOJIS,
  dayReactions: {},
  myReactions: {},
  comments: {},
  profile: DEFAULT_PROFILE,
  followingIds: isDemoEnv ? DEFAULT_FOLLOWING_IDS : [],
  viewedStoryIds: isDemoEnv ? DEFAULT_VIEWED_STORY_IDS : [],
  myStories: isDemoEnv ? DEFAULT_MY_STORIES : [],
  friendIds: isDemoEnv ? DEFAULT_FRIEND_IDS : [],
  incomingFriendRequests: isDemoEnv ? DEFAULT_INCOMING_FRIEND_REQUEST_IDS : [],
  outgoingFriendRequests: isDemoEnv ? DEFAULT_OUTGOING_FRIEND_REQUEST_IDS : [],
  dismissedSuggestions: [],
  blockedUserIds: [],
  activeCall: null,
  exploreFollowingIds: isDemoEnv ? ['gu-hana', 'gu-adeyemi'] : [],
  exploreLikedPosts: [],
  exploreSavedPosts: isDemoEnv ? ['cp-6', 'cp-11'] : [],
  exploreRecentSearches: [],
  chatThreads: isDemoEnv ? DEFAULT_CHAT_THREADS : {},
  chatActiveFriendId: null,
  chatFolders: DEFAULT_CHAT_FOLDERS,
  chatActiveFolderId: 'all',
  chatTags: [],
  chatSettings: DEFAULT_CHAT_SETTINGS,
  theme: DEFAULT_THEME,
  accent: DEFAULT_ACCENT,
  fontScale: DEFAULT_FONT_SCALE,
  feedDensity: DEFAULT_FEED_DENSITY,
  security: DEFAULT_SECURITY_STATE,
  privacy: DEFAULT_PRIVACY,
  streak: DEFAULT_STREAK_SETTINGS,
  monthlyKpis: isDemoEnv ? DEFAULT_MONTHLY_KPIS : [],
  auth: DEFAULT_AUTH_STATE,
}

export function loadStore(adapter: StorageAdapter = defaultStorageAdapter): OgonekStoreState {
  const persistedApp = readPersistedAppearance()
  try {
    const raw = adapter.getItem(STORAGE_KEY)
    if (!raw) {
      // Attempt migration from legacy storage keys
      const legacyV3 = adapter.getItem('ogonyok.v3.store')
      const legacyV1 = adapter.getItem('ogonyok.v1')
      const legacyOld = adapter.getItem('pridegrat.v_final_v2')

      if (legacyV3) {
        try {
          const parsedV3 = JSON.parse(legacyV3) as Partial<OgonekStoreState>
          if (parsedV3 && Array.isArray(parsedV3.days) && parsedV3.days.length > 0) {
            const v3History = sanitizeMorningFocusHistory(parsedV3.morningFocusHistory)
            const migratedState: OgonekStoreState = {
              schemaVersion: CURRENT_SCHEMA_VERSION,
              days: parsedV3.days,
              verifiedAchievements: sanitizeVerifiedAchievements(parsedV3.verifiedAchievements),
              morningIntentions: parsedV3.morningIntentions || {},
              morningFocusHistory:
                Object.keys(v3History).length > 0
                  ? v3History
                  : migrateIntentionsToHistory(parsedV3.morningIntentions),
              composerDraft: parsedV3.composerDraft || null,
              evidenceItems: parsedV3.evidenceItems || DEFAULT_STORE_STATE.evidenceItems,
              evidenceFavorites: parsedV3.evidenceFavorites || DEFAULT_STORE_STATE.evidenceFavorites,
              soundEnabled: typeof parsedV3.soundEnabled === 'boolean' ? parsedV3.soundEnabled : true,
              pinEnabled: typeof parsedV3.pinEnabled === 'boolean' ? parsedV3.pinEnabled : false,
              isDemo: false,
              customEmojis: sanitizeCustomEmojis(parsedV3.customEmojis),
              dayReactions: sanitizeReactions(parsedV3.dayReactions),
              myReactions: sanitizeMyReactions(parsedV3.myReactions),
              comments: sanitizeComments(parsedV3.comments),
              profile: sanitizeProfile(parsedV3.profile),
              followingIds: sanitizeFollowingIds(parsedV3.followingIds),
              viewedStoryIds: sanitizeViewedStoryIds(parsedV3.viewedStoryIds),
              myStories: sanitizeMyStories(parsedV3.myStories),
              friendIds: sanitizeFriendIds(parsedV3.friendIds),
              incomingFriendRequests: sanitizeFriendRequestIds(
                parsedV3.incomingFriendRequests,
                []
              ),
              outgoingFriendRequests: sanitizeFriendRequestIds(
                parsedV3.outgoingFriendRequests,
                []
              ),
              dismissedSuggestions: sanitizeDismissedSuggestions(parsedV3.dismissedSuggestions),
              blockedUserIds: Array.isArray(parsedV3.blockedUserIds) ? parsedV3.blockedUserIds : [],
              activeCall: (parsedV3.activeCall && typeof parsedV3.activeCall === 'object' && 'sessionId' in parsedV3.activeCall) ? parsedV3.activeCall as any : null,
              exploreFollowingIds: sanitizeExploreFollowingIds(parsedV3.exploreFollowingIds),
              exploreLikedPosts: sanitizeExplorePostIds(parsedV3.exploreLikedPosts),
              exploreSavedPosts: sanitizeExplorePostIds(parsedV3.exploreSavedPosts),
              exploreRecentSearches: sanitizeExploreRecentSearches(parsedV3.exploreRecentSearches),
              chatThreads: sanitizeChatThreads(parsedV3.chatThreads, {}),
              chatActiveFriendId: sanitizeChatActiveFriendId(parsedV3.chatActiveFriendId),
              theme: sanitizeTheme(parsedV3.theme ?? persistedApp.theme),
              accent: sanitizeAccent(parsedV3.accent ?? persistedApp.accent),
              fontScale: sanitizeFontScale(parsedV3.fontScale ?? persistedApp.fontScale),
              feedDensity: sanitizeFeedDensity(parsedV3.feedDensity ?? persistedApp.feedDensity),
              security: sanitizeSecurityState(parsedV3.security),
              privacy: sanitizePrivacySettings(parsedV3.privacy),
              streak: sanitizeStreakSettings(parsedV3.streak),
              monthlyKpis: sanitizeMonthlyKpis(parsedV3.monthlyKpis),
              auth: sanitizeAuthState(parsedV3.auth),
            }
            saveStore(migratedState, adapter)
            return migratedState
          }
        } catch {
          // Fall through
        }
      }

      if (legacyV1 || legacyOld) {
        try {
          const candidate = (legacyV1 || legacyOld) as string
          const parsedLegacy = JSON.parse(candidate) as { items?: unknown[] }
          if (parsedLegacy && Array.isArray(parsedLegacy.items) && parsedLegacy.items.length > 0) {
            // Legacy items exist
            const migratedState: OgonekStoreState = {
              ...DEFAULT_STORE_STATE,
              theme: persistedApp.theme,
              accent: persistedApp.accent,
              fontScale: persistedApp.fontScale,
              feedDensity: persistedApp.feedDensity,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              isDemo: false,
            }
            saveStore(migratedState, adapter)
            return migratedState
          }
        } catch {
          // Fall through
        }
      }

      return {
        ...DEFAULT_STORE_STATE,
        theme: persistedApp.theme,
        accent: persistedApp.accent,
        fontScale: persistedApp.fontScale,
        feedDensity: persistedApp.feedDensity,
      }
    }

    try {
      const parsed = JSON.parse(raw) as Partial<OgonekStoreState>
      if (!parsed || typeof parsed !== 'object') {
        return {
          ...DEFAULT_STORE_STATE,
          theme: persistedApp.theme,
          accent: persistedApp.accent,
          fontScale: persistedApp.fontScale,
          feedDensity: persistedApp.feedDensity,
        }
      }

      // FIX BUG #2: Восстанавливаем дни из localStorage (локальный кэш),
      // чтобы лента не мигала «745 ↔ 0 дней» при каждом чтении стора!
      const rawDays = Array.isArray(parsed.days) ? (parsed.days as Day[]) : []
      const sortedDays: Day[] = [...rawDays].sort((a, b) => {
        const ta = a.dateISO ? new Date(a.dateISO).getTime() : a.id * 86_400_000
        const tb = b.dateISO ? new Date(b.dateISO).getTime() : b.id * 86_400_000
        return tb - ta
      })

      const morningIntentions =
        parsed.morningIntentions && typeof parsed.morningIntentions === 'object'
          ? parsed.morningIntentions
          : {}

      const morningFocusHistoryRaw = sanitizeMorningFocusHistory(parsed.morningFocusHistory)
      const morningFocusHistory =
        Object.keys(morningFocusHistoryRaw).length > 0
          ? morningFocusHistoryRaw
          : migrateIntentionsToHistory(morningIntentions)

      const composerDraft =
        parsed.composerDraft && typeof parsed.composerDraft === 'object'
          ? parsed.composerDraft
          : null

      const evidenceItems =
        Array.isArray(parsed.evidenceItems) && parsed.evidenceItems.length > 0
          ? parsed.evidenceItems
          : DEFAULT_STORE_STATE.evidenceItems

      const evidenceFavorites =
        Array.isArray(parsed.evidenceFavorites)
          ? parsed.evidenceFavorites
          : DEFAULT_STORE_STATE.evidenceFavorites

      const soundEnabled = typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true
      const soundVolume = typeof parsed.soundVolume === 'number' ? Math.max(0, Math.min(1, parsed.soundVolume)) : 0.8
      const unreadChatCount = typeof parsed.unreadChatCount === 'number' ? parsed.unreadChatCount : 0
      const unreadNotificationsCount = typeof parsed.unreadNotificationsCount === 'number' ? parsed.unreadNotificationsCount : 0
      const notifications = Array.isArray(parsed.notifications) ? parsed.notifications : []
      const pinEnabled = typeof parsed.pinEnabled === 'boolean' ? parsed.pinEnabled : false
      const isDemo = typeof parsed.isDemo === 'boolean' ? parsed.isDemo : false

      return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        days: sortedDays,
        verifiedAchievements: Array.isArray(parsed.verifiedAchievements)
          ? sanitizeVerifiedAchievements(parsed.verifiedAchievements)
          : DEFAULT_STORE_STATE.verifiedAchievements,
        morningIntentions,
        morningFocusHistory,
        composerDraft,
        evidenceItems,
        evidenceFavorites,
        soundEnabled,
        soundVolume,
        unreadChatCount,
        unreadNotificationsCount,
        notifications,
        pinEnabled,
        isDemo,
        customEmojis: sanitizeCustomEmojis(parsed.customEmojis),
        dayReactions: sanitizeReactions(parsed.dayReactions),
        myReactions: sanitizeMyReactions(parsed.myReactions),
        comments: sanitizeComments(parsed.comments),
        profile: sanitizeProfile(parsed.profile),
        followingIds: sanitizeFollowingIds(parsed.followingIds),
        viewedStoryIds: sanitizeViewedStoryIds(parsed.viewedStoryIds),
        myStories: sanitizeMyStories(parsed.myStories),
        friendIds: sanitizeFriendIds(parsed.friendIds),
        incomingFriendRequests: sanitizeFriendRequestIds(
          parsed.incomingFriendRequests,
          []
        ),
        outgoingFriendRequests: sanitizeFriendRequestIds(
          parsed.outgoingFriendRequests,
          []
        ),
        dismissedSuggestions: sanitizeDismissedSuggestions(parsed.dismissedSuggestions),
        blockedUserIds: Array.isArray(parsed.blockedUserIds) ? parsed.blockedUserIds : [],
        activeCall: (parsed.activeCall && typeof parsed.activeCall === 'object' && 'sessionId' in parsed.activeCall) ? parsed.activeCall as any : null,
        exploreFollowingIds: sanitizeExploreFollowingIds(parsed.exploreFollowingIds),
        exploreLikedPosts: sanitizeExplorePostIds(parsed.exploreLikedPosts),
        exploreSavedPosts: sanitizeExplorePostIds(parsed.exploreSavedPosts),
        exploreRecentSearches: sanitizeExploreRecentSearches(parsed.exploreRecentSearches),
        chatThreads: sanitizeChatThreads(parsed.chatThreads, {}),
        chatActiveFriendId: sanitizeChatActiveFriendId(parsed.chatActiveFriendId),
        chatFolders: Array.isArray(parsed.chatFolders) && parsed.chatFolders.length > 0 ? parsed.chatFolders : DEFAULT_CHAT_FOLDERS,
        chatActiveFolderId: typeof parsed.chatActiveFolderId === 'string' ? parsed.chatActiveFolderId : 'all',
        chatTags: Array.isArray(parsed.chatTags) ? parsed.chatTags : [],
        chatSettings: parsed.chatSettings && typeof parsed.chatSettings === 'object' ? { ...DEFAULT_CHAT_SETTINGS, ...parsed.chatSettings } : DEFAULT_CHAT_SETTINGS,
        theme: sanitizeTheme(persistedApp.theme ?? parsed.theme),
        accent: sanitizeAccent(persistedApp.accent ?? parsed.accent),
        fontScale: sanitizeFontScale(persistedApp.fontScale ?? parsed.fontScale),
        feedDensity: sanitizeFeedDensity(persistedApp.feedDensity ?? parsed.feedDensity),
        security: sanitizeSecurityState(parsed.security),
        privacy: sanitizePrivacySettings(parsed.privacy),
        streak: sanitizeStreakSettings(parsed.streak),
        monthlyKpis: sanitizeMonthlyKpis(parsed.monthlyKpis),
        auth: sanitizeAuthState(parsed.auth),
        lastViewedFriendsFeedAt:
          typeof parsed.lastViewedFriendsFeedAt === 'string' && parsed.lastViewedFriendsFeedAt
            ? parsed.lastViewedFriendsFeedAt
            : null,
        lastViewedFollowingFeedAt:
          typeof parsed.lastViewedFollowingFeedAt === 'string' && parsed.lastViewedFollowingFeedAt
            ? parsed.lastViewedFollowingFeedAt
            : null,
        postedGroupDays: Array.isArray(parsed.postedGroupDays)
          ? parsed.postedGroupDays.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(-200)
          : [],
      }
    } catch {
      // Corrupt JSON: save recovery copy and return defaults
      const corruptKey = `${STORAGE_KEY}.corrupt.${Date.now()}`
      adapter.setItem(corruptKey, raw)
      console.warn(`Corrupt storage detected. Backup saved to ${corruptKey}`)
      return DEFAULT_STORE_STATE
    }
  } catch {
    return DEFAULT_STORE_STATE
  }
}

let pendingSaveState: OgonekStoreState | null = null
let pendingSaveTimer: ReturnType<typeof setTimeout> | null = null
let pendingAdapter: StorageAdapter = defaultStorageAdapter

const USER_LOCAL_CACHE_KEYS = [
  STORAGE_KEY,
  'ogonyok.v3.store',
  'ogonyok.v1',
  'pridegrat.v_final_v2',
  'ogonek_messenger_state',
  'priday_draft',
  'ogonek.draft.composer',
  'ogonek.offline_queue.v1',
  'ogonek.tour.completed',
  'ogonek:tour-completed',
  'ogonek.security.hint.v1',
]

const USER_LOCAL_CACHE_PREFIXES = ['ogonek_upgrade_', 'ogonek_legacy_']

/** Отменяет отложенную запись стора без сброса старых данных в storage */
export function cancelPendingSave(): void {
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer)
    pendingSaveTimer = null
  }
  pendingSaveState = null
}

/**
 * Полностью очищает пользовательские локальные кэши (черновики, офлайн-очередь,
 * снапшоты чатов и данных), НЕ трогая настройки темы и оформления (`ogonek.appearance.v1`).
 */
export function clearUserLocalCaches(options?: {
  includeAuthTokens?: boolean
  adapter?: StorageAdapter
}): void {
  const includeAuthTokens = Boolean(options?.includeAuthTokens)
  cancelPendingSave()

  const adapter = options?.adapter
  if (adapter) {
    for (const k of USER_LOCAL_CACHE_KEYS) {
      adapter.removeItem(k)
    }
  }

  if (typeof window === 'undefined') return

  try {
    for (const k of USER_LOCAL_CACHE_KEYS) {
      window.localStorage.removeItem(k)
    }
    const prefixMatches: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (!key) continue
      if (
        USER_LOCAL_CACHE_PREFIXES.some((p) => key.startsWith(p)) ||
        (includeAuthTokens && key.startsWith('sb-'))
      ) {
        prefixMatches.push(key)
      }
    }
    prefixMatches.forEach((k) => window.localStorage.removeItem(k))
  } catch {}

  try {
    window.sessionStorage.removeItem('priday_preloaded')
  } catch {}

  if (includeAuthTokens && typeof document !== 'undefined' && document.cookie) {
    try {
      document.cookie.split(';').forEach((c) => {
        const name = c.split('=')[0]?.trim()
        if (name && name.startsWith('sb-')) {
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
        }
      })
    } catch {}
  }
}

/**
 * Возвращает чистый пользовательский стейт при выходе или смене аккаунта,
 * сохраняя только локальные настройки темы/акцента/шрифта/звука.
 */
export function clearUserSessionData(state: OgonekStoreState): OgonekStoreState {
  return {
    ...DEFAULT_STORE_STATE,
    days: [],
    verifiedAchievements: [],
    morningIntentions: {},
    morningFocusHistory: {},
    composerDraft: null,
    evidenceItems: [],
    evidenceFavorites: [],
    unreadChatCount: 0,
    unreadNotificationsCount: 0,
    notifications: [],
    pinEnabled: false,
    dayReactions: {},
    myReactions: {},
    comments: {},
    profile: { ...DEFAULT_PROFILE },
    followingIds: [],
    viewedStoryIds: [],
    myStories: [],
    friendIds: [],
    incomingFriendRequests: [],
    outgoingFriendRequests: [],
    dismissedSuggestions: [],
    blockedUserIds: [],
    activeCall: null,
    exploreFollowingIds: [],
    exploreLikedPosts: [],
    exploreSavedPosts: [],
    exploreRecentSearches: [],
    chatThreads: {},
    chatActiveFriendId: null,
    chatTags: [],
    security: DEFAULT_SECURITY_STATE,
    privacy: DEFAULT_PRIVACY,
    streak: DEFAULT_STREAK_SETTINGS,
    monthlyKpis: [],
    auth: {
      ...DEFAULT_AUTH_STATE,
      accounts: [],
      activeAccountId: null,
      signedIn: false,
    },
    soundEnabled: state.soundEnabled ?? DEFAULT_STORE_STATE.soundEnabled,
    soundVolume: state.soundVolume ?? DEFAULT_STORE_STATE.soundVolume,
    theme: state.theme ?? DEFAULT_STORE_STATE.theme,
    accent: state.accent ?? DEFAULT_STORE_STATE.accent,
    fontScale: state.fontScale ?? DEFAULT_STORE_STATE.fontScale,
    feedDensity: state.feedDensity ?? DEFAULT_STORE_STATE.feedDensity,
  }
}

/** Принудительный сброс отложенного сохранения стора в localStorage */
export function flushPendingSave(): void {
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer)
    pendingSaveTimer = null
  }
  if (pendingSaveState) {
    saveStoreImmediate(pendingSaveState, pendingAdapter)
    pendingSaveState = null
  }
}

/** Немедленная синхронная запись стора в storage без debounce */
export function saveStoreImmediate(
  state: OgonekStoreState,
  adapter: StorageAdapter = defaultStorageAdapter
): void {
  try {
    // FIX BUG #2: Никогда не перезаписываем days в [] при сохранении!
    // Сохраняем актуальные дни как офлайн-кэш. При переполнении квоты (QuotaExceededError)
    // обрезаем до последних 100 дней, но никогда не пишем пустой массив [].
    let serialized: string
    try {
      serialized = JSON.stringify(state)
      adapter.setItem(STORAGE_KEY, serialized)
    } catch {
      // Фолбэк при нехватке места в localStorage: сначала обрезаем старые дни, СОХРАНЯЯ peerMeta и диалоги чатов
      try {
        const compactThreads = Object.fromEntries(
          Object.entries(state.chatThreads || {}).map(([k, t]) => [
            k,
            {
              ...t,
              messages: Array.isArray(t.messages) ? t.messages.slice(-25) : [],
            },
          ])
        )
        const compactState = {
          ...state,
          days: state.days.slice(0, 60),
          chatThreads: compactThreads,
        }
        serialized = JSON.stringify(compactState)
        adapter.setItem(STORAGE_KEY, serialized)
      } catch {
        // Если совсем нет места, сохраняем настройки и метаданные чатов без истории дней
        const { days: _unused, ...noDays } = state
        serialized = JSON.stringify(noDays)
        adapter.setItem(STORAGE_KEY, serialized)
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<OgonekStoreState>('ogonek-store-updated', { detail: state })
      )
    }
  } catch (err) {
    console.error('Failed to save store:', err)
  }
}

/**
 * ЭТАП 17: Debounced сохранение стора в localStorage (200мс).
 * Исключает блокировку основного потока сериализацией сотен дней на каждое нажатие клавиши.
 */
export function saveStore(
  state: OgonekStoreState,
  adapter: StorageAdapter = defaultStorageAdapter,
  immediate: boolean = false
): void {
  if (immediate) {
    flushPendingSave()
    saveStoreImmediate(state, adapter)
    return
  }

  pendingSaveState = state
  pendingAdapter = adapter

  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer)
  }

  pendingSaveTimer = setTimeout(() => {
    pendingSaveTimer = null
    if (pendingSaveState) {
      saveStoreImmediate(pendingSaveState, pendingAdapter)
      pendingSaveState = null
    }
  }, 200)
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => flushPendingSave())
  window.addEventListener('pagehide', () => flushPendingSave())
}

export function exportStoreAsJson(state: OgonekStoreState): string {
  const exportPayload = {
    ...state,
    exportedAt: new Date().toISOString(),
    generator: 'Ogonek Life Journal v2',
  }
  return JSON.stringify(exportPayload, null, 2)
}

export function validateAndImportJson(
  rawJson: string
): { success: true; data: OgonekStoreState } | { success: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>

    if (!parsed || typeof parsed !== 'object') {
      return { success: false, error: 'Файл не содержит корректный объект JSON' }
    }

    if (!Array.isArray(parsed.days)) {
      return { success: false, error: 'В файле отсутствует массив дней ("days")' }
    }

    const validatedDays: Day[] = (parsed.days as unknown[]).map((item, index) => {
      const d = item as Partial<Day>
      return {
        id: typeof d.id === 'number' ? d.id : index + 1,
        title: typeof d.title === 'string' ? d.title : 'Запись дня',
        tags: Array.isArray(d.tags)
          ? d.tags.filter((t): t is string => typeof t === 'string')
          : ['Для тебя'],
        prides: Array.isArray(d.prides)
          ? d.prides.map((p) => ({
              num: typeof p.num === 'string' ? p.num : '01',
              text: typeof p.text === 'string' ? p.text : '',
              scale: typeof p.scale === 'number' ? p.scale : 0,
              overcome: (typeof p.overcome === 'number' ? Math.min(3, Math.max(0, Math.round(p.overcome))) : 0) as 0 | 1 | 2 | 3,
              visibility: normalizeVisibility(p.visibility),
            }))
          : [],
        gratitudes: Array.isArray(d.gratitudes)
          ? d.gratitudes.map((g) => {
              if (typeof g === 'string') return g
              if (g && typeof g === 'object') {
                const obj = g as { num?: unknown; text?: unknown; rating?: unknown }
                if (typeof obj.text === 'string') {
                  return {
                    num: typeof obj.num === 'string' ? obj.num : undefined,
                    text: obj.text,
                    rating: typeof obj.rating === 'number' ? obj.rating : 10,
                  }
                }
              }
              return String(g || '')
            })
          : [],
        photos: Array.isArray(d.photos)
          ? d.photos.filter((p): p is string => typeof p === 'string')
          : undefined,
        dateISO: typeof d.dateISO === 'string' ? d.dateISO : undefined,
        status: d.status === 'missed' ? 'missed' : 'normal',
        visibility: normalizeVisibility(d.visibility),
      }
    })

    const validatedEvidence: EvidenceItem[] = Array.isArray(parsed.evidenceItems)
      ? (parsed.evidenceItems as unknown[]).map((ev, i) => {
          const e = ev as Partial<EvidenceItem>
          return {
            id: typeof e.id === 'string' ? e.id : `ev-${i + 1}`,
            date: typeof e.date === 'string' ? e.date : new Date().toLocaleDateString('ru-RU'),
            title: typeof e.title === 'string' ? e.title : 'Факт силы',
            description: typeof e.description === 'string' ? e.description : '',
            category: typeof e.category === 'string' ? e.category : 'Все',
            pinned: Boolean(e.pinned),
          }
        })
      : DEFAULT_STORE_STATE.evidenceItems

    const morningIntentions = (
      parsed.morningIntentions && typeof parsed.morningIntentions === 'object'
        ? parsed.morningIntentions
        : {}
    ) as Record<string, [string, string, string]>

    const importedHistoryRaw = sanitizeMorningFocusHistory(parsed.morningFocusHistory)
    const morningFocusHistory =
      Object.keys(importedHistoryRaw).length > 0
        ? importedHistoryRaw
        : migrateIntentionsToHistory(morningIntentions)

    const sortedValidated = (validatedDays.length > 0 ? validatedDays : DEFAULT_STORE_STATE.days).sort((a, b) => {
      const ta = a.dateISO ? new Date(a.dateISO).getTime() : a.id * 86400000
      const tb = b.dateISO ? new Date(b.dateISO).getTime() : b.id * 86400000
      return tb - ta
    })

    const state: OgonekStoreState = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      days: sortedValidated,
      verifiedAchievements: sanitizeVerifiedAchievements(parsed.verifiedAchievements),
      morningIntentions,
      morningFocusHistory,
      composerDraft: null,
      evidenceItems: validatedEvidence,
      evidenceFavorites: Array.isArray(parsed.evidenceFavorites)
        ? (parsed.evidenceFavorites as string[])
        : DEFAULT_STORE_STATE.evidenceFavorites,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      soundVolume: typeof parsed.soundVolume === 'number' ? Math.max(0, Math.min(1, parsed.soundVolume)) : 0.8,
      unreadChatCount: typeof parsed.unreadChatCount === 'number' ? parsed.unreadChatCount : 0,
      unreadNotificationsCount: typeof parsed.unreadNotificationsCount === 'number' ? parsed.unreadNotificationsCount : 0,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      pinEnabled: typeof parsed.pinEnabled === 'boolean' ? parsed.pinEnabled : false,
      isDemo: false,
      customEmojis: sanitizeCustomEmojis(parsed.customEmojis),
      dayReactions: sanitizeReactions(parsed.dayReactions),
      myReactions: sanitizeMyReactions(parsed.myReactions),
      comments: sanitizeComments(parsed.comments),
      profile: sanitizeProfile(parsed.profile),
      followingIds: sanitizeFollowingIds(parsed.followingIds),
      viewedStoryIds: sanitizeViewedStoryIds(parsed.viewedStoryIds),
      myStories: sanitizeMyStories(parsed.myStories),
      friendIds: sanitizeFriendIds(parsed.friendIds),
      incomingFriendRequests: sanitizeFriendRequestIds(
        parsed.incomingFriendRequests,
        DEFAULT_INCOMING_FRIEND_REQUEST_IDS
      ),
      outgoingFriendRequests: sanitizeFriendRequestIds(
        parsed.outgoingFriendRequests,
        DEFAULT_OUTGOING_FRIEND_REQUEST_IDS
      ),
      dismissedSuggestions: sanitizeDismissedSuggestions(parsed.dismissedSuggestions),
      blockedUserIds: Array.isArray(parsed.blockedUserIds) ? parsed.blockedUserIds : [],
      activeCall: (parsed.activeCall && typeof parsed.activeCall === 'object' && 'sessionId' in parsed.activeCall) ? parsed.activeCall as any : null,
      exploreFollowingIds: sanitizeExploreFollowingIds(parsed.exploreFollowingIds),
      exploreLikedPosts: sanitizeExplorePostIds(parsed.exploreLikedPosts),
      exploreSavedPosts: sanitizeExplorePostIds(parsed.exploreSavedPosts),
      exploreRecentSearches: sanitizeExploreRecentSearches(parsed.exploreRecentSearches),
      chatThreads: sanitizeChatThreads(parsed.chatThreads, {}),
      chatActiveFriendId: null,
      theme: sanitizeTheme(parsed.theme),
      accent: sanitizeAccent(parsed.accent),
      fontScale: sanitizeFontScale(parsed.fontScale),
      feedDensity: sanitizeFeedDensity(parsed.feedDensity),
      security: sanitizeSecurityState(parsed.security),
      privacy: sanitizePrivacySettings(parsed.privacy),
      streak: sanitizeStreakSettings(parsed.streak),
      monthlyKpis: sanitizeMonthlyKpis(parsed.monthlyKpis),
      auth: sanitizeAuthState(parsed.auth),
    }

    return { success: true, data: state }
  } catch {
    return { success: false, error: 'Синтаксическая ошибка в JSON файле' }
  }
}
