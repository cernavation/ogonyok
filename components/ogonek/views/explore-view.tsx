'use client'

import {
  ArrowLeft,
  ArrowUpRight,
  ExternalLink,
  Flame,
  Globe,
  Loader2,
  Lock,
  MapPin,
  Sparkles,
  Star,
  User as UserIcon,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { safeHref } from '@/lib/ogonek/safe-url'
import { playClick } from '@/lib/ogonek/sound'
import { canMessageUser } from '@/lib/ogonek/privacy'
import {
  useMessageRequests,
  resolvePeerMessageRequestStatus,
} from '@/lib/ogonek/message-requests-client'
import {
  SMART_TOPICS,
  getMilestoneLabel,
  isMilestoneDay,
  scoreAndMatchPost,
  type SmartTopicId,
} from '@/lib/ogonek/smart-search'
import {
  SHORT_TOPIC_LABELS,
  type ExplorePeopleFilter,
  type ExplorePersonItem,
  type ExplorePostItem,
  type ExploreSearchResponse,
  type ExploreTab,
  type ExploreTopicSummary,
  type ExploreUiScope,
} from '@/lib/server/explore-search'
import { getSupabase } from '@/lib/supabase/browser'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { getInitials } from '@/lib/ogonek/initials'
import { getGratitudeText, type Day, type ViewId } from '@/lib/ogonek/types'
import { MessageRequestModal, type MessageRequestTargetUser } from '../messenger/message-request-modal'
import { ModalShell } from '../modal-shell'
import {
  CommunityAvatar,
  ExplorePostCard,
  ExploreSearchBar,
  type ExploreFilterState,
} from '../explore'
import { RichTextContent } from '../rich-text-content'
import { UserAvatar, VerifiedBadge } from '../ui'
import { TagAvatar as InlineTagAvatar } from '@/components/ui/inline-mention'

type Props = {
  days: Day[]
  initialQuery?: string | null
  initialTab?: ExploreTab | null
  onNavigate: (view: ViewId, targetUserId?: string | null) => void
  onLightbox: (url: string) => void
  onNotify: (msg: string) => void
  onSelectDay?: (dayId: number) => void
  onEditDay?: (day: Day) => void
  onOpenFriends?: (tab?: any) => void
  soundEnabled?: boolean
}

const RECENT_STORAGE_KEY = 'winlog.explore.recent.v2'
const MAX_RECENT = 5
const PAGE_SIZE = 12
const CACHE_TTL_MS = 60_000

const DEFAULT_TOPICS: ExploreTopicSummary[] = SMART_TOPICS.map((t) => ({
  id: t.id,
  tag: t.tag,
  shortTag: SHORT_TOPIC_LABELS[t.id] || t.tag,
  label: t.label,
  emoji: t.emoji,
  description: t.description,
  count: 0,
}))

const DEFAULT_FILTERS: ExploreFilterState = {
  scope: 'community',
  minScore9: false,
  hasPhoto: false,
  milestonesOnly: false,
  sort: 'recent',
}

type ExploreCacheEntry = {
  data: ExploreSearchResponse
  ts: number
}

// Модульный SWR-кэш: мгновенный рендер (0ms) при переключении вкладок и возврате на /explore
const EXPLORE_RESPONSE_CACHE = new Map<string, ExploreCacheEntry>()

function buildExploreCacheKey(params: {
  viewerId: string | null
  q: string
  scope: ExploreUiScope
  includeMineOnSearch: boolean
  topic: string | null
  minScore9: boolean
  hasPhoto: boolean
  milestonesOnly: boolean
  sort: string
  peopleFilter: ExplorePeopleFilter
  limit: number
}): string {
  return JSON.stringify([
    params.viewerId || 'anon',
    params.q,
    params.scope,
    params.includeMineOnSearch,
    params.topic || '',
    params.minScore9,
    params.hasPhoto,
    params.milestonesOnly,
    params.sort,
    params.peopleFilter,
    params.limit,
  ])
}

function readRecentFromStorage(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function writeRecentToStorage(items: string[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENT)))
  } catch {}
}

function readInitialExploreFromUrl(): { q: string; tab: ExploreTab | null } {
  if (typeof window === 'undefined') return { q: '', tab: null }
  try {
    const params = new URLSearchParams(window.location.search)
    const rawQ = (params.get('q') || '').trim()
    const rawTab = params.get('tab')
    const tab: ExploreTab | null =
      rawTab === 'posts' || rawTab === 'people'
        ? rawTab
        : rawQ.startsWith('#')
          ? 'posts'
          : null
    return { q: rawQ, tab }
  } catch {
    return { q: '', tab: null }
  }
}

export function ExploreView({
  days,
  initialQuery = null,
  initialTab = null,
  onNavigate,
  onLightbox,
  onNotify,
  onSelectDay,
  soundEnabled = true,
}: Props) {
  const {
    state,
    toggleExploreFollow,
    syncSocialGraphFromCloud,
    startChatWithFriend,
    addExploreSearch,
    removeExploreSearch,
    clearExploreSearches,
  } = useOgonekStore()

  const currentUid = state.auth?.activeAccountId ?? null

  const [tab, setTab] = useState<ExploreTab>(() => {
    const seededQ = (initialQuery ?? '').trim() || readInitialExploreFromUrl().q
    if (initialTab === 'posts' || initialTab === 'people') return initialTab
    const urlTab = readInitialExploreFromUrl().tab
    if (urlTab) return urlTab
    return seededQ.startsWith('#') ? 'posts' : 'people'
  })
  const [query, setQuery] = useState<string>(() => {
    return (initialQuery ?? '').trim() || readInitialExploreFromUrl().q
  })
  const [debouncedQuery, setDebouncedQuery] = useState<string>(() => {
    return (initialQuery ?? '').trim() || readInitialExploreFromUrl().q
  })

  useEffect(() => {
    const cleanInitQ = (initialQuery ?? '').trim()
    if (cleanInitQ) {
      setQuery(cleanInitQ)
      setDebouncedQuery(cleanInitQ)
      if (initialTab === 'posts' || initialTab === 'people') {
        setTab(initialTab)
      } else if (cleanInitQ.startsWith('#')) {
        setTab('posts')
      }
    } else if (initialTab === 'posts' || initialTab === 'people') {
      setTab(initialTab)
    }
  }, [initialQuery, initialTab])
  const [filters, setFilters] = useState<ExploreFilterState>(DEFAULT_FILTERS)
  const [scopeExplicitlyPicked, setScopeExplicitlyPicked] = useState(false)
  const [activeTopic, setActiveTopic] = useState<SmartTopicId | null>(null)
  const [peopleFilter, setPeopleFilter] = useState<ExplorePeopleFilter>('all')
  const [limit, setLimit] = useState(PAGE_SIZE)

  const includeMineOnSearch = !scopeExplicitlyPicked && filters.scope === 'community'

  const currentCacheKey = useMemo(
    () =>
      buildExploreCacheKey({
        viewerId: currentUid,
        q: debouncedQuery,
        scope: filters.scope,
        includeMineOnSearch,
        topic: activeTopic,
        minScore9: filters.minScore9,
        hasPhoto: filters.hasPhoto,
        milestonesOnly: filters.milestonesOnly,
        sort: filters.sort,
        peopleFilter,
        limit,
      }),
    [
      currentUid,
      debouncedQuery,
      filters,
      includeMineOnSearch,
      activeTopic,
      peopleFilter,
      limit,
    ]
  )

  const initialCached = useMemo(() => {
    const entry = EXPLORE_RESPONSE_CACHE.get(currentCacheKey)
    if (entry && Date.now() - entry.ts < CACHE_TTL_MS * 5) {
      return entry.data
    }
    return null
    // Только при монтировании / смене аккаунта
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUid])

  const [searchData, setSearchData] = useState<ExploreSearchResponse>(() =>
    initialCached ?? {
      topics: DEFAULT_TOPICS,
      posts: [],
      totalPosts: 0,
      hasMore: false,
      people: [],
      totalPeople: 0,
      counts: { people: 0, posts: 0, milestones: 0 },
    }
  )
  const [hasLoaded, setHasLoaded] = useState<boolean>(() => Boolean(initialCached))
  const [loading, setLoading] = useState<boolean>(() => !initialCached)
  const [loadingMore, setLoadingMore] = useState(false)

  const [selectedPostModal, setSelectedPostModal] = useState<ExplorePostItem | null>(null)
  const [requestTarget, setRequestTarget] = useState<{
    user: MessageRequestTargetUser
    status: 'none' | 'pending' | 'accepted' | 'rejected'
    isBlocked: boolean
  } | null>(null)

  const [localRecent, setLocalRecent] = useState<string[]>([])
  useEffect(() => {
    const stored = readRecentFromStorage()
    if (stored.length > 0) {
      setLocalRecent(stored)
    } else if (Array.isArray(state.exploreRecentSearches) && state.exploreRecentSearches.length > 0) {
      setLocalRecent(state.exploreRecentSearches.slice(0, MAX_RECENT))
    }
  }, [state.exploreRecentSearches])

  const commitRecentSearch = useCallback(
    (raw: string) => {
      const clean = raw.trim()
      if (!clean) return
      addExploreSearch(clean)
      setLocalRecent((prev) => {
        const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(
          0,
          MAX_RECENT
        )
        writeRecentToStorage(next)
        return next
      })
    },
    [addExploreSearch]
  )

  const handleRemoveRecent = useCallback(
    (target: string) => {
      removeExploreSearch(target)
      setLocalRecent((prev) => {
        const next = prev.filter((item) => item !== target)
        writeRecentToStorage(next)
        return next
      })
    },
    [removeExploreSearch]
  )

  const handleClearRecent = useCallback(() => {
    clearExploreSearches()
    setLocalRecent([])
    writeRecentToStorage([])
  }, [clearExploreSearches])

  const requestSeqRef = useRef(0)
  const tabRef = useRef(tab)
  tabRef.current = tab
  const daysRef = useRef(days)
  daysRef.current = days
  const profileRef = useRef(state.profile)
  profileRef.current = state.profile

  const msgRequests = useMessageRequests(currentUid)

  const followingIds = useMemo(
    () => Array.from(new Set([...(state.followingIds ?? []), ...(state.exploreFollowingIds ?? [])])),
    [state.followingIds, state.exploreFollowingIds]
  )
  const friendIdsSet = useMemo(
    () => new Set(Array.isArray(state.friendIds) ? state.friendIds : []),
    [state.friendIds]
  )
  const blockedIdsSet = useMemo(
    () =>
      new Set([
        ...(Array.isArray(state.blockedUserIds) ? state.blockedUserIds : []),
        ...(Array.isArray(msgRequests?.blockedPeerIds) ? msgRequests.blockedPeerIds : []),
      ]),
    [state.blockedUserIds, msgRequests?.blockedPeerIds]
  )

  // Дебаунс текстового ввода + умное авто-переключение @ник / #тема
  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.startsWith('@') && tabRef.current !== 'people') {
      setTab('people')
    } else if (trimmed.startsWith('#') && tabRef.current !== 'posts') {
      setTab('posts')
    }

    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed)
    }, trimmed ? 220 : 0)
    return () => clearTimeout(timer)
  }, [query])

  // Синхронизация графа подписок из Supabase при монтировании
  useEffect(() => {
    if (!currentUid || currentUid.startsWith('anon-') || currentUid.startsWith('acct-guest')) return
    void syncSocialGraphFromCloud?.(currentUid)
  }, [currentUid, syncSocialGraphFromCloud])

  // Загрузка данных с мгновенным SWR-кэшем (0ms при повторном входе и смене вкладок)
  const fetchExplore = useCallback(async () => {
    const seq = ++requestSeqRef.current
    const cached = EXPLORE_RESPONSE_CACHE.get(currentCacheKey)
    const isCacheFresh = Boolean(cached && Date.now() - cached.ts < CACHE_TTL_MS)

    if (cached) {
      setSearchData(cached.data)
      setHasLoaded(true)
      setLoading(false)
      if (isCacheFresh && limit <= PAGE_SIZE) {
        return
      }
    } else if (limit === PAGE_SIZE) {
      setLoading((prev) => prev || !hasLoaded)
    }

    try {
      const headers: Record<string, string> = {}
      try {
        const supabase = getSupabase()
        if (supabase) {
          const { data } = await supabase.auth.getSession()
          const token = data?.session?.access_token
          if (token) headers.Authorization = `Bearer ${token}`
        }
      } catch {}

      const params = new URLSearchParams()
      if (debouncedQuery) params.set('q', debouncedQuery)
      params.set('scope', filters.scope)
      if (includeMineOnSearch) params.set('includeMineOnSearch', '1')
      if (activeTopic) params.set('topic', activeTopic)
      if (filters.minScore9) params.set('minScore', '9')
      if (filters.hasPhoto) params.set('hasPhoto', '1')
      if (filters.milestonesOnly) params.set('milestonesOnly', '1')
      params.set('sort', filters.sort)
      params.set('peopleFilter', peopleFilter)
      params.set('limit', String(limit))
      params.set('offset', '0')

      const res = await fetch(`/api/explore/search?${params.toString()}`, { headers })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = (await res.json()) as ExploreSearchResponse
      if (requestSeqRef.current !== seq) return

      const normalized: ExploreSearchResponse = {
        topics: Array.isArray(json.topics) && json.topics.length > 0 ? json.topics : DEFAULT_TOPICS,
        matchedTag: json.matchedTag ?? null,
        posts: Array.isArray(json.posts) ? json.posts : [],
        totalPosts: Number(json.totalPosts || 0),
        hasMore: Boolean(json.hasMore),
        people: Array.isArray(json.people) ? json.people : [],
        totalPeople: Number(json.totalPeople || 0),
        counts: json.counts || { people: 0, posts: 0, milestones: 0 },
      }

      EXPLORE_RESPONSE_CACHE.set(currentCacheKey, { data: normalized, ts: Date.now() })
      setSearchData(normalized)
      setHasLoaded(true)

      // Умное переключение на «Записи», если искали тему/слово без @ и люди не нашлись, а записи нашлись
      if (
        tabRef.current === 'people' &&
        debouncedQuery &&
        !debouncedQuery.startsWith('@') &&
        normalized.people.length === 0 &&
        normalized.posts.length > 0
      ) {
        setTab('posts')
      }
    } catch {
      if (requestSeqRef.current !== seq) return
      // Оффлайн-фолбэк по локальным дням пользователя
      const safeDays = Array.isArray(daysRef.current) ? daysRef.current : []
      const profileSnap = profileRef.current
      const localPosts: ExplorePostItem[] = []
      if (filters.scope === 'all' || filters.scope === 'mine' || (debouncedQuery && includeMineOnSearch)) {
        for (const d of safeDays) {
          if (!d) continue
          const text = [
            d.title,
            ...(d.prides || []).map((p) => p.text),
            ...(d.gratitudes || []).map((g) => getGratitudeText(g)),
          ]
            .filter(Boolean)
            .join(' · ')
          const m = scoreAndMatchPost({
            text,
            tags: d.tags,
            rawQuery: debouncedQuery,
            topicFilter: activeTopic,
          })
          if (!m.matched) continue
          if (filters.milestonesOnly && !isMilestoneDay(d.id)) continue
          const score = typeof d.aiScore === 'number' ? d.aiScore : typeof d.score === 'number' ? d.score : null
          if (filters.minScore9 && (score === null || score < 9)) continue
          const photos = Array.isArray(d.photos) ? d.photos : []
          if (filters.hasPhoto && photos.length === 0) continue
          const safeDate = d.dateISO || new Date().toISOString()

          localPosts.push({
            id: String(d.id),
            dayUuid: d.cloudId || String(d.id),
            dayNumber: d.id,
            date: safeDate,
            createdAt: safeDate,
            visibility:
              d.visibility === 'friends' ? 'friends' : d.visibility === 'private' ? 'private' : 'public',
            score,
            title: d.prides?.[0]?.text || d.title,
            prides: (d.prides || []).map((p) => ({ text: p.text, scale: p.scale, overcome: p.overcome })),
            gratitudes: (d.gratitudes || []).map((g) => ({ text: getGratitudeText(g) })),
            photos,
            tags: d.tags || [],
            matchedTopics: m.matchedTopics,
            matchedHighlights: m.matchedHighlights,
            reactionsCount: 0,
            isMilestone: isMilestoneDay(d.id),
            milestoneLabel: getMilestoneLabel(d.id),
            author: {
              id: currentUid || 'me',
              name: profileSnap.displayName || 'Ты',
              username: profileSnap.username || 'user',
              avatar: profileSnap.avatarImage || null,
              avatarColor: profileSnap.avatarColor || '#d76737',
              verified: Boolean(profileSnap.verified),
              streak: safeDays.length,
              isMe: true,
              isMutualFriend: false,
            },
          })
        }
      }
      setSearchData((prev) => ({
        ...prev,
        posts: localPosts.slice(0, limit),
        totalPosts: localPosts.length,
        hasMore: localPosts.length > limit,
      }))
      setHasLoaded(true)
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentCacheKey,
    debouncedQuery,
    filters,
    includeMineOnSearch,
    activeTopic,
    peopleFilter,
    limit,
    currentUid,
  ])

  useEffect(() => {
    void fetchExplore()
  }, [fetchExplore])

  const handleToggleFollow = (targetUser: { id: string; username: string }) => {
    playClick(soundEnabled)
    const nowFollowing = toggleExploreFollow(targetUser.id)
    onNotify(nowFollowing ? `Вы читаете @${targetUser.username} ✓` : `Отписка от @${targetUser.username}`)
  }

  const openMessageOrRequest = (targetUser: ExplorePersonItem) => {
    playClick(soundEnabled)
    const isMutual = friendIdsSet.has(targetUser.id) || targetUser.isMutualFriend
    const reqInfo = resolvePeerMessageRequestStatus(msgRequests, targetUser.id, state.blockedUserIds)
    const perm = canMessageUser({
      viewerId: currentUid,
      targetProfile: {
        id: targetUser.id,
        allow_messages_from: targetUser.allowMessagesFrom,
      },
      isMutualFriend: isMutual,
      messageRequestStatus: reqInfo.status,
      isBlocked: reqInfo.isBlocked,
    })

    if (perm.allowed) {
      startChatWithFriend(targetUser.id, {
        name: targetUser.displayName,
        username: targetUser.username,
        avatarUrl: targetUser.avatarUrl || undefined,
        avatarColor: targetUser.avatarColor || undefined,
        verified: targetUser.verified,
      })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ogonek:navigate-view', {
            detail: { view: 'messages', chatId: targetUser.id },
          })
        )
      } else {
        onNavigate('messages')
      }
      return
    }

    if (perm.blocked) {
      onNotify('Пользователь недоступен')
      return
    }

    setRequestTarget({
      user: {
        id: targetUser.id,
        name: targetUser.displayName,
        username: targetUser.username,
        avatarUrl: targetUser.avatarUrl || null,
        avatarColor: targetUser.avatarColor || '#d76737',
        verified: targetUser.verified,
      },
      status: reqInfo.status,
      isBlocked: reqInfo.isBlocked,
    })
  }

  const handlePickTopic = (topicId: SmartTopicId) => {
    playClick(soundEnabled)
    setActiveTopic((prev) => (prev === topicId ? null : topicId))
    setTab('posts')
    setLimit(PAGE_SIZE)
  }

  const handleChangeFilters = (patch: Partial<ExploreFilterState>) => {
    if (patch.scope !== undefined) {
      setScopeExplicitlyPicked(true)
    }
    setFilters((prev) => ({ ...prev, ...patch }))
    setTab('posts')
    setLimit(PAGE_SIZE)
  }

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS)
    setScopeExplicitlyPicked(false)
    setActiveTopic(null)
    setLimit(PAGE_SIZE)
  }

  const hasActiveFilters =
    filters.scope !== 'community' ||
    scopeExplicitlyPicked ||
    filters.minScore9 ||
    filters.hasPhoto ||
    filters.milestonesOnly ||
    filters.sort !== 'recent'

  const visiblePeople = useMemo(
    () => searchData.people.filter((u) => u && u.id && !blockedIdsSet.has(String(u.id))),
    [searchData.people, blockedIdsSet]
  )

  return (
    <div className="view-explore w-full max-w-full min-h-screen overflow-x-hidden pb-28 bg-[#000000] text-white">
      {/* Чистая минималистичная шапка */}
      <header className="sticky top-0 z-20 flex items-center gap-3 px-4 py-3 bg-[#000000]/90 backdrop-blur-md border-b border-white/[0.08]">
        <button
          type="button"
          className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
          onClick={() => onNavigate('home')}
          aria-label="Вернуться в ленту"
        >
          <ArrowLeft size={19} />
        </button>
        <h1 className="text-[18px] font-bold tracking-tight text-white">Поиск</h1>
      </header>

      <div className="max-w-2xl mx-auto px-4 sm:px-5 pt-4 flex flex-col gap-3.5 min-w-0">
        {/* 1. Строка поиска + кнопка «Фильтры» */}
        <ExploreSearchBar
          value={query}
          onChange={setQuery}
          onCommit={commitRecentSearch}
          onPickTopic={handlePickTopic}
          onPickUser={(id, isMe) => onNavigate('profile', isMe ? null : id)}
          filters={filters}
          onChangeFilters={handleChangeFilters}
          onResetFilters={handleResetFilters}
          hasActiveFilters={hasActiveFilters}
          topics={searchData.topics}
          suggestedUsers={visiblePeople}
          recentSearches={localRecent}
          onRemoveRecent={handleRemoveRecent}
          onClearRecent={handleClearRecent}
          soundEnabled={soundEnabled}
        />

        {/* 2. Ровно 2 чистые вкладки: Люди | Записи (без мигания "0") */}
        <div
          className="grid grid-cols-2 p-1 rounded-full bg-[#0a0a0d] border border-white/[0.08]"
          role="tablist"
          aria-label="Разделы поиска"
        >
          {(
            [
              { id: 'people', label: 'Люди', count: visiblePeople.length },
              { id: 'posts', label: 'Записи', count: searchData.totalPosts },
            ] as Array<{ id: ExploreTab; label: string; count: number }>
          ).map((item) => {
            const isActive = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`explore-tab-${item.id}`}
                onClick={() => {
                  playClick(soundEnabled)
                  setTab(item.id)
                }}
                className={`min-h-[36px] rounded-full text-[13px] font-bold transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-[#d76737] text-black'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                {hasLoaded && item.count > 0 && (
                  <span
                    className={`text-[11px] tabular-nums ${
                      isActive ? 'text-black/75' : 'text-white/45'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* 3. Одна компактная горизонтальная строка тем (только на вкладке «Записи») */}
        {tab === 'posts' && (
          <div
            data-testid="explore-topics-bar"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap flex-nowrap py-0.5 min-w-0"
            aria-label="Темы сообщества"
          >
            {searchData.topics.map((topic) => {
              const isActive = activeTopic === topic.id
              const shortLabel = topic.shortTag || SHORT_TOPIC_LABELS[topic.id] || topic.tag
              return (
                <button
                  key={topic.id}
                  type="button"
                  data-testid={`explore-topic-${topic.id}`}
                  onClick={() => handlePickTopic(topic.id)}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-[#d76737] text-black border-[#d76737] font-bold'
                      : 'bg-[#0a0a0d] text-white/75 border-white/[0.08] hover:border-white/20 hover:text-white'
                  }`}
                >
                  <span>{shortLabel}</span>
                  {hasLoaded && topic.count > 0 && (
                    <span
                      className={`text-[10px] tabular-nums ${
                        isActive ? 'text-black/70' : 'text-white/40'
                      }`}
                    >
                      {topic.count}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {/* Вкладка «Люди» (по умолчанию) */}
        {tab === 'people' && (
          <section
            data-testid="explore-people-section"
            className="flex flex-col gap-3 pt-1 min-w-0"
            aria-label="Участники Winlog"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/50">
                {debouncedQuery ? `Результаты по «${debouncedQuery}»` : 'Участники сообщества'}
              </span>

              <div className="inline-flex items-center p-0.5 rounded-full bg-[#0a0a0d] border border-white/[0.08]">
                {(
                  [
                    { id: 'all', label: 'Все' },
                    { id: 'friends', label: 'Друзья' },
                  ] as Array<{ id: ExplorePeopleFilter; label: string }>
                ).map((pf) => {
                  const active = peopleFilter === pf.id
                  return (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => {
                        playClick(soundEnabled)
                        setPeopleFilter(pf.id)
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        active ? 'bg-[#d76737] text-black' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {pf.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {loading && !hasLoaded ? (
              <div data-testid="explore-skeleton" className="flex flex-col gap-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-16 rounded-2xl bg-[#0a0a0d] border border-white/[0.08] animate-pulse"
                  />
                ))}
              </div>
            ) : visiblePeople.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-[#0a0a0d] border border-white/[0.08]">
                <Users size={24} className="mx-auto text-white/30 mb-2" />
                <p className="font-bold text-sm text-white">Участники не найдены</p>
                <p className="text-xs text-white/50 mt-1">
                  {debouncedQuery
                    ? `По запросу «${debouncedQuery}» никого не найдено`
                    : 'Переключи фильтр на «Все» или попробуй поиск по нику'}
                </p>
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-white/[0.08] bg-[#0a0a0d] rounded-2xl border border-white/[0.08] overflow-hidden">
                {visiblePeople.map((user) => {
                  const isFollowing = followingIds.includes(user.id) || Boolean(user.isFollowing)
                  return (
                    <li
                      key={user.id}
                      className="px-3 sm:px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-3 hover:bg-white/[0.03] transition-colors min-w-0"
                    >
                      <button
                        type="button"
                        className="flex items-center gap-2.5 sm:gap-3 text-left min-w-0 flex-1 cursor-pointer"
                        onClick={() => onNavigate('profile', user.isMe ? null : user.id)}
                      >
                        <CommunityAvatar
                          user={{
                            initials: getInitials(user.displayName, user.username),
                            avatarColor: user.avatarColor || '#d76737',
                            verified: user.verified,
                            avatarUrl: user.avatarUrl || '',
                            name: user.displayName,
                            username: user.username,
                          }}
                          size={38}
                          ring={isFollowing}
                          showVerified={false}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-[13.5px] sm:text-[14px] text-white flex items-center gap-1 min-w-0">
                            <span className="truncate">{user.displayName}</span>
                            {user.verified && <VerifiedBadge size="xs" />}
                            {user.isMe && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#d76737]/20 text-[#d76737] font-semibold shrink-0">
                                ты
                              </span>
                            )}
                          </p>
                          <p className="text-[11.5px] sm:text-xs text-white/50 truncate">
                            @{user.username}
                            {!user.isPrivate && user.city ? (
                              <span className="hidden sm:inline"> · {user.city}</span>
                            ) : null}
                            {!user.isPrivate && !user.streakHidden && user.streak > 0
                              ? ` · 🔥 ${user.streak}`
                              : ''}
                          </p>
                        </div>
                      </button>

                      {!user.isMe && (() => {
                        const isMutual = friendIdsSet.has(user.id) || user.isMutualFriend
                        const reqInfo = resolvePeerMessageRequestStatus(
                          msgRequests,
                          user.id,
                          state.blockedUserIds
                        )
                        const dmPerm = canMessageUser({
                          viewerId: currentUid,
                          targetProfile: {
                            id: user.id,
                            allow_messages_from: user.allowMessagesFrom,
                          },
                          isMutualFriend: isMutual,
                          messageRequestStatus: reqInfo.status,
                          isBlocked: reqInfo.isBlocked,
                        })
                        return (
                          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openMessageOrRequest(user)}
                              className={`min-h-[30px] sm:min-h-[32px] px-2.5 sm:px-3 rounded-full text-[11px] sm:text-xs font-bold transition-all cursor-pointer select-none whitespace-nowrap ${
                                dmPerm.allowed
                                  ? 'bg-[#d76737] text-black hover:bg-[#e0784b]'
                                  : dmPerm.pending
                                    ? 'border border-white/[0.14] bg-white/[0.04] text-white/65'
                                    : 'border border-[#d76737]/45 text-[#f28b5e] hover:bg-[#d76737]/15'
                              }`}
                            >
                              {dmPerm.allowed
                                ? 'Написать'
                                : dmPerm.pending
                                  ? 'Отправлен'
                                  : 'Запрос'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleFollow(user)}
                              className={`min-h-[30px] sm:min-h-[32px] px-2.5 sm:px-3 rounded-full text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center flex-none select-none cursor-pointer whitespace-nowrap ${
                                isFollowing
                                  ? 'border border-white/[0.18] text-white hover:border-red-500 hover:text-red-400 hover:bg-red-500/10'
                                  : 'bg-white text-black hover:bg-white/90'
                              }`}
                            >
                              {isFollowing ? 'Читаю' : 'Читать'}
                            </button>
                          </div>
                        )
                      })()}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        {/* Вкладка «Записи» (строго 1 колонка, ультра-компактные карточки) */}
        {tab === 'posts' && (
          <section
            data-testid="explore-posts-section"
            className="flex flex-col gap-2.5 pt-1 min-w-0"
            aria-label="Записи сообщества"
          >
            {searchData.matchedTag && (
              <div
                data-testid="explore-matched-tag-card"
                className="rounded-2xl border border-white/[0.12] bg-[#0d0d11] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <InlineTagAvatar
                      src={searchData.matchedTag.avatarUrl}
                      displayName={searchData.matchedTag.displayName}
                      size={46}
                      className="ring-1 ring-white/15"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h2 className="truncate font-semibold text-[16px] text-white">
                          {searchData.matchedTag.displayName}
                        </h2>
                        <span className="text-[13px] font-medium text-[#d76737]">
                          #{searchData.matchedTag.slug}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5">
                          {searchData.matchedTag.isPublic ? (
                            <>
                              <Globe size={10} className="text-emerald-400" />
                              <span>Публичный</span>
                            </>
                          ) : (
                            <>
                              <Lock size={10} className="text-white/55" />
                              <span>Личный</span>
                            </>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5">
                          <Sparkles size={10} className="text-[#d76737]" />
                          <span>
                            {searchData.matchedTag.usageScope === 'everyone'
                              ? 'Общий тег'
                              : searchData.matchedTag.ownerUsername
                                ? `@${searchData.matchedTag.ownerUsername}`
                                : 'Проект'}
                          </span>
                        </span>
                        {searchData.matchedTag.location?.trim() && (
                          <span className="inline-flex items-center gap-1 text-white/55">
                            <MapPin size={11} className="text-white/40" />
                            <span className="truncate max-w-[180px]">
                              {searchData.matchedTag.location.trim()}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex items-center rounded-full border border-[#d76737]/30 bg-[#d76737]/12 px-2.5 py-1 text-[12px] font-semibold text-[#d76737] tabular-nums shrink-0">
                    {searchData.totalPosts} зап.
                  </span>
                </div>

                {searchData.matchedTag.description?.trim() && (
                  <p className="text-[13px] leading-relaxed text-white/80 break-words">
                    {searchData.matchedTag.description.trim()}
                  </p>
                )}

                {Array.isArray(searchData.matchedTag.links) && searchData.matchedTag.links.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {searchData.matchedTag.links.map((link, idx) => {
                      const href = safeHref(link.url)
                      if (!href) return null
                      return (
                        <a
                          key={`${href}-${idx}`}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-[#060608] hover:border-[#d76737]/60 px-2.5 py-1 text-[12px] font-medium text-white/85 transition-colors"
                        >
                          <span className="truncate max-w-[160px]">{link.label}</span>
                          <ExternalLink size={11} className="text-white/50 shrink-0" />
                        </a>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {loading && !hasLoaded ? (
              <div data-testid="explore-posts-skeleton" className="flex flex-col gap-2.5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-28 rounded-2xl bg-[#0a0a0d] border border-white/[0.08] animate-pulse"
                  />
                ))}
              </div>
            ) : searchData.posts.length === 0 ? (
              <div className="rounded-2xl bg-[#0a0a0d] border border-white/[0.08] p-8 text-center">
                <Flame size={24} className="mx-auto text-white/30 mb-2" />
                <p className="text-sm font-bold text-white">Записи не найдены</p>
                <p className="text-xs text-white/50 mt-1">
                  Попробуй другую тему или измени параметры в «Фильтрах»
                </p>
                {(hasActiveFilters || activeTopic || debouncedQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      setQuery('')
                      setDebouncedQuery('')
                      handleResetFilters()
                    }}
                    className="mt-3 min-h-[34px] px-4 rounded-full bg-[#d76737] text-black text-xs font-bold cursor-pointer"
                  >
                    Сбросить фильтры
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2.5 min-w-0">
                  {searchData.posts.map((post) => (
                    <ExplorePostCard
                      key={post.id}
                      post={post}
                      searchQuery={debouncedQuery}
                      onOpenAuthor={(authorId, isMe) => onNavigate('profile', isMe ? null : authorId)}
                      onOpenDayModal={(p) => setSelectedPostModal(p)}
                      onSelectTopic={(tid) => handlePickTopic(tid)}
                      onLightbox={onLightbox}
                    />
                  ))}
                </div>

                {searchData.hasMore && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      data-testid="explore-load-more-btn"
                      onClick={() => {
                        playClick(soundEnabled)
                        setLoadingMore(true)
                        setLimit((prev) => prev + PAGE_SIZE)
                      }}
                      className="min-h-[36px] px-5 rounded-full bg-[#0a0a0d] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
                    >
                      {loadingMore && <Loader2 size={13} className="animate-spin text-[#d76737]" />}
                      <span>Показать ещё</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>

      {/* Модалка полного просмотра дня при клике по компактной карточке */}
      {selectedPostModal && (
        <ModalShell
          title={`День #${selectedPostModal.dayNumber}`}
          onClose={() => setSelectedPostModal(null)}
          modalClassName="!bg-[#060608] !border !border-white/[0.12] !rounded-2xl max-w-lg"
        >
          <div className="flex flex-col gap-4 pt-1">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  const p = selectedPostModal
                  setSelectedPostModal(null)
                  onNavigate('profile', p.author.isMe ? null : p.author.id)
                }}
                className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer group"
              >
                <UserAvatar
                  avatarUrl={selectedPostModal.author.avatar}
                  avatarColor={selectedPostModal.author.avatarColor}
                  displayName={selectedPostModal.author.name}
                  username={selectedPostModal.author.username}
                  size={36}
                  bordered={false}
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate group-hover:text-[#d76737] flex items-center gap-1">
                    <span>{selectedPostModal.author.name}</span>
                    {selectedPostModal.author.verified && <VerifiedBadge size="xs" />}
                  </p>
                  <p className="text-xs text-white/50 truncate">@{selectedPostModal.author.username}</p>
                </div>
              </button>

              {selectedPostModal.score !== null && selectedPostModal.score > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#d76737]/15 border border-[#d76737]/40 text-[#d76737] text-xs font-bold tabular-nums shrink-0">
                  <Star size={12} className="fill-[#d76737]" />
                  <span>{selectedPostModal.score.toFixed(1)} / 10</span>
                </span>
              )}
            </div>

            {selectedPostModal.prides.length > 0 && (
              <div className="flex flex-col gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#d76737]">
                  Гордости дня
                </h4>
                <div className="rounded-xl border border-white/[0.08] bg-[#0a0a0d] divide-y divide-white/[0.06]">
                  {selectedPostModal.prides.map((p, idx) => (
                    <div key={idx} className="px-3.5 py-3 flex flex-col gap-1.5 w-full min-w-0">
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="text-white/45 font-mono text-xs font-semibold">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        {typeof p.scale === 'number' && p.scale > 0 && (
                          <span className="text-xs font-bold text-[#d76737] shrink-0 tabular-nums">
                            ★ {p.scale}
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-white/95 leading-relaxed break-words w-full min-w-0">
                        <RichTextContent
                          text={p.text}
                          onOpenProfile={(targetUid) => {
                            setSelectedPostModal(null)
                            onNavigate('profile', targetUid ?? null)
                          }}
                          onImageClick={onLightbox}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedPostModal.gratitudes.length > 0 && (
              <div className="flex flex-col gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-rose-400">
                  Благодарности
                </h4>
                <div className="rounded-xl border border-white/[0.08] bg-[#0a0a0d] divide-y divide-white/[0.06]">
                  {selectedPostModal.gratitudes.map((g, idx) => (
                    <div key={idx} className="px-3.5 py-3 flex flex-col gap-1.5 w-full min-w-0">
                      <span className="text-white/45 font-mono text-xs font-semibold">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="text-sm text-white/85 leading-relaxed break-words w-full min-w-0">
                        <RichTextContent
                          text={g.text}
                          onOpenProfile={(targetUid) => {
                            setSelectedPostModal(null)
                            onNavigate('profile', targetUid ?? null)
                          }}
                          onImageClick={onLightbox}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedPostModal.photos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {selectedPostModal.photos.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    onClick={() => onLightbox(url)}
                    className="aspect-square rounded-xl overflow-hidden border border-white/[0.1] bg-black cursor-pointer"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
              {selectedPostModal.author.isMe && onSelectDay && (
                <button
                  type="button"
                  onClick={() => {
                    const num = selectedPostModal.dayNumber
                    setSelectedPostModal(null)
                    onSelectDay(num)
                  }}
                  className="min-h-[36px] px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Открыть в ленте</span>
                  <ArrowUpRight size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const p = selectedPostModal
                  setSelectedPostModal(null)
                  onNavigate('profile', p.author.isMe ? null : p.author.id)
                }}
                className="min-h-[36px] px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <UserIcon size={13} />
                <span>Профиль</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPostModal(null)}
                className="min-h-[36px] px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-xs font-bold cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Модалка запроса на переписку */}
      <MessageRequestModal
        isOpen={Boolean(requestTarget)}
        targetUser={requestTarget?.user ?? null}
        existingStatus={requestTarget?.status}
        isBlocked={requestTarget?.isBlocked}
        onClose={() => setRequestTarget(null)}
        onOpenDirectChat={(uid) => {
          startChatWithFriend(uid)
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('ogonek:navigate-view', { detail: { view: 'messages', chatId: uid } })
            )
          } else {
            onNavigate('messages')
          }
        }}
        onNotify={onNotify}
        soundEnabled={soundEnabled}
      />
    </div>
  )
}
