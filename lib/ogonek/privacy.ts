import type {
  InteractionAudience,
  PrivacySettings,
  ProfileVisibility,
  VisibilityLevel,
} from './types'

/* ══════════════════════════════════════════════════════════════════════════
   ПРИВАТНОСТЬ ПРОФИЛЯ
   Единый источник правды о том, кто видит профиль, кто может комментировать
   записи, находить в поиске/рейтинге и писать в чаты.
   Модуль не зависит от DOM: им пользуются и хранилище (валидация), и UI.
   ══════════════════════════════════════════════════════════════════════════ */

export const DEFAULT_PRIVACY: PrivacySettings = {
  profileVisibility: 'public',
  commentPolicy: 'everyone',
  chatPolicy: 'friends',
  whoCanFind: 'everyone',
  whoCanMessage: 'everyone',
  whoCanSeeOnline: 'friends',
  isHiddenFromSearch: false,
  allowMessagesFrom: 'everyone',
  allowGroupInvitesFrom: 'friends',
  showInLeaderboard: 'everyone',
  showStreakPublicly: true,
  showBadgesPublicly: true,
  showDifficultyLevelPublicly: true,
  searchableByUsername: true,
  hideFromLeaderboards: false,
  defaultDayVisibility: 'public',
  defaultGroupId: null,
  updatedAtISO: '2026-10-01T00:00:00.000Z',
}

export type ProfileVisibilityOption = {
  id: ProfileVisibility
  label: string
  shortLabel: string
  description: string
  /** Акцентный цвет иконки/бейджа */
  color: string
  /** Мини-иконка для карточки выбора */
  emoji: string
}

export const PROFILE_VISIBILITY_OPTIONS: ProfileVisibilityOption[] = [
  {
    id: 'public',
    label: 'Открытый профиль',
    shortLabel: 'Публичный',
    description: 'Летопись и гордости видят все участники Winlog в глобальной ленте',
    color: '#1d9bf0',
    emoji: '🌍',
  },
  {
    id: 'private',
    label: 'Закрытый аккаунт',
    shortLabel: 'Закрытый',
    description: 'Записи доступны только друзьям — незнакомцы видят лишь визитку',
    color: '#8b5cf6',
    emoji: '🔒',
  },
]

export type InteractionAudienceOption = {
  id: InteractionAudience
  label: string
  shortLabel: string
  description: string
  color: string
}

export const INTERACTION_AUDIENCE_OPTIONS: InteractionAudienceOption[] = [
  {
    id: 'everyone',
    label: 'Все участники',
    shortLabel: 'Все',
    description: 'Любой, кто видит запись, может оставить отклик',
    color: '#53d3a3',
  },
  {
    id: 'friends',
    label: 'Только друзья',
    shortLabel: 'Друзья',
    description: 'Взаимодействие доступно лишь кругу друзей',
    color: '#f5b942',
  },
  {
    id: 'nobody',
    label: 'Никто',
    shortLabel: 'Никто',
    description: 'Взаимодействие полностью выключено',
    color: '#e0245e',
  },
]

/** Безопасно приводит любое значение к типу аккаунта */
export function normalizeProfileVisibility(value: unknown): ProfileVisibility {
  return value === 'private' ? 'private' : 'public'
}

/** Безопасно приводит любое значение к аудитории взаимодействия */
export function normalizeAudience(value: unknown): InteractionAudience {
  return value === 'friends' || value === 'nobody' ? value : 'everyone'
}

/** Метаданные типа аккаунта (с фолбэком на «публичный») */
export function profileVisibilityMeta(level: ProfileVisibility): ProfileVisibilityOption {
  return (
    PROFILE_VISIBILITY_OPTIONS.find((o) => o.id === level) ?? PROFILE_VISIBILITY_OPTIONS[0]
  )
}

/** Метаданные аудитории взаимодействия (с фолбэком на «все») */
export function audienceMeta(audience: InteractionAudience): InteractionAudienceOption {
  return (
    INTERACTION_AUDIENCE_OPTIONS.find((o) => o.id === audience) ?? INTERACTION_AUDIENCE_OPTIONS[0]
  )
}

/** Короткая подпись политики: «Все», «Друзья» или «Никто» */
export function describeAudience(audience: InteractionAudience): string {
  return audienceMeta(audience).shortLabel
}

/** Валидирует и восстанавливает снимок приватности из хранилища */
export function sanitizePrivacySettings(value: unknown): PrivacySettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_PRIVACY }
  const v = value as Partial<PrivacySettings>
  const bool = (raw: unknown, fallback: boolean): boolean =>
    typeof raw === 'boolean' ? raw : fallback

  // Этап 2: глобальный поиск всегда открыт (скрытие профилей из поиска отключено)
  const whoCanFind: InteractionAudience = 'everyone'

  const rawMessagesAudience =
    v.allowMessagesFrom === 'everyone' || v.allowMessagesFrom === 'friends' || v.allowMessagesFrom === 'nobody'
      ? v.allowMessagesFrom
      : v.whoCanMessage === 'everyone' || v.whoCanMessage === 'friends' || v.whoCanMessage === 'nobody'
      ? v.whoCanMessage
      : v.chatPolicy === 'friends' || v.chatPolicy === 'nobody'
      ? v.chatPolicy
      : 'everyone'

  const whoCanMessage: InteractionAudience = rawMessagesAudience
  const allowMessagesFrom: InteractionAudience = rawMessagesAudience
  const allowGroupInvitesFrom: InteractionAudience =
    v.allowGroupInvitesFrom === 'nobody' || v.allowGroupInvitesFrom === 'everyone' || v.allowGroupInvitesFrom === 'friends'
      ? v.allowGroupInvitesFrom
      : 'friends'

  const showInLeaderboard: InteractionAudience =
    v.showInLeaderboard === 'everyone' || v.showInLeaderboard === 'friends' || v.showInLeaderboard === 'nobody'
      ? v.showInLeaderboard
      : v.hideFromLeaderboards === true
      ? 'nobody'
      : 'everyone'
  const hideFromLeaderboards = showInLeaderboard === 'nobody'

  const whoCanSeeOnline: InteractionAudience =
    v.whoCanSeeOnline === 'everyone' || v.whoCanSeeOnline === 'nobody' || v.whoCanSeeOnline === 'friends'
      ? v.whoCanSeeOnline
      : 'friends'

  const defaultDayVisibility: VisibilityLevel =
    v.defaultDayVisibility === 'private' ||
    v.defaultDayVisibility === 'friends' ||
    v.defaultDayVisibility === 'group' ||
    v.defaultDayVisibility === 'public'
      ? v.defaultDayVisibility
      : 'public'

  return {
    profileVisibility: normalizeProfileVisibility(v.profileVisibility),
    commentPolicy: normalizeAudience(v.commentPolicy),
    chatPolicy: normalizeAudience(v.chatPolicy),
    whoCanFind,
    whoCanMessage,
    whoCanSeeOnline,
    isHiddenFromSearch: false,
    allowMessagesFrom,
    allowGroupInvitesFrom,
    showInLeaderboard,
    showStreakPublicly: bool(v.showStreakPublicly, DEFAULT_PRIVACY.showStreakPublicly),
    showBadgesPublicly: bool(v.showBadgesPublicly, DEFAULT_PRIVACY.showBadgesPublicly),
    showDifficultyLevelPublicly: bool(v.showDifficultyLevelPublicly, DEFAULT_PRIVACY.showDifficultyLevelPublicly ?? true),
    searchableByUsername: true,
    hideFromLeaderboards,
    defaultDayVisibility,
    defaultGroupId:
      defaultDayVisibility === 'group' && typeof v.defaultGroupId === 'string' && v.defaultGroupId
        ? v.defaultGroupId
        : typeof v.defaultGroupId === 'string' && v.defaultGroupId
        ? v.defaultGroupId
        : null,
    updatedAtISO:
      typeof v.updatedAtISO === 'string' && v.updatedAtISO
        ? v.updatedAtISO
        : DEFAULT_PRIVACY.updatedAtISO,
  }
}

/**
 * Уровень открытости профиля 0..100 — используется для «кольца приватности»
 * в интерфейсе. Чем приватнее настройки, тем выше защищённость.
 */
export function evaluatePrivacyScore(privacy: PrivacySettings): {
  percent: number
  level: 'open' | 'balanced' | 'closed'
  label: string
} {
  let score = 0
  // Тип аккаунта — самый весомый фактор
  score += privacy.profileVisibility === 'private' ? 40 : 0

  const audienceWeight: Record<InteractionAudience, number> = {
    everyone: 0,
    friends: 10,
    nobody: 15,
  }
  score += audienceWeight[privacy.commentPolicy]
  score += audienceWeight[privacy.allowMessagesFrom ?? privacy.chatPolicy]
  score += privacy.showStreakPublicly ? 0 : 8
  score += privacy.showBadgesPublicly ? 0 : 7
  score += privacy.isHiddenFromSearch || !privacy.searchableByUsername ? 10 : 0
  score += privacy.hideFromLeaderboards ? 10 : 0
  score += privacy.allowGroupInvitesFrom === 'nobody' ? 5 : 0

  const percent = Math.max(4, Math.min(100, score))
  const level = percent >= 70 ? 'closed' : percent >= 35 ? 'balanced' : 'open'
  const label =
    level === 'closed' ? 'Максимум приватности' : level === 'balanced' ? 'Умный баланс' : 'Открыт миру'
  return { percent, level, label }
}

/** Человекочитаемая сводка приватности для уведомлений */
export function buildPrivacySummary(privacy: PrivacySettings): string {
  const type = profileVisibilityMeta(privacy.profileVisibility).shortLabel
  return `${type} · коммент: ${describeAudience(privacy.commentPolicy)} · чат: ${describeAudience(privacy.chatPolicy)}`
}

export type PrivacyProfileLike = {
  id?: string | null
  is_anonymous?: boolean | null
  is_hidden_from_search?: boolean | null
  who_can_find?: string | null
  who_can_message?: string | null
  who_can_see_online?: string | null
  allow_messages_from?: string | null
  allow_group_invites_from?: string | null
  show_in_leaderboard?: string | null
  in_leaderboard?: boolean | null
  default_visibility?: string | null
  default_day_visibility?: string | null
  privacy?: Record<string, any> | null
}

/** Глобальный поиск открыт для всех (скрытия профиля из поиска больше нет) */
export function resolveWhoCanFind(_profile: PrivacyProfileLike | null | undefined): InteractionAudience {
  return 'everyone'
}

/** Скрытие из глобального поиска отключено: видимость регулируется только ЧС (`public.blocks`) */
export function isProfileHiddenFromSearch(_profile: PrivacyProfileLike | null | undefined): boolean {
  return false
}

/** Каждый зарегистрированный пользователь виден в глобальном поиске, если нет взаимной блокировки */
export function canFindProfileInSearch(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend?: boolean
  isBlocked?: boolean
}): boolean {
  const { viewerId, targetProfile, isBlocked = false } = input
  if (!targetProfile || isBlocked) return false
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) return true
  return true
}

/** Скрывает ли профиль личные записи/подробности от не-друзей (закрытый/приватный аккаунт) */
export function isProfilePrivateForViewer(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend: boolean
}): boolean {
  const { viewerId, targetProfile, isMutualFriend } = input
  if (!targetProfile) return false
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) return false
  if (isMutualFriend) return false

  const defVis =
    targetProfile.default_visibility ??
    targetProfile.default_day_visibility ??
    targetProfile.privacy?.defaultDayVisibility
  return (
    targetProfile.is_anonymous === true ||
    targetProfile.privacy?.is_anonymous === true ||
    targetProfile.privacy?.profileVisibility === 'private' ||
    defVis === 'private'
  )
}

/** Видит ли viewerId стрик профиля targetProfile */
export function canSeeStreakForViewer(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend: boolean
}): boolean {
  const { viewerId, targetProfile, isMutualFriend } = input
  if (!targetProfile) return true
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) return true
  if (isMutualFriend) {
    return targetProfile.privacy?.showStreakPublicly !== false
  }
  if (isProfilePrivateForViewer({ viewerId, targetProfile, isMutualFriend })) {
    return false
  }
  return targetProfile.privacy?.showStreakPublicly !== false
}

/** Возвращает политику участия в рейтинге ('everyone' | 'friends' | 'nobody') */
export function resolveShowInLeaderboard(profile: PrivacyProfileLike | null | undefined): InteractionAudience {
  if (!profile) return 'everyone'
  if (profile.is_anonymous === true || profile.privacy?.is_anonymous === true) return 'nobody'
  const candidate = profile.show_in_leaderboard ?? profile.privacy?.showInLeaderboard
  if (candidate === 'nobody' || candidate === 'friends' || candidate === 'everyone') {
    return candidate
  }
  if (profile.in_leaderboard === false || profile.privacy?.hideFromLeaderboards === true) {
    return 'nobody'
  }
  return 'everyone'
}

/** Может ли viewerId видеть targetProfile в рейтинге */
export function canSeeInLeaderboard(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend: boolean
}): boolean {
  const { viewerId, targetProfile, isMutualFriend } = input
  if (!targetProfile) return false
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) {
    return resolveShowInLeaderboard(targetProfile) !== 'nobody'
  }
  const policy = resolveShowInLeaderboard(targetProfile)
  if (policy === 'nobody') return false
  if (policy === 'friends') return isMutualFriend
  return true
}

/** Возвращает политику видимости онлайн-статуса */
export function resolveWhoCanSeeOnline(profile: PrivacyProfileLike | null | undefined): InteractionAudience {
  if (!profile) return 'friends'
  const candidate = profile.who_can_see_online ?? profile.privacy?.whoCanSeeOnline
  if (candidate === 'everyone' || candidate === 'friends' || candidate === 'nobody') {
    return candidate
  }
  return 'friends'
}

/** Может ли viewerId видеть статус «в сети» targetProfile */
export function canSeeOnlineStatus(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend: boolean
}): boolean {
  const { viewerId, targetProfile, isMutualFriend } = input
  if (!targetProfile) return true
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) return true
  const policy = resolveWhoCanSeeOnline(targetProfile)
  if (policy === 'nobody') return false
  if (policy === 'friends') return isMutualFriend
  return true
}

/** Возвращает политику входящих личных сообщений профиля */
export function resolveAllowMessagesFrom(profile: PrivacyProfileLike | null | undefined): InteractionAudience {
  if (!profile) return 'everyone'
  const candidate =
    profile.allow_messages_from ??
    profile.who_can_message ??
    profile.privacy?.allowMessagesFrom ??
    profile.privacy?.whoCanMessage
  if (candidate === 'nobody' || candidate === 'friends' || candidate === 'everyone') {
    return candidate
  }
  return 'everyone'
}

/** Возвращает политику приглашений в группы профиля */
export function resolveAllowGroupInvitesFrom(profile: PrivacyProfileLike | null | undefined): InteractionAudience {
  if (!profile) return 'friends'
  const candidate = profile.allow_group_invites_from ?? profile.privacy?.allowGroupInvitesFrom
  if (candidate === 'nobody' || candidate === 'everyone' || candidate === 'friends') {
    return candidate
  }
  return 'friends'
}

export type MessageRequestStatus = 'none' | 'pending' | 'accepted' | 'rejected'

export type MessagePermissionResult = {
  allowed: boolean
  canRequest: boolean
  blocked?: boolean
  pending?: boolean
  mode: 'direct' | 'request_required' | 'pending_outgoing' | 'blocked'
  policy: InteractionAudience
  reason?: string
}

/** Проверяет, может ли viewerId написать личное сообщение targetProfile или отправить запрос на переписку */
export function canMessageUser(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend: boolean
  messageRequestStatus?: MessageRequestStatus | null
  isBlocked?: boolean
}): MessagePermissionResult {
  const {
    viewerId,
    targetProfile,
    isMutualFriend,
    messageRequestStatus = 'none',
    isBlocked = false,
  } = input
  const policy = resolveAllowMessagesFrom(targetProfile)

  if (isBlocked) {
    return {
      allowed: false,
      canRequest: false,
      blocked: true,
      mode: 'blocked',
      policy,
      reason: 'Пользователь недоступен',
    }
  }
  if (!targetProfile) {
    return { allowed: true, canRequest: false, mode: 'direct', policy: 'everyone' }
  }
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) {
    return { allowed: true, canRequest: false, mode: 'direct', policy: 'everyone' }
  }
  if (isMutualFriend || messageRequestStatus === 'accepted' || policy === 'everyone') {
    return { allowed: true, canRequest: false, mode: 'direct', policy }
  }
  if (messageRequestStatus === 'pending') {
    return {
      allowed: false,
      canRequest: false,
      pending: true,
      mode: 'pending_outgoing',
      policy,
      reason: 'Запрос отправлен · ждём ответа',
    }
  }

  return {
    allowed: false,
    canRequest: true,
    mode: 'request_required',
    policy,
    reason:
      policy === 'nobody'
        ? 'Отправь запрос на переписку — после одобрения вы сможете общаться свободно.'
        : 'У пользователя ограничены входящие сообщения — отправь запрос на переписку.',
  }
}

/** Проверяет, можно ли добавить targetProfile в групповой чат */
export function canInviteUserToGroup(input: {
  viewerId?: string | null
  targetProfile: PrivacyProfileLike | null | undefined
  isMutualFriend: boolean
}): { allowed: boolean; reason?: string } {
  const { viewerId, targetProfile, isMutualFriend } = input
  if (!targetProfile) {
    return { allowed: false, reason: 'Профиль не найден' }
  }
  if (viewerId && targetProfile.id && viewerId === targetProfile.id) {
    return { allowed: false, reason: 'Нельзя пригласить самого себя' }
  }
  const policy = resolveAllowGroupInvitesFrom(targetProfile)
  if (policy === 'nobody') {
    return {
      allowed: false,
      reason: 'Пользователь запретил добавлять себя в группы в настройках приватности',
    }
  }
  if (policy === 'friends' && !isMutualFriend) {
    return {
      allowed: false,
      reason: 'Добавлять этого пользователя в группы могут только друзья (нужна взаимная подписка)',
    }
  }
  return { allowed: true }
}
