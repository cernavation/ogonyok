import { getServerSupabase } from '@/lib/supabase/server'
import {
  canFindProfileInSearch,
  canSeeStreakForViewer,
  isProfilePrivateForViewer,
  resolveAllowMessagesFrom,
} from '@/lib/ogonek/privacy'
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

export type ExploreTab = 'all' | 'people' | 'posts' | 'milestones'
export type ExploreSort = 'recent' | 'top'
export type ExplorePeopleFilter = 'all' | 'friends' | 'streak'

export type ExploreTopicSummary = {
  id: SmartTopicId
  tag: string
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
  posts: ExplorePostItem[]
  totalPosts: number
  people: ExplorePersonItem[]
  totalPeople: number
  highlights: ExplorePostItem[]
  counts: {
    all: number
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
  scope?: ExploreScope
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
  const tab: ExploreTab =
    params.tab === 'people' || params.tab === 'posts' || params.tab === 'milestones'
      ? params.tab
      : 'all'
  const scope: ExploreScope =
    params.scope === 'friends' || params.scope === 'public' || params.scope === 'mine'
      ? params.scope
      : 'all'
  const topicFilter = params.topic?.trim() || null
  const minScore = typeof params.minScore === 'number' && Number.isFinite(params.minScore) && params.minScore > 0
    ? params.minScore
    : null
  const hasPhoto = Boolean(params.hasPhoto)
  const milestonesOnly = Boolean(params.milestonesOnly) || tab === 'milestones'
  const sort: ExploreSort = params.sort === 'top' ? 'top' : 'recent'
  const peopleFilter: ExplorePeopleFilter =
    params.peopleFilter === 'friends' || params.peopleFilter === 'streak'
      ? params.peopleFilter
      : 'all'
  const limit = Math.min(Math.max(params.limit ?? 24, 1), 60)
  const offset = Math.max(params.offset ?? 0, 0)

  const supabase = getServerSupabase()

  if (!supabase) {
    const emptyTopics: ExploreTopicSummary[] = SMART_TOPICS.map((t) => ({
      id: t.id,
      tag: t.tag,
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
      posts: [],
      totalPosts: 0,
      people: fallbackPeople,
      totalPeople: fallbackPeople.length,
      highlights: [],
      counts: { all: fallbackPeople.length, people: fallbackPeople.length, posts: 0, milestones: 0 },
    }
  }

  // 1. Загружаем социальный граф текущего пользователя (подписки, друзья, блокировки)
  const followingSet = new Set<string>()
  const followersSet = new Set<string>()
  const mutualFriendSet = new Set<string>()
  const blockedSet = new Set<string>()
  const friendshipsMap: Record<string, { status: string; isRequester: boolean }> = {}

  if (viewerId) {
    const [followingRes, followersRes, legacyFriendsRes, myBlocksRes, blockedMeRes] =
      await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', viewerId),
        supabase.from('follows').select('follower_id').eq('following_id', viewerId),
        supabase
          .from('friendships')
          .select('user_id, friend_id, status')
          .or(`user_id.eq.${viewerId},friend_id.eq.${viewerId}`),
        supabase.from('blocks').select('blocked_id').eq('blocker_id', viewerId),
        supabase.from('blocks').select('blocker_id').eq('blocked_id', viewerId),
      ])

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
    for (const f of (legacyFriendsRes.data || []) as Array<{ user_id?: string | null; friend_id?: string | null; status?: string | null }>) {
      const otherId: string = String(f.user_id === viewerId ? (f.friend_id || '') : (f.user_id || ''))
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
  }

  for (const bid of blockedSet) {
    mutualFriendSet.delete(bid)
  }
  const mutualFriendIds = Array.from(mutualFriendSet)

  // 2. Безопасная выборка дней строго в рамках прав доступа
  const DAY_COLUMNS =
    'id, client_id, day_number, user_id, date_iso, day_date, title, tags, photos, status, visibility, ai_score, created_at'

  const dayQueries: Array<Promise<{ data: any[] | null; error: any }>> = []

  if (scope === 'mine') {
    if (viewerId) {
      dayQueries.push(
        supabase
          .from('days')
          .select(DAY_COLUMNS)
          .eq('user_id', viewerId)
          .neq('status', 'missed')
          .order('created_at', { ascending: false })
          .limit(350) as unknown as Promise<{ data: any[] | null; error: any }>
      )
    }
  } else if (scope === 'public') {
    dayQueries.push(
      supabase
        .from('days')
        .select(DAY_COLUMNS)
        .eq('visibility', 'public')
        .neq('status', 'missed')
        .order('created_at', { ascending: false })
        .limit(250) as unknown as Promise<{ data: any[] | null; error: any }>
    )
  } else if (scope === 'friends') {
    if (mutualFriendIds.length > 0) {
      dayQueries.push(
        supabase
          .from('days')
          .select(DAY_COLUMNS)
          .in('user_id', mutualFriendIds)
          .in('visibility', ['public', 'friends'])
          .neq('status', 'missed')
          .order('created_at', { ascending: false })
          .limit(200) as unknown as Promise<{ data: any[] | null; error: any }>
      )
    }
  } else {
    // scope === 'all': публичные + друзья + свои
    dayQueries.push(
      supabase
        .from('days')
        .select(DAY_COLUMNS)
        .eq('visibility', 'public')
        .neq('status', 'missed')
        .order('created_at', { ascending: false })
        .limit(250) as unknown as Promise<{ data: any[] | null; error: any }>
    )
    if (mutualFriendIds.length > 0) {
      dayQueries.push(
        supabase
          .from('days')
          .select(DAY_COLUMNS)
          .in('user_id', mutualFriendIds)
          .eq('visibility', 'friends')
          .neq('status', 'missed')
          .order('created_at', { ascending: false })
          .limit(150) as unknown as Promise<{ data: any[] | null; error: any }>
      )
    }
    if (viewerId) {
      dayQueries.push(
        supabase
          .from('days')
          .select(DAY_COLUMNS)
          .eq('user_id', viewerId)
          .neq('status', 'missed')
          .order('created_at', { ascending: false })
          .limit(250) as unknown as Promise<{ data: any[] | null; error: any }>
      )
    }
  }

  // Параллельно ищем участников сообщества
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

  const [dayResults, peopleRes] = await Promise.all([
    Promise.all(dayQueries),
    peopleQuery.order('streak_count', { ascending: false }).order('updated_at', { ascending: false }).limit(60),
  ])

  // Склейка, дедупликация и строгий прогон через canViewerSeeExploreDay
  const rawDaysById = new Map<string, any>()
  for (const res of dayResults) {
    for (const d of res.data || []) {
      if (!d?.id || !d?.user_id) continue
      const allowed = canViewerSeeExploreDay({
        dayUserId: String(d.user_id),
        dayVisibility: String(d.visibility || 'private'),
        viewerId,
        scope,
        mutualFriendIds: mutualFriendSet,
        blockedIds: blockedSet,
      })
      if (!allowed) continue
      rawDaysById.set(String(d.id), d)
    }
  }

  const accessibleDays = Array.from(rawDaysById.values())

  // 3. Пакетная загрузка prides, gratitudes, authors, reactions для доступных дней
  const dayAuthorIds = Array.from(new Set(accessibleDays.map((d) => String(d.user_id))))
  const clientIdSet = new Set<string>()
  for (const d of accessibleDays) {
    if (d.client_id != null) clientIdSet.add(String(d.client_id))
    if (d.day_number != null) clientIdSet.add(String(d.day_number))
  }
  const clientIdChunks = chunkArray(Array.from(clientIdSet), 90)

  const pridesRows: any[] = []
  const gratRows: any[] = []
  const authorProfilesMap = new Map<string, any>()
  const reactionsCountByTarget = new Map<string, number>()

  if (accessibleDays.length > 0 && dayAuthorIds.length > 0) {
    const reactionsTargetKeys = Array.from(
      new Set(
        accessibleDays.map((d) => `u:${d.user_id}:day:${Number(d.day_number || d.client_id || 1)}`)
      )
    )
    const reactionChunks = chunkArray(reactionsTargetKeys, 90)

    const [authorsRes, ...batchResults] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, avatar_image, avatar_color, streak_count, streak, verified, privacy, default_visibility, default_day_visibility, is_anonymous')
        .in('id', dayAuthorIds),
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
      ...reactionChunks.map((chunk) =>
        supabase
          .from('reactions')
          .select('target_key, count')
          .in('target_key', chunk)
      ),
    ])

    for (const p of authorsRes.data || []) {
      authorProfilesMap.set(String(p.id), p)
    }

    const pridesCount = clientIdChunks.length
    const gratsCount = clientIdChunks.length
    for (let i = 0; i < batchResults.length; i++) {
      const rows = (batchResults[i] as any)?.data || []
      if (i < pridesCount) {
        pridesRows.push(...rows)
      } else if (i < pridesCount + gratsCount) {
        gratRows.push(...rows)
      } else {
        for (const r of rows) {
          const k = String(r.target_key || '')
          if (!k) continue
          const c = typeof r.count === 'number' ? r.count : 1
          reactionsCountByTarget.set(k, (reactionsCountByTarget.get(k) ?? 0) + Math.max(0, c))
        }
      }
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

  // 4. Сборка безопасных постов сообщества + подсчёт тем сообщества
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

    // Если профиль закрыт, не показываем не-публичные дни
    if (!isOwner && authorProf && isProfilePrivateForViewer({ viewerId, targetProfile: authorProf, isMutualFriend: isMutual })) {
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
    const photos = normalizePhotos(d.photos)
    const tags = normalizeTags(d.tags)
    const score = resolveDayScore(d.ai_score, visiblePrides)
    const rawTitle = String(d.title || '').trim()
    const title = visiblePrides[0]?.text || rawTitle || `День #${dayNumber}`
    const combinedText = [
      title,
      ...visiblePrides.map((p) => p.text),
      ...visibleGrats.map((g) => g.text),
      ...tags,
    ]
      .filter(Boolean)
      .join(' · ')

    // Если текст полностью пуст (например все гордости внутри приватные для чужого), пропускаем для не-владельца
    if (!isOwner && visiblePrides.length === 0 && visibleGrats.length === 0 && photos.length === 0 && !rawTitle) {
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
    const reactionsCount =
      reactionsCountByTarget.get(`u:${authorId}:day:${dayNumber}`) ?? 0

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
      reactionsCount,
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

  // 5. Подборка вдохновляющих побед (3–5 свежих сильных публичных побед: 8–10★ или с фото)
  const highlights = allAccessibleEnriched
    .map((e) => e.item)
    .filter((p) => p.visibility === 'public' && ((p.score !== null && p.score >= 8) || p.photos.length > 0))
    .sort((a, b) => {
      const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      const aStrength = (a.score ?? 0) + (a.photos.length > 0 ? 1.5 : 0)
      const bStrength = (b.score ?? 0) + (b.photos.length > 0 ? 1.5 : 0)
      if (Math.abs(timeDiff) > 7 * 86400_000) return timeDiff
      return bStrength - aStrength || timeDiff
    })
    .slice(0, 5)

  // 6. Фильтрация по поиску, теме, баллам, фото, вехам
  const matchedAllPosts: EnrichedDay[] = []
  for (const entry of allAccessibleEnriched) {
    const p = entry.item
    if (minScore !== null && (p.score === null || p.score < minScore)) continue
    if (hasPhoto && p.photos.length === 0) continue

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
      const reactDiff = b.item.reactionsCount - a.item.reactionsCount
      if (reactDiff !== 0) return reactDiff
    } else if (q) {
      const relDiff = b.relevance - a.relevance
      if (relDiff !== 0) return relDiff
    }
    return new Date(b.item.createdAt).getTime() - new Date(a.item.createdAt).getTime()
  })

  const paginatedPosts = postsOnly.slice(offset, offset + limit).map((e) => e.item)

  // 7. Обработка участников сообщества (с сохранением открытого глобального поиска и блокировок)
  const rawPeople = Array.isArray(peopleRes.data) ? peopleRes.data : []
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

  let filteredPeople = mappedPeople
  if (peopleFilter === 'friends') {
    filteredPeople = mappedPeople.filter((u) => u.isMutualFriend || u.isFollowing)
  } else if (peopleFilter === 'streak') {
    filteredPeople = [...mappedPeople].sort((a, b) => b.streak - a.streak)
  }

  const topics: ExploreTopicSummary[] = SMART_TOPICS.map((t) => ({
    id: t.id,
    tag: t.tag,
    label: t.label,
    emoji: t.emoji,
    description: t.description,
    count: topicCounts.get(t.id) ?? 0,
  }))

  return {
    topics,
    posts: paginatedPosts,
    totalPosts: postsOnly.length,
    people: filteredPeople,
    totalPeople: filteredPeople.length,
    highlights,
    counts: {
      all: filteredPeople.length + matchedAllPosts.length,
      people: filteredPeople.length,
      posts: matchedAllPosts.length,
      milestones: milestonesCount,
    },
  }
}
