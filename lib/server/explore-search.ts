import { getServerSupabase } from '@/lib/supabase/server'
import {
  canFindProfileInSearch,
  canSeeStreakForViewer,
  isProfilePrivateForViewer,
  resolveAllowMessagesFrom,
} from '@/lib/ogonek/privacy'
import { extractTagSlugs } from '@/lib/ogonek/mentions'
import { extractRichTextImageUrls, richTextToPlainText } from '@/lib/ogonek/rich-text'
import { isValidTagSlug, normalizeTagSlug, type WinlogTag } from '@/lib/ogonek/tags'
import { resolveTagsBatch } from '@/lib/server/tags'
import { normalizeSearchQuery, type FriendshipStatus, type SocialUser } from '@/lib/ogonek/social'
import {
  SMART_TOPICS,
  canViewerSeeExploreChildItem,
  canViewerSeeExploreDay,
  extractTopicsFromText,
  getMilestoneLabel,
  isMilestoneDay,
  scoreAndMatchPost,
  type ExploreScope,
  type SmartTopicId,
} from '@/lib/ogonek/smart-search'
import { FALLBACK_SEED_PROFILES } from '@/lib/supabase/api'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ExploreTab = 'people' | 'posts'
export type ExploreSort = 'recent' | 'top'
export type ExplorePeopleFilter = 'all' | 'friends'
export type ExploreUiScope = 'community' | ExploreScope

export const SHORT_TOPIC_LABELS: Record<SmartTopicId, string> = {
  sport: '#Спорт',
  business: '#Бизнес',
  education: '#Учёба',
  health: '#Здоровье',
  coding: '#Код',
  family: '#Семья',
  creativity: '#Творчество',
}

export type ExploreTopicSummary = {
  id: SmartTopicId
  tag: string
  shortTag: string
  label: string
  emoji: string
  description: string
  count: number
}

export type ExplorePostItem = {
  id: string
  dayUuid: string
  dayNumber: number
  date: string
  createdAt: string
  visibility: 'public' | 'friends' | 'private'
  score: number | null
  title: string
  prides: Array<{ text: string; scale?: number; overcome?: number }>
  gratitudes: Array<{ text: string; rating?: number }>
  photos: string[]
  tags: string[]
  matchedTopics: SmartTopicId[]
  matchedHighlights: string[]
  reactionsCount: number
  isMilestone: boolean
  milestoneLabel: string | null
  author: {
    id: string
    name: string
    username: string
    avatar: string | null
    avatarColor: string
    verified: boolean
    streak: number
    isMe: boolean
    isMutualFriend: boolean
  }
}

export type ExplorePersonItem = SocialUser & {
  isMe: boolean
  isMutualFriend: boolean
  isPrivate: boolean
  streakHidden: boolean
}

export type ExploreSearchResponse = {
  topics: ExploreTopicSummary[]
  matchedTag?: WinlogTag | null
  posts: ExplorePostItem[]
  totalPosts: number
  hasMore: boolean
  people: ExplorePersonItem[]
  totalPeople: number
  counts: {
    people: number
    posts: number
    milestones: number
  }
}

function resolveDayScore(rawAiScore: unknown, prides: Array<{ scale?: number }>): number | null {
  const numAi =
    typeof rawAiScore === 'number'
      ? rawAiScore
      : typeof rawAiScore === 'string' && rawAiScore.trim() !== ''
        ? Number(rawAiScore)
        : NaN
  if (Number.isFinite(numAi) && numAi > 0) {
    return Math.round(numAi * 10) / 10
  }
  const validScales = prides
    .map((p) => Number(p.scale))
    .filter((n) => Number.isFinite(n) && n > 0)
  if (validScales.length === 0) return null
  const avg = validScales.reduce((sum, n) => sum + n, 0) / validScales.length
  return Math.round(avg * 10) / 10
}

function normalizePhotos(rawPhotos: unknown): string[] {
  if (!Array.isArray(rawPhotos)) return []
  return rawPhotos
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .map((p) => p.trim())
}

function normalizeTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return []
  return rawTags
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map((t) => t.trim())
}

function chunkArray<T>(arr: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

export async function runExploreSearch(params: {
  viewerId: string | null
  q?: string
  tab?: ExploreTab
  scope?: ExploreUiScope
  includeMineOnSearch?: boolean
  topic?: string | null
  minScore?: number | null
  hasPhoto?: boolean
  milestonesOnly?: boolean
  sort?: ExploreSort
  peopleFilter?: ExplorePeopleFilter
  limit?: number
  offset?: number
}): Promise<ExploreSearchResponse> {
  const viewerId = params.viewerId && UUID_REGEX.test(params.viewerId) ? params.viewerId : null
  const q = (params.q || '').trim()
  const scope: ExploreUiScope =
    params.scope === 'all' ||
    params.scope === 'friends' ||
    params.scope === 'public' ||
    params.scope === 'mine'
      ? params.scope
      : 'community'
  const includeMineOnSearch = Boolean(params.includeMineOnSearch)
  const extractedTagSlugs = extractTagSlugs(q, 2)
  const rawHashToken = q.startsWith('#') ? normalizeTagSlug(q.split(/\s+/)[0] || '') : ''
  const activeTagSlug =
    extractedTagSlugs[0] || (rawHashToken && isValidTagSlug(rawHashToken) ? rawHashToken : '')
  const effectiveIncludeMine =
    scope === 'mine' ||
    scope === 'all' ||
    (scope === 'community' && q.length > 0 && (includeMineOnSearch || Boolean(activeTagSlug)))
  const privacyScope: ExploreScope =
    scope === 'community' ? (effectiveIncludeMine ? 'all' : 'all') : scope

  const topicFilter = params.topic?.trim() || null
  const minScore =
    typeof params.minScore === 'number' && Number.isFinite(params.minScore) && params.minScore > 0
      ? params.minScore
      : null
  const hasPhoto = Boolean(params.hasPhoto)
  const milestonesOnly = Boolean(params.milestonesOnly)
  const sort: ExploreSort = params.sort === 'top' ? 'top' : 'recent'
  const peopleFilter: ExplorePeopleFilter = params.peopleFilter === 'friends' ? 'friends' : 'all'
  const limit = Math.min(Math.max(params.limit ?? 12, 1), 36)
  const offset = Math.max(params.offset ?? 0, 0)

  const supabase = getServerSupabase()

  if (!supabase) {
    const emptyTopics: ExploreTopicSummary[] = SMART_TOPICS.map((t) => ({
      id: t.id,
      tag: t.tag,
      shortTag: SHORT_TOPIC_LABELS[t.id] || t.tag,
      label: t.label,
      emoji: t.emoji,
      description: t.description,
      count: 0,
    }))
    const { clean, spaceless, words } = normalizeSearchQuery(q)
    const fallbackPeople: ExplorePersonItem[] = FALLBACK_SEED_PROFILES.filter((seed) => {
      if (viewerId && seed.id === viewerId) return false
      if (!clean) return true
      const uName = seed.username.toLowerCase()
      const dName = seed.display_name.toLowerCase()
      return (
        uName.includes(clean) ||
        dName.includes(clean) ||
        (spaceless && (uName.includes(spaceless) || dName.replace(/\s+/g, '').includes(spaceless))) ||
        (words.length > 1 && words.every((w) => uName.includes(w) || dName.includes(w)))
      )
    }).map((s) => ({
      id: s.id,
      username: s.username,
      displayName: s.display_name,
      avatarUrl: s.avatar_url,
      avatarColor: s.avatar_color || '#d76737',
      bio: s.bio || '',
      city: s.city || '',
      streak: s.streak_count ?? 0,
      verified: Boolean(s.verified),
      isFounder: false,
      difficultyLevel: s.level ?? 1,
      friendshipStatus: 'none',
      allowMessagesFrom: resolveAllowMessagesFrom(s),
      isMe: false,
      isMutualFriend: false,
      isPrivate: false,
      streakHidden: false,
    }))

    return {
      topics: emptyTopics,
      matchedTag: null,
      posts: [],
      totalPosts: 0,
      hasMore: false,
      people: fallbackPeople,
      totalPeople: fallbackPeople.length,
      counts: { people: fallbackPeople.length, posts: 0, milestones: 0 },
    }
  }

  const DAY_COLUMNS =
    'id, client_id, day_number, user_id, date_iso, day_date, title, tags, photos, status, visibility, ai_score, created_at'

  // 1. ОДИН параллельный Round-Trip: граф пользователя + профили + публичные (и опционально свои) дни
  const { clean, spaceless, words } = normalizeSearchQuery(q)
  let peopleQuery = supabase.from('profiles').select('*')
  if (clean) {
    const qNoHash = clean.replace(/^#/, '')
    if (words.length > 1 && spaceless) {
      peopleQuery = peopleQuery.or(
        `username.ilike.%${qNoHash}%,display_name.ilike.%${qNoHash}%,username.ilike.%${spaceless}%,display_name.ilike.%${spaceless}%,bio.ilike.%${qNoHash}%,city.ilike.%${qNoHash}%`
      )
    } else if (qNoHash) {
      peopleQuery = peopleQuery.or(
        `username.ilike.%${qNoHash}%,display_name.ilike.%${qNoHash}%,bio.ilike.%${qNoHash}%,city.ilike.%${qNoHash}%`
      )
    }
  }

  const shouldFetchPublic = scope === 'community' || scope === 'all' || scope === 'public'
  const shouldFetchMine = Boolean(viewerId && (effectiveIncludeMine || activeTagSlug))
  const dayLimit = q ? 140 : 120
  const escapedTagIlike = activeTagSlug ? activeTagSlug.replace(/[%_,()]/g, (c) => `\\${c}`) : ''

  const [
    followingRes,
    followersRes,
    legacyFriendsRes,
    myBlocksRes,
    blockedMeRes,
    peopleRes,
    publicDaysRes,
    ownDaysRes,
    resolvedTagsMap,
    tagPridesRes,
    tagGratsRes,
    tagTitleDaysRes,
  ] = await Promise.all([
    viewerId
      ? supabase.from('follows').select('following_id').eq('follower_id', viewerId)
      : Promise.resolve({ data: [] as any[] }),
    viewerId
      ? supabase.from('follows').select('follower_id').eq('following_id', viewerId)
      : Promise.resolve({ data: [] as any[] }),
    viewerId
      ? supabase
          .from('friendships')
          .select('user_id, friend_id, status')
          .or(`user_id.eq.${viewerId},friend_id.eq.${viewerId}`)
      : Promise.resolve({ data: [] as any[] }),
    viewerId
      ? supabase.from('blocks').select('blocked_id').eq('blocker_id', viewerId)
      : Promise.resolve({ data: [] as any[] }),
    viewerId
      ? supabase.from('blocks').select('blocker_id').eq('blocked_id', viewerId)
      : Promise.resolve({ data: [] as any[] }),
    peopleQuery
      .order('streak_count', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(45),
    shouldFetchPublic
      ? supabase
          .from('days')
          .select(DAY_COLUMNS)
          .eq('visibility', 'public')
          .neq('status', 'missed')
          .order('created_at', { ascending: false })
          .limit(dayLimit)
      : Promise.resolve({ data: [] as any[] }),
    shouldFetchMine
      ? supabase
          .from('days')
          .select(DAY_COLUMNS)
          .eq('user_id', viewerId!)
          .neq('status', 'missed')
          .order('created_at', { ascending: false })
          .limit(dayLimit)
      : Promise.resolve({ data: [] as any[] }),
    activeTagSlug
      ? resolveTagsBatch(supabase, [activeTagSlug], viewerId, { withCounts: true })
      : Promise.resolve({} as Record<string, WinlogTag | null>),
    escapedTagIlike
      ? supabase
          .from('prides')
          .select('user_id, day_client_id')
          .ilike('text', `%#${escapedTagIlike}%`)
          .limit(200)
      : Promise.resolve({ data: [] as any[] }),
    escapedTagIlike
      ? supabase
          .from('gratitudes')
          .select('user_id, day_client_id')
          .ilike('text', `%#${escapedTagIlike}%`)
          .limit(200)
      : Promise.resolve({ data: [] as any[] }),
    escapedTagIlike
      ? supabase
          .from('days')
          .select(DAY_COLUMNS)
          .ilike('title', `%#${escapedTagIlike}%`)
          .neq('status', 'missed')
          .limit(120)
      : Promise.resolve({ data: [] as any[] }),
  ])

  const matchedTag: WinlogTag | null = activeTagSlug
    ? resolvedTagsMap[activeTagSlug] ?? null
    : null

  let extraTagDays: any[] = []
  if (activeTagSlug) {
    const pairUsers = new Set<string>()
    const pairCids = new Set<string>()
    for (const row of [...(tagPridesRes.data || []), ...(tagGratsRes.data || [])]) {
      if (row?.user_id && row?.day_client_id != null) {
        pairUsers.add(String(row.user_id))
        pairCids.add(String(row.day_client_id))
      }
    }
    if (pairUsers.size > 0 && pairCids.size > 0) {
      const { data: tagDaysData } = await supabase
        .from('days')
        .select(DAY_COLUMNS)
        .in('user_id', Array.from(pairUsers).slice(0, 80))
        .in('client_id', Array.from(pairCids).slice(0, 120))
        .neq('status', 'missed')
        .limit(160)
      extraTagDays = Array.isArray(tagDaysData) ? tagDaysData : []
    }
  }

  const followingSet = new Set<string>()
  const followersSet = new Set<string>()
  const mutualFriendSet = new Set<string>()
  const blockedSet = new Set<string>()
  const friendshipsMap: Record<string, { status: string; isRequester: boolean }> = {}

  for (const r of followingRes.data || []) {
    if (r.following_id) followingSet.add(String(r.following_id))
  }
  for (const r of followersRes.data || []) {
    if (r.follower_id) followersSet.add(String(r.follower_id))
  }
  for (const fid of followersSet) {
    if (fid !== viewerId && followingSet.has(fid)) {
      mutualFriendSet.add(fid)
    }
  }
  for (const f of (legacyFriendsRes.data || []) as Array<{
    user_id?: string | null
    friend_id?: string | null
    status?: string | null
  }>) {
    const otherId: string = String(f.user_id === viewerId ? f.friend_id || '' : f.user_id || '')
    if (!otherId || otherId === viewerId) continue
    friendshipsMap[otherId] = {
      status: String(f.status || ''),
      isRequester: f.user_id === viewerId,
    }
    if (String(f.status || '').toLowerCase() === 'accepted') {
      mutualFriendSet.add(otherId)
    }
  }
  for (const b of myBlocksRes.data || []) {
    if (b.blocked_id) blockedSet.add(String(b.blocked_id))
  }
  for (const b of blockedMeRes.data || []) {
    if (b.blocker_id) blockedSet.add(String(b.blocker_id))
  }
  for (const bid of blockedSet) {
    mutualFriendSet.delete(bid)
  }
  const mutualFriendIds = Array.from(mutualFriendSet)

  // 2. Дни друзей (только если у пользователя реально есть взаимные друзья и scope позволяет)
  let friendsDaysData: any[] = []
  if (
    mutualFriendIds.length > 0 &&
    (scope === 'community' || scope === 'all' || scope === 'friends')
  ) {
    const allowedVis = scope === 'friends' ? ['public', 'friends'] : ['friends']
    const { data: fDays } = await supabase
      .from('days')
      .select(DAY_COLUMNS)
      .in('user_id', mutualFriendIds)
      .in('visibility', allowedVis)
      .neq('status', 'missed')
      .order('created_at', { ascending: false })
      .limit(80)
    friendsDaysData = Array.isArray(fDays) ? fDays : []
  }

  // Строгий прогон дней через canViewerSeeExploreDay + правило исключения своих для режима "Сообщество"
  const rawDaysById = new Map<string, any>()
  for (const d of [
    ...(publicDaysRes.data || []),
    ...friendsDaysData,
    ...(ownDaysRes.data || []),
    ...(tagTitleDaysRes.data || []),
    ...extraTagDays,
  ]) {
    if (!d?.id || !d?.user_id) continue
    const dUserId = String(d.user_id)
    if (scope === 'mine' && dUserId !== viewerId) continue
    if (scope === 'friends' && !mutualFriendSet.has(dUserId)) continue
    if (scope === 'public' && d.visibility !== 'public') continue
    if (scope === 'community' && !effectiveIncludeMine && viewerId && dUserId === viewerId) {
      continue
    }
    const allowed = canViewerSeeExploreDay({
      dayUserId: dUserId,
      dayVisibility: String(d.visibility || 'private'),
      viewerId,
      scope: privacyScope,
      mutualFriendIds: mutualFriendSet,
      blockedIds: blockedSet,
    })
    if (!allowed) continue
    rawDaysById.set(String(d.id), d)
  }

  const accessibleDays = Array.from(rawDaysById.values())

  // Предзаполняем карту профилей из Round-Trip 1, чтобы не делать лишний запрос за авторами
  const authorProfilesMap = new Map<string, any>()
  const rawPeople = Array.isArray(peopleRes.data) ? peopleRes.data : []
  for (const p of rawPeople) {
    if (p?.id) authorProfilesMap.set(String(p.id), p)
  }

  const dayAuthorIds = Array.from(new Set(accessibleDays.map((d) => String(d.user_id))))
  const missingAuthorIds = dayAuthorIds.filter((id) => !authorProfilesMap.has(id))
  const clientIdSet = new Set<string>()
  for (const d of accessibleDays) {
    if (d.client_id != null) clientIdSet.add(String(d.client_id))
    if (d.day_number != null) clientIdSet.add(String(d.day_number))
  }
  const clientIdChunks = chunkArray(Array.from(clientIdSet), 100)

  const pridesRows: any[] = []
  const gratRows: any[] = []

  if (accessibleDays.length > 0 && dayAuthorIds.length > 0) {
    const [missingAuthorsRes, ...batchResults] = await Promise.all([
      missingAuthorIds.length > 0
        ? supabase
            .from('profiles')
            .select(
              'id, username, display_name, avatar_url, avatar_image, avatar_color, streak_count, streak, verified, privacy, default_visibility, default_day_visibility, is_anonymous'
            )
            .in('id', missingAuthorIds)
        : Promise.resolve({ data: [] as any[] }),
      ...clientIdChunks.map((chunk) =>
        supabase
          .from('prides')
          .select('id, user_id, day_client_id, position, text, scale, overcome, visibility')
          .in('user_id', dayAuthorIds)
          .in('day_client_id', chunk)
          .order('position', { ascending: true })
      ),
      ...clientIdChunks.map((chunk) =>
        supabase
          .from('gratitudes')
          .select('id, user_id, day_client_id, position, text, rating, visibility')
          .in('user_id', dayAuthorIds)
          .in('day_client_id', chunk)
          .order('position', { ascending: true })
      ),
    ])

    for (const p of missingAuthorsRes.data || []) {
      authorProfilesMap.set(String(p.id), p)
    }

    const pridesChunkLen = clientIdChunks.length
    for (let i = 0; i < batchResults.length; i++) {
      const rows = (batchResults[i] as any)?.data || []
      if (i < pridesChunkLen) pridesRows.push(...rows)
      else gratRows.push(...rows)
    }
  }

  const pridesByDayKey = new Map<string, any[]>()
  for (const p of pridesRows) {
    const key = `${p.user_id}:${p.day_client_id}`
    const arr = pridesByDayKey.get(key) ?? []
    arr.push(p)
    pridesByDayKey.set(key, arr)
  }

  const gratsByDayKey = new Map<string, any[]>()
  for (const g of gratRows) {
    const key = `${g.user_id}:${g.day_client_id}`
    const arr = gratsByDayKey.get(key) ?? []
    arr.push(g)
    gratsByDayKey.set(key, arr)
  }

  // 3. Сборка постов + подсчёт тем сообщества
  const topicCounts = new Map<SmartTopicId, number>()
  for (const topic of SMART_TOPICS) {
    topicCounts.set(topic.id, 0)
  }

  type EnrichedDay = {
    item: ExplorePostItem
    combinedText: string
    relevance: number
  }

  const allAccessibleEnriched: EnrichedDay[] = []

  for (const d of accessibleDays) {
    const authorId = String(d.user_id)
    const authorProf = authorProfilesMap.get(authorId)
    const isOwner = Boolean(viewerId && authorId === viewerId)
    const isMutual = mutualFriendSet.has(authorId)

    if (
      !isOwner &&
      authorProf &&
      isProfilePrivateForViewer({ viewerId, targetProfile: authorProf, isMutualFriend: isMutual })
    ) {
      if (d.visibility !== 'public') continue
    }

    const dayClientId = String(d.client_id || d.day_number || '')
    const dayNumKey = d.day_number != null ? String(d.day_number) : dayClientId
    const rawDayPrides =
      pridesByDayKey.get(`${authorId}:${dayClientId}`) ??
      pridesByDayKey.get(`${authorId}:${dayNumKey}`) ??
      []
    const rawDayGrats =
      gratsByDayKey.get(`${authorId}:${dayClientId}`) ??
      gratsByDayKey.get(`${authorId}:${dayNumKey}`) ??
      []

    const visiblePrides = rawDayPrides
      .filter((p) =>
        canViewerSeeExploreChildItem({
          dayUserId: authorId,
          itemVisibility: p.visibility || d.visibility,
          viewerId,
          mutualFriendIds: mutualFriendSet,
        })
      )
      .map((p) => ({
        text: String(p.text || '').trim(),
        scale: typeof p.scale === 'number' ? p.scale : undefined,
        overcome: typeof p.overcome === 'number' ? p.overcome : undefined,
      }))
      .filter((p) => p.text && p.text !== '—')

    const visibleGrats = rawDayGrats
      .filter((g) =>
        canViewerSeeExploreChildItem({
          dayUserId: authorId,
          itemVisibility: g.visibility || d.visibility,
          viewerId,
          mutualFriendIds: mutualFriendSet,
        })
      )
      .map((g) => ({
        text: String(g.text || '').trim(),
        rating: typeof g.rating === 'number' ? g.rating : undefined,
      }))
      .filter((g) => g.text && g.text !== '—')

    const dayNumber = Number(d.day_number || d.client_id) || 1
    const basePhotos = normalizePhotos(d.photos)
    const inlineImages =
      basePhotos.length === 0
        ? visiblePrides.flatMap((p) => extractRichTextImageUrls(p.text)).slice(0, 4)
        : []
    const photos = basePhotos.length > 0 ? basePhotos : inlineImages
    const tags = normalizeTags(d.tags)
    const score = resolveDayScore(d.ai_score, visiblePrides)
    const rawTitle = richTextToPlainText(String(d.title || '')).trim()
    const title = richTextToPlainText(visiblePrides[0]?.text) || rawTitle || `День #${dayNumber}`
    const combinedText = [
      title,
      ...visiblePrides.map((p) => richTextToPlainText(p.text)),
      ...visibleGrats.map((g) => richTextToPlainText(g.text)),
      ...tags,
    ]
      .filter(Boolean)
      .join(' · ')

    if (
      !isOwner &&
      visiblePrides.length === 0 &&
      visibleGrats.length === 0 &&
      photos.length === 0 &&
      !rawTitle
    ) {
      continue
    }

    const extracted = extractTopicsFromText(combinedText)
    for (const tid of extracted.topicIds) {
      topicCounts.set(tid, (topicCounts.get(tid) ?? 0) + 1)
    }

    const uname = authorProf?.username || 'user'
    const showStreak =
      isOwner ||
      !authorProf ||
      canSeeStreakForViewer({ viewerId, targetProfile: authorProf, isMutualFriend: isMutual })

    const milestone = isMilestoneDay(dayNumber)
    const postItem: ExplorePostItem = {
      id: String(d.id),
      dayUuid: String(d.id),
      dayNumber,
      date: String(d.date_iso || d.day_date || d.created_at),
      createdAt: String(d.created_at),
      visibility:
        d.visibility === 'friends' ? 'friends' : d.visibility === 'private' ? 'private' : 'public',
      score,
      title,
      prides: visiblePrides,
      gratitudes: visibleGrats,
      photos,
      tags,
      matchedTopics: extracted.topicIds,
      matchedHighlights: [],
      reactionsCount: 0,
      isMilestone: milestone,
      milestoneLabel: getMilestoneLabel(dayNumber),
      author: {
        id: authorId,
        name: authorProf?.display_name || `@${uname}`,
        username: uname,
        avatar: authorProf?.avatar_image || authorProf?.avatar_url || null,
        avatarColor: authorProf?.avatar_color || '#d76737',
        verified: Boolean(authorProf?.verified),
        streak: showStreak ? Number(authorProf?.streak_count ?? authorProf?.streak ?? 0) : 0,
        isMe: isOwner,
        isMutualFriend: isMutual,
      },
    }

    allAccessibleEnriched.push({ item: postItem, combinedText, relevance: 0 })
  }

  // 4. Фильтрация по поиску, теме, #тегу, баллам, фото, вехам
  const isBuiltInSmartTopicHash = Boolean(
    activeTagSlug &&
      SMART_TOPICS.some(
        (t) => normalizeTagSlug(t.tag) === activeTagSlug || t.id === activeTagSlug
      )
  )
  const matchedAllPosts: EnrichedDay[] = []
  for (const entry of allAccessibleEnriched) {
    const p = entry.item
    if (minScore !== null && (p.score === null || p.score < minScore)) continue
    if (hasPhoto && p.photos.length === 0) continue

    if (activeTagSlug) {
      // Строгая изоляция owner_only: по чужому личному проекту не выдаём чужие записи
      if (matchedTag && matchedTag.usageScope === 'owner_only' && p.author.id !== matchedTag.ownerId) {
        continue
      }

      const postSlugs = extractTagSlugs(entry.combinedText, 24)
      const normalizedPostTags = p.tags.map((t) => normalizeTagSlug(t))
      const hasExactTag =
        postSlugs.includes(activeTagSlug) || normalizedPostTags.includes(activeTagSlug)

      if (hasExactTag) {
        matchedAllPosts.push({
          item: {
            ...p,
            matchedHighlights: [activeTagSlug, `#${activeTagSlug}`],
          },
          combinedText: entry.combinedText,
          relevance: 24,
        })
        continue
      }

      // Fallback на встроенные SMART_TOPICS только если это не кастомный тег (например #Спорт)
      if (matchedTag || !isBuiltInSmartTopicHash) {
        continue
      }
    }

    const matchRes = scoreAndMatchPost({
      text: entry.combinedText,
      tags: p.tags,
      authorName: p.author.name,
      authorUsername: p.author.username,
      rawQuery: q,
      topicFilter,
    })

    if (!matchRes.matched) continue

    matchedAllPosts.push({
      item: {
        ...p,
        matchedTopics: matchRes.matchedTopics,
        matchedHighlights: matchRes.matchedHighlights,
      },
      combinedText: entry.combinedText,
      relevance: matchRes.relevance,
    })
  }

  const milestonesCount = matchedAllPosts.filter((e) => e.item.isMilestone).length
  const postsOnly = milestonesOnly
    ? matchedAllPosts.filter((e) => e.item.isMilestone)
    : matchedAllPosts

  postsOnly.sort((a, b) => {
    if (sort === 'top') {
      const scoreDiff = (b.item.score ?? 0) - (a.item.score ?? 0)
      if (scoreDiff !== 0) return scoreDiff
    } else if (q) {
      const relDiff = b.relevance - a.relevance
      if (relDiff !== 0) return relDiff
    }
    return new Date(b.item.createdAt).getTime() - new Date(a.item.createdAt).getTime()
  })

  const paginatedPosts = postsOnly.slice(offset, offset + limit).map((e) => e.item)
  const hasMore = offset + paginatedPosts.length < postsOnly.length

  // Подгружаем реакции только для отдаваемых <=12 карточек (минимальный оверхед)
  if (paginatedPosts.length > 0) {
    const pageTargetKeys = paginatedPosts.map((p) => `u:${p.author.id}:day:${p.dayNumber}`)
    const { data: reactRows } = await supabase
      .from('reactions')
      .select('target_key, count')
      .in('target_key', pageTargetKeys)
    const reactMap = new Map<string, number>()
    for (const r of reactRows || []) {
      const k = String(r.target_key || '')
      if (!k) continue
      reactMap.set(k, (reactMap.get(k) ?? 0) + Math.max(0, Number(r.count ?? 1)))
    }
    for (const p of paginatedPosts) {
      p.reactionsCount = reactMap.get(`u:${p.author.id}:day:${p.dayNumber}`) ?? 0
    }
  }

  // 5. Участники сообщества
  const mappedPeople: ExplorePersonItem[] = rawPeople
    .filter((p: any) =>
      canFindProfileInSearch({
        viewerId,
        targetProfile: p,
        isBlocked: blockedSet.has(String(p.id)),
      })
    )
    .map((p: any) => {
      const pid = String(p.id)
      const isMe = Boolean(viewerId && pid === viewerId)
      const isFollowing = followingSet.has(pid)
      const isMutual = mutualFriendSet.has(pid)
      const fInfo = friendshipsMap[pid]
      let friendshipStatus: FriendshipStatus = isMutual ? 'accepted' : 'none'
      if (!isMutual && fInfo) {
        const st = fInfo.status.toLowerCase()
        if (st === 'pending' || st === 'outgoing-request' || st === 'incoming-request') {
          friendshipStatus = fInfo.isRequester ? 'outgoing_pending' : 'incoming_pending'
        }
      }
      const isPrivate = isProfilePrivateForViewer({
        viewerId,
        targetProfile: p,
        isMutualFriend: isMutual,
      })
      const showStreak = canSeeStreakForViewer({
        viewerId,
        targetProfile: p,
        isMutualFriend: isMutual,
      })

      return {
        id: pid,
        username: p.username || 'user',
        displayName: p.display_name || `@${p.username || 'user'}`,
        avatarUrl: p.avatar_image || p.avatar_url || null,
        avatarColor: p.avatar_color || '#d76737',
        bio: isPrivate ? '' : p.bio || '',
        city: isPrivate ? '' : p.city || '',
        streak: showStreak ? Number(p.streak_count ?? p.streak ?? 0) : 0,
        streakHidden: !showStreak,
        isPrivate,
        verified: Boolean(p.verified),
        isFounder: Boolean(p.is_founder),
        difficultyLevel: isPrivate ? undefined : Number(p.level ?? p.difficulty_level ?? 1),
        friendshipStatus,
        isRequester: fInfo?.isRequester ?? false,
        isFollowing,
        allowMessagesFrom: resolveAllowMessagesFrom(p),
        isMe,
        isMutualFriend: isMutual,
      }
    })

  const filteredPeople =
    peopleFilter === 'friends'
      ? mappedPeople.filter((u) => u.isMutualFriend || u.isFollowing)
      : mappedPeople

  const topics: ExploreTopicSummary[] = SMART_TOPICS.map((t) => ({
    id: t.id,
    tag: t.tag,
    shortTag: SHORT_TOPIC_LABELS[t.id] || t.tag,
    label: t.label,
    emoji: t.emoji,
    description: t.description,
    count: topicCounts.get(t.id) ?? 0,
  }))

  const finalMatchedTag = matchedTag
    ? {
        ...matchedTag,
        postsCount:
          !minScore && !hasPhoto && !milestonesOnly && !topicFilter
            ? postsOnly.length
            : matchedTag.postsCount,
      }
    : null

  return {
    topics,
    matchedTag: finalMatchedTag,
    posts: paginatedPosts,
    totalPosts: postsOnly.length,
    hasMore,
    people: filteredPeople,
    totalPeople: filteredPeople.length,
    counts: {
      people: filteredPeople.length,
      posts: postsOnly.length,
      milestones: milestonesCount,
    },
  }
}
