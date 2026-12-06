import { getSupabase } from './client.ts'
import { canChangeLevel, evaluateDayClosing, getTargetDayForNewEntry, type DiaryDayRecord, type EntryType } from '../ogonek/diary-engine.ts'
import { extractCalendarDateKey, formatShortDateRuFromKey, getLocalTodayDateKey } from '../ogonek/calendar-date.ts'
import {
  canFindProfileInSearch,
  canSeeStreakForViewer,
  isProfileHiddenFromSearch,
  isProfilePrivateForViewer,
  resolveAllowGroupInvitesFrom,
  resolveAllowMessagesFrom,
  resolveShowInLeaderboard,
  resolveWhoCanFind,
  resolveWhoCanSeeOnline,
} from '../ogonek/privacy.ts'
import {
  buildPridayFollowText,
  buildPridayMutualText,
  mapOfficialBroadcastToChatMessage,
  mapPridayRecordToChatMessage,
} from '../ogonek/priday-system-chat.ts'
import {
  extractDayNumberFromTarget,
  parsePostAuthorIdFromTarget,
  legacyTargetFromScoped,
} from '../ogonek/comments.ts'
import { getInitials } from '../ogonek/initials.ts'
import { normalizeTelegramPrefs, type TelegramPrefs } from '../ogonek/telegram-prefs.ts'
import type {
  ChatMessage,
  Comment,
  CommentReactionSummary,
  StoryCanvasData,
  StoryComment,
  StoryEngagementSummary,
  StoryEngagementUser,
} from '../ogonek/types.ts'
import type { FriendFeedPost } from '../ogonek/social.ts'

let apiRealtimeSeq = 0

function nextRealtimeChannelName(prefix: string): string {
  apiRealtimeSeq += 1
  return `${prefix}-${Date.now().toString(36)}-${apiRealtimeSeq}`
}

function safeRemoveRealtimeChannel(supabase: any, channel: any): void {
  if (!supabase || !channel) return
  try {
    void supabase.removeChannel(channel)
  } catch {}
}

function fireTelegramEventNotification(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return
  const supabase = getSupabase()
  if (!supabase) return
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      if (!token) return
      await fetch('/api/telegram/notify-event', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      }).catch(() => {})
    } catch {}
  })()
}

export interface ProfileRecord {
  id: string
  username: string
  display_name: string
  avatar_url?: string | null
  avatar_image?: string | null
  banner_image?: string | null
  cover_url?: string | null
  banner_preset?: string | null
  bio?: string | null
  country?: string | null
  city?: string | null
  website?: string | null
  phone?: string | null
  invite_code?: string | null
  username_changed_at?: string | null
  level?: number
  difficulty_level?: number
  level_changes_used?: number
  level_changed_at?: string
  timezone?: string
  telegram_chat_id?: string | null
  telegram_username?: string | null
  telegram_prefs?: TelegramPrefs | null
  telegram_reminder_time?: string | null
  telegram_reminder_enabled?: boolean
  reminder_times?: string[]
  in_leaderboard?: boolean
  show_in_leaderboard?: 'everyone' | 'friends' | 'nobody'
  streak?: number
  streak_count?: number
  total_prides?: number
  total_gratitudes?: number
  is_anonymous?: boolean
  privacy?: { is_anonymous?: boolean; [key: string]: any }
  settings?: { level?: number; [key: string]: any }
  age?: number | null
  verified?: boolean
  tour_completed?: boolean
  onboarding_completed?: boolean
  subscription_tier?: 'free' | 'premium' | 'ultra'
  avatar_color?: string | null
  who_can_find?: 'everyone' | 'friends' | 'nobody'
  who_can_message?: 'everyone' | 'friends' | 'nobody'
  who_can_see_online?: 'everyone' | 'friends' | 'nobody'
  default_visibility?: 'private' | 'friends' | 'group' | 'public'
  default_day_visibility?: 'private' | 'friends' | 'group' | 'public'
  default_group_id?: string | null
  is_hidden_from_search?: boolean
  allow_messages_from?: 'everyone' | 'friends' | 'nobody'
  allow_group_invites_from?: 'everyone' | 'friends' | 'nobody'
  last_seen_at?: string | null
  created_at?: string
  updated_at?: string
}

/**
 * Единый маппер строки profiles из Supabase
 * Обязательно считывает level из level или settings->level
 */
export function mapProfileRecord(row: any): ProfileRecord {
  const userLevel =
    (typeof row.level === 'number' && row.level > 0 ? row.level : null) ??
    (typeof row.settings?.level === 'number' && row.settings.level > 0 ? row.settings.level : null) ??
    (typeof row.difficulty_level === 'number' && row.difficulty_level > 0 ? row.difficulty_level : null) ??
    (row.level ? Number(row.level) : null) ??
    (row.settings?.level ? Number(row.settings.level) : null) ??
    (row.difficulty_level ? Number(row.difficulty_level) : null) ??
    1

  const resolvedStreak = Math.max(
    typeof row.streak_count === 'number' ? row.streak_count : (Number(row.streak_count) || 0),
    typeof row.streak === 'number' ? row.streak : (Number(row.streak) || 0)
  )

  return {
    ...row,
    level: userLevel,
    difficulty_level: userLevel,
    subscription_tier:
      row.subscription_tier === 'premium' || row.subscription_tier === 'ultra'
        ? row.subscription_tier
        : 'free',
    avatar_url: row.avatar_image || row.avatar_url || null,
    avatar_image: row.avatar_image || row.avatar_url || null,
    banner_image: row.banner_image || row.cover_url || null,
    cover_url: row.cover_url || row.banner_image || null,
    banner_preset: row.banner_preset || 'night-peaks',
    country: row.country || row.privacy?.country || '',
    city: row.city || '',
    website: row.website || '',
    phone: row.phone ?? row.privacy?.phone ?? null,
    invite_code: row.invite_code ?? null,
    username_changed_at: row.username_changed_at ?? row.settings?.username_changed_at ?? null,
    level_changes_used: Number(row.level_changes_used ?? row.settings?.level_changes_used ?? 0) || 0,
    telegram_chat_id: row.telegram_chat_id ?? row.privacy?.telegram_chat_id ?? null,
    telegram_username: row.telegram_username ?? null,
    telegram_prefs: normalizeTelegramPrefs(row.telegram_prefs ?? row.privacy?.telegram_prefs, row.privacy),
    telegram_reminder_time: row.telegram_reminder_time ?? row.privacy?.telegram_reminder_time ?? '21:00',
    telegram_reminder_enabled: Boolean(row.telegram_reminder_enabled ?? row.privacy?.telegram_reminder_enabled),
    timezone: row.timezone ?? null,
    age: typeof row.age === 'number' ? row.age : (row.privacy?.age ? Number(row.privacy.age) : null),
    verified: Boolean(row.verified),
    streak: resolvedStreak,
    streak_count: resolvedStreak,
    is_anonymous: row.is_anonymous === true || row.privacy?.is_anonymous === true,
    who_can_find: resolveWhoCanFind(row),
    who_can_see_online: resolveWhoCanSeeOnline(row),
    show_in_leaderboard: resolveShowInLeaderboard(row),
    is_hidden_from_search: isProfileHiddenFromSearch(row),
    allow_messages_from: resolveAllowMessagesFrom(row),
    allow_group_invites_from: resolveAllowGroupInvitesFrom(row),
    default_visibility: row.default_visibility || row.default_day_visibility || row.privacy?.defaultDayVisibility || 'public',
    default_day_visibility: row.default_visibility || row.default_day_visibility || row.privacy?.defaultDayVisibility || 'public',
    default_group_id: row.default_group_id ?? row.privacy?.defaultGroupId ?? null,
    last_seen_at: row.last_seen_at || null,
    tour_completed: row.tour_completed === true || row.settings?.tour_completed === true,
    onboarding_completed:
      row.onboarding_completed === true ||
      row.settings?.onboarding_completed === true ||
      row.privacy?.onboarding_completed === true ||
      row.tour_completed === true ||
      row.settings?.tour_completed === true,
  } as ProfileRecord
}

export interface DayRecord {
  id: string
  user_id: string
  day_number: number
  day_date: string
  closed_at: string | null
  created_at: string
  entries?: EntryRecord[]
}

export interface EntryRecord {
  id: string
  user_id: string
  day_id: string
  type: EntryType
  num?: string
  text: string
  score?: number | null
  ai_comment?: string | null
  overcome?: number
  tags?: string[]
  visibility: 'public' | 'friends' | 'private'
  created_at: string
}

export interface PostRecord {
  id: string
  user_id: string
  entry_id?: string | null
  text: string
  type: 'pride' | 'gratitude'
  visibility: 'public' | 'friends' | 'private'
  score?: number | null
  ai_comment?: string | null
  created_at: string
  author?: ProfileRecord
  reactions?: Array<{ emoji: string; count: number; userReacted: boolean }>
}

export const FALLBACK_SEED_PROFILES: ProfileRecord[] = [
  {
    id: 'ilonmusk-seed',
    username: 'ilonmusk',
    display_name: 'Илон Маск',
    bio: 'Founder SpaceX & Tesla. Строю марсианский флот и фиксирую победы дня.',
    city: 'Austin',
    avatar_url: '/author-avatar.png',
    avatar_image: '/author-avatar.png',
    streak_count: 0,
    streak: 0,
    total_prides: 0,
    total_gratitudes: 0,
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: '2025-01-01T00:00:00.000Z',
    is_anonymous: false,
    settings: { level: 1 },
    level: 1,
    difficulty_level: 1,
  },
  {
    id: 'cernavation-seed',
    username: 'cernavation',
    display_name: 'Alexei Cerna',
    bio: 'Создатель Winlog. Дисциплина и летопись побед.',
    city: 'Москва',
    avatar_url: '/author-avatar.png',
    avatar_image: '/author-avatar.png',
    streak_count: 720,
    streak: 720,
    total_prides: 3600,
    total_gratitudes: 3600,
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: '2025-01-01T00:00:00.000Z',
    is_anonymous: false,
    settings: { level: 5 },
    level: 5,
    difficulty_level: 5,
  },
]

/** Внутрисессионный кэш загруженных профилей (чтобы списки/чаты не мигали на 'Собеседник') */
const profileMemoryCache = new Map<string, ProfileRecord>()

export function cacheProfileRecord(profile: ProfileRecord | null | undefined): ProfileRecord | null {
  if (!profile || !profile.id) return profile ?? null
  profileMemoryCache.set(profile.id, profile)
  if (profile.username) {
    profileMemoryCache.set(`@${profile.username.toLowerCase().replace(/^@/, '')}`, profile)
  }
  return profile
}

export function getCachedProfileSync(userIdOrUsername?: string | null): ProfileRecord | null {
  if (!userIdOrUsername) return null
  const clean = userIdOrUsername.trim()
  return (
    profileMemoryCache.get(clean) ||
    profileMemoryCache.get(`@${clean.toLowerCase().replace(/^@/, '')}`) ||
    null
  )
}

export function clearProfileMemoryCache() {
  profileMemoryCache.clear()
}

/**
 * Получить профиль пользователя по id или username
 */
export async function getProfile(userIdOrUsername: string): Promise<ProfileRecord | null> {
  const supabase = getSupabase()
  const clean = userIdOrUsername.trim()
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)
  if (supabase) {
    if (isUuid) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', clean)
        .maybeSingle()
      if (!error && data) return cacheProfileRecord(mapProfileRecord(data))
    } else {
      const cleanUsername = clean.replace(/^@+/, '')
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('username', cleanUsername)
        .maybeSingle()
      if (!error && data) return cacheProfileRecord(mapProfileRecord(data))
      const escaped = cleanUsername.replace(/[\\%_]/g, (m) => `\\${m}`)
      const fallbackRes = await supabase
        .from('profiles')
        .select('*')
        .ilike('username', escaped)
        .limit(1)
        .maybeSingle()
      if (!fallbackRes.error && fallbackRes.data) {
        return cacheProfileRecord(mapProfileRecord(fallbackRes.data))
      }
    }
    return getCachedProfileSync(clean)
  }

  const cleanUser = clean.replace(/^@+/, '').toLowerCase()
  const fallback = FALLBACK_SEED_PROFILES.find(
    (p) => p.id === clean || p.username.toLowerCase() === cleanUser
  )
  return fallback ?? null
}

export async function getProfilesByIds(userIds: string[]): Promise<Record<string, ProfileRecord>> {
  const supabase = getSupabase()
  const cleanUuids = Array.from(
    new Set(
      userIds.filter((id) =>
        typeof id === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      )
    )
  )
  if (!supabase || cleanUuids.length === 0) return {}

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .in('id', cleanUuids)

    if (error || !Array.isArray(data)) return {}
    const map: Record<string, ProfileRecord> = {}
    for (const row of data as any[]) {
      const mapped = cacheProfileRecord(mapProfileRecord(row))
      if (mapped) map[mapped.id] = mapped
    }
    return map
  } catch {
    return {}
  }
}

export const getProfileById = getProfile
export const fetchProfile = getProfile

/**
 * Поиск профилей по нику или имени напрямую в Supabase public.profiles
 */
async function getMutualFriendIdsSet(
  supabase: NonNullable<ReturnType<typeof getSupabase>>,
  viewerId: string | undefined
): Promise<Set<string>> {
  const mutualSet = new Set<string>()
  if (!supabase || !viewerId || !UUID_REGEX.test(viewerId)) return mutualSet
  try {
    const [{ data: outRows }, { data: inRows }] = await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', viewerId),
      supabase.from('follows').select('follower_id').eq('following_id', viewerId),
    ])
    const followingSet = new Set<string>((outRows || []).map((r: any) => String(r.following_id)))
    for (const r of inRows || []) {
      const fid = String((r as any).follower_id)
      if (followingSet.has(fid)) mutualSet.add(fid)
    }
  } catch {}
  return mutualSet
}

async function getBlockedUserIdsSet(supabase: any, viewerId?: string | null): Promise<Set<string>> {
  const blocked = new Set<string>()
  if (!supabase || !viewerId || !UUID_REGEX.test(viewerId)) return blocked
  try {
    const [{ data: myBlocks }, { data: blockedMe }] = await Promise.all([
      supabase.from('blocks').select('blocked_id').eq('blocker_id', viewerId),
      supabase.from('blocks').select('blocker_id').eq('blocked_id', viewerId),
    ])
    for (const r of myBlocks || []) {
      if ((r as any).blocked_id) blocked.add(String((r as any).blocked_id))
    }
    for (const r of blockedMe || []) {
      if ((r as any).blocker_id) blocked.add(String((r as any).blocker_id))
    }
  } catch {}
  return blocked
}

function sanitizeProfileForSearchResult(
  mapped: ProfileRecord,
  rawRow: any,
  viewerId: string | null,
  isMutualFriend: boolean
): ProfileRecord {
  const isPrivate = isProfilePrivateForViewer({
    viewerId,
    targetProfile: rawRow,
    isMutualFriend,
  })
  const showStreak = canSeeStreakForViewer({
    viewerId,
    targetProfile: rawRow,
    isMutualFriend,
  })
  if (!isPrivate && showStreak) return mapped
  return {
    ...mapped,
    bio: isPrivate ? '' : mapped.bio,
    city: isPrivate ? '' : mapped.city,
    country: isPrivate ? '' : mapped.country,
    streak: showStreak ? mapped.streak : 0,
    streak_count: showStreak ? mapped.streak_count : 0,
  }
}

export async function searchProfiles(query: string, currentUserIdOrUsername?: string): Promise<ProfileRecord[]> {
  const searchQuery = query.trim().replace(/^@+/, '')
  const qLower = searchQuery.toLowerCase()
  const spaceless = qLower.replace(/\s+/g, '')
  const words = qLower.split(/\s+/).filter(Boolean)
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentUserIdOrUsername || '')

  const results: ProfileRecord[] = []
  const supabase = getSupabase()

  if (supabase) {
    if (!searchQuery) return getRecentProfiles(20, currentUserIdOrUsername)
    try {
      let orClause = `username.ilike.%${searchQuery}%,display_name.ilike.%${searchQuery}%`
      if (spaceless && spaceless !== qLower) {
        orClause += `,username.ilike.%${spaceless}%,display_name.ilike.%${spaceless}%`
      }
      for (const w of words) {
        if (w.length >= 3) {
          orClause += `,username.ilike.%${w}%,display_name.ilike.%${w}%`
        }
      }

      const [profilesRes, mutualSet, blockedSet] = await Promise.all([
        supabase
          .from('profiles')
          .select('*')
          .or(orClause)
          .limit(30),
        isUuid ? getMutualFriendIdsSet(supabase, currentUserIdOrUsername) : Promise.resolve(new Set<string>()),
        isUuid ? getBlockedUserIdsSet(supabase, currentUserIdOrUsername) : Promise.resolve(new Set<string>()),
      ])

      const { data, error } = profilesRes
      if (!error && Array.isArray(data)) {
        for (const row of data as any[]) {
          if (currentUserIdOrUsername) {
            if (isUuid && row.id === currentUserIdOrUsername) continue
            if (!isUuid && row.username?.toLowerCase() === currentUserIdOrUsername.toLowerCase()) continue
          }
          if (
            !canFindProfileInSearch({
              viewerId: isUuid ? currentUserIdOrUsername : null,
              targetProfile: row,
              isBlocked: blockedSet.has(String(row.id)),
            })
          ) {
            continue
          }

          const mapped = mapProfileRecord(row)
          results.push(
            sanitizeProfileForSearchResult(
              mapped,
              row,
              isUuid ? (currentUserIdOrUsername ?? null) : null,
              mutualSet.has(String(row.id))
            )
          )
        }
      }
    } catch {}
  }

  if (!supabase && results.length === 0 && searchQuery && typeof window !== 'undefined') {
    try {
      const sp = new URLSearchParams({ q: searchQuery })
      if (isUuid && currentUserIdOrUsername) sp.set('viewerId', currentUserIdOrUsername)
      const res = await fetch(`/api/friends/search?${sp.toString()}`)
      if (res.ok) {
        const payload = await res.json()
        if (Array.isArray(payload?.users)) {
          for (const u of payload.users) {
            const isPriv = Boolean(u.isPrivate)
            const mapped: ProfileRecord = {
              id: u.id,
              username: u.username || 'user',
              display_name: u.displayName || `@${u.username || 'user'}`,
              avatar_url: u.avatarUrl || null,
              avatar_image: u.avatarUrl || null,
              bio: isPriv ? '' : u.bio || '',
              city: isPriv ? '' : u.city || '',
              streak: u.streakHidden || isPriv ? 0 : Number(u.streak ?? 0),
              streak_count: u.streakHidden || isPriv ? 0 : Number(u.streak ?? 0),
              verified: Boolean(u.verified),
              level: Number(u.difficultyLevel || 1),
              difficulty_level: Number(u.difficultyLevel || 1),
              is_anonymous: Boolean(u.isAnonymous),
              allow_messages_from: u.allowMessagesFrom || 'everyone',
              who_can_message: u.allowMessagesFrom || 'everyone',
              who_can_find: 'everyone',
              is_hidden_from_search: false,
              last_seen_at: u.lastSeenAt || null,
              privacy: {
                profileVisibility: isPriv ? 'private' : 'public',
                showStreakPublicly: !u.streakHidden,
                allowMessagesFrom: u.allowMessagesFrom || 'everyone',
              },
            }
            cacheProfileRecord(mapped)
            results.push(mapped)
          }
          if (results.length > 0) {
            return results
          }
        }
      }
    } catch {}
  }

  if (!supabase && results.length === 0 && searchQuery) {
    for (const seed of FALLBACK_SEED_PROFILES) {
      const uName = seed.username.toLowerCase()
      const dName = seed.display_name.toLowerCase()
      if (
        uName.includes(qLower) ||
        dName.includes(qLower) ||
        (spaceless && (uName.includes(spaceless) || dName.replace(/\s+/g, '').includes(spaceless))) ||
        (words.length > 1 && words.every((w) => uName.includes(w) || dName.includes(w)))
      ) {
        if (currentUserIdOrUsername) {
          if (isUuid && seed.id === currentUserIdOrUsername) continue
          if (!isUuid && seed.username?.toLowerCase() === currentUserIdOrUsername.toLowerCase()) continue
        }
        results.push(seed)
      }
    }
  }

  return results
}

/**
 * Получение последних активных реальных пользователей из базы Supabase
 */
export async function getRecentProfiles(limit = 30, currentUserIdOrUsername?: string): Promise<ProfileRecord[]> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentUserIdOrUsername || '')
  const results: ProfileRecord[] = []
  const supabase = getSupabase()

  if (supabase) {
    try {
      let q = supabase
        .from('profiles')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(limit + 12)

      if (currentUserIdOrUsername && isUuid) {
        q = q.neq('id', currentUserIdOrUsername)
      }

      const [profilesRes, mutualSet, blockedSet] = await Promise.all([
        q,
        isUuid ? getMutualFriendIdsSet(supabase, currentUserIdOrUsername) : Promise.resolve(new Set<string>()),
        isUuid ? getBlockedUserIdsSet(supabase, currentUserIdOrUsername) : Promise.resolve(new Set<string>()),
      ])

      const { data, error } = profilesRes
      if (!error && Array.isArray(data)) {
        for (const row of data as any[]) {
          if (currentUserIdOrUsername && !isUuid) {
            if (row.username?.toLowerCase() === currentUserIdOrUsername.toLowerCase()) continue
          }
          if (
            !canFindProfileInSearch({
              viewerId: isUuid ? currentUserIdOrUsername : null,
              targetProfile: row,
              isBlocked: blockedSet.has(String(row.id)),
            })
          ) {
            continue
          }

          const mapped = mapProfileRecord(row)
          results.push(
            sanitizeProfileForSearchResult(
              mapped,
              row,
              isUuid ? (currentUserIdOrUsername ?? null) : null,
              mutualSet.has(String(row.id))
            )
          )
          if (results.length >= limit) break
        }
      }
    } catch {}
  }

  return results
}

/**
 * Проверить взаимную дружбу (подписки в обе стороны) в Supabase `follows`
 */
export async function checkMutualFriendshipDb(userA: string, userB: string): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false
  if (!UUID_REGEX.test(userA) || !UUID_REGEX.test(userB)) return false
  const supabase = getSupabase()
  if (!supabase) return false
  try {
    const [aToB, bToA] = await Promise.all([
      supabase.from('follows').select('id').eq('follower_id', userA).eq('following_id', userB).maybeSingle(),
      supabase.from('follows').select('id').eq('follower_id', userB).eq('following_id', userA).maybeSingle(),
    ])
    return Boolean(aToB.data && bToA.data)
  } catch {
    return false
  }
}

/**
 * Получить список читателей (Followers) пользователя из Supabase friendships
 * Условие: friend_id = profileUserId (или addressee_id = profileUserId)
 */
/**
 * Получить список читателей (Followers) пользователя строго из Supabase `follows` + актуальные `profiles`
 */
export async function getProfileFollowers(profileUserId: string): Promise<ProfileRecord[]> {
  const supabase = getSupabase()
  if (!supabase || !profileUserId) return []
  try {
    let targetId = profileUserId
    if (!UUID_REGEX.test(profileUserId)) {
      const prof = await getProfile(profileUserId)
      if (!prof) return []
      targetId = prof.id
    }

    const { data: byFollows, error: followErr } = await supabase
      .from('follows')
      .select('follower_id')
      .eq('following_id', targetId)

    if (followErr || !Array.isArray(byFollows) || byFollows.length === 0) return []

    const followerIds = Array.from(
      new Set(byFollows.map((r: any) => r.follower_id).filter((id: any): id is string => Boolean(id)))
    )
    if (followerIds.length === 0) return []

    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('*')
      .in('id', followerIds)

    if (profErr || !profiles) return []
    return profiles.map(mapProfileRecord)
  } catch (err) {
    console.error('getProfileFollowers error:', err)
    return []
  }
}

/**
 * Получить список читаемых (Following) пользователя строго из Supabase `follows` + актуальные `profiles`
 */
export async function getProfileFollowing(profileUserId: string): Promise<ProfileRecord[]> {
  const supabase = getSupabase()
  if (!supabase || !profileUserId) return []
  try {
    let targetId = profileUserId
    if (!UUID_REGEX.test(profileUserId)) {
      const prof = await getProfile(profileUserId)
      if (!prof) return []
      targetId = prof.id
    }

    const { data: byFollows, error: followErr } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', targetId)

    if (followErr || !Array.isArray(byFollows) || byFollows.length === 0) return []

    const followingIds = Array.from(
      new Set(byFollows.map((r: any) => r.following_id).filter((id: any): id is string => Boolean(id)))
    )
    if (followingIds.length === 0) return []

    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('*')
      .in('id', followingIds)

    if (profErr || !profiles) return []
    return profiles.map(mapProfileRecord)
  } catch (err) {
    console.error('getProfileFollowing error:', err)
    return []
  }
}

/**
 * Список пользователей, на которых подписан текущий пользователь
 */
export async function getFollowing(userId: string): Promise<ProfileRecord[]> {
  return getProfileFollowing(userId)
}

export type SocialGraphIds = {
  followingIds: string[]
  followerIds: string[]
  /** Взаимные подписки в follows: A читает B и B читает A */
  friendIds: string[]
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Единый источник правды (SSOT) для социального графа пользователя из таблицы `follows`.
 * Взаимные подписки (A -> B и B -> A) автоматически образуют список друзей (`friendIds`).
 */
export async function getSocialGraphFromFollows(userId: string): Promise<SocialGraphIds> {
  if (!userId || !UUID_REGEX.test(userId)) {
    return { followingIds: [], followerIds: [], friendIds: [] }
  }
  const supabase = getSupabase()
  if (!supabase) return { followingIds: [], followerIds: [], friendIds: [] }

  try {
    const [followingRes, followersRes] = await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', userId),
      supabase.from('follows').select('follower_id').eq('following_id', userId),
    ])

    const followingIds = Array.from(
      new Set(
        (followingRes.data || [])
          .map((r: any) => r.following_id)
          .filter((id: any): id is string => typeof id === 'string' && id.length > 0 && id !== userId)
      )
    )
    const followerIds = Array.from(
      new Set(
        (followersRes.data || [])
          .map((r: any) => r.follower_id)
          .filter((id: any): id is string => typeof id === 'string' && id.length > 0 && id !== userId)
      )
    )

    const followerSet = new Set(followerIds)
    const friendIds = followingIds.filter((id) => followerSet.has(id))

    return { followingIds, followerIds, friendIds }
  } catch {
    return { followingIds: [], followerIds: [], friendIds: [] }
  }
}

/**
 * Загружает живые профили взаимных друзей из `follows` + `profiles`.
 */
export async function getMutualFriendProfiles(userId: string): Promise<ProfileRecord[]> {
  const { friendIds } = await getSocialGraphFromFollows(userId)
  if (friendIds.length === 0) return []
  const map = await getProfilesByIds(friendIds)
  return friendIds.map((id) => map[id]).filter((p): p is ProfileRecord => Boolean(p))
}

/**
 * Подписка Realtime на таблицу `follows` для автоматической синхронизации подписок и дружбы.
 */
export function subscribeToFollows(userId: string, onChange: () => void) {
  const supabase = getSupabase()
  if (!supabase || !userId || !UUID_REGEX.test(userId)) {
    return () => {}
  }

  try {
    const channelName = nextRealtimeChannelName(`follows-sync-${userId}`)
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'follows' },
        (payload: any) => {
          const nextRow = payload?.new || {}
          const oldRow = payload?.old || {}
          if (
            nextRow.follower_id === userId ||
            nextRow.following_id === userId ||
            oldRow.follower_id === userId ||
            oldRow.following_id === userId ||
            payload?.eventType === 'DELETE'
          ) {
            onChange()
          }
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/**
 * Единая детерминированная функция получения ключа диалога между двумя пользователями.
 * Сортирует ID участников по алфавиту, гарантируя, что оба участника
 * читают и пишут в один и тот же thread_key.
 */
export function getDirectThreadKey(userId1: string, userId2: string): string {
  if (!userId1 && !userId2) return ''
  if (!userId1) return userId2
  if (!userId2) return userId1
  return [userId1, userId2].sort().join('_')
}

/**
 * Подписаться на пользователя (SSOT: таблица `follows` без несуществующей колонки status).
 * При взаимной подписке (B уже читает A) автоматически синхронизируем статус `accepted` в `friendships`.
 */
export async function followUser(followerId: string, followingId: string): Promise<{ ok: boolean; error?: string; isMutual?: boolean }> {
  if (!followerId || !followingId || followerId === followingId) {
    return { ok: false, error: 'Некорректные идентификаторы пользователей' }
  }
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }
  try {
    const { error: followErr } = await supabase.from('follows').upsert(
      {
        follower_id: followerId,
        following_id: followingId,
      },
      { onConflict: 'follower_id,following_id' }
    )

    if (followErr) {
      return { ok: false, error: followErr.message || 'Ошибка подписки' }
    }

    // Проверяем встречную подписку: если B уже читает A — они автоматически друзья
    let isMutual = false
    try {
      const { data: reverseRow } = await supabase
        .from('follows')
        .select('id')
        .eq('follower_id', followingId)
        .eq('following_id', followerId)
        .maybeSingle()

      isMutual = Boolean(reverseRow)
      if (isMutual) {
        const now = new Date().toISOString()
        await Promise.allSettled([
          supabase.from('friendships').upsert(
            {
              user_id: followerId,
              friend_id: followingId,
              addressee_id: followingId,
              status: 'accepted',
              updated_at: now,
              client_updated_at: now,
            },
            { onConflict: 'user_id,friend_id' }
          ),
          supabase.from('friendships').upsert(
            {
              user_id: followingId,
              friend_id: followerId,
              addressee_id: followerId,
              status: 'accepted',
              updated_at: now,
              client_updated_at: now,
            },
            { onConflict: 'user_id,friend_id' }
          ),
        ])
      }
    } catch {}

    try {
      void sendPridayFollowNotificationDb({ followerId, followingId, isMutual })
    } catch {}

    fireTelegramEventNotification({
      eventType: 'followers',
      targetUserId: followingId,
      isMutual,
    })

    return { ok: true, isMutual }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка подписки' }
  }
}

/**
 * Отписаться от пользователя (SSOT: удаление из `follows`; при отписке взаимная дружба сразу прекращается).
 */
export async function unfollowUser(followerId: string, followingId: string): Promise<{ ok: boolean; error?: string }> {
  if (!followerId || !followingId) {
    return { ok: false, error: 'Некорректные идентификаторы пользователей' }
  }
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }
  try {
    const { error: delErr } = await supabase
      .from('follows')
      .delete()
      .eq('follower_id', followerId)
      .eq('following_id', followingId)

    if (delErr) {
      return { ok: false, error: delErr.message || 'Ошибка отписки' }
    }

    // Если кто-то отписывается — взаимная дружба прекращается
    try {
      await supabase
        .from('friendships')
        .delete()
        .or(
          `and(user_id.eq.${followerId},friend_id.eq.${followingId}),and(user_id.eq.${followingId},friend_id.eq.${followerId}),and(user_id.eq.${followerId},addressee_id.eq.${followingId}),and(user_id.eq.${followingId},addressee_id.eq.${followerId})`
        )
    } catch {}

    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка отписки' }
  }
}

/**
 * Проверить, подписан ли пользователь
 */
export async function isFollowing(followerId: string, followingId: string): Promise<boolean> {
  return checkFriendshipFollow(followerId, followingId)
}

/**
 * Переключить статус подписки в таблице friendships (и follows) в Supabase (Требование 2)
 */
export async function toggleFriendshipFollow(
  currentUserId: string,
  targetUserId: string
): Promise<{ ok: boolean; following: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, following: false, error: 'База данных не подключена' }
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) {
    return { ok: false, following: false, error: 'Некорректный ID пользователя' }
  }

  try {
    // 1. Проверяем, подписан ли уже в friendships
    const isCurrentlyFollowing = await checkFriendshipFollow(currentUserId, targetUserId)

    if (isCurrentlyFollowing) {
      const res = await unfollowUser(currentUserId, targetUserId)
      return { ok: res.ok, following: false, error: res.error }
    } else {
      const res = await followUser(currentUserId, targetUserId)
      return { ok: res.ok, following: true, error: res.error }
    }
  } catch (err: any) {
    return { ok: false, following: false, error: err?.message || 'Ошибка обновления подписки' }
  }
}

/**
 * Проверить статус подписки строго в таблице `follows` (SSOT)
 */
export async function checkFriendshipFollow(currentUserId: string, targetUserId: string): Promise<boolean> {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) return false
  const supabase = getSupabase()
  if (!supabase) return false
  try {
    const { data: followRow } = await supabase
      .from('follows')
      .select('id')
      .eq('follower_id', currentUserId)
      .eq('following_id', targetUserId)
      .maybeSingle()

    return Boolean(followRow)
  } catch {
    return false
  }
}

/**
 * Проверить статус взаимной дружбы:
 * User A подписан на User B И User B подписан на User A (SSOT: таблица `follows`)
 */
export async function checkMutualFriendship(userIdA: string, userIdB: string): Promise<boolean> {
  if (!userIdA || !userIdB || userIdA === userIdB) return false
  try {
    const [aFollowsB, bFollowsA] = await Promise.all([
      checkFriendshipFollow(userIdA, userIdB),
      checkFriendshipFollow(userIdB, userIdA),
    ])
    return Boolean(aFollowsB && bFollowsA)
  } catch {
    return false
  }
}

/**
 * Получить количество общих друзей (общих взаимных друзей или общих подписок) между двумя пользователями
 */
export async function getMutualFriendsCount(userIdA: string, userIdB: string): Promise<number> {
  if (!userIdA || !userIdB || userIdA === userIdB) return 0
  try {
    const [graphA, graphB] = await Promise.all([
      getSocialGraphFromFollows(userIdA),
      getSocialGraphFromFollows(userIdB),
    ])
    const friendsA = graphA.friendIds.length > 0 ? graphA.friendIds : graphA.followingIds
    const friendsB = graphB.friendIds.length > 0 ? graphB.friendIds : graphB.followingIds
    const setA = new Set(friendsA)
    let count = 0
    for (const id of friendsB) {
      if (setA.has(id)) count++
    }
    return count
  } catch {
    return 0
  }
}

/**
 * Получить счётчики подписок («В читаемых») и подписчиков («Читателей») строго из таблицы `follows`
 */
export async function getFriendshipCounts(userId: string): Promise<{ followingCount: number; followersCount: number }> {
  const supabase = getSupabase()
  if (!supabase || !userId) return { followingCount: 0, followersCount: 0 }
  try {
    const [followingRes, followersRes] = await Promise.all([
      supabase
        .from('follows')
        .select('*', { count: 'exact', head: true })
        .eq('follower_id', userId),
      supabase
        .from('follows')
        .select('*', { count: 'exact', head: true })
        .eq('following_id', userId),
    ])

    return {
      followingCount: followingRes.count ?? 0,
      followersCount: followersRes.count ?? 0,
    }
  } catch {
    return { followingCount: 0, followersCount: 0 }
  }
}

/**
 * Загрузить публичные посты пользователя
 */
export async function getUserPosts(userId: string): Promise<PostRecord[]> {
  const supabase = getSupabase()
  if (!supabase || !userId) return []
  try {
    const { data, error } = await supabase
      .from('posts')
      .select('*, author:profiles!posts_user_id_fkey(*)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    if (error || !data) return []
    return data as PostRecord[]
  } catch {
    return []
  }
}

/**
 * Загрузить дни и записи пользователя (за 2+ года)
 */
export async function getUserDiaryDays(userId: string): Promise<DayRecord[]> {
  const supabase = getSupabase()
  if (!supabase) return []
  const { data: days, error: daysError } = await supabase
    .from('diary_days')
    .select('*')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })

  if (daysError || !days) return []

  const dayIds = days.map((d) => d.id)
  let entries: EntryRecord[] = []
  if (dayIds.length > 0) {
    const { data: entriesData } = await supabase
      .from('entries')
      .select('*')
      .in('day_id', dayIds)
      .order('created_at', { ascending: true })
    if (entriesData) {
      entries = entriesData as EntryRecord[]
    }
  }

  const entriesByDay = new Map<string, EntryRecord[]>()
  for (const entry of entries) {
    const list = entriesByDay.get(entry.day_id) || []
    list.push(entry)
    entriesByDay.set(entry.day_id, list)
  }

  return days.map((day) => ({
    ...day,
    entries: entriesByDay.get(day.id) || [],
  }))
}

/**
 * Добавить запись (гордость или благодарность) с применением правил 1-6
 */
export async function addDiaryEntry(params: {
  userId: string
  type: EntryType
  text: string
  visibility?: 'public' | 'friends' | 'private'
  score?: number | null
  aiComment?: string | null
  targetDayId?: string
}): Promise<{ ok: boolean; entry?: EntryRecord; day?: DayRecord; closedNow?: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    const todayStr = getLocalTodayDateKey()
    let dayId = params.targetDayId

    // 1. Если день не указан, находим первый незакрытый день (Правило 4)
    if (!dayId) {
      const { data: days } = await supabase
        .from('diary_days')
        .select('*')
        .eq('user_id', params.userId)
        .order('day_number', { ascending: true })

      const target = getTargetDayForNewEntry(days || [], todayStr)

      if (target.existingDayId) {
        dayId = target.existingDayId
      } else {
        // Создаем новый день
        const { data: newDay, error: createError } = await supabase
          .from('diary_days')
          .insert({
            user_id: params.userId,
            day_number: target.day_number,
            day_date: target.day_date,
          })
          .select()
          .single()

        if (createError || !newDay) {
          return { ok: false, error: createError?.message || 'Не удалось создать день' }
        }
        dayId = newDay.id
      }
    }

    // 2. Вставляем запись в entries
    const { data: entry, error: entryError } = await supabase
      .from('entries')
      .insert({
        user_id: params.userId,
        day_id: dayId,
        type: params.type,
        text: params.text.trim(),
        visibility: params.visibility || 'private',
        score: params.score || null,
        ai_comment: params.aiComment || null,
      })
      .select()
      .single()

    if (entryError || !entry) {
      return { ok: false, error: entryError?.message || 'Не удалось сохранить запись' }
    }

    // 3. Проверяем, закрывается ли день (Правило 5)
    const { data: currentDay } = await supabase
      .from('diary_days')
      .select('*')
      .eq('id', dayId)
      .single()

    const { data: dayEntries } = await supabase
      .from('entries')
      .select('type')
      .eq('day_id', dayId)

    const profile = await getProfile(params.userId)
    const level = profile?.level || 3

    const { data: allUserDays } = await supabase
      .from('diary_days')
      .select('*')
      .eq('user_id', params.userId)

    const evaluation = evaluateDayClosing(
      currentDay as DiaryDayRecord,
      (dayEntries || []) as Array<{ type: EntryType }>,
      level,
      (allUserDays || []) as DiaryDayRecord[],
      todayStr
    )

    let closedNow = false
    if (evaluation.canClose) {
      const nowISO = new Date().toISOString()
      await supabase
        .from('diary_days')
        .update({ closed_at: nowISO, updated_at: nowISO })
        .eq('id', dayId)

      // Стрик = общее количество закрытых дней
      const closedDaysCount = (allUserDays || []).filter((d) => d.closed_at || d.id === dayId).length
      await supabase
        .from('profiles')
        .update({
          streak: closedDaysCount,
          streak_count: closedDaysCount,
          updated_at: nowISO,
        })
        .eq('id', params.userId)

      await supabase
        .from('streaks')
        .upsert({
          user_id: params.userId,
          current_streak: closedDaysCount,
          longest_streak: closedDaysCount,
          last_closed_day_number: currentDay.day_number,
          last_closed_calendar_date: todayStr,
          updated_at: nowISO,
        })

      closedNow = true
    }

    return {
      ok: true,
      entry: entry as EntryRecord,
      day: currentDay as DayRecord,
      closedNow,
    }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
}

/**
 * Опубликовать одну гордость/благодарность в общую ленту отдельным постом
 */
export async function shareEntryToFeed(params: {
  userId: string
  entryId: string
  text: string
  type: 'pride' | 'gratitude'
  visibility: 'public' | 'friends'
  score?: number | null
  aiComment?: string | null
}): Promise<{ ok: boolean; post?: PostRecord; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  const { data, error } = await supabase
    .from('posts')
    .insert({
      user_id: params.userId,
      entry_id: params.entryId,
      text: params.text,
      type: params.type,
      visibility: params.visibility,
      score: params.score || null,
      ai_comment: params.aiComment || null,
    })
    .select()
    .single()

  if (error || !data) return { ok: false, error: error?.message || 'Ошибка публикации' }
  return { ok: true, post: data as PostRecord }
}

/**
 * Загрузить посты ленты (все или друзья)
 */
export async function getFeedPosts(filter: 'all' | 'friends', currentUserId?: string): Promise<PostRecord[]> {
  const supabase = getSupabase()
  if (!supabase) return []

  let query = supabase
    .from('posts')
    .select('*, author:profiles!posts_user_id_fkey(*)')
    .order('created_at', { ascending: false })
    .limit(30)

  if (filter === 'friends' && currentUserId) {
    const following = await getFollowing(currentUserId)
    const followingIds = following.map((f) => f.id)
    followingIds.push(currentUserId)
    query = query.in('user_id', followingIds)
  } else {
    query = query.eq('visibility', 'public')
  }

  const { data, error } = await query
  if (error || !data) return []
  return data as PostRecord[]
}

/**
 * Поставить или снять реакцию
 */
export async function toggleReaction(params: {
  userId: string
  targetType: 'entry' | 'post' | 'story' | 'message' | 'comment'
  targetId: string
  emoji: string
}): Promise<{ ok: boolean; active: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, active: false, error: 'База данных не подключена' }

  // Проверяем существующую
  const { data: existing } = await supabase
    .from('reactions')
    .select('id')
    .eq('user_id', params.userId)
    .eq('target_type', params.targetType)
    .eq('target_id', params.targetId)
    .eq('emoji', params.emoji)
    .single()

  if (existing) {
    await supabase.from('reactions').delete().eq('id', existing.id)
    return { ok: true, active: false }
  } else {
    await supabase.from('reactions').insert({
      user_id: params.userId,
      target_type: params.targetType,
      target_id: params.targetId,
      emoji: params.emoji,
    })
    return { ok: true, active: true }
  }
}

const DEMO_COMMENT_AUTHORS = new Set(['Priday поддержки', 'Огонёк поддержки', 'Winlog поддержки'])

function isLegacyDemoCommentRow(row: any): boolean {
  if (!row || typeof row !== 'object') return true
  if (row.persona === 'support') return true
  if (typeof row.template === 'string' && row.template.trim().length > 0) return true
  if (typeof row.author === 'string' && DEMO_COMMENT_AUTHORS.has(row.author.trim())) return true
  return false
}

function extractLegacyMarkdownGif(text: string): { cleanText: string; gifUrl: string | null } {
  const mdMatch = text.match(/!\[\]\((https?:\/\/[^\s)]+)\)/)
  if (mdMatch) {
    return {
      cleanText: text.replace(/!\[\]\([^)]+\)/g, '').trim(),
      gifUrl: mdMatch[1],
    }
  }
  return { cleanText: text, gifUrl: null }
}

function mapCommentRowToDomain(
  row: any,
  prof: ProfileRecord | null | undefined,
  likeStats: { count: number; likedByMe: boolean } | null,
  likesTableAvailable: boolean,
  reactionSummaries: CommentReactionSummary[] | undefined,
  viewerId?: string | null,
  fallbackPostAuthorId?: string | null
): Comment {
  const authorId: string | null = row.user_id || row.author_id || null
  const displayName = prof?.display_name || prof?.username || row.author || 'Пользователь'
  const username = prof?.username || null
  const resolvedTarget = String(row.target_key || '')
  const parsedOwner = parsePostAuthorIdFromTarget(resolvedTarget)
  const rawText = String(row.text || '')
  const rowGifUrl = typeof row.gif_url === 'string' && row.gif_url.trim() ? row.gif_url.trim() : null
  const legacyParsed = !rowGifUrl ? extractLegacyMarkdownGif(rawText) : { cleanText: rawText, gifUrl: null }

  return {
    id: String(row.id || row.client_id),
    parentId: row.parent_id || row.parent_client_id || null,
    authorId,
    author: displayName,
    username,
    avatarUrl: prof?.avatar_image || prof?.avatar_url || null,
    avatarColor: prof?.avatar_color || '#FF5C00',
    verified: Boolean(prof?.verified),
    postAuthorId: row.post_author_id || parsedOwner || fallbackPostAuthorId || null,
    initials: row.initials || getInitials(displayName, username || 'user'),
    text: legacyParsed.cleanText,
    gifUrl: rowGifUrl || legacyParsed.gifUrl || null,
    createdAt: row.created_at || new Date().toISOString(),
    likes: likesTableAvailable
      ? (likeStats?.count ?? 0)
      : Math.max(0, Number(row.likes ?? 0)),
    likedByMe: likesTableAvailable
      ? Boolean(likeStats?.likedByMe)
      : Boolean(row.liked_by_me),
    reactions: reactionSummaries && reactionSummaries.length > 0 ? reactionSummaries : undefined,
    isMine: Boolean(viewerId && authorId && authorId.toLowerCase() === viewerId.toLowerCase()),
  }
}

/**
 * Загрузить реальные комментарии и лайки комментариев из Supabase
 * сразу для пачки целевых объектов (`u:<uid>:day:<n>`, `day:<n>`, `post:<id>` и т.д.).
 */
export async function fetchCommentsForTargets(
  targets: string[],
  viewerId?: string | null,
  postAuthorHintByTarget?: Record<string, string | null>
): Promise<{ ok: boolean; commentsByTarget: Record<string, Comment[]>; error?: string }> {
  const cleanTargets = Array.from(new Set(targets.filter((t) => typeof t === 'string' && t.trim().length > 0)))
  if (cleanTargets.length === 0) return { ok: true, commentsByTarget: {} }

  const supabase = getSupabase()
  if (!supabase) return { ok: false, commentsByTarget: {}, error: 'База данных не подключена' }

  let effectiveViewerId = viewerId && UUID_REGEX.test(viewerId) ? viewerId : null
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData?.session?.user?.id) {
      effectiveViewerId = sessionData.session.user.id
    }
  } catch {}
  const normalizedViewerId = effectiveViewerId ? effectiveViewerId.toLowerCase() : null

  const queryKeys = new Set<string>()
  const legacyToScoped = new Map<string, Array<{ canonical: string; ownerId: string | null }>>()

  for (const canonical of cleanTargets) {
    queryKeys.add(canonical)
    const legacy = legacyTargetFromScoped(canonical)
    if (legacy) {
      queryKeys.add(legacy)
      const ownerId = parsePostAuthorIdFromTarget(canonical)
      const list = legacyToScoped.get(legacy) ?? []
      list.push({ canonical, ownerId })
      legacyToScoped.set(legacy, list)
    }
  }

  const { data: rows, error } = await supabase
    .from('comments')
    .select('*')
    .in('target_key', Array.from(queryKeys))
    .order('created_at', { ascending: true })

  if (error) {
    return { ok: false, commentsByTarget: {}, error: error.message }
  }

  const validRows = (Array.isArray(rows) ? rows : []).filter((r) => !isLegacyDemoCommentRow(r))
  const commentUuids = Array.from(
    new Set(validRows.map((r) => String(r.id || '')).filter((id) => UUID_REGEX.test(id)))
  )
  const authorIds = Array.from(
    new Set(
      validRows
        .map((r) => String(r.user_id || r.author_id || ''))
        .filter((id) => UUID_REGEX.test(id))
    )
  )

  let likesTableAvailable = false
  const likesMap = new Map<string, { count: number; likedByMe: boolean }>()
  const reactionsMap = new Map<string, CommentReactionSummary[]>()

  const [profilesMap, likesRes, reactionsRes] = await Promise.all([
    authorIds.length > 0 ? getProfilesByIds(authorIds) : Promise.resolve({} as Record<string, ProfileRecord>),
    commentUuids.length > 0
      ? supabase
          .from('comment_likes')
          .select('comment_id, user_id')
          .in('comment_id', commentUuids)
      : Promise.resolve({ data: [], error: null } as any),
    commentUuids.length > 0
      ? supabase
          .from('comment_reactions')
          .select('comment_id, user_id, emoji')
          .in('comment_id', commentUuids)
      : Promise.resolve({ data: [], error: null } as any),
  ])

  if (!likesRes?.error && Array.isArray(likesRes?.data)) {
    likesTableAvailable = true
    for (const row of likesRes.data) {
      const cid = String(row.comment_id || '')
      if (!cid) continue
      const entry = likesMap.get(cid) ?? { count: 0, likedByMe: false }
      entry.count += 1
      if (normalizedViewerId && String(row.user_id || '').toLowerCase() === normalizedViewerId) {
        entry.likedByMe = true
      }
      likesMap.set(cid, entry)
    }
  }

  if (!reactionsRes?.error && Array.isArray(reactionsRes?.data)) {
    const byCommentEmoji = new Map<string, Map<string, { count: number; reactedByMe: boolean }>>()
    for (const row of reactionsRes.data) {
      const cid = String(row.comment_id || '')
      const emoji = String(row.emoji || '').trim()
      if (!cid || !emoji) continue
      let eMap = byCommentEmoji.get(cid)
      if (!eMap) {
        eMap = new Map()
        byCommentEmoji.set(cid, eMap)
      }
      const prev = eMap.get(emoji) ?? { count: 0, reactedByMe: false }
      prev.count += 1
      if (normalizedViewerId && String(row.user_id || '').toLowerCase() === normalizedViewerId) {
        prev.reactedByMe = true
      }
      eMap.set(emoji, prev)
    }
    for (const [cid, eMap] of byCommentEmoji.entries()) {
      const list: CommentReactionSummary[] = []
      for (const [emoji, info] of eMap.entries()) {
        list.push({ emoji, count: info.count, reactedByMe: info.reactedByMe })
      }
      reactionsMap.set(cid, list)
    }
  }

  const result: Record<string, Comment[]> = {}
  for (const t of cleanTargets) {
    result[t] = []
  }

  const canonicalSet = new Set(cleanTargets)

  for (const row of validRows) {
    const rawKey = String(row.target_key || '')
    let destination: string | null = null

    if (canonicalSet.has(rawKey)) {
      destination = rawKey
    } else {
      const candidates = legacyToScoped.get(rawKey)
      if (candidates && candidates.length > 0) {
        const rowOwner = row.post_author_id || row.user_id || null
        const matched = candidates.find((c) => c.ownerId && rowOwner && c.ownerId === rowOwner)
        if (matched) destination = matched.canonical
      }
    }

    if (!destination) continue

    const authorUid = row.user_id || row.author_id || null
    const prof = (authorUid && (profilesMap[authorUid] || getCachedProfileSync(authorUid))) || null
    const likeStats = likesMap.get(String(row.id)) ?? null
    const reactionList = reactionsMap.get(String(row.id))
    const mapped = mapCommentRowToDomain(
      row,
      prof,
      likeStats,
      likesTableAvailable,
      reactionList,
      effectiveViewerId,
      postAuthorHintByTarget?.[destination] ?? null
    )
    if (!result[destination]) result[destination] = []
    if (!result[destination].some((c) => c.id === mapped.id)) {
      result[destination].push(mapped)
    }
  }

  return { ok: true, commentsByTarget: result }
}

/**
 * Создать реальный комментарий или ответ в Supabase `public.comments`.
 * Поддерживает текст (до 2000 символов), только GIF (`gif_url`), или текст + GIF вместе.
 */
export async function createCommentInDb(params: {
  userId?: string | null
  targetKey: string
  text?: string
  gifUrl?: string | null
  parentId?: string | null
  postAuthorId?: string | null
  authorName?: string
  initials?: string
}): Promise<{ ok: boolean; comment?: Comment; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  const trimmed = (params.text || '').trim().slice(0, 32768)
  const cleanGifUrl =
    typeof params.gifUrl === 'string' && params.gifUrl.trim() ? params.gifUrl.trim().slice(0, 1000) : null
  if (!trimmed && !cleanGifUrl) return { ok: false, error: 'Введите текст или выберите GIF' }

  let authUid = params.userId && UUID_REGEX.test(params.userId) ? params.userId : null
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData?.session?.user?.id) {
      authUid = sessionData.session.user.id
    }
  } catch {}

  if (!authUid || !UUID_REGEX.test(authUid)) {
    return { ok: false, error: 'Войдите в аккаунт, чтобы оставлять комментарии' }
  }

  const parsedTargetOwner = parsePostAuthorIdFromTarget(params.targetKey)
  const effectivePostAuthorId =
    params.postAuthorId && UUID_REGEX.test(params.postAuthorId)
      ? params.postAuthorId
      : parsedTargetOwner && UUID_REGEX.test(parsedTargetOwner)
        ? parsedTargetOwner
        : null

  const parentUuid = params.parentId && UUID_REGEX.test(params.parentId) ? params.parentId : null
  const clientId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `cm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const insertRow: Record<string, any> = {
    user_id: authUid,
    client_id: clientId,
    target_key: params.targetKey,
    day_client_id: extractDayNumberFromTarget(params.targetKey),
    parent_id: parentUuid,
    parent_client_id: params.parentId || null,
    post_author_id: effectivePostAuthorId,
    author: (params.authorName || 'Пользователь').slice(0, 80),
    initials: (params.initials || 'П').slice(0, 4),
    text: trimmed,
    gif_url: cleanGifUrl,
    likes: 0,
    liked_by_me: false,
    is_mine: true,
  }

  const { data, error } = await supabase
    .from('comments')
    .insert(insertRow)
    .select('*')
    .single()

  if (error || !data) {
    return { ok: false, error: error?.message || 'Не удалось сохранить комментарий' }
  }

  const prof = getCachedProfileSync(authUid) || (await getProfile(authUid).catch(() => null))
  const mapped = mapCommentRowToDomain(
    data,
    prof,
    { count: 0, likedByMe: false },
    true,
    undefined,
    authUid,
    effectivePostAuthorId
  )

  fireTelegramEventNotification({
    eventType: 'comments',
    targetKey: params.targetKey,
    postAuthorId: effectivePostAuthorId,
    parentId: parentUuid,
    commentText: trimmed,
    isGif: Boolean(cleanGifUrl),
  })

  return { ok: true, comment: mapped }
}

/**
 * Поставить или снять лайк комментария в `public.comment_likes`.
 */
export async function toggleCommentLikeInDb(params: {
  userId?: string | null
  commentId: string
  willLike: boolean
}): Promise<{ ok: boolean; liked?: boolean; count?: number; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  if (!params.commentId || !UUID_REGEX.test(params.commentId)) {
    return { ok: false, error: 'Некорректный ID комментария' }
  }

  let authUid = params.userId && UUID_REGEX.test(params.userId) ? params.userId : null
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData?.session?.user?.id) {
      authUid = sessionData.session.user.id
    }
  } catch {}

  if (!authUid || !UUID_REGEX.test(authUid)) {
    return { ok: false, error: 'Войдите в аккаунт, чтобы ставить лайки' }
  }

  if (params.willLike) {
    const { error } = await supabase
      .from('comment_likes')
      .insert({ comment_id: params.commentId, user_id: authUid })

    if (error && error.code !== '23505') {
      return { ok: false, error: error.message }
    }
  } else {
    const { error } = await supabase
      .from('comment_likes')
      .delete()
      .eq('comment_id', params.commentId)
      .eq('user_id', authUid)

    if (error) {
      return { ok: false, error: error.message }
    }
  }

  try {
    const { data: rowsAfter, error: countErr } = await supabase
      .from('comment_likes')
      .select('user_id')
      .eq('comment_id', params.commentId)

    if (!countErr && Array.isArray(rowsAfter)) {
      const exactCount = rowsAfter.length
      const exactLiked = rowsAfter.some(
        (r: any) => String(r.user_id || '').toLowerCase() === authUid!.toLowerCase()
      )
      return { ok: true, liked: exactLiked, count: exactCount }
    }
  } catch {}

  return { ok: true, liked: params.willLike }
}

/**
 * Поставить или снять эмодзи-реакцию на комментарии в `public.comment_reactions`.
 */
export async function toggleCommentReactionInDb(params: {
  userId?: string | null
  commentId: string
  emoji: string
  willReact: boolean
}): Promise<{ ok: boolean; reacted?: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  if (!params.commentId || !UUID_REGEX.test(params.commentId)) {
    return { ok: false, error: 'Некорректный ID комментария' }
  }
  const cleanEmoji = (params.emoji || '').trim().slice(0, 16)
  if (!cleanEmoji) return { ok: false, error: 'Некорректная реакция' }

  let authUid = params.userId && UUID_REGEX.test(params.userId) ? params.userId : null
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData?.session?.user?.id) {
      authUid = sessionData.session.user.id
    }
  } catch {}

  if (!authUid || !UUID_REGEX.test(authUid)) {
    return { ok: false, error: 'Войдите в аккаунт, чтобы ставить реакции' }
  }

  if (params.willReact) {
    const { error } = await supabase
      .from('comment_reactions')
      .insert({ comment_id: params.commentId, user_id: authUid, emoji: cleanEmoji })

    if (error) {
      if (error.code === '23505') return { ok: true, reacted: true }
      return { ok: false, error: error.message }
    }
    if (cleanEmoji === '🔥' || cleanEmoji === 'fire') {
      fireTelegramEventNotification({
        eventType: 'reactions',
        commentId: params.commentId,
        emoji: cleanEmoji,
      })
    }
    return { ok: true, reacted: true }
  }

  const { error } = await supabase
    .from('comment_reactions')
    .delete()
    .eq('comment_id', params.commentId)
    .eq('user_id', authUid)
    .eq('emoji', cleanEmoji)

  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true, reacted: false }
}

/**
 * Удалить комментарий из Supabase `public.comments`.
 * RLS разрешает удаление автору комментария И владельцу поста (Day).
 */
export async function deleteCommentInDb(params: {
  commentId: string
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  if (!params.commentId || !UUID_REGEX.test(params.commentId)) {
    return { ok: false, error: 'Некорректный ID комментария' }
  }

  const { data, error } = await supabase
    .from('comments')
    .delete()
    .eq('id', params.commentId)
    .select('id')

  if (error) {
    return { ok: false, error: error.message }
  }
  if (!Array.isArray(data) || data.length === 0) {
    return { ok: false, error: 'Недостаточно прав или комментарий уже удалён' }
  }
  return { ok: true }
}

/**
 * Подписка на Realtime-обновления комментариев и лайков к ним.
 */
export function subscribeToCommentsRealtime(
  onEvent: (targetHint?: string | null) => void
): () => void {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('comments-rt')
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'comments' },
        (payload: any) => {
          const key = (payload.new as any)?.target_key || (payload.old as any)?.target_key || null
          onEvent(key)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'comment_likes' },
        () => {
          onEvent(null)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'comment_reactions' },
        () => {
          onEvent(null)
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/**
 * Добавить комментарий (совместимый алиас поверх createCommentInDb)
 */
export async function addComment(params: {
  userId: string
  targetType: 'entry' | 'post' | 'day'
  targetId: string
  text: string
  parentId?: string
}): Promise<{ ok: boolean; comment?: any; error?: string }> {
  const targetKey =
    params.targetType === 'day'
      ? `day:${params.targetId}`
      : params.targetType === 'post'
        ? `post:${params.targetId}`
        : params.targetId
  return createCommentInDb({
    userId: params.userId,
    targetKey,
    text: params.text,
    parentId: params.parentId,
  })
}

/**
 * Загрузить комментарии для объекта
 */
export async function getComments(targetType: 'entry' | 'post' | 'day', targetId: string): Promise<any[]> {
  const targetKey =
    targetType === 'day'
      ? `day:${targetId}`
      : targetType === 'post'
        ? `post:${targetId}`
        : targetId
  const res = await fetchCommentsForTargets([targetKey])
  return res.commentsByTarget[targetKey] ?? []
}

/**
 * Сменить уровень сложности с проверкой 30-дневного кулдауна (Правило 2)
 */
export async function changeDifficultyLevel(userId: string, newLevel: number): Promise<{ ok: boolean; error?: string; daysLeft?: number }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  const profile = await getProfile(userId)
  if (!profile) return { ok: false, error: 'Профиль не найден' }

  const check = canChangeLevel(profile.level_changed_at, Number(profile.level_changes_used ?? 0))
  if (!check.allowed) {
    return {
      ok: false,
      error: `Смена уровня заблокирована. Следующая смена через ${check.daysLeft} дн.`,
      daysLeft: check.daysLeft,
    }
  }

  const nextUsed = Number(profile.level_changes_used ?? 0) + 1
  const nowISO = new Date().toISOString()
  const payload: Record<string, any> = {
    level: newLevel,
    difficulty_level: newLevel,
    level_changed_at: nowISO,
    level_changes_used: nextUsed,
    updated_at: nowISO,
  }
  let { error } = await supabase.from('profiles').update(payload).eq('id', userId)
  if (error && (error.code === '42703' || error.code === 'PGRST204' || /column/i.test(error.message || ''))) {
    delete payload.level_changes_used
    delete payload.difficulty_level
    const retry = await supabase.from('profiles').update(payload).eq('id', userId)
    error = retry.error
  }

  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

/**
 * Миграция локальной истории из localStorage в облачный аккаунт (Правило 9)
 */
export async function migrateLegacyDaysToSupabase(
  userId: string,
  localDays: any[],
  onProgress?: (done: number, total: number) => void
): Promise<{ success: boolean; migratedDays: number; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { success: false, migratedDays: 0, error: 'База данных не подключена' }

  try {
    let count = 0
    const total = localDays.length

    for (const d of localDays) {
      const dayNumber = Number(d.id || d.dayNumber || count + 1)
      const dayDate = d.date || extractCalendarDateKey(d.dateISO) || getLocalTodayDateKey()
      const isClosed = Boolean(d.closedAt || d.completed || (d.prides && d.prides.length >= 3))
      const closedAt = isClosed ? (d.closedAt || new Date().toISOString()) : null

      // Вставляем день
      const { data: dayRow } = await supabase
        .from('diary_days')
        .upsert(
          {
            user_id: userId,
            day_number: dayNumber,
            day_date: dayDate,
            closed_at: closedAt,
          },
          { onConflict: 'user_id,day_number' }
        )
        .select()
        .single()

      if (dayRow) {
        // Идемпотентность: удаляем старые записи дня перед повторной вставкой, чтобы исключить дубли
        try {
          await supabase.from('entries').delete().eq('day_id', dayRow.id)
        } catch {
          // ignore delete error
        }

        if (d.prides && Array.isArray(d.prides)) {
          for (const pride of d.prides) {
            const text = typeof pride === 'string' ? pride : pride.text
            if (!text) continue
            try {
              await supabase.from('entries').insert({
                user_id: userId,
                day_id: dayRow.id,
                type: 'pride',
                text,
                score: typeof pride === 'object' ? pride.scale : null,
                ai_comment: typeof pride === 'object' ? pride.comment : null,
                overcome: typeof pride === 'object' ? pride.overcome : 0,
                visibility: 'private',
              })
            } catch {
              // ignore entry insert error
            }
          }
        }

        if (d.gratitudes && Array.isArray(d.gratitudes)) {
          for (const grat of d.gratitudes) {
            const text = typeof grat === 'string' ? grat : grat.text
            if (!text) continue
            try {
              await supabase.from('entries').insert({
                user_id: userId,
                day_id: dayRow.id,
                type: 'gratitude',
                text,
                visibility: 'private',
              })
            } catch {
              // ignore entry insert error
            }
          }
        }
      }

      count += 1
      onProgress?.(count, total)
    }

    // Обновляем стрик
    const { count: closedCount } = await supabase
      .from('diary_days')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .not('closed_at', 'is', null)

    const streakVal = closedCount || count
    await supabase
      .from('profiles')
      .update({
        streak: streakVal,
        streak_count: streakVal,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)

    return { success: true, migratedDays: count }
  } catch (err) {
    return { success: false, migratedDays: 0, error: String(err) }
  }
}

/**
 * Получить профиль по нику
 */
export async function getProfileByUsername(username: string): Promise<ProfileRecord | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const clean = username.replace(/^@/, '')
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', clean)
    .maybeSingle()
  if (error || !data) return null
  return mapProfileRecord(data)
}

export interface PublicDayRecord {
  id: string
  user_id: string
  day_number: number
  day_date: string
  visibility: string
  title?: string
  closed_at: string | null
  created_at: string
}

export async function getUserPublicDays(userId: string, isFriend: boolean = false): Promise<PublicDayRecord[]> {
  const supabase = getSupabase()
  if (!supabase) return []
  let q = supabase
    .from('days')
    .select('id,user_id,day_number,day_date,visibility,title,closed_at,created_at')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })
    .limit(20)

  if (isFriend) {
    q = q.in('visibility', ['public', 'friends'])
  } else {
    q = q.eq('visibility', 'public')
  }

  const { data, error } = await q
  if (error || !data) return []
  return data as PublicDayRecord[]
}

/* ══════════════════════════════════════════════════════════════════════════
   ПРОФИЛЬ: ОБНОВЛЕНИЕ И СИНХРОНИЗАЦИЯ УРОВНЯ В SUPABASE
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * Прямое обновление полей профиля в Supabase public.profiles
 */
export async function updateProfileInDb(
  userId: string,
  patch: Partial<ProfileRecord>
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    const nowISO = new Date().toISOString()
    const updates: Record<string, any> = {
      updated_at: nowISO,
    }

    if (patch.display_name !== undefined) updates.display_name = patch.display_name
    if (patch.username !== undefined) updates.username = patch.username.replace(/^@/, '')
    if (patch.username_changed_at !== undefined) updates.username_changed_at = patch.username_changed_at
    if (patch.bio !== undefined) updates.bio = patch.bio
    if (patch.country !== undefined) updates.country = patch.country
    if (patch.city !== undefined) updates.city = patch.city
    if (patch.website !== undefined) updates.website = patch.website
    if (patch.phone !== undefined) updates.phone = patch.phone
    if (patch.avatar_image !== undefined || patch.avatar_url !== undefined) {
      const nextAvatar = patch.avatar_image !== undefined ? patch.avatar_image : patch.avatar_url
      updates.avatar_image = nextAvatar
      updates.avatar_url = nextAvatar
    }
    if (patch.avatar_color !== undefined) {
      updates.avatar_color = patch.avatar_color
    }
    if (patch.verified !== undefined) {
      updates.verified = Boolean(patch.verified)
    }
    if (patch.banner_image !== undefined) {
      updates.banner_image = patch.banner_image
      updates.cover_url = patch.banner_image
    }
    if (patch.cover_url !== undefined) {
      updates.cover_url = patch.cover_url
      if (!updates.banner_image) updates.banner_image = patch.cover_url
    }
    if (patch.banner_preset !== undefined) updates.banner_preset = patch.banner_preset
    if (patch.level !== undefined) {
      updates.level = patch.level
      updates.difficulty_level = patch.level
    }
    if (patch.difficulty_level !== undefined) {
      updates.difficulty_level = patch.difficulty_level
      if (!updates.level) updates.level = patch.difficulty_level
    }
    if (patch.level_changed_at !== undefined) updates.level_changed_at = patch.level_changed_at
    if (patch.level_changes_used !== undefined) updates.level_changes_used = patch.level_changes_used
    if (patch.timezone !== undefined) updates.timezone = patch.timezone
    if (patch.telegram_chat_id !== undefined) updates.telegram_chat_id = patch.telegram_chat_id
    if (patch.telegram_username !== undefined) updates.telegram_username = patch.telegram_username
    if (patch.telegram_prefs !== undefined) updates.telegram_prefs = patch.telegram_prefs
    if (patch.telegram_reminder_time !== undefined) updates.telegram_reminder_time = patch.telegram_reminder_time
    if (patch.telegram_reminder_enabled !== undefined) updates.telegram_reminder_enabled = patch.telegram_reminder_enabled
    if (patch.age !== undefined) updates.age = patch.age
    if (patch.verified !== undefined) updates.verified = patch.verified
    if (patch.tour_completed !== undefined) {
      updates.tour_completed = patch.tour_completed
      updates.settings = {
        ...(patch.settings ?? updates.settings ?? {}),
        tour_completed: patch.tour_completed,
      }
    }
    if (patch.onboarding_completed !== undefined) {
      updates.onboarding_completed = patch.onboarding_completed
      updates.settings = {
        ...(patch.settings ?? updates.settings ?? {}),
        onboarding_completed: patch.onboarding_completed,
      }
    }
    if (patch.is_anonymous !== undefined) updates.is_anonymous = patch.is_anonymous
    if (patch.privacy !== undefined) updates.privacy = patch.privacy
    if (patch.who_can_find !== undefined) updates.who_can_find = patch.who_can_find
    if (patch.who_can_message !== undefined) updates.who_can_message = patch.who_can_message
    if (patch.who_can_see_online !== undefined) updates.who_can_see_online = patch.who_can_see_online
    if (patch.default_visibility !== undefined) {
      updates.default_visibility = patch.default_visibility
      updates.default_day_visibility = patch.default_visibility
    } else if (patch.default_day_visibility !== undefined) {
      updates.default_day_visibility = patch.default_day_visibility
      updates.default_visibility = patch.default_day_visibility
    }
    if (patch.default_group_id !== undefined) updates.default_group_id = patch.default_group_id
    if (patch.show_in_leaderboard !== undefined) {
      updates.show_in_leaderboard = patch.show_in_leaderboard
      updates.in_leaderboard = patch.show_in_leaderboard !== 'nobody'
    } else if (patch.in_leaderboard !== undefined) {
      updates.in_leaderboard = Boolean(patch.in_leaderboard)
    }
    if (patch.is_hidden_from_search !== undefined) updates.is_hidden_from_search = Boolean(patch.is_hidden_from_search)
    if (patch.allow_messages_from !== undefined) updates.allow_messages_from = patch.allow_messages_from
    if (patch.allow_group_invites_from !== undefined) updates.allow_group_invites_from = patch.allow_group_invites_from
    if (patch.settings !== undefined) {
      updates.settings = {
        ...(updates.settings ?? {}),
        ...patch.settings,
      }
    }

    // Если обновляется уровень, дублируем в settings.level для 100% совместимости
    if (updates.level) {
      updates.settings = {
        ...(updates.settings ?? patch.settings ?? {}),
        level: updates.level,
        ...(updates.level_changes_used !== undefined ? { level_changes_used: updates.level_changes_used } : {}),
      }
    }

    const OPTIONAL_COLUMNS = [
      'onboarding_completed',
      'cover_url',
      'banner_image',
      'username_changed_at',
      'country',
      'phone',
      'level_changes_used',
      'telegram_chat_id',
      'telegram_username',
      'telegram_prefs',
      'telegram_reminder_time',
      'telegram_reminder_enabled',
      'timezone',
      'default_visibility',
      'default_day_visibility',
      'default_group_id',
      'show_in_leaderboard',
      'in_leaderboard',
      'is_hidden_from_search',
      'allow_messages_from',
      'allow_group_invites_from',
      'who_can_find',
      'who_can_message',
      'who_can_see_online',
    ]

    let attemptUpdates = { ...updates }
    let error: any = null
    for (let attempt = 0; attempt < 12; attempt++) {
      const res = await supabase.from('profiles').update(attemptUpdates).eq('id', userId)
      error = res.error
      if (!error) break
      const isColError = error.code === '42703' || error.code === 'PGRST204' || /column/i.test(error.message || '')
      if (!isColError) break

      // Пытаемся вытащить точное имя отсутствующей колонки из сообщения Supabase / PostgREST
      const colMatch =
        (error.message || '').match(/['"]([a-z0-9_]+)['"]\s+column/i) ||
        (error.message || '').match(/column\s+["']?([a-z0-9_]+)["']?/i)
      const missingCol = colMatch?.[1]
      if (missingCol && missingCol in attemptUpdates) {
        delete attemptUpdates[missingCol]
        continue
      }

      // Если имя не распознано — убираем все новые опциональные колонки разом
      let strippedAny = false
      for (const col of OPTIONAL_COLUMNS) {
        if (col in attemptUpdates) {
          delete attemptUpdates[col]
          strippedAny = true
        }
      }
      if (!strippedAny) break
    }
    if (error) {
      return { ok: false, error: error.message }
    }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка обновления профиля' }
  }
}

/**
 * Устанавливает уровень профиля в Supabase
 */
export async function updateProfileLevel(
  userId: string,
  newLevel: number,
  nextChangesUsed?: number
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    const nowISO = new Date().toISOString()
    const payload: Record<string, any> = {
      level: newLevel,
      difficulty_level: newLevel,
      level_changed_at: nowISO,
      updated_at: nowISO,
      settings: {
        level: newLevel,
        ...(typeof nextChangesUsed === 'number' ? { level_changes_used: nextChangesUsed } : {}),
      },
    }
    if (typeof nextChangesUsed === 'number') {
      payload.level_changes_used = nextChangesUsed
    }

    let { error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', userId)

    if (error && (error.code === '42703' || error.code === 'PGRST204' || /column/i.test(error.message || ''))) {
      delete payload.level_changes_used
      const retry = await supabase.from('profiles').update(payload).eq('id', userId)
      error = retry.error
    }

    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка обновления уровня' }
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   СТОРИС (public.stories) — СТУДИЯ 9:16, ЛАЙКИ, КОММЕНТАРИИ, ПРОСМОТРЫ И REALTIME
   ══════════════════════════════════════════════════════════════════════════ */

export interface StoryRecord {
  id: string
  client_id?: string
  user_id: string
  friend_id?: string | null
  emoji: string
  kicker: string
  headline: string
  detail: string
  from_color: string
  to_color: string
  accent: string
  background_id?: string | null
  background?: string | null
  ambient_emojis?: string[] | null
  canvas_data?: StoryCanvasData | null
  photo?: string | null
  slides?: any[]
  source_day_id?: number | null
  source_pride_index?: number | null
  visibility: string
  created_at: string
  updated_at?: string | null
  expires_at: string
  author?: ProfileRecord
}

function stripExtendedStoryCols(payload: Record<string, any>): Record<string, any> {
  const copy = { ...payload }
  delete copy.canvas_data
  delete copy.background
  delete copy.ambient_emojis
  delete copy.updated_at
  return copy
}

/**
 * Публикация сторис в Supabase (12ч / 24ч / 48ч, canvas_data, background, ambient_emojis)
 */
export async function publishStoryToDb(
  userId: string,
  story: {
    id?: string
    client_id?: string
    emoji?: string
    kicker?: string
    headline?: string
    detail?: string
    from?: string
    to?: string
    accent?: string
    backgroundId?: string
    background?: string | null
    ambientEmojis?: string[]
    canvasData?: StoryCanvasData | null
    photo?: string | null
    sourceDayId?: number | null
    sourcePrideIndex?: number | null
    visibility?: string
    createdAtISO?: string
    updatedAtISO?: string | null
    expires_at?: string
    expiresAtISO?: string
    expiresHours?: number
  }
): Promise<{ ok: boolean; story?: StoryRecord; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    const createdAt = story.createdAtISO || new Date().toISOString()
    const expiresAt =
      story.expires_at ||
      story.expiresAtISO ||
      (story.expiresHours
        ? new Date(new Date(createdAt).getTime() + story.expiresHours * 60 * 60 * 1000).toISOString()
        : new Date(new Date(createdAt).getTime() + 24 * 60 * 60 * 1000).toISOString())
    const storyId = story.id || story.client_id || `story-${Date.now()}`

    const payload: Record<string, any> = {
      client_id: storyId,
      user_id: userId,
      emoji: story.emoji || '🔥',
      kicker: story.kicker || '',
      headline: (story.headline || '').slice(0, 32768),
      detail: (story.detail || '').slice(0, 32768),
      from_color: story.from || '#261109',
      to_color: story.to || '#08080a',
      accent: story.accent || '#d76737',
      background_id: story.backgroundId || story.background || null,
      background: story.background ?? story.backgroundId ?? null,
      ambient_emojis: Array.isArray(story.ambientEmojis) ? story.ambientEmojis : [],
      canvas_data: story.canvasData ?? null,
      photo: story.photo || null,
      slides: [],
      source_day_id: story.sourceDayId || null,
      source_pride_index: story.sourcePrideIndex ?? null,
      visibility: story.visibility || 'public',
      created_at: createdAt,
      updated_at: story.updatedAtISO || createdAt,
      expires_at: expiresAt,
    }

    const { data, error } = await supabase
      .from('stories')
      .upsert(payload, { onConflict: 'user_id,client_id' })
      .select('*, author:profiles!stories_user_id_fkey(*)')
      .single()

    if (!error && data) {
      return { ok: true, story: data as StoryRecord }
    }

    // Фолбэк 1: без join author
    const { data: plainData, error: plainErr } = await supabase
      .from('stories')
      .upsert(payload, { onConflict: 'user_id,client_id' })
      .select()
      .single()

    if (!plainErr && plainData) {
      return { ok: true, story: plainData as StoryRecord }
    }

    // Фолбэк 2: совместимость со старой схемой БД до применения SQL-миграции (без canvas_data / background / ambient_emojis)
    const legacyPayload = stripExtendedStoryCols(payload)
    const { data: legacyData, error: legacyError } = await supabase
      .from('stories')
      .insert(legacyPayload)
      .select()
      .single()

    if (legacyError) {
      return { ok: false, error: legacyError.message }
    }
    return { ok: true, story: legacyData as StoryRecord }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка публикации сторис' }
  }
}

/**
 * Обновление уже опубликованной сторис в Supabase (ставит updated_at = now())
 */
export async function updateStoryInDb(
  userId: string,
  story: {
    id: string
    dbId?: string | null
    emoji?: string
    kicker?: string
    headline?: string
    detail?: string
    from?: string
    to?: string
    accent?: string
    backgroundId?: string
    background?: string | null
    ambientEmojis?: string[]
    canvasData?: StoryCanvasData | null
    photo?: string | null
    visibility?: string
    expiresAtISO?: string
    expires_at?: string
  }
): Promise<{ ok: boolean; story?: StoryRecord; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    const nowISO = new Date().toISOString()
    const patch: Record<string, any> = {
      emoji: story.emoji || '🔥',
      kicker: story.kicker || '',
      headline: (story.headline || '').slice(0, 32768),
      detail: (story.detail || '').slice(0, 32768),
      from_color: story.from || '#261109',
      to_color: story.to || '#08080a',
      accent: story.accent || '#d76737',
      background_id: story.backgroundId || story.background || null,
      background: story.background ?? story.backgroundId ?? null,
      ambient_emojis: Array.isArray(story.ambientEmojis) ? story.ambientEmojis : [],
      canvas_data: story.canvasData ?? null,
      photo: story.photo ?? null,
      visibility: story.visibility || 'public',
      updated_at: nowISO,
      client_updated_at: nowISO,
    }
    if (story.expiresAtISO || story.expires_at) {
      patch.expires_at = story.expiresAtISO || story.expires_at
    }

    const matchTarget = story.dbId || story.id
    const isUuid = UUID_REGEX.test(matchTarget)

    const runUpdate = async (fields: Record<string, any>) => {
      let q = supabase.from('stories').update(fields).eq('user_id', userId)
      if (isUuid) {
        q = q.or(`id.eq.${matchTarget},client_id.eq.${story.id}`)
      } else {
        q = q.eq('client_id', story.id)
      }
      return q.select().maybeSingle()
    }

    let res = await runUpdate(patch)
    if (res.error) {
      res = await runUpdate(stripExtendedStoryCols(patch))
    }

    if (res.error) {
      return { ok: false, error: res.error.message }
    }
    return { ok: true, story: (res.data as StoryRecord) || undefined }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка обновления сторис' }
  }
}

/**
 * Удалить сторис из базы Supabase
 */
export async function deleteStoryFromDb(storyId: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    const isUuid = UUID_REGEX.test(storyId)
    let q = supabase.from('stories').delete()
    if (isUuid) {
      q = q.or(`id.eq.${storyId},client_id.eq.${storyId}`)
    } else {
      q = q.eq('client_id', storyId)
    }

    const { error } = await q
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка удаления сторис' }
  }
}

/**
 * Загрузить одну сторис по id или client_id (для прямых ссылок ?story=<id>)
 */
export async function getStoryByIdFromDb(storyId: string): Promise<StoryRecord | null> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return null

  try {
    const clean = storyId.trim()
    const isUuid = UUID_REGEX.test(clean)

    const buildQuery = (withAuthor: boolean) => {
      let q = supabase
        .from('stories')
        .select(withAuthor ? '*, author:profiles!stories_user_id_fkey(*)' : '*')
      q = isUuid ? q.or(`id.eq.${clean},client_id.eq.${clean}`) : q.eq('client_id', clean)
      return q.limit(1).maybeSingle()
    }

    const res = await buildQuery(true)
    if (!res.error && res.data) {
      const row = res.data as any
      return {
        ...row,
        author: row.author ? mapProfileRecord(row.author) : undefined,
      }
    }

    const plain = await buildQuery(false)
    if (plain.error || !plain.data) return null
    const row = plain.data as any
    const author = row.user_id ? await getProfile(row.user_id).catch(() => null) : null
    return {
      ...row,
      author: author ?? undefined,
    }
  } catch {
    return null
  }
}

/**
 * Загрузить активные сторис (по expires_at > now) от всех доступных пользователей
 */
export async function getActiveStories(): Promise<StoryRecord[]> {
  const supabase = getSupabase()
  if (!supabase) return []

  try {
    const nowISO = new Date().toISOString()
    const fallbackSinceISO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

    // 1. Попытка запроса с join профиля автора
    try {
      const { data, error } = await supabase
        .from('stories')
        .select('*, author:profiles!stories_user_id_fkey(*)')
        .or(`expires_at.gt.${nowISO},and(expires_at.is.null,created_at.gte.${fallbackSinceISO})`)
        .order('created_at', { ascending: false })
        .limit(120)

      if (!error && Array.isArray(data)) {
        return data.map((row: any) => ({
          ...row,
          author: row.author ? mapProfileRecord(row.author) : undefined,
        }))
      }
    } catch {}

    // 2. Fallback без foreign key
    const { data: plainData, error: plainError } = await supabase
      .from('stories')
      .select('*')
      .or(`expires_at.gt.${nowISO},and(expires_at.is.null,created_at.gte.${fallbackSinceISO})`)
      .order('created_at', { ascending: false })
      .limit(120)

    if (plainError || !Array.isArray(plainData)) return []

    // Подгрузка авторов
    const userIds = Array.from(new Set(plainData.map((s: any) => s.user_id).filter(Boolean)))
    const profilesMap = userIds.length > 0 ? await getProfilesByIds(userIds) : {}

    return plainData.map((row: any) => ({
      ...row,
      author: profilesMap[row.user_id],
    }))
  } catch (err) {
    console.error('getActiveStories error:', err)
    return []
  }
}

async function resolveCurrentAuthUid(fallbackId?: string | null): Promise<string | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    if (data?.session?.user?.id) return data.session.user.id
  } catch {}
  return fallbackId && UUID_REGEX.test(fallbackId) ? fallbackId : null
}

/**
 * Загрузить агрегированные счётчики лайков, комментариев и просмотров для списка story_id
 */
export async function fetchStoryEngagementMeta(
  storyIds: string[],
  viewerId?: string | null
): Promise<Record<string, StoryEngagementSummary>> {
  const cleanIds = Array.from(new Set(storyIds.map((s) => s.trim()).filter(Boolean)))
  const map: Record<string, StoryEngagementSummary> = {}
  for (const id of cleanIds) {
    map[id] = { storyId: id, likeCount: 0, likedByMe: false, commentCount: 0, viewCount: 0 }
  }
  const supabase = getSupabase()
  if (!supabase || cleanIds.length === 0) return map

  const effectiveUid = (await resolveCurrentAuthUid(viewerId))?.toLowerCase() ?? null

  try {
    const [likesRes, commentsRes, viewsRes] = await Promise.all([
      supabase.from('story_likes').select('story_id, user_id').in('story_id', cleanIds),
      supabase.from('story_comments').select('story_id').in('story_id', cleanIds),
      supabase.from('story_views').select('story_id, viewer_id').in('story_id', cleanIds),
    ])

    if (!likesRes.error && Array.isArray(likesRes.data)) {
      for (const row of likesRes.data as any[]) {
        const sid = String(row.story_id || '')
        const bucket = map[sid]
        if (!bucket) continue
        bucket.likeCount += 1
        if (effectiveUid && String(row.user_id || '').toLowerCase() === effectiveUid) {
          bucket.likedByMe = true
        }
      }
    }

    if (!commentsRes.error && Array.isArray(commentsRes.data)) {
      for (const row of commentsRes.data as any[]) {
        const sid = String(row.story_id || '')
        if (map[sid]) map[sid].commentCount += 1
      }
    }

    if (!viewsRes.error && Array.isArray(viewsRes.data)) {
      for (const row of viewsRes.data as any[]) {
        const sid = String(row.story_id || '')
        if (map[sid]) map[sid].viewCount += 1
      }
    }
  } catch {}

  return map
}

/**
 * Поставить или снять белый лайк (public.story_likes)
 */
export async function toggleStoryLikeInDb(
  storyId: string,
  viewerId?: string | null
): Promise<{ ok: boolean; liked: boolean; count?: number; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return { ok: false, liked: false, error: 'База данных не подключена' }

  const authUid = await resolveCurrentAuthUid(viewerId)
  if (!authUid) {
    return { ok: false, liked: false, error: 'Войдите в аккаунт, чтобы ставить лайки' }
  }

  try {
    const { data: existing, error: checkErr } = await supabase
      .from('story_likes')
      .select('id')
      .eq('story_id', storyId)
      .eq('user_id', authUid)
      .maybeSingle()

    if (checkErr) {
      return { ok: false, liked: false, error: checkErr.message }
    }

    let nextLiked = false
    if (existing?.id) {
      const { error: delErr } = await supabase.from('story_likes').delete().eq('id', existing.id)
      if (delErr) return { ok: false, liked: true, error: delErr.message }
      nextLiked = false
    } else {
      const { error: insErr } = await supabase
        .from('story_likes')
        .insert({ story_id: storyId, user_id: authUid })
      if (insErr && insErr.code !== '23505') {
        return { ok: false, liked: false, error: insErr.message }
      }
      nextLiked = true
    }

    const { data: rowsAfter } = await supabase
      .from('story_likes')
      .select('user_id')
      .eq('story_id', storyId)

    const count = Array.isArray(rowsAfter) ? rowsAfter.length : undefined
    return { ok: true, liked: nextLiked, count }
  } catch (err: any) {
    return { ok: false, liked: false, error: err?.message || 'Ошибка лайка сторис' }
  }
}

/**
 * Записать просмотр сторис (public.story_views)
 */
export async function recordStoryViewInDb(
  storyId: string,
  viewerId?: string | null
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return

  const authUid = await resolveCurrentAuthUid(viewerId)
  if (!authUid) return

  try {
    await supabase
      .from('story_views')
      .upsert(
        {
          story_id: storyId,
          viewer_id: authUid,
          viewed_at: new Date().toISOString(),
        },
        { onConflict: 'story_id,viewer_id' }
      )
  } catch {}
}

/**
 * Список пользователей, посмотревших сторис (public.story_views)
 */
export async function fetchStoryViewsListFromDb(storyId: string): Promise<StoryEngagementUser[]> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return []

  try {
    const { data, error } = await supabase
      .from('story_views')
      .select('viewer_id, viewed_at')
      .eq('story_id', storyId)
      .order('viewed_at', { ascending: false })
      .limit(100)

    if (error || !Array.isArray(data) || data.length === 0) return []
    const ids = Array.from(new Set(data.map((r: any) => r.viewer_id).filter(Boolean)))
    const profiles = await getProfilesByIds(ids)

    return data.map((row: any) => {
      const p = profiles[row.viewer_id]
      return {
        userId: row.viewer_id,
        displayName: p?.display_name || p?.username || 'Пользователь',
        username: p?.username || 'user',
        avatarUrl: p?.avatar_image || p?.avatar_url || null,
        avatarColor: p?.avatar_color || '#d76737',
        verified: Boolean(p?.verified),
        atISO: row.viewed_at || new Date().toISOString(),
      }
    })
  } catch {
    return []
  }
}

/**
 * Список пользователей, лайкнувших сторис (public.story_likes)
 */
export async function fetchStoryLikesListFromDb(storyId: string): Promise<StoryEngagementUser[]> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return []

  try {
    const { data, error } = await supabase
      .from('story_likes')
      .select('user_id, created_at')
      .eq('story_id', storyId)
      .order('created_at', { ascending: false })
      .limit(100)

    if (error || !Array.isArray(data) || data.length === 0) return []
    const ids = Array.from(new Set(data.map((r: any) => r.user_id).filter(Boolean)))
    const profiles = await getProfilesByIds(ids)

    return data.map((row: any) => {
      const p = profiles[row.user_id]
      return {
        userId: row.user_id,
        displayName: p?.display_name || p?.username || 'Пользователь',
        username: p?.username || 'user',
        avatarUrl: p?.avatar_image || p?.avatar_url || null,
        avatarColor: p?.avatar_color || '#d76737',
        verified: Boolean(p?.verified),
        atISO: row.created_at || new Date().toISOString(),
      }
    })
  } catch {
    return []
  }
}

/**
 * Загрузить комментарии к сторис (public.story_comments)
 */
export async function fetchStoryCommentsFromDb(storyId: string): Promise<StoryComment[]> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return []

  try {
    const { data, error } = await supabase
      .from('story_comments')
      .select('*')
      .eq('story_id', storyId)
      .order('created_at', { ascending: true })
      .limit(200)

    if (error || !Array.isArray(data) || data.length === 0) return []
    const ids = Array.from(new Set(data.map((r: any) => r.user_id).filter(Boolean)))
    const profiles = await getProfilesByIds(ids)

    return data.map((row: any) => {
      const p = profiles[row.user_id]
      return {
        id: String(row.id),
        storyId: String(row.story_id),
        userId: String(row.user_id),
        authorName: p?.display_name || p?.username || 'Пользователь',
        username: p?.username || 'user',
        avatarUrl: p?.avatar_image || p?.avatar_url || null,
        avatarColor: p?.avatar_color || '#d76737',
        verified: Boolean(p?.verified),
        text: String(row.text || ''),
        createdAtISO: row.created_at || new Date().toISOString(),
      }
    })
  } catch {
    return []
  }
}

/**
 * Создать комментарий к сторис (public.story_comments)
 */
export async function createStoryCommentInDb(
  storyId: string,
  text: string,
  viewerId?: string | null
): Promise<{ ok: boolean; comment?: StoryComment; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !storyId) return { ok: false, error: 'База данных не подключена' }

  const trimmed = (text || '').trim().slice(0, 32768)
  if (!trimmed) return { ok: false, error: 'Введите комментарий' }

  const authUid = await resolveCurrentAuthUid(viewerId)
  if (!authUid) {
    return { ok: false, error: 'Войдите в аккаунт, чтобы комментировать' }
  }

  try {
    const { data, error } = await supabase
      .from('story_comments')
      .insert({
        story_id: storyId,
        user_id: authUid,
        text: trimmed,
      })
      .select('*')
      .single()

    if (error || !data) {
      return { ok: false, error: error?.message || 'Не удалось отправить комментарий' }
    }

    const p = getCachedProfileSync(authUid) || (await getProfile(authUid).catch(() => null))
    return {
      ok: true,
      comment: {
        id: String(data.id),
        storyId: String(data.story_id),
        userId: String(data.user_id),
        authorName: p?.display_name || p?.username || 'Пользователь',
        username: p?.username || 'user',
        avatarUrl: p?.avatar_image || p?.avatar_url || null,
        avatarColor: p?.avatar_color || '#d76737',
        verified: Boolean(p?.verified),
        text: String(data.text || trimmed),
        createdAtISO: data.created_at || new Date().toISOString(),
      },
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка отправки комментария' }
  }
}

/**
 * Удалить комментарий к сторис (автор комментария или автор сторис по RLS)
 */
export async function deleteStoryCommentInDb(
  commentId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !commentId) return { ok: false, error: 'База данных не подключена' }

  try {
    const { data, error } = await supabase
      .from('story_comments')
      .delete()
      .eq('id', commentId)
      .select('id')

    if (error) return { ok: false, error: error.message }
    if (!Array.isArray(data) || data.length === 0) {
      return { ok: false, error: 'Недостаточно прав или комментарий уже удалён' }
    }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка удаления комментария' }
  }
}

/**
 * Подписка на изменения сторис через Supabase Realtime
 */
export function subscribeToStories(onChange: () => void) {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('stories')
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stories' },
        () => {
          onChange()
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/**
 * Подписка Realtime на лайки, комментарии и просмотры сторис
 */
export function subscribeToStoryInteractions(onChange: (storyId?: string | null) => void) {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('story-inter')
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'story_likes' },
        (payload: any) => {
          onChange((payload.new as any)?.story_id || (payload.old as any)?.story_id || null)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'story_comments' },
        (payload: any) => {
          onChange((payload.new as any)?.story_id || (payload.old as any)?.story_id || null)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'story_views' },
        (payload: any) => {
          onChange((payload.new as any)?.story_id || (payload.old as any)?.story_id || null)
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   МЕССЕНДЖЕР: СООБЩЕНИЯ, СТАТУСЫ И REALTIME
   ══════════════════════════════════════════════════════════════════════════ */

export interface DirectMessageRecord {
  id: string
  client_id?: string
  user_id?: string
  thread_key: string
  author_id: string
  recipient_id?: string | null
  body: string
  attachment?: any
  reactions?: any[]
  is_read: boolean
  read_by?: string[] | null
  is_system?: boolean
  call_meta?: any
  type?: string
  media?: any
  reply_to?: any
  forward_from?: any
  poll?: any
  link_preview?: any
  is_pinned?: boolean
  is_edited?: boolean
  sent_at: string
  created_at?: string
  updated_at?: string
}

/**
 * Загрузить сообщения диалога между двумя пользователями из Supabase
 */
export async function getDirectMessages(
  myUserId: string,
  peerId: string,
  limit = 200
): Promise<DirectMessageRecord[]> {
  const supabase = getSupabase()
  if (!supabase || !myUserId || !peerId) return []

  try {
    const symmetricKey = getDirectThreadKey(myUserId, peerId)
    const orClause =
      peerId === 'saved-messages'
        ? `thread_key.eq.${symmetricKey},and(author_id.eq.${myUserId},recipient_id.is.null)`
        : `thread_key.eq.${symmetricKey},thread_key.eq.${peerId},and(author_id.eq.${myUserId},recipient_id.eq.${peerId}),and(author_id.eq.${peerId},recipient_id.eq.${myUserId})`

    const { data, error } = await supabase
      .from('direct_messages')
      .select('*')
      .or(orClause)
      .order('sent_at', { ascending: true })
      .limit(limit)

    if (error || !data) return []
    return data as DirectMessageRecord[]
  } catch (err) {
    console.error('getDirectMessages error:', err)
    return []
  }
}

/**
 * Загрузить все диалоги/сообщения текущего пользователя из Supabase (SSOT при загрузке / F5)
 */
export async function getAllUserDirectMessages(
  myUserId: string,
  limit = 600
): Promise<{ ok: boolean; messages: DirectMessageRecord[]; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !myUserId) return { ok: false, messages: [], error: 'Supabase client unavailable' }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(myUserId)
  if (!isUuid) return { ok: false, messages: [], error: 'Invalid user ID' }

  try {
    const { data, error } = await supabase
      .from('direct_messages')
      .select('*')
      .or(`author_id.eq.${myUserId},recipient_id.eq.${myUserId}`)
      .order('sent_at', { ascending: true })
      .limit(limit)

    if (error) return { ok: false, messages: [], error: error.message }
    return { ok: true, messages: (data || []) as DirectMessageRecord[] }
  } catch (err: any) {
    return { ok: false, messages: [], error: err?.message || 'Fetch error' }
  }
}

/**
 * Отправить сообщение в Supabase
 */
export async function sendDirectMessageToDb(params: {
  userId: string
  authorId: string
  recipientId: string
  threadKey?: string
  body: string
  clientId?: string
  attachment?: any
  media?: any
  replyTo?: any
  forwardFrom?: any
  poll?: any
  linkPreview?: any
  type?: string
  isSystem?: boolean
}): Promise<{ ok: boolean; message?: DirectMessageRecord; error?: string }> {
  try {
    // Защита от Base64: файлы должны быть в бакете chat-media, а в БД — только URL
    if (params.body && (params.body.includes('data:image/') || params.body.includes('data:audio/'))) {
      return { ok: false, error: 'Base64 запрещён в тексте сообщения. Используйте загрузку в chat-media.' }
    }
    if (params.media?.url && typeof params.media.url === 'string' && params.media.url.startsWith('data:')) {
      return { ok: false, error: 'Base64 запрещён в медиа-вложениях. Загружайте файлы в хранилище chat-media.' }
    }

    const supabase = getSupabase()
    if (!supabase) return { ok: false, error: 'База данных не подключена' }

    const isUuid = (str?: string | null) =>
      typeof str === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)

    const isGroup = params.recipientId.startsWith('group-') || Boolean(params.threadKey?.startsWith('group'))
    const isSaved = params.recipientId === 'saved-messages'
    const symmetricKey = getDirectThreadKey(params.authorId || params.userId, params.recipientId)
    const finalThreadKey = params.threadKey || (isGroup ? `group:${params.recipientId}` : symmetricKey)
    const finalRecipientId = isGroup
      ? null
      : isSaved
        ? (isUuid(params.authorId) ? params.authorId : null)
        : (isUuid(params.recipientId) ? params.recipientId : null)
    const nowISO = new Date().toISOString()

    const payload: Record<string, any> = {
      client_id: params.clientId || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      user_id: isUuid(params.userId) ? params.userId : null,
      author_id: params.authorId,
      recipient_id: finalRecipientId,
      thread_key: finalThreadKey,
      body: params.body,
      attachment: params.attachment || null,
      media: params.media || null,
      reply_to: params.replyTo || null,
      forward_from: params.forwardFrom || null,
      poll: params.poll || null,
      link_preview: params.linkPreview || null,
      type: params.type || 'text',
      reactions: [],
      is_read: false,
      is_system: Boolean(params.isSystem || params.type === 'system'),
      ...(isGroup && isUuid(params.authorId) ? { read_by: [params.authorId] } : {}),
      sent_at: nowISO,
    }

    // Проверка размера строки (расширено до 128 КБ для длинных постов до 32 768 символов)
    const rowSizeBytes = new TextEncoder().encode(JSON.stringify(payload)).length
    if (rowSizeBytes > 131072) {
      return { ok: false, error: `Размер строки сообщения (${rowSizeBytes} байт) превышает допустимый лимит` }
    }

    let { data, error } = await supabase
      .from('direct_messages')
      .insert(payload)
      .select()
      .single()

    // Fallback если в конкретной миграции нет колонки user_id
    if (error && error.message?.includes('user_id')) {
      const { user_id: _omitted, ...withoutUserId } = payload
      const retry = await supabase
        .from('direct_messages')
        .insert(withoutUserId)
        .select()
        .single()
      data = retry.data
      error = retry.error
    }

    if (error) {
      if (error.code === '23505') {
        return { ok: true, message: payload as unknown as DirectMessageRecord }
      }
      return { ok: false, error: error.message }
    }

    if (!isGroup && !isSaved && finalRecipientId && finalRecipientId !== params.authorId && !params.isSystem) {
      fireTelegramEventNotification({
        eventType: 'directMessages',
        recipientId: finalRecipientId,
        previewText: params.body,
        messageType: params.type || 'text',
      })
    }

    return { ok: true, message: data as DirectMessageRecord }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка отправки сообщения' }
  }
}

/**
 * Удалить одно сообщение из Supabase direct_messages (по UUID id или client_id)
 */
export async function deleteDirectMessageFromDb(
  messageId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !messageId) return { ok: false, error: 'Invalid args' }

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
    let q = supabase.from('direct_messages').delete()
    if (isUuid) {
      q = q.or(`id.eq.${messageId},client_id.eq.${messageId}`)
    } else {
      q = q.eq('client_id', messageId)
    }
    const { error } = await q
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Delete failed' }
  }
}

/**
 * Массовое удаление сообщений из Supabase direct_messages
 */
export async function deleteDirectMessagesBulkFromDb(
  messageIds: string[]
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !Array.isArray(messageIds) || messageIds.length === 0) return { ok: false }

  try {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const uuids = messageIds.filter((id) => uuidRe.test(id))
    const clientIds = messageIds.filter((id) => !uuidRe.test(id))

    const tasks: PromiseLike<any>[] = []
    if (uuids.length > 0) {
      tasks.push(supabase.from('direct_messages').delete().in('id', uuids))
      tasks.push(supabase.from('direct_messages').delete().in('client_id', uuids))
    }
    if (clientIds.length > 0) {
      tasks.push(supabase.from('direct_messages').delete().in('client_id', clientIds))
    }
    await Promise.all(tasks)
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message }
  }
}

/**
 * Полностью очистить / удалить историю переписки с конкретным пользователем в Supabase direct_messages
 */
export async function deleteThreadMessagesFromDb(
  myUserId: string,
  peerId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !myUserId || !peerId) return { ok: false, error: 'Missing ids' }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(myUserId)
  if (!isUuid) return { ok: false, error: 'Not authenticated with Supabase UUID' }

  try {
    const symmetricKey = getDirectThreadKey(myUserId, peerId)
    const isPeerUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(peerId)
    const groupUuid = extractDbGroupUuid(peerId)
    let orClause = groupUuid
      ? `thread_key.eq.group:group-${groupUuid},thread_key.eq.group:${groupUuid},thread_key.eq.group-${groupUuid},thread_key.eq.${peerId}`
      : `thread_key.eq.${symmetricKey},thread_key.eq.${peerId}`
    if (peerId === 'saved-messages') {
      orClause += `,and(author_id.eq.${myUserId},recipient_id.eq.${myUserId}),and(author_id.eq.${myUserId},recipient_id.is.null)`
    } else if (isPeerUuid) {
      orClause += `,and(author_id.eq.${myUserId},recipient_id.eq.${peerId}),and(author_id.eq.${peerId},recipient_id.eq.${myUserId})`
    }

    const { error } = await supabase
      .from('direct_messages')
      .delete()
      .or(orClause)

    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to delete thread messages' }
  }
}

/**
 * Обновить данные опроса сообщения в Supabase
 */
export async function updateDirectMessagePoll(
  messageId: string,
  poll: any
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !messageId) return { ok: false }

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
    const matchCol = isUuid ? 'id' : 'client_id'
    let { error } = await supabase
      .from('direct_messages')
      .update({ poll })
      .eq(matchCol, messageId)

    if (error && isUuid) {
      const retry = await supabase.from('direct_messages').update({ poll }).eq('client_id', messageId)
      error = retry.error
    }

    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message }
  }
}

/**
 * Отметить входящие сообщения как прочитанные
 */
export async function markDirectMessagesAsRead(
  myUserId: string,
  peerId: string
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !myUserId || !peerId) return

  try {
    await supabase
      .from('direct_messages')
      .update({ is_read: true })
      .eq('recipient_id', myUserId)
      .eq('author_id', peerId)
      .eq('is_read', false)
  } catch {}
}

/**
 * Отметить входящие сообщения в группе как прочитанные (добавить userId в read_by)
 */
export async function markGroupMessagesAsReadDb(
  groupIdOrThreadId: string,
  myUserId: string
): Promise<void> {
  const supabase = getSupabase()
  const groupUuid = extractDbGroupUuid(groupIdOrThreadId)
  if (!supabase || !groupUuid || !myUserId || !UUID_REGEX.test(myUserId)) return

  try {
    const { error } = await supabase.rpc('mark_group_messages_read', {
      p_group_id: groupUuid,
    })
    if (!error) return
  } catch {}

  // Fallback если RPC ещё не создан: обновляем read_by на клиенте через UPDATE RLS
  try {
    const keys = [`group:group-${groupUuid}`, `group:${groupUuid}`, `group-${groupUuid}`]
    const { data: rows } = await supabase
      .from('direct_messages')
      .select('id, read_by')
      .in('thread_key', keys)
      .neq('author_id', myUserId)
      .limit(200)

    if (!Array.isArray(rows) || rows.length === 0) return
    const unreadRows = rows.filter((r: any) => !Array.isArray(r.read_by) || !r.read_by.includes(myUserId))
    await Promise.all(
      unreadRows.slice(0, 50).map((r: any) => {
        const nextReadBy = Array.from(new Set([...(Array.isArray(r.read_by) ? r.read_by : []), myUserId]))
        return supabase.from('direct_messages').update({ read_by: nextReadBy }).eq('id', r.id)
      })
    )
  } catch {}
}

/**
 * Подсчёт непрочитанных входящих личных сообщений напрямую через браузерный Supabase (RLS)
 */
export async function getUnreadDirectMessageCountFromDb(myUserId: string): Promise<number> {
  const supabase = getSupabase()
  if (!supabase || !myUserId) return 0

  try {
    const { count, error } = await supabase
      .from('direct_messages')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', myUserId)
      .eq('is_read', false)

    if (error || typeof count !== 'number') return 0
    return Math.max(0, count)
  } catch {
    return 0
  }
}

/**
 * Обновить реакции к сообщению в Supabase
 */
export async function updateDirectMessageReactions(
  messageId: string,
  reactions: any[]
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !messageId) return

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
    if (isUuid) {
      await supabase
        .from('direct_messages')
        .update({ reactions })
        .eq('id', messageId)
    } else {
      await supabase
        .from('direct_messages')
        .update({ reactions })
        .eq('client_id', messageId)
    }
  } catch (e) {
    console.warn('[Ogonek] Update reactions error:', e)
  }
}

/**
 * Закрепить / открепить сообщение в Supabase
 */
export async function updateDirectMessagePin(
  messageId: string,
  isPinned: boolean
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !messageId) return

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
    if (isUuid) {
      await supabase
        .from('direct_messages')
        .update({ is_pinned: isPinned })
        .eq('id', messageId)
    } else {
      await supabase
        .from('direct_messages')
        .update({ is_pinned: isPinned })
        .eq('client_id', messageId)
    }
  } catch (e) {
    console.warn('[Ogonek] Update pin error:', e)
  }
}

/**
 * Отредактировать текст сообщения в Supabase
 */
export async function updateDirectMessageBody(
  messageId: string,
  newText: string
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !messageId) return

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
    const patch = { body: newText, edited_at: new Date().toISOString() }
    if (isUuid) {
      await supabase.from('direct_messages').update(patch).eq('id', messageId)
    } else {
      await supabase.from('direct_messages').update(patch).eq('client_id', messageId)
    }
  } catch (e) {
    console.warn('[Ogonek] Update message body error:', e)
  }
}

/**
 * Обновить ИИ-расшифровку голосового сообщения в Supabase
 */
export async function updateDirectMessageTranscript(
  messageId: string,
  transcript: string
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !messageId) return

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
    if (isUuid) {
      await supabase
        .from('direct_messages')
        .update({ transcript })
        .eq('id', messageId)
    } else {
      await supabase
        .from('direct_messages')
        .update({ transcript })
        .eq('client_id', messageId)
    }
  } catch (e) {
    console.warn('[Ogonek] Update message transcript error:', e)
  }
}

/**
 * Realtime подписка на входящие, обновленные и удаленные сообщения
 */
export function subscribeToDirectMessages(
  onMessage: (message: DirectMessageRecord) => void,
  onUpdate?: (message: DirectMessageRecord) => void,
  onDelete?: (oldRecord: Partial<DirectMessageRecord>) => void
) {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('dm')
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'direct_messages' },
        (payload) => {
          if (payload.new) {
            onMessage(payload.new as DirectMessageRecord)
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'direct_messages' },
        (payload) => {
          if (payload.new && onUpdate) {
            onUpdate(payload.new as DirectMessageRecord)
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'direct_messages' },
        (payload) => {
          if (payload.old && onDelete) {
            onDelete(payload.old as Partial<DirectMessageRecord>)
          }
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   EVIDENCE VAULT (ФАКТЫ СИЛЫ) — ПОЛНЫЙ CRUD В SUPABASE
   ══════════════════════════════════════════════════════════════════════════ */

export interface EvidenceVaultRecord {
  id: string
  client_id?: string
  user_id: string
  title: string
  description: string
  date: string
  category: string
  pinned: boolean
  media_url?: string | null
  created_at: string
  updated_at?: string
}

/**
 * Получить факты силы пользователя из Supabase
 */
export async function getEvidenceVaultStatus(
  userId: string
): Promise<{ ok: boolean; items: EvidenceVaultRecord[] }> {
  const supabase = getSupabase()
  if (!supabase || !userId) return { ok: false, items: [] }

  try {
    const { data, error } = await supabase
      .from('evidence_vault')
      .select('*')
      .eq('user_id', userId)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })

    if (error) return { ok: false, items: [] }
    return { ok: true, items: Array.isArray(data) ? (data as EvidenceVaultRecord[]) : [] }
  } catch {
    return { ok: false, items: [] }
  }
}

export async function getEvidenceVault(userId: string): Promise<EvidenceVaultRecord[]> {
  const { items } = await getEvidenceVaultStatus(userId)
  return items
}

/**
 * Добавить факт силы в Evidence Vault в Supabase
 */
export async function addEvidenceVaultItem(
  userId: string,
  item: {
    id?: string
    client_id?: string
    title: string
    description?: string
    date: string
    category?: string
    pinned?: boolean
    media_url?: string | null
  }
): Promise<{ ok: boolean; item?: EvidenceVaultRecord; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !userId) return { ok: false, error: 'База данных не подключена' }

  try {
    const nowISO = new Date().toISOString()
    const clientId = item.client_id || item.id || `ev-${Date.now()}`

    const payload = {
      client_id: clientId,
      user_id: userId,
      title: item.title.trim(),
      description: item.description?.trim() || '',
      date: item.date,
      category: item.category || 'Сомнения',
      pinned: Boolean(item.pinned),
      media_url: item.media_url || null,
      created_at: nowISO,
      updated_at: nowISO,
    }

    const { data, error } = await supabase
      .from('evidence_vault')
      .insert(payload)
      .select()
      .single()

    if (error) return { ok: false, error: error.message }
    return { ok: true, item: data as EvidenceVaultRecord }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка сохранения факта силы' }
  }
}

/**
 * Переключить закрепление факта силы
 */
export async function toggleEvidenceVaultPin(
  itemId: string,
  pinned: boolean
): Promise<boolean> {
  const supabase = getSupabase()
  if (!supabase || !itemId) return false

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemId)
    let q = supabase.from('evidence_vault').update({
      pinned,
      updated_at: new Date().toISOString(),
    })

    if (isUuid) {
      q = q.or(`id.eq.${itemId},client_id.eq.${itemId}`)
    } else {
      q = q.eq('client_id', itemId)
    }

    const { error } = await q
    return !error
  } catch {
    return false
  }
}

/**
 * Удалить факт силы из Evidence Vault
 */
export async function deleteEvidenceVaultItem(itemId: string): Promise<boolean> {
  const supabase = getSupabase()
  if (!supabase || !itemId) return false

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemId)
    let q = supabase.from('evidence_vault').delete()
    if (isUuid) {
      q = q.or(`id.eq.${itemId},client_id.eq.${itemId}`)
    } else {
      q = q.eq('client_id', itemId)
    }

    const { error } = await q
    return !error
  } catch {
    return false
  }
}

export type CallStatus = 'ringing' | 'connected' | 'accepted' | 'ended' | 'rejected' | 'declined' | 'missed' | 'busy'

export type CallSessionRecord = {
  id: string
  caller_id: string
  receiver_id: string
  status: CallStatus
  is_video: boolean
  duration_seconds?: number
  reconnect_count?: number
  ice_transport?: string
  started_at?: string
  ended_at?: string
  created_at?: string
  updated_at?: string
}

/**
 * Проверить возможность звонка (блок не дозванивается, статус busy)
 */
export async function canInitiateCall(params: {
  callerId: string
  receiverId: string
}): Promise<{ allowed: boolean; reason?: string; message?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { allowed: true }

  try {
    const { data, error } = await supabase.rpc('can_initiate_call', {
      p_caller_id: params.callerId,
      p_receiver_id: params.receiverId,
    })
    if (error) {
      console.warn('[canInitiateCall] RPC error, allowing as fallback:', error)
      return { allowed: true }
    }
    return data as { allowed: boolean; reason?: string; message?: string }
  } catch {
    return { allowed: true }
  }
}

/**
 * Зафиксировать итог звонка в call_sessions и добавить системную строку в чат
 */
export async function recordCallResult(params: {
  sessionId: string
  finalStatus: 'ended' | 'rejected' | 'missed' | 'busy'
  durationSeconds?: number
  isVideo?: boolean
}): Promise<{ ok: boolean; systemText?: string; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !params.sessionId) return { ok: true }

  try {
    const { data, error } = await supabase.rpc('record_call_result', {
      p_session_id: params.sessionId,
      p_final_status: params.finalStatus,
      p_duration_seconds: params.durationSeconds || 0,
      p_is_video: Boolean(params.isVideo),
    })
    if (error) {
      // Fallback на обычный updateCallSessionStatus
      await updateCallSessionStatus(params.sessionId, params.finalStatus, params.durationSeconds)
      return { ok: true }
    }
    return data as { ok: boolean; systemText?: string }
  } catch (err: any) {
    return { ok: false, error: err?.message }
  }
}

/**
 * Создать сессию звонка в Supabase (или локальный fallback при отсутствии БД)
 */
export async function createCallSession(params: {
  caller_id: string
  receiver_id: string
  is_video: boolean
}): Promise<{ session?: CallSessionRecord; error?: string }> {
  const supabase = getSupabase()
  const fallbackSession: CallSessionRecord = {
    id: `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    caller_id: params.caller_id,
    receiver_id: params.receiver_id,
    status: 'ringing',
    is_video: params.is_video,
    duration_seconds: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  if (!supabase) {
    return { session: fallbackSession }
  }

  try {
    const { data, error } = await supabase
      .from('call_sessions')
      .insert({
        caller_id: params.caller_id,
        receiver_id: params.receiver_id,
        is_video: params.is_video,
        status: 'ringing',
        duration_seconds: 0,
      })
      .select('*')
      .single()

    if (error) {
      return { session: fallbackSession }
    }

    return { session: data as CallSessionRecord }
  } catch {
    return { session: fallbackSession }
  }
}

/**
 * Обновить статус звонка (accepted, rejected, ended)
 */
export async function updateCallSessionStatus(
  sessionId: string,
  status: CallStatus,
  durationSeconds?: number
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !sessionId) return { ok: true }

  try {
    const updates: Record<string, any> = {
      status,
      updated_at: new Date().toISOString(),
    }
    if (typeof durationSeconds === 'number') {
      updates.duration_seconds = durationSeconds
    }

    const { error } = await supabase
      .from('call_sessions')
      .update(updates)
      .eq('id', sessionId)

    return { ok: !error, error: error?.message }
  } catch (err: any) {
    return { ok: false, error: err?.message }
  }
}

/**
 * Получить сессию звонка по ID
 */
export async function getCallSession(sessionId: string): Promise<CallSessionRecord | null> {
  const supabase = getSupabase()
  if (!supabase || !sessionId) return null

  try {
    const { data, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('id', sessionId)
      .single()

    if (error || !data) return null
    return data as CallSessionRecord
  } catch {
    return null
  }
}

export function extractDbGroupUuid(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null
  const stripped = value.trim().replace(/^group:/i, '').replace(/^group-/i, '')
  return UUID_REGEX.test(stripped) ? stripped.toLowerCase() : null
}

/**
 * Загрузить группы пользователя из Supabase (chat_groups + chat_group_members)
 */
export async function getUserChatGroupsFromDb(userId: string): Promise<{
  ok: boolean
  groups: Array<{
    id: string
    title: string
    avatarColor: string
    avatarEmoji?: string
    avatarImage?: string | null
    creatorId: string
    adminsOnly: boolean
    description: string
    createdAtISO: string
    memberIds: string[]
    adminIds: string[]
    role: 'owner' | 'admin' | 'member'
    inviteCode?: string | null
  }>
}> {
  const supabase = getSupabase()
  if (!supabase || !userId || !UUID_REGEX.test(userId)) {
    return { ok: false, groups: [] }
  }

  try {
    const [memberRowsRes, ownedRowsRes] = await Promise.all([
      supabase
        .from('chat_group_members')
        .select('group_id, role')
        .eq('user_id', userId),
      supabase
        .from('chat_groups')
        .select('*')
        .eq('creator_id', userId),
    ])

    const roleByGroup = new Map<string, 'owner' | 'admin' | 'member'>()
    const groupIdsSet = new Set<string>()

    if (Array.isArray(memberRowsRes.data)) {
      for (const r of memberRowsRes.data) {
        if (r.group_id) {
          groupIdsSet.add(r.group_id)
          roleByGroup.set(r.group_id, (r.role as any) || 'member')
        }
      }
    }
    if (Array.isArray(ownedRowsRes.data)) {
      for (const g of ownedRowsRes.data) {
        if (g.id) {
          groupIdsSet.add(g.id)
          if (!roleByGroup.has(g.id)) roleByGroup.set(g.id, 'owner')
        }
      }
    }

    const groupIds = Array.from(groupIdsSet)
    if (groupIds.length === 0) return { ok: true, groups: [] }

    const [groupsRes, allMembersRes] = await Promise.all([
      supabase.from('chat_groups').select('*').in('id', groupIds),
      supabase.from('chat_group_members').select('group_id, user_id, role').in('group_id', groupIds),
    ])

    if (groupsRes.error || !Array.isArray(groupsRes.data)) {
      return { ok: false, groups: [] }
    }

    const membersByGroup = new Map<string, string[]>()
    const adminsByGroup = new Map<string, string[]>()
    if (Array.isArray(allMembersRes.data)) {
      for (const m of allMembersRes.data) {
        if (!m.group_id || !m.user_id) continue
        const list = membersByGroup.get(m.group_id) ?? []
        list.push(m.user_id)
        membersByGroup.set(m.group_id, list)
        if (m.role === 'owner' || m.role === 'admin') {
          const aList = adminsByGroup.get(m.group_id) ?? []
          aList.push(m.user_id)
          adminsByGroup.set(m.group_id, aList)
        }
      }
    }

    const groups = groupsRes.data.map((g: any) => {
      const resolvedRole = roleByGroup.get(g.id) || (g.creator_id === userId ? 'owner' : 'member')
      const canSeeInvite = resolvedRole === 'owner' || resolvedRole === 'admin' || g.creator_id === userId
      return {
        id: String(g.id),
        title: g.title || 'Группа',
        avatarColor: g.avatar_color || '#ff7a18',
        avatarEmoji: g.avatar_emoji || '🔥',
        avatarImage: g.avatar_image || null,
        creatorId: String(g.creator_id || userId),
        adminsOnly: Boolean(g.admins_only),
        description: g.description || '',
        createdAtISO: g.created_at || new Date().toISOString(),
        memberIds: Array.from(new Set([String(g.creator_id || userId), ...(membersByGroup.get(g.id) ?? [])])),
        adminIds: Array.from(new Set([String(g.creator_id || userId), ...(adminsByGroup.get(g.id) ?? [])])),
        role: resolvedRole,
        inviteCode: canSeeInvite && g.invite_code ? String(g.invite_code).trim().toLowerCase() : null,
      }
    })

    return { ok: true, groups }
  } catch {
    return { ok: false, groups: [] }
  }
}

/**
 * Загрузить сообщения групповых чатов по списку UUID групп
 */
export async function getGroupMessagesFromDb(
  groupUuids: string[],
  limit = 400
): Promise<DirectMessageRecord[]> {
  const supabase = getSupabase()
  const cleanIds = Array.from(new Set(groupUuids.filter((id) => UUID_REGEX.test(id))))
  if (!supabase || cleanIds.length === 0) return []

  try {
    const keys = cleanIds.flatMap((id) => [`group:group-${id}`, `group:${id}`, `group-${id}`, id])
    const { data, error } = await supabase
      .from('direct_messages')
      .select('*')
      .in('thread_key', keys)
      .order('sent_at', { ascending: true })
      .limit(limit)

    if (error || !Array.isArray(data)) return []
    return data as DirectMessageRecord[]
  } catch {
    return []
  }
}

/**
 * Обновить время последнего просмотра вкладок «Друзья» / «Подписки» в public.profiles
 */
export async function updateFeedViewedAtInDb(
  userId: string | null | undefined,
  tab: 'friends' | 'following',
  iso: string
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  let uid = userId && UUID_REGEX.test(userId) ? userId : null
  if (!uid) {
    try {
      const { data } = await supabase.auth.getSession()
      uid = data?.session?.user?.id || null
    } catch {}
  }
  if (!uid || !UUID_REGEX.test(uid)) return

  const column = tab === 'friends' ? 'last_viewed_friends_feed_at' : 'last_viewed_following_feed_at'
  try {
    await supabase.from('profiles').update({ [column]: iso }).eq('id', uid)
  } catch {}
}

/**
 * Сохранить новую группу чата в Supabase
 */
export async function createChatGroupInDb(group: {
  id?: string
  title: string
  avatarColor?: string
  avatarEmoji?: string
  avatarImage?: string | null
  creatorId: string
  adminsOnly?: boolean
  description?: string
  memberIds: string[]
}): Promise<{ ok: boolean; groupId?: string; skippedMemberIds?: string[]; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: 'База данных не подключена' }

  try {
    let resolvedCreatorId = UUID_REGEX.test(group.creatorId || '') ? group.creatorId : null
    if (!resolvedCreatorId) {
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        if (sessionData?.session?.user?.id) {
          resolvedCreatorId = sessionData.session.user.id
        }
      } catch {}
    }
    if (!resolvedCreatorId) {
      return { ok: false, error: 'Необходима авторизация в Supabase для создания группы' }
    }

    const { data, error } = await supabase
      .from('chat_groups')
      .insert({
        title: group.title,
        avatar_color: group.avatarColor || '#16181c',
        avatar_emoji: group.avatarEmoji || '👥',
        avatar_image: group.avatarImage || null,
        creator_id: resolvedCreatorId,
        admins_only: Boolean(group.adminsOnly),
        description: group.description || '',
      })
      .select('id')
      .single()

    if (error || !data?.id) {
      return { ok: false, error: error?.message || 'Не удалось создать группу в Supabase' }
    }
    const groupId = String(data.id)

    // 1. Сначала гарантируем запись создателя (owner) в chat_group_members
    const { error: ownerErr } = await supabase
      .from('chat_group_members')
      .upsert(
        {
          group_id: groupId,
          user_id: resolvedCreatorId,
          role: 'owner',
        },
        { onConflict: 'group_id,user_id', ignoreDuplicates: true }
      )
    if (ownerErr) {
      return { ok: false, error: ownerErr.message }
    }

    // 2. Добавляем приглашённых друзей
    const invitedIds = Array.from(new Set(group.memberIds))
      .filter((id) => UUID_REGEX.test(id) && id !== resolvedCreatorId)

    const skippedMemberIds: string[] = []
    if (invitedIds.length > 0) {
      const membersToInsert = invitedIds.map((userId) => ({
        group_id: groupId,
        user_id: userId,
        role: 'member',
      }))
      const { error: batchErr } = await supabase
        .from('chat_group_members')
        .upsert(membersToInsert, { onConflict: 'group_id,user_id', ignoreDuplicates: true })

      if (batchErr) {
        for (const row of membersToInsert) {
          const { error: singleErr } = await supabase
            .from('chat_group_members')
            .upsert(row, { onConflict: 'group_id,user_id', ignoreDuplicates: true })
          if (singleErr) {
            skippedMemberIds.push(row.user_id)
          }
        }
      }
    }

    return { ok: true, groupId, skippedMemberIds }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка создания группы' }
  }
}

/**
 * Обновить метаданные группы в Supabase
 */
export async function updateChatGroupInDb(
  groupId: string,
  patch: {
    title?: string
    avatarColor?: string
    avatarEmoji?: string
    avatarImage?: string | null
    adminsOnly?: boolean
    description?: string
  }
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase || !groupId) return { ok: false, error: 'База данных не подключена' }

  try {
    const dbUuid = extractDbGroupUuid(groupId)
    if (!dbUuid) return { ok: false, error: 'Некорректный ID группы' }

    const updateData: any = { updated_at: new Date().toISOString() }
    if (patch.title !== undefined) updateData.title = patch.title
    if (patch.avatarColor !== undefined) updateData.avatar_color = patch.avatarColor
    if (patch.avatarEmoji !== undefined) updateData.avatar_emoji = patch.avatarEmoji
    if (patch.avatarImage !== undefined) updateData.avatar_image = patch.avatarImage
    if (patch.adminsOnly !== undefined) updateData.admins_only = patch.adminsOnly
    if (patch.description !== undefined) updateData.description = patch.description

    const { error } = await supabase.from('chat_groups').update(updateData).eq('id', dbUuid)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка обновления группы' }
  }
}

/**
 * Добавить участников в группу в Supabase (chat_group_members)
 */
export async function addGroupMembersToDb(
  groupId: string,
  memberIds: string[]
): Promise<{ ok: boolean; addedIds: string[]; error?: string }> {
  const supabase = getSupabase()
  const dbUuid = extractDbGroupUuid(groupId)
  const validIds = Array.from(new Set(memberIds.filter((id) => UUID_REGEX.test(id))))
  if (!supabase || !dbUuid || validIds.length === 0) {
    return { ok: false, addedIds: [], error: !supabase ? 'База данных не подключена' : undefined }
  }

  try {
    const rows = validIds.map((uid) => ({ group_id: dbUuid, user_id: uid, role: 'member' }))
    const { error } = await supabase
      .from('chat_group_members')
      .upsert(rows, { onConflict: 'group_id,user_id', ignoreDuplicates: true })

    if (!error) return { ok: true, addedIds: validIds }

    const addedIds: string[] = []
    for (const row of rows) {
      const { error: singleErr } = await supabase
        .from('chat_group_members')
        .upsert(row, { onConflict: 'group_id,user_id', ignoreDuplicates: true })
      if (!singleErr) addedIds.push(row.user_id)
    }
    if (addedIds.length === 0) {
      return { ok: false, addedIds: [], error: error.message }
    }
    return { ok: true, addedIds }
  } catch (err: any) {
    return { ok: false, addedIds: [], error: err?.message || 'Ошибка добавления участников' }
  }
}

/**
 * Удалить/исключить участника из группы в Supabase
 */
export async function removeGroupMemberFromDb(
  groupId: string,
  memberId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  const dbUuid = extractDbGroupUuid(groupId)
  if (!supabase || !dbUuid || !UUID_REGEX.test(memberId)) {
    return { ok: false, error: 'Некорректные параметры удаления участника' }
  }

  try {
    const { error } = await supabase
      .from('chat_group_members')
      .delete()
      .eq('group_id', dbUuid)
      .eq('user_id', memberId)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка удаления участника' }
  }
}

/**
 * Выйти из группы в Supabase (удалить своё членство)
 */
export async function leaveGroupInDb(
  groupId: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  return removeGroupMemberFromDb(groupId, userId)
}

/**
 * Изменить роль участника группы в Supabase
 */
export async function updateGroupMemberRoleInDb(
  groupId: string,
  memberId: string,
  role: 'owner' | 'admin' | 'member'
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  const dbUuid = extractDbGroupUuid(groupId)
  if (!supabase || !dbUuid || !UUID_REGEX.test(memberId)) {
    return { ok: false }
  }

  try {
    const { error } = await supabase
      .from('chat_group_members')
      .update({ role })
      .eq('group_id', dbUuid)
      .eq('user_id', memberId)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message }
  }
}

/**
 * Удалить всю группу в Supabase (только для создателя по RLS chat_groups_delete)
 */
export async function deleteChatGroupInDb(groupId: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  const dbUuid = extractDbGroupUuid(groupId)
  if (!supabase || !dbUuid) {
    return { ok: false, error: 'Не удалось определить группу для удаления' }
  }

  try {
    const keys = [`group:group-${dbUuid}`, `group:${dbUuid}`, `group-${dbUuid}`]
    try {
      await supabase.from('direct_messages').delete().in('thread_key', keys)
    } catch {}
    const { error } = await supabase.from('chat_groups').delete().eq('id', dbUuid)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка удаления группы' }
  }
}

/**
 * Подписка на Realtime-изменения групп и состава участников пользователя
 */
export function subscribeToUserGroups(onChange: () => void) {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('user-groups')
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_group_members' }, () => {
        onChange()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_groups' }, () => {
        onChange()
      })
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/**
 * Сохранить папки чатов в Supabase
 */
export async function saveChatFoldersToDb(
  userId: string,
  folders: Array<{ id: string; title: string; icon?: string; chatIds: string[] }>
): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !userId) return

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)
    if (!isUuid) return

    for (const folder of folders) {
      await supabase.from('chat_folders').upsert(
        {
          user_id: userId,
          title: folder.title,
          icon: folder.icon || 'folder',
          chat_ids: folder.chatIds || [],
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
    }
  } catch {}
}

export type BlockedProfile = {
  id: string
  username: string
  display_name: string
  avatar_url?: string | null
  blocked_at: string
}

export async function getBlockedProfiles(viewerId?: string): Promise<{ ok: boolean; profiles: BlockedProfile[]; error?: string }> {
  try {
    const supabase = getSupabase()
    if (!supabase) return { ok: true, profiles: [] }
    const currentUid = viewerId || (await supabase.auth.getUser()).data.user?.id
    if (!currentUid) return { ok: true, profiles: [] }

    // Пробуем вызвать RPC get_blocked_profiles
    try {
      const { data, error } = await supabase.rpc('get_blocked_profiles', { p_viewer_id: currentUid })
      if (!error && Array.isArray(data)) {
        return { ok: true, profiles: data }
      }
    } catch {}

    // Фолбэк: выборка из blocks
    const { data: rawBlocks } = await supabase
      .from('blocks')
      .select('blocked_id, created_at')
      .eq('blocker_id', currentUid)

    if (Array.isArray(rawBlocks) && rawBlocks.length > 0) {
      const ids = rawBlocks.map((b) => b.blocked_id)
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .in('id', ids)
      const profMap = new Map((profs || []).map((p) => [p.id, p]))
      const mapped = rawBlocks.map((b) => {
        const p = profMap.get(b.blocked_id)
        return {
          id: b.blocked_id,
          username: p?.username || 'пользователь',
          display_name: p?.display_name || 'Пользователь',
          avatar_url: p?.avatar_url || null,
          blocked_at: b.created_at,
        }
      })
      return { ok: true, profiles: mapped }
    }
    return { ok: true, profiles: [] }
  } catch (err: any) {
    return { ok: false, profiles: [], error: err?.message }
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   ЭТАП 17 — ОПТИМИЗАЦИЯ СОХРАНЕНИЯ ДНЯ ОДНИМ RPC И ПАГИНАЦИЯ
   ══════════════════════════════════════════════════════════════════════════ */

export interface SaveDayBundlePayload {
  day: Record<string, any>
  prides: Record<string, any>[]
  gratitudes: Record<string, any>[]
  streak?: number
}

/**
 * Синхронно обновляет оба поля стрика (`streak` и `streak_count`) в `public.profiles`
 * реальным числом закрытых дней.
 */
export async function syncProfileStreakInDb(
  userId: string,
  closedDaysCount: number,
  supabaseClient?: any
): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = supabaseClient ?? getSupabase()
    if (!supabase || !userId) return { ok: false, error: 'Supabase client or userId unavailable' }
    const safeStreak = Math.max(0, Math.round(Number.isFinite(closedDaysCount) ? closedDaysCount : 0))
    const { error } = await supabase
      .from('profiles')
      .update({
        streak: safeStreak,
        streak_count: safeStreak,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to sync profile streak' }
  }
}

/**
 * Безопасное сохранение дня (days → prides → gratitudes) и синхронизация `streak`/`streak_count`.
 * При создании нового дня (isEditing !== true) запрещает молча перезаписывать уже
 * существующий `client_id` или уже занятую календарную дату в `public.days`.
 */
export async function upsertDayInDb(params: {
  supabase?: any
  userId: string
  dayRow: Record<string, any>
  prideRows: Record<string, any>[]
  gratitudeRows: Record<string, any>[]
  streakCount: number
  isEditing?: boolean
}): Promise<{
  ok: boolean
  error?: string
  conflict?: 'duplicate_date' | 'duplicate_id'
  existingDayId?: number | string
}> {
  const supabase = params.supabase ?? getSupabase()
  if (!supabase) return { ok: false, error: 'Supabase client unavailable' }
  const uid = params.userId
  const clientId = String(params.dayRow?.client_id ?? params.dayRow?.day_number ?? '')
  if (!uid || !clientId) {
    return { ok: false, error: 'Отсутствует user_id или client_id дня' }
  }

  // Страховка БД при создании нового дня (не в режиме редактирования):
  // не допускаем молчаливой перезаписи существующего дня по id или по дате.
  if (!params.isEditing) {
    const { data: existingRows, error: checkErr } = await supabase
      .from('days')
      .select('id, client_id, day_number, date_iso, status')
      .eq('user_id', uid)

    if (checkErr) {
      return { ok: false, error: `Ошибка проверки существующих дней: ${checkErr.message}` }
    }

    if (Array.isArray(existingRows) && existingRows.length > 0) {
      const targetDateKey = extractCalendarDateKey(params.dayRow?.date_iso)
      for (const row of existingRows) {
        if (!row || row.status === 'missed') continue
        const rowClientId = String(row.client_id ?? row.day_number ?? '')
        if (rowClientId && rowClientId === clientId) {
          return {
            ok: false,
            conflict: 'duplicate_id',
            existingDayId: row.day_number ?? rowClientId,
            error: `День #${row.day_number ?? rowClientId} уже существует. Открой редактирование вместо перезаписи.`,
          }
        }
        const rowDateKey = extractCalendarDateKey(row.date_iso)
        if (targetDateKey && rowDateKey && rowDateKey === targetDateKey) {
          const label = formatShortDateRuFromKey(targetDateKey)
          return {
            ok: false,
            conflict: 'duplicate_date',
            existingDayId: row.day_number ?? rowClientId,
            error: `За ${label} уже есть запись (День #${row.day_number ?? rowClientId}). Открой редактирование или выбери другую дату.`,
          }
        }
      }
    }
  }

  // Шаг 1: Вставляем/обновляем день
  const dayRes = await supabase.from('days').upsert(params.dayRow, { onConflict: 'user_id,client_id' })
  if (dayRes?.error) {
    return { ok: false, error: `Ошибка записи дня: ${dayRes.error.message}` }
  }

  // Шаг 2: Вставляем гордости (после дня, чтобы FK не упал)
  if (params.prideRows.length > 0) {
    const prideRes = await supabase.from('prides').upsert(params.prideRows, { onConflict: 'user_id,client_id' })
    if (prideRes?.error) {
      try {
        await supabase.from('days').delete().eq('user_id', uid).eq('client_id', clientId)
      } catch {}
      return { ok: false, error: `Ошибка записи гордостей: ${prideRes.error.message}` }
    }
  }

  // Шаг 3: Вставляем благодарности (после дня, чтобы FK не упал)
  if (params.gratitudeRows.length > 0) {
    const gratRes = await supabase.from('gratitudes').upsert(params.gratitudeRows, { onConflict: 'user_id,client_id' })
    if (gratRes?.error) {
      try {
        await supabase.from('prides').delete().eq('user_id', uid).eq('day_client_id', clientId)
        await supabase.from('days').delete().eq('user_id', uid).eq('client_id', clientId)
      } catch {}
      return { ok: false, error: `Ошибка записи благодарностей: ${gratRes.error.message}` }
    }
  }

  // Шаг 4: Синхронно обновляем оба поля (streak и streak_count) в public.profiles
  await syncProfileStreakInDb(uid, params.streakCount, supabase)

  return { ok: true }
}

/**
 * Сохранение дня со всеми гордостями, благодарностями и стриком за 1 RPC вызов
 * вместо 4 разрозненных запросов к БД.
 */
export async function saveDayBundleRpc(
  payload: SaveDayBundlePayload
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const supabase = getSupabase()
    if (!supabase) return { ok: false, error: 'Supabase client unavailable' }

    const { data, error } = await supabase.rpc('save_day_bundle', {
      p_day: payload.day,
      p_prides: payload.prides,
      p_gratitudes: payload.gratitudes,
      p_streak: payload.streak ?? null,
    })

    if (error) {
      return { ok: false, error: error.message }
    }
    return { ok: true, data }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'RPC invocation failed' }
  }
}

export interface DayPaginationOptions {
  limit?: number
  cursor?: number
  offset?: number
}

/**
 * Пагинированная выборка дней пользователя с лимитом и курсором
 */
export async function getUserDaysPaginated(
  userId: string,
  options: DayPaginationOptions = {}
): Promise<{ days: PublicDayRecord[]; hasMore: boolean; nextCursor?: number }> {
  const supabase = getSupabase()
  if (!supabase) return { days: [], hasMore: false }
  const limit = options.limit ?? 20

  let query = supabase
    .from('days')
    .select('id,user_id,day_number,day_date,visibility,title,closed_at,created_at')
    .eq('user_id', userId)
    .order('day_number', { ascending: false })
    .limit(limit + 1)

  if (typeof options.cursor === 'number') {
    query = query.lt('day_number', options.cursor)
  } else if (typeof options.offset === 'number') {
    query = query.range(options.offset, options.offset + limit)
  }

  const { data, error } = await query
  if (error || !Array.isArray(data)) return { days: [], hasMore: false }

  const hasMore = data.length > limit
  const days = hasMore ? data.slice(0, limit) : data
  const nextCursor = days.length > 0 ? days[days.length - 1].day_number : undefined

  return { days, hasMore, nextCursor }
}

// Re-export social service functions
export {
  searchSocialUsers,
  sendFriendRequestApi,
  acceptFriendRequestApi,
  declineFriendRequestApi,
  cancelFriendRequestApi,
  removeFriendApi,
  blockUserApi,
  unblockUserApi,
  reportUserApi,
  getFriendsListApi,
  getFriendRequestsApi,
  getFriendFeedPosts,
  subscribeToFriendships,
  type SocialUser,
  type FriendshipStatus,
  type FriendFeedPost,
} from '../ogonek/social.ts'

/* ══════════════════════════════════════════════════════════════════════════
   ОФИЦИАЛЬНЫЙ СИСТЕМНЫЙ ЧАТ Priday (УВЕДОМЛЕНИЯ О ПОДПИСКАХ, ДРУЖБЕ И ПОДДЕРЖКЕ)
   ══════════════════════════════════════════════════════════════════════════ */

const PRIDAY_NOTIF_TYPES = [
  'priday_follow',
  'priday_mutual',
  'priday_support_user',
  'priday_support_reply',
  'priday_milestone',
] as const

/**
 * Отправить системное сообщение в чат Priday при подписке или взаимной дружбе.
 * Пишет в public.notifications (уже в Supabase Realtime и с нужными RLS) и
 * опционально дублирует в public.priday_messages, если миграция 133 уже применена.
 */
export async function sendPridayFollowNotificationDb(input: {
  followerId: string
  followingId: string
  isMutual: boolean
}): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !UUID_REGEX.test(input.followerId) || !UUID_REGEX.test(input.followingId)) return

  try {
    const profiles = await getProfilesByIds([input.followerId, input.followingId])
    const followerProf = profiles[input.followerId]
    const followingProf = profiles[input.followingId]
    const nowISO = new Date().toISOString()

    if (!input.isMutual) {
      const body = buildPridayFollowText(followerProf?.username, followerProf?.display_name)
      const dataPayload = {
        source: 'priday_chat',
        kind: 'follow',
        actorId: input.followerId,
        actorUsername: followerProf?.username || null,
        actorDisplayName: followerProf?.display_name || null,
      }
      await supabase.from('notifications').insert({
        user_id: input.followingId,
        type: 'priday_follow',
        title: 'Winlog',
        body,
        data: dataPayload,
        is_read: false,
        created_at: nowISO,
      })
      return
    }

    const bodyForRecipient = buildPridayMutualText(followerProf?.username, followerProf?.display_name)
    const bodyForFollower = buildPridayMutualText(followingProf?.username, followingProf?.display_name)
    await supabase.from('notifications').insert([
      {
        user_id: input.followingId,
        type: 'priday_mutual',
        title: 'Winlog',
        body: bodyForRecipient,
        data: {
          source: 'priday_chat',
          kind: 'mutual',
          actorId: input.followerId,
          actorUsername: followerProf?.username || null,
          actorDisplayName: followerProf?.display_name || null,
        },
        is_read: false,
        created_at: nowISO,
      },
      {
        user_id: input.followerId,
        type: 'priday_mutual',
        title: 'Winlog',
        body: bodyForFollower,
        data: {
          source: 'priday_chat',
          kind: 'mutual',
          actorId: input.followingId,
          actorUsername: followingProf?.username || null,
          actorDisplayName: followingProf?.display_name || null,
        },
        is_read: false,
        created_at: nowISO,
      },
    ])
  } catch (err) {
    console.warn('[PridaySystemChat] sendPridayFollowNotificationDb warn:', err)
  }
}

/**
 * Загружает историю системного чата Priday пользователя (уведомления о подписках/дружбе + переписка с поддержкой).
 */
export async function loadPridaySystemMessagesDb(userId: string): Promise<ChatMessage[]> {
  const supabase = getSupabase()
  if (!supabase || !userId || !UUID_REGEX.test(userId)) return []

  const rawRows: any[] = []
  let broadcastRows: any[] = []
  let lastReadOfficialAt: string | null = null
  let userCreatedAt: string | null = null

  try {
    const [pridayRes, notifRes, broadcastsRes, profileRes] = await Promise.allSettled([
      supabase
        .from('priday_messages')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .in('type', [...PRIDAY_NOTIF_TYPES])
        .order('created_at', { ascending: true }),
      supabase
        .from('official_broadcasts')
        .select('id, author_id, text, media_url, created_at')
        .order('created_at', { ascending: true })
        .limit(200),
      supabase
        .from('profiles')
        .select('last_read_official_at, created_at')
        .eq('id', userId)
        .maybeSingle(),
    ])

    if (pridayRes.status === 'fulfilled' && !pridayRes.value.error && Array.isArray(pridayRes.value.data)) {
      rawRows.push(...pridayRes.value.data)
    } else if (typeof fetch !== 'undefined') {
      // Серверный fallback через GET /api/priday/chat на случай если прямой RLS запрос ещё не готов
      try {
        const sessionRes = await supabase.auth.getSession()
        const token = sessionRes?.data?.session?.access_token
        if (token) {
          const apiRes = await fetch('/api/priday/chat', {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          })
          if (apiRes.ok) {
            const json = await apiRes.json().catch(() => null)
            if (Array.isArray(json?.messages)) {
              rawRows.push(...json.messages)
            }
          }
        }
      } catch {}
    }
    if (notifRes.status === 'fulfilled' && !notifRes.value.error && Array.isArray(notifRes.value.data)) {
      rawRows.push(...notifRes.value.data)
    }
    if (broadcastsRes.status === 'fulfilled' && !broadcastsRes.value.error && Array.isArray(broadcastsRes.value.data)) {
      broadcastRows = broadcastsRes.value.data
    }
    if (profileRes.status === 'fulfilled' && !profileRes.value.error && profileRes.value.data) {
      lastReadOfficialAt = (profileRes.value.data as any).last_read_official_at || null
      userCreatedAt = (profileRes.value.data as any).created_at || null
    }
  } catch {}

  const seen = new Set<string>()
  const messages: ChatMessage[] = []
  for (const row of rawRows) {
    const mapped = mapPridayRecordToChatMessage(row)
    if (!mapped) continue
    const refMeta =
      row?.data && typeof row.data === 'object'
        ? row.data
        : row?.payload && typeof row.payload === 'object'
          ? row.payload
          : row?.meta && typeof row.meta === 'object'
            ? row.meta
            : null
    const linkedPridayId =
      typeof refMeta?.pridayMessageId === 'string' && refMeta.pridayMessageId
        ? refMeta.pridayMessageId
        : null
    if (linkedPridayId && seen.has(linkedPridayId)) continue
    const dedupKey = mapped.dbId || `${mapped.authorId}:${mapped.createdAtISO}:${mapped.text}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)
    if (linkedPridayId) seen.add(linkedPridayId)
    messages.push(mapped)
  }

  for (const b of broadcastRows) {
    const mapped = mapOfficialBroadcastToChatMessage(b, {
      lastReadOfficialAt,
      userCreatedAt,
      myUserId: userId,
    })
    if (!mapped) continue
    const dedupKey = mapped.id
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)
    messages.push(mapped)
  }

  messages.sort((a, b) => new Date(a.createdAtISO).getTime() - new Date(b.createdAtISO).getTime())
  return messages
}

/**
 * Помечает все системные сообщения и официальные рассылки в чате Winlog прочитанными в Supabase.
 */
export async function markPridaySystemMessagesReadDb(userId: string): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !userId || !UUID_REGEX.test(userId)) return
  const nowISO = new Date().toISOString()
  try {
    await Promise.allSettled([
      supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', userId)
        .in('type', [...PRIDAY_NOTIF_TYPES])
        .eq('is_read', false),
      supabase
        .from('priday_messages')
        .update({ is_read: true })
        .eq('user_id', userId)
        .eq('is_read', false),
      supabase
        .from('profiles')
        .update({ last_read_official_at: nowISO })
        .eq('id', userId),
    ])
  } catch {}
}

/**
 * Сохраняет обращение пользователя в поддержку Priday в Supabase (+ ответ бота).
 */
export async function savePridaySupportExchangeDb(input: {
  userId: string
  text: string
  actionId?: string | null
  replyText: string
  isSupport: boolean
  clientId?: string | null
  media?: any
  mediaUrl?: string | null
  attachments?: any[] | null
  attachment?: any
}): Promise<{ ok: boolean; autoReplied?: boolean; replyText?: string | null }> {
  const supabase = getSupabase()
  if (!supabase || !input.userId || !UUID_REGEX.test(input.userId)) return { ok: false }

  const resolvedMediaUrl =
    typeof input.mediaUrl === 'string' && input.mediaUrl.trim()
      ? input.mediaUrl.trim()
      : input.media?.url || input.attachments?.[0]?.url || null

  const metaPayload: Record<string, any> = {
    actionId: input.actionId || 'custom',
    ...(input.clientId ? { clientId: input.clientId } : {}),
    ...(input.media ? { media: input.media } : {}),
    ...(resolvedMediaUrl ? { media_url: resolvedMediaUrl } : {}),
    ...(Array.isArray(input.attachments) && input.attachments.length > 0
      ? { attachments: input.attachments }
      : {}),
    ...(input.attachment ? { attachment: input.attachment } : {}),
  }

  try {
    const sessionRes = await supabase.auth.getSession()
    const token = sessionRes?.data?.session?.access_token
    if (token && typeof fetch !== 'undefined') {
      const apiRes = await fetch('/api/priday/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: input.text,
          actionId: input.actionId || null,
          clientId: input.clientId || null,
          media: input.media ?? null,
          mediaUrl: resolvedMediaUrl,
          attachments: input.attachments ?? null,
          attachment: input.attachment ?? null,
        }),
      }).catch(() => null)
      if (apiRes?.ok) {
        const json = await apiRes.json().catch(() => null)
        if (json?.ok || json?.persisted) {
          return {
            ok: Boolean(json?.persisted),
            autoReplied: typeof json?.autoReplied === 'boolean' ? json.autoReplied : true,
            replyText: typeof json?.replyText === 'string' ? json.replyText : null,
          }
        }
      }
    }
  } catch {}

  const nowISO = new Date().toISOString()
  const replyISO = new Date(Date.now() + 50).toISOString()
  try {
    const rowsToInsert: Array<Record<string, any>> = [
      {
        user_id: input.userId,
        sender: 'user',
        kind: input.isSupport ? 'support_user' : 'canned',
        body: input.text,
        is_read: true,
        founder_read: !input.isSupport,
        meta: metaPayload,
        metadata: metaPayload,
        created_at: nowISO,
      },
    ]
    let sendReply = true
    if (input.isSupport && !input.actionId) {
      const { data: recentReplies } = await supabase
        .from('priday_messages')
        .select('id, sender, kind, created_at')
        .eq('user_id', input.userId)
        .eq('sender', 'priday')
        .eq('kind', 'support_reply')
        .order('created_at', { ascending: false })
        .limit(5)
      if (Array.isArray(recentReplies) && recentReplies.length > 0) {
        const latest = new Date(String(recentReplies[0]?.created_at || 0)).getTime()
        if (Number.isFinite(latest) && Date.now() - latest < 10 * 60 * 1000) {
          sendReply = false
        }
      }
    }
    if (sendReply) {
      rowsToInsert.push({
        user_id: input.userId,
        sender: 'priday',
        kind: input.isSupport ? 'support_reply' : 'canned',
        body: input.replyText,
        is_read: true,
        founder_read: true,
        meta: { actionId: input.actionId || 'custom', isAutoReply: input.isSupport },
        metadata: { actionId: input.actionId || 'custom', isAutoReply: input.isSupport },
        created_at: replyISO,
      })
    }
    const { error: pErr } = await supabase.from('priday_messages').insert(rowsToInsert)
    if (!pErr) return { ok: true, autoReplied: sendReply, replyText: sendReply ? input.replyText : null }
  } catch {}

  if (input.isSupport) {
    try {
      const { error: nErr } = await supabase.from('notifications').insert([
        {
          user_id: input.userId,
          type: 'priday_support_user',
          title: 'Обращение в поддержку Winlog',
          body: input.text,
          data: { source: 'priday_chat', kind: 'support_user', ...metaPayload },
          is_read: true,
          created_at: nowISO,
        },
        {
          user_id: input.userId,
          type: 'priday_support_reply',
          title: 'Winlog',
          body: input.replyText,
          data: { source: 'priday_chat', kind: 'support_reply', actionId: input.actionId || 'custom' },
          is_read: true,
          created_at: replyISO,
        },
      ])
      if (!nErr) return { ok: true }
    } catch {}
  }

  return { ok: false }
}

/**
 * Сохраняет юбилейное поздравление от Priday (кратное 10/50/100 дням) в Supabase,
 * защищая от дублей на один и тот же day_number (например при редактировании дня).
 */
export async function savePridayMilestoneMessageDb(input: {
  userId: string
  dayNumber: number
  title: string
  body: string
  tier: 10 | 50 | 100
}): Promise<{ ok: boolean; duplicate?: boolean }> {
  const supabase = getSupabase()
  if (!supabase || !input.userId || !UUID_REGEX.test(input.userId)) return { ok: false }

  const dayStr = String(input.dayNumber)
  const nowISO = new Date().toISOString()

  try {
    // 1. Проверка дубля по notifications / priday_messages
    const [existingNotif, existingPriday] = await Promise.allSettled([
      supabase
        .from('notifications')
        .select('id, data')
        .eq('user_id', input.userId)
        .eq('type', 'priday_milestone')
        .limit(50),
      supabase
        .from('priday_messages')
        .select('id, meta')
        .eq('user_id', input.userId)
        .eq('kind', 'milestone')
        .limit(50),
    ])

    if (
      existingNotif.status === 'fulfilled' &&
      Array.isArray(existingNotif.value.data) &&
      existingNotif.value.data.some((r: any) => String(r?.data?.day_number ?? '') === dayStr)
    ) {
      return { ok: true, duplicate: true }
    }
    if (
      existingPriday.status === 'fulfilled' &&
      Array.isArray(existingPriday.value.data) &&
      existingPriday.value.data.some((r: any) => String(r?.meta?.day_number ?? '') === dayStr)
    ) {
      return { ok: true, duplicate: true }
    }

    const { error: pErr } = await supabase.from('priday_messages').insert({
      user_id: input.userId,
      sender: 'priday',
      kind: 'milestone',
      body: input.body,
      is_read: false,
      meta: {
        day_number: input.dayNumber,
        tier: input.tier,
      },
      created_at: nowISO,
    })

    if (!pErr) return { ok: true }

    const { error: nErr } = await supabase.from('notifications').insert({
      user_id: input.userId,
      type: 'priday_milestone',
      title: input.title,
      body: input.body,
      data: {
        source: 'priday_chat',
        kind: 'milestone',
        day_number: input.dayNumber,
        tier: input.tier,
      },
      is_read: false,
      created_at: nowISO,
    })
    return { ok: !nErr }
  } catch {
    return { ok: false }
  }
}

export interface OfficialBroadcastRecord {
  id: string
  author_id: string
  text: string
  media_url?: string | null
  attachments?: any[] | null
  created_at: string
}

async function getBroadcastAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const supabase = getSupabase()
  if (!supabase) return headers
  try {
    let token: string | null = null
    if (!forceRefresh) {
      const { data } = await supabase.auth.getSession()
      const session = data?.session
      const expiresAtMs = typeof session?.expires_at === 'number' ? session.expires_at * 1000 : 0
      const isExpiringSoon = !expiresAtMs || expiresAtMs - Date.now() < 60_000
      if (session?.access_token && !isExpiringSoon) {
        token = session.access_token
      }
    }
    if (!token) {
      const { data: refreshed } = await supabase.auth.refreshSession()
      token = refreshed?.session?.access_token || null
    }
    if (!token) {
      const { data } = await supabase.auth.getSession()
      token = data?.session?.access_token || null
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  } catch {}
  return headers
}

/**
 * Получает количество пользователей платформы для панели рассылки @cernavation.
 */
export async function getFounderBroadcastStatsApi(): Promise<{
  ok: boolean
  totalUsers: number
  error?: string
}> {
  try {
    const headers = await getBroadcastAuthHeaders()
    const res = await fetch('/api/admin/broadcast', {
      method: 'GET',
      headers,
      credentials: 'include',
    })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        totalUsers: 0,
        error: json?.error || `HTTP ${res.status}`,
      }
    }
    return {
      ok: true,
      totalUsers: typeof json.totalUsers === 'number' ? json.totalUsers : 0,
    }
  } catch {
    return { ok: false, totalUsers: 0, error: 'Не удалось загрузить число пользователей' }
  }
}

/**
 * Публикует официальную рассылку от имени Winlog (@cernavation).
 */
export async function publishOfficialBroadcastApi(params: {
  text: string
  mediaUrl?: string | null
  attachments?: Array<{ type?: string; url: string; name?: string; sizeBytes?: number }> | null
}): Promise<{
  ok: boolean
  broadcast?: OfficialBroadcastRecord
  totalUsers?: number
  error?: string
}> {
  try {
    let headers = await getBroadcastAuthHeaders()
    if (!headers.Authorization) {
      headers = await getBroadcastAuthHeaders(true)
    }
    if (!headers.Authorization) {
      return {
        ok: false,
        error: 'Не найдена активная сессия. Войдите в аккаунт основателя снова.',
      }
    }

    const payloadBody = JSON.stringify({
      text: params.text,
      mediaUrl: params.mediaUrl || null,
      attachments: Array.isArray(params.attachments) ? params.attachments : undefined,
    })

    let res = await fetch('/api/admin/broadcast', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: payloadBody,
    })

    if (res.status === 401) {
      const refreshedHeaders = await getBroadcastAuthHeaders(true)
      if (refreshedHeaders.Authorization) {
        res = await fetch('/api/admin/broadcast', {
          method: 'POST',
          headers: refreshedHeaders,
          credentials: 'include',
          body: payloadBody,
        })
      }
    }

    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok || !json?.broadcast) {
      return {
        ok: false,
        error: json?.error || `HTTP ${res.status}`,
      }
    }
    return {
      ok: true,
      broadcast: json.broadcast as OfficialBroadcastRecord,
      totalUsers: typeof json.totalUsers === 'number' ? json.totalUsers : undefined,
    }
  } catch {
    return { ok: false, error: 'Не удалось отправить рассылку' }
  }
}

/**
 * Удаляет официальную рассылку для всех пользователей (доступно только @cernavation).
 */
export async function deleteOfficialBroadcastApi(broadcastId: string): Promise<{
  ok: boolean
  deletedId?: string
  error?: string
}> {
  const cleanId = (broadcastId || '').trim()
  if (!cleanId || !UUID_REGEX.test(cleanId)) {
    return { ok: false, error: 'Некорректный ID рассылки' }
  }
  try {
    const headers = await getBroadcastAuthHeaders()
    const res = await fetch(`/api/admin/broadcast?id=${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        error: json?.error || `HTTP ${res.status}`,
      }
    }
    return {
      ok: true,
      deletedId: json.deletedId || cleanId,
    }
  } catch {
    return { ok: false, error: 'Не удалось удалить рассылку' }
  }
}

/**
 * Realtime-подписка на новые и удалённые официальные рассылки Winlog.
 */
export function subscribeToOfficialBroadcasts(
  onInsert: (row: OfficialBroadcastRecord) => void,
  onDelete?: (oldRow: Partial<OfficialBroadcastRecord>) => void
) {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('official-broadcasts')
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'official_broadcasts' },
        (payload) => {
          if (payload.new) {
            onInsert(payload.new as OfficialBroadcastRecord)
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'official_broadcasts' },
        (payload) => {
          if (payload.old && onDelete) {
            onDelete(payload.old as Partial<OfficialBroadcastRecord>)
          }
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   СИНХРОНИЗАЦИЯ РЕАКЦИЙ НА ДНИ (`public.reactions`) + REALTIME
   ══════════════════════════════════════════════════════════════════════════ */

function parseDayReactionTarget(targetKey: string): {
  ownerId: string | null
  dayClientId: string | null
  targetKind: 'day' | 'pride' | 'gratitude'
  position: number | null
} {
  const ownerId = parsePostAuthorIdFromTarget(targetKey)
  const dayClientId = extractDayNumberFromTarget(targetKey)
  const prideMatch = targetKey.match(/:pride:(\d+)$/)
  if (prideMatch) {
    return {
      ownerId,
      dayClientId,
      targetKind: 'pride',
      position: Number(prideMatch[1]),
    }
  }
  const gratMatch = targetKey.match(/:grat:(\d+)$/)
  if (gratMatch) {
    return {
      ownerId,
      dayClientId,
      targetKind: 'gratitude',
      position: Number(gratMatch[1]),
    }
  }
  return {
    ownerId,
    dayClientId,
    targetKind: 'day',
    position: null,
  }
}

/**
 * Батч-загрузка реакций из `public.reactions` для видимых `target_key`
 * (канонический формат `u:<ownerUuid>:day:<dayClientId>` + совместимость с `day:<dayClientId>`).
 */
export async function fetchReactionsForTargets(
  targets: string[],
  viewerId?: string | null
): Promise<{
  ok: boolean
  countsByTarget: Record<string, Record<string, number>>
  myReactionsByTarget: Record<string, string[]>
  error?: string
}> {
  const cleanTargets = Array.from(
    new Set(targets.filter((t) => typeof t === 'string' && t.trim().length > 0))
  )
  if (cleanTargets.length === 0) {
    return { ok: true, countsByTarget: {}, myReactionsByTarget: {} }
  }

  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, countsByTarget: {}, myReactionsByTarget: {}, error: 'База данных не подключена' }
  }

  let effectiveViewerId = viewerId && UUID_REGEX.test(viewerId) ? viewerId : null
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData?.session?.user?.id) {
      effectiveViewerId = sessionData.session.user.id
    }
  } catch {}
  const normalizedViewerId = effectiveViewerId ? effectiveViewerId.toLowerCase() : null

  const queryKeys = new Set<string>()
  const legacyToScoped = new Map<string, Array<{ canonical: string; ownerId: string | null }>>()

  for (const canonical of cleanTargets) {
    queryKeys.add(canonical)
    const legacy = legacyTargetFromScoped(canonical)
    if (legacy) {
      queryKeys.add(legacy)
      const ownerId = parsePostAuthorIdFromTarget(canonical)
      const list = legacyToScoped.get(legacy) ?? []
      list.push({ canonical, ownerId })
      legacyToScoped.set(legacy, list)
    }
  }

  const keyList = Array.from(queryKeys)
  let rows: any[] = []
  const primaryRes = await supabase
    .from('reactions')
    .select('*')
    .in('target_key', keyList)

  if (primaryRes.error) {
    const fallbackRes = await supabase
      .from('reactions')
      .select('*')
      .in('target_id', keyList)
    if (fallbackRes.error) {
      return {
        ok: false,
        countsByTarget: {},
        myReactionsByTarget: {},
        error: primaryRes.error.message,
      }
    }
    rows = Array.isArray(fallbackRes.data) ? fallbackRes.data : []
  } else {
    rows = Array.isArray(primaryRes.data) ? primaryRes.data : []
  }

  const canonicalSet = new Set(cleanTargets)
  const reactorsByTargetEmoji = new Map<string, Map<string, Set<string>>>()

  for (const t of cleanTargets) {
    reactorsByTargetEmoji.set(t, new Map())
  }

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    if (typeof row.count === 'number' && row.count <= 0) continue
    if (row.count == null && row.mine === false) continue

    const rawKey = String(row.target_key || row.target_id || '').trim()
    if (!rawKey) continue

    let destination: string | null = null
    if (canonicalSet.has(rawKey)) {
      destination = rawKey
    } else {
      const candidates = legacyToScoped.get(rawKey)
      if (candidates && candidates.length > 0) {
        const rowUid = row.user_id ? String(row.user_id).toLowerCase() : null
        const matched = candidates.find(
          (c) => c.ownerId && rowUid && c.ownerId.toLowerCase() === rowUid
        )
        if (matched) {
          destination = matched.canonical
        } else if (candidates.length === 1) {
          destination = candidates[0].canonical
        }
      }
    }

    if (!destination) continue
    const emojiId = String(row.emoji_id || row.emoji || 'fire').trim()
    if (!emojiId) continue
    const reactorKey = row.user_id
      ? String(row.user_id).toLowerCase()
      : `anon:${String(row.id || row.client_id || Math.random())}`

    let emojiMap = reactorsByTargetEmoji.get(destination)
    if (!emojiMap) {
      emojiMap = new Map()
      reactorsByTargetEmoji.set(destination, emojiMap)
    }
    let userSet = emojiMap.get(emojiId)
    if (!userSet) {
      userSet = new Set()
      emojiMap.set(emojiId, userSet)
    }
    userSet.add(reactorKey)
  }

  const countsByTarget: Record<string, Record<string, number>> = {}
  const myReactionsByTarget: Record<string, string[]> = {}

  for (const target of cleanTargets) {
    const emojiMap = reactorsByTargetEmoji.get(target)
    const counts: Record<string, number> = {}
    const mine: string[] = []
    if (emojiMap) {
      for (const [emojiId, userSet] of emojiMap.entries()) {
        if (userSet.size > 0) {
          counts[emojiId] = userSet.size
        }
        if (normalizedViewerId && userSet.has(normalizedViewerId)) {
          mine.push(emojiId)
        }
      }
    }
    countsByTarget[target] = counts
    myReactionsByTarget[target] = mine
  }

  return { ok: true, countsByTarget, myReactionsByTarget }
}

/**
 * Реальный INSERT / DELETE реакции на день в Supabase `public.reactions`.
 */
export async function toggleDayReactionInDb(params: {
  userId?: string | null
  targetKey: string
  emojiId?: string
  willReact: boolean
}): Promise<{
  ok: boolean
  active: boolean
  counts?: Record<string, number>
  myReactions?: string[]
  error?: string
}> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, active: !params.willReact, error: 'База данных не подключена' }
  }

  const emojiId = (params.emojiId || 'fire').trim() || 'fire'
  const targetKey = (params.targetKey || '').trim()
  if (!targetKey) {
    return { ok: false, active: !params.willReact, error: 'Некорректная цель реакции' }
  }

  let authUid = params.userId && UUID_REGEX.test(params.userId) ? params.userId : null
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData?.session?.user?.id) {
      authUid = sessionData.session.user.id
    }
  } catch {}

  if (!authUid || !UUID_REGEX.test(authUid)) {
    return { ok: false, active: !params.willReact, error: 'Войдите в аккаунт, чтобы ставить огоньки' }
  }

  const parsed = parseDayReactionTarget(targetKey)
  const legacyKey = legacyTargetFromScoped(targetKey)
  const nowISO = new Date().toISOString()

  if (params.willReact) {
    const { data: existingRows } = await supabase
      .from('reactions')
      .select('id')
      .eq('user_id', authUid)
      .eq('target_key', targetKey)
      .eq('emoji_id', emojiId)
      .limit(1)

    if (!Array.isArray(existingRows) || existingRows.length === 0) {
      const insertPayload: Record<string, any> = {
        user_id: authUid,
        client_id: `${targetKey}::${emojiId}`,
        target_key: targetKey,
        target_kind: parsed.targetKind,
        day_client_id: parsed.dayClientId,
        position: parsed.position,
        emoji_id: emojiId,
        count: 1,
        mine: true,
        client_updated_at: nowISO,
      }

      let { error } = await supabase.from('reactions').insert(insertPayload)

      if (error && error.code === '23505') {
        const updateRes = await supabase
          .from('reactions')
          .update({
            target_key: targetKey,
            emoji_id: emojiId,
            count: 1,
            mine: true,
            client_updated_at: nowISO,
          })
          .eq('user_id', authUid)
          .eq('client_id', `${targetKey}::${emojiId}`)
        error = updateRes.error
      }

      if (
        error &&
        (error.message?.includes('target_id') ||
          error.message?.includes('emoji') ||
          error.message?.includes('target_type') ||
          error.code === '23502')
      ) {
        const compatRes = await supabase.from('reactions').insert({
          ...insertPayload,
          target_type: parsed.targetKind,
          target_id: targetKey,
          emoji: emojiId,
        })
        if (!compatRes.error || compatRes.error.code === '23505') {
          error = null
        } else {
          error = compatRes.error
        }
      }

      if (error) {
        return { ok: false, active: false, error: error.message || 'Ошибка сохранения реакции' }
      }

      if (emojiId === 'fire' || emojiId === '🔥') {
        fireTelegramEventNotification({
          eventType: 'reactions',
          targetKey,
          emojiId,
          postAuthorId: parsed.ownerId || null,
        })
      }
    }
  } else {
    const deleteKeys =
      legacyKey && parsed.ownerId && parsed.ownerId.toLowerCase() === authUid.toLowerCase()
        ? [targetKey, legacyKey]
        : [targetKey]

    let { error } = await supabase
      .from('reactions')
      .delete()
      .eq('user_id', authUid)
      .in('target_key', deleteKeys)
      .eq('emoji_id', emojiId)

    if (error && (error.message?.includes('emoji_id') || error.message?.includes('target_key'))) {
      const compatDel = await supabase
        .from('reactions')
        .delete()
        .eq('user_id', authUid)
        .in('target_id', deleteKeys)
        .eq('emoji', emojiId)
      error = compatDel.error
    }

    if (error) {
      return { ok: false, active: true, error: error.message || 'Ошибка удаления реакции' }
    }
  }

  try {
    const fresh = await fetchReactionsForTargets([targetKey], authUid)
    if (fresh.ok) {
      return {
        ok: true,
        active: params.willReact,
        counts: fresh.countsByTarget[targetKey] ?? {},
        myReactions: fresh.myReactionsByTarget[targetKey] ?? [],
      }
    }
  } catch {}

  return { ok: true, active: params.willReact }
}

/**
 * Realtime-подписка на все изменения таблицы `public.reactions`.
 */
export function subscribeToReactionsRealtime(
  onEvent: (targetHint?: string | null) => void
): () => void {
  const supabase = getSupabase()
  if (!supabase) return () => {}

  try {
    const channelName = nextRealtimeChannelName('reactions-rt')
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reactions' },
        (payload: any) => {
          const key =
            (payload.new as any)?.target_key ||
            (payload.new as any)?.target_id ||
            (payload.old as any)?.target_key ||
            (payload.old as any)?.target_id ||
            null
          onEvent(key)
        }
      )
      .subscribe()

    return () => {
      safeRemoveRealtimeChannel(supabase, channel)
    }
  } catch {
    return () => {}
  }
}

/**
 * Железобетонная загрузка лент «Друзья» и «Подписки» (API + прямой клиентский fallback в Supabase).
 */
export async function fetchSocialFeedWithFallback(options: {
  viewerId?: string | null
  tab: 'friends' | 'following'
  groupId?: string | null
  limit?: number
  offset?: number
}): Promise<FriendFeedPost[]> {
  const limit = options.limit ?? 30
  const offset = options.offset ?? 0
  const tab = options.tab
  const groupId = options.groupId ?? null

  const supabase = getSupabase()
  let viewerId = options.viewerId && UUID_REGEX.test(options.viewerId) ? options.viewerId : null
  let headers: Record<string, string> = {}

  if (supabase) {
    try {
      const { data: sData } = await supabase.auth.getSession()
      const sessionUser = sData?.session?.user
      if (sessionUser?.id) viewerId = sessionUser.id
      const token = sData?.session?.access_token
      if (token) headers = { Authorization: `Bearer ${token}` }
    } catch {}
  }

  if (!viewerId) return []

  // 1. Основной запрос к серверному роуту /api/friends/feed без кеширования
  try {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      tab,
      viewerId,
    })
    if (groupId) params.set('groupId', groupId)
    const res = await fetch(`/api/friends/feed?${params.toString()}`, {
      headers,
      cache: 'no-store',
    })
    if (res.ok) {
      const json = await res.json()
      if (Array.isArray(json.posts) && json.posts.length > 0) {
        return json.posts
      }
    }
  } catch {}

  // 2. Прямой клиентский запрос к таблицам Supabase (если API вернул пустоту или ошибку)
  if (!supabase) return []

  const normGroup = (val?: string | null): string | null => {
    if (!val || typeof val !== 'string') return null
    const cleaned = val
      .trim()
      .replace(/^group:(group-)?/i, '')
      .replace(/^group-/i, '')
      .toLowerCase()
    return cleaned || null
  }
  const requestedGroupUuid = groupId ? normGroup(groupId) : null

  try {
    const [followingRes, followersRes, legacyFriendsRes, blockRes, memberGroupsRes, ownedGroupsRes] =
      await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', viewerId),
        supabase.from('follows').select('follower_id').eq('following_id', viewerId),
        supabase
          .from('friendships')
          .select('*')
          .or(`user_id.eq.${viewerId},friend_id.eq.${viewerId}`),
        supabase
          .from('blocks')
          .select('blocker_id, blocked_id')
          .or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`),
        supabase.from('chat_group_members').select('group_id').eq('user_id', viewerId),
        supabase.from('chat_groups').select('id, title, avatar_emoji').eq('creator_id', viewerId),
      ])

    const blockedSet = new Set<string>()
    for (const b of blockRes.data || []) {
      const other = b.blocker_id === viewerId ? b.blocked_id : b.blocker_id
      if (other) blockedSet.add(String(other))
    }

    const followingSet = new Set<string>(
      (followingRes.data || []).map((r: any) => String(r.following_id || '')).filter(Boolean)
    )
    const followersSet = new Set<string>(
      (followersRes.data || []).map((r: any) => String(r.follower_id || '')).filter(Boolean)
    )

    const mutualSet = new Set<string>()
    for (const fid of followersSet) {
      if (fid !== viewerId && followingSet.has(fid) && !blockedSet.has(fid)) {
        mutualSet.add(fid)
      }
    }
    for (const f of (legacyFriendsRes.data || []) as Array<Record<string, any>>) {
      const status = String(f.status || '').toLowerCase()
      if (status !== 'accepted' && status !== 'friend') continue
      const peerId: string = String(
        f.user_id === viewerId
          ? f.friend_id || f.addressee_id || ''
          : f.friend_id === viewerId || f.addressee_id === viewerId
          ? f.user_id || f.requester_id || ''
          : ''
      )
      if (peerId && peerId !== viewerId && !blockedSet.has(peerId)) {
        mutualSet.add(peerId)
        followingSet.add(peerId)
      }
    }

    const activeFollowingIds = Array.from(followingSet).filter(
      (id) => id && id !== viewerId && !blockedSet.has(id)
    )
    const activeFriendIds = Array.from(mutualSet)

    const viewerGroupSet = new Set<string>()
    const groupMetaMap = new Map<string, { title: string; emoji?: string }>()
    for (const m of memberGroupsRes.data || []) {
      const gid = normGroup(m.group_id)
      if (gid) viewerGroupSet.add(gid)
    }
    for (const g of ownedGroupsRes.data || []) {
      const gid = normGroup(g.id)
      if (gid) {
        viewerGroupSet.add(gid)
        groupMetaMap.set(gid, { title: g.title || 'Группа', emoji: g.avatar_emoji || '👥' })
      }
    }

    let visibleDays: any[] = []

    if (tab === 'following') {
      if (activeFollowingIds.length > 0) {
        const { data: pubDays } = await supabase
          .from('days')
          .select('*')
          .in('user_id', activeFollowingIds)
          .eq('visibility', 'public')
          .order('created_at', { ascending: false })
          .order('day_number', { ascending: false })
          .range(offset, offset + limit - 1)
        visibleDays = (pubDays || []).filter((d: any) => d.visibility === 'public')
      }
    } else if (requestedGroupUuid && viewerGroupSet.has(requestedGroupUuid)) {
      const { data: gDays } = await supabase
        .from('days')
        .select('*')
        .eq('visibility', 'group')
        .order('created_at', { ascending: false })
        .order('day_number', { ascending: false })
        .limit(limit * 2)
      visibleDays = (gDays || [])
        .filter((d: any) => {
          if (blockedSet.has(String(d.user_id || ''))) return false
          const single = normGroup(d.group_id)
          if (single === requestedGroupUuid) return true
          if (Array.isArray(d.target_group_ids)) {
            return d.target_group_ids.some((tid: string) => normGroup(tid) === requestedGroupUuid)
          }
          return false
        })
        .slice(0, limit)
    } else {
      const [friendDaysRes, groupDaysRes] = await Promise.all([
        activeFriendIds.length > 0
          ? supabase
              .from('days')
              .select('*')
              .in('user_id', activeFriendIds)
              .in('visibility', ['public', 'friends'])
              .order('created_at', { ascending: false })
              .order('day_number', { ascending: false })
              .range(offset, offset + limit - 1)
          : Promise.resolve({ data: [] as any[] }),
        viewerGroupSet.size > 0
          ? supabase
              .from('days')
              .select('*')
              .eq('visibility', 'group')
              .neq('user_id', viewerId)
              .order('created_at', { ascending: false })
              .order('day_number', { ascending: false })
              .limit(limit * 2)
          : Promise.resolve({ data: [] as any[] }),
      ])

      const byId = new Map<string, any>()
      for (const d of friendDaysRes.data || []) {
        if (d?.visibility === 'public' || d?.visibility === 'friends') {
          byId.set(String(d.id), d)
        }
      }
      for (const d of groupDaysRes.data || []) {
        const uid = String(d?.user_id || '')
        if (!uid || uid === viewerId || blockedSet.has(uid)) continue
        const single = normGroup(d.group_id)
        const inGroup =
          (single && viewerGroupSet.has(single)) ||
          (Array.isArray(d.target_group_ids) &&
            d.target_group_ids.some((tid: string) => {
              const n = normGroup(tid)
              return Boolean(n && viewerGroupSet.has(n))
            }))
        if (inGroup) byId.set(String(d.id), d)
      }
      visibleDays = Array.from(byId.values())
        .sort((a, b) => {
          const tb = b?.created_at ? new Date(b.created_at).getTime() : 0
          const ta = a?.created_at ? new Date(a.created_at).getTime() : 0
          if (tb !== ta) return tb - ta
          return Number(b?.day_number || 0) - Number(a?.day_number || 0)
        })
        .slice(0, limit)
    }

    if (visibleDays.length === 0) {
      const rpcName = tab === 'following' ? 'get_following_feed_v1' : 'get_friend_feed_v1'
      const { data: rpcRows, error: rpcErr } = await supabase.rpc(rpcName, {
        p_limit: limit,
        p_offset: offset,
        p_viewer_id: viewerId,
      })
      if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
        return rpcRows.map((r: any) => ({
          id: String(r.day_id || r.day_client_id || r.day_uuid),
          dayUuid: r.day_uuid || null,
          dayNumber: Number(r.day_id || r.day_client_id) || 1,
          userId: String(r.user_id),
          username: r.username || 'user',
          displayName: r.display_name || `@${r.username || 'user'}`,
          avatarUrl: r.avatar_url || null,
          avatarColor: r.avatar_color || '#FF5C00',
          verified: Boolean(r.verified),
          streak: Number(r.streak ?? 0),
          lastSeenAt: r.last_seen_at || null,
          dayDate: r.date_iso || r.day_date || r.created_at,
          title: r.title || `День #${r.day_id || 1}`,
          visibility: r.visibility || (tab === 'following' ? 'public' : 'friends'),
          groupId: r.group_id || null,
          groupName: r.group_name || null,
          photos: Array.isArray(r.photos) ? r.photos : [],
          score: typeof r.ai_score === 'number' ? r.ai_score : undefined,
          aiScore: typeof r.ai_score === 'number' ? r.ai_score : undefined,
          aiVerdict: r.ai_verdict || undefined,
          createdAt: r.created_at,
          prides: Array.isArray(r.prides) ? r.prides : [],
          gratitudes: Array.isArray(r.gratitudes) ? r.gratitudes : [],
        }))
      }
      return []
    }

    const dayAuthorIds = Array.from(new Set(visibleDays.map((d: any) => String(d.user_id))))
    const dayClientIds = Array.from(
      new Set(
        visibleDays.flatMap((d: any) => {
          const arr: string[] = []
          if (d.client_id != null && String(d.client_id).trim() !== '') arr.push(String(d.client_id).trim())
          if (d.day_number != null && String(d.day_number).trim() !== '') arr.push(String(d.day_number).trim())
          return arr
        })
      )
    )
    const dayUuids = Array.from(
      new Set(visibleDays.map((d: any) => String(d.id || '')).filter((id) => UUID_REGEX.test(id)))
    )

    const [profilesMap, pridesByClientRes, pridesByDayRes, gratsByClientRes, gratsByDayRes] =
      await Promise.all([
        getProfilesByIds(dayAuthorIds),
        dayClientIds.length > 0
          ? supabase
              .from('prides')
              .select('*')
              .in('user_id', dayAuthorIds)
              .in('day_client_id', dayClientIds)
              .neq('visibility', 'private')
              .order('position', { ascending: true })
          : Promise.resolve({ data: [] as any[] }),
        dayUuids.length > 0
          ? supabase
              .from('prides')
              .select('*')
              .in('user_id', dayAuthorIds)
              .in('day_id', dayUuids)
              .neq('visibility', 'private')
              .order('position', { ascending: true })
          : Promise.resolve({ data: [] as any[] }),
        dayClientIds.length > 0
          ? supabase
              .from('gratitudes')
              .select('*')
              .in('user_id', dayAuthorIds)
              .in('day_client_id', dayClientIds)
              .neq('visibility', 'private')
              .order('position', { ascending: true })
          : Promise.resolve({ data: [] as any[] }),
        dayUuids.length > 0
          ? supabase
              .from('gratitudes')
              .select('*')
              .in('user_id', dayAuthorIds)
              .in('day_id', dayUuids)
              .neq('visibility', 'private')
              .order('position', { ascending: true })
          : Promise.resolve({ data: [] as any[] }),
      ])

    const mergeChildRows = (rowsA: any[], rowsB: any[], d: any) => {
      const out: any[] = []
      const seen = new Set<string>()
      const c1 = d.client_id != null ? String(d.client_id).trim() : null
      const c2 = d.day_number != null ? String(d.day_number).trim() : null
      const did = d.id != null ? String(d.id).trim() : null
      for (const r of [...(rowsA || []), ...(rowsB || [])]) {
        if (!r || String(r.user_id) !== String(d.user_id)) continue
        const rc = r.day_client_id != null ? String(r.day_client_id).trim() : null
        const rd = r.day_id != null ? String(r.day_id).trim() : null
        const matches = (c1 && rc === c1) || (c2 && rc === c2) || (did && rd === did)
        if (!matches) continue
        const k = r.id != null ? String(r.id) : `${r.position ?? ''}:${r.text ?? ''}`
        if (seen.has(k)) continue
        seen.add(k)
        out.push(r)
      }
      return out.sort((a, b) => Number(a?.position ?? 0) - Number(b?.position ?? 0))
    }

    return visibleDays.map((d: any) => {
      const prof = profilesMap[String(d.user_id)]
      const dayPrides = mergeChildRows(pridesByClientRes.data || [], pridesByDayRes.data || [], d)
        .filter((p: any) => {
          const itemVis = p.visibility || d.visibility || 'public'
          if (itemVis === 'private') return false
          if (tab === 'following' && itemVis !== 'public') return false
          return true
        })
        .map((p: any) => ({
          id: String(p.id),
          text: p.text || '',
          scale: typeof p.scale === 'number' ? p.scale : undefined,
          overcome: typeof p.overcome === 'number' ? p.overcome : undefined,
          visibility: p.visibility || d.visibility,
          groupId: p.group_id || d.group_id || null,
        }))

      const dayGrats = mergeChildRows(gratsByClientRes.data || [], gratsByDayRes.data || [], d)
        .filter((g: any) => {
          const itemVis = g.visibility || d.visibility || 'public'
          if (itemVis === 'private') return false
          if (tab === 'following' && itemVis !== 'public') return false
          return true
        })
        .map((g: any) => ({
          id: String(g.id),
          text: g.text || '',
          rating: typeof g.rating === 'number' ? g.rating : undefined,
          visibility: g.visibility || d.visibility,
          groupId: g.group_id || d.group_id || null,
        }))

      const gKey = normGroup(d.group_id)
      const gMeta = gKey ? groupMetaMap.get(gKey) : undefined
      const parsedNum = Number(d.day_number || d.client_id) || 1
      const profStreak = prof ? Math.max(Number(prof.streak_count ?? 0) || 0, Number(prof.streak ?? 0) || 0) : 0

      return {
        id: String(d.day_number || d.client_id || d.id),
        dayUuid: String(d.id),
        dayNumber: parsedNum,
        userId: String(d.user_id),
        username: prof?.username || 'user',
        displayName: prof?.display_name || `@${prof?.username || 'user'}`,
        avatarUrl: prof?.avatar_image || prof?.avatar_url || null,
        avatarColor: prof?.avatar_color || '#FF5C00',
        verified: Boolean(prof?.verified),
        streak: profStreak,
        lastSeenAt: prof?.last_seen_at || null,
        dayDate: d.date_iso || d.day_date || d.created_at,
        title: dayPrides[0]?.text || d.title || `День #${parsedNum}`,
        visibility: d.visibility,
        groupId: d.group_id || null,
        groupName: gMeta?.title || null,
        photos: Array.isArray(d.photos) ? d.photos : [],
        score: typeof d.ai_score === 'number' ? d.ai_score : undefined,
        aiScore: typeof d.ai_score === 'number' ? d.ai_score : undefined,
        aiVerdict: d.ai_verdict || undefined,
        createdAt: d.created_at,
        prides: dayPrides,
        gratitudes: dayGrats,
      }
    })
  } catch {
    return []
  }
}
