'use client'

import {
  ArrowLeft,
  ArrowUpRight,
  Camera,
  Flame,
  Hash,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trophy,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { playClick } from '@/lib/ogonek/sound'
import {
  canMessageUser,
} from '@/lib/ogonek/privacy'
import {
  useMessageRequests,
  resolvePeerMessageRequestStatus,
} from '@/lib/ogonek/message-requests-client'
import {
  SMART_TOPICS,
  SMART_TOPIC_BY_ID,
  getMilestoneLabel,
  isMilestoneDay,
  scoreAndMatchPost,
  type ExploreScope,
  type SmartTopicId,
} from '@/lib/ogonek/smart-search'
import type {
  ExplorePeopleFilter,
  ExplorePersonItem,
  ExplorePostItem,
  ExploreSearchResponse,
  ExploreSort,
  ExploreTab,
  ExploreTopicSummary,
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
  type QuickScenario,
} from '../explore'
import { UserAvatar, VerifiedBadge } from '../ui'

type Props = {
  days: Day[]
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

const DEFAULT_TOPICS: ExploreTopicSummary[] = SMART_TOPICS.map((t) => ({
  id: t.id,
  tag: t.tag,
  label: t.label,
  emoji: t.emoji,
  description: t.description,
  count: 0,
}))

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

export function ExploreView({
  days,
  onNavigate,
  onLightbox,
  onNotify,
  onSelectDay,
  onOpenFriends,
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

  // Поиск и фильтры
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [tab, setTab] = useState<ExploreTab>('all')
  const [scope, setScope] = useState<ExploreScope>('all')
  const [activeTopic, setActiveTopic] = useState<SmartTopicId | null>(null)
  const [minScore9, setMinScore9] = useState(false)
  const [hasPhotoOnly, setHasPhotoOnly] = useState(false)
  const [milestonesOnly, setMilestonesOnly] = useState(false)
  const [sort, setSort] = useState<ExploreSort>('recent')
  const [peopleFilter, setPeopleFilter] = useState<ExplorePeopleFilter>('all')
  const [limit, setLimit] = useState(24)

  // Недавние поиски (localStorage до 5 штук + синхронизация со стором)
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
        const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT)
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

  // Данные ответа `/api/explore/search`
  const [searchData, setSearchData] = useState<ExploreSearchResponse>({
    topics: DEFAULT_TOPICS,
    posts: [],
    totalPosts: 0,
    people: [],
    totalPeople: 0,
    highlights: [],
    counts: { all: 0, people: 0, posts: 0, milestones: 0 },
  })
  const [loading, setLoading] = useState(true)
  const [selectedPostModal, setSelectedPostModal] = useState<ExplorePostItem | null>(null)
  const [requestTarget, setRequestTarget] = useState<{
    user: MessageRequestTargetUser
    status: 'none' | 'pending' | 'accepted' | 'rejected'
    isBlocked: boolean
  } | null>(null)

  const requestSeqRef = useRef(0)

  const currentUid = state.auth?.activeAccountId ?? null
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

  // Дебаунс текстового ввода
  useEffect(() => {
    const trimmed = query.trim()
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed)
    }, trimmed ? 240 : 0)
    return () => clearTimeout(timer)
  }, [query])

  // Синхронизация графа подписок из Supabase при монтировании
  useEffect(() => {
    if (!currentUid || currentUid.startsWith('anon-') || currentUid.startsWith('acct-guest')) return
    void syncSocialGraphFromCloud?.(currentUid)
  }, [currentUid, syncSocialGraphFromCloud])

  // Запрос в серверный API `/api/explore/search`
  const fetchExplore = useCallback(async () => {
    const seq = ++requestSeqRef.current
    setLoading(true)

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
      params.set('tab', tab)
      params.set('scope', scope)
      if (activeTopic) params.set('topic', activeTopic)
      if (minScore9) params.set('minScore', '9')
      if (hasPhotoOnly) params.set('hasPhoto', '1')
      if (milestonesOnly || tab === 'milestones') params.set('milestonesOnly', '1')
      params.set('sort', sort)
      params.set('peopleFilter', peopleFilter)
      params.set('limit', String(limit))
      params.set('offset', '0')

      const res = await fetch(`/api/explore/search?${params.toString()}`, { headers })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = (await res.json()) as ExploreSearchResponse
      if (requestSeqRef.current !== seq) return

      setSearchData({
        topics: Array.isArray(json.topics) && json.topics.length > 0 ? json.topics : DEFAULT_TOPICS,
        posts: Array.isArray(json.posts) ? json.posts : [],
        totalPosts: Number(json.totalPosts || 0),
        people: Array.isArray(json.people) ? json.people : [],
        totalPeople: Number(json.totalPeople || 0),
        highlights: Array.isArray(json.highlights) ? json.highlights : [],
        counts: json.counts || { all: 0, people: 0, posts: 0, milestones: 0 },
      })
    } catch {
      if (requestSeqRef.current !== seq) return
      // Мягкий оффлайн-фолбэк по локальным дням пользователя
      const safeDays = Array.isArray(days) ? days : []
      const localPosts: ExplorePostItem[] = []
      if (scope === 'all' || scope === 'mine') {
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
          if (milestonesOnly || tab === 'milestones') {
            if (!isMilestoneDay(d.id)) continue
          }
          const score = typeof d.aiScore === 'number' ? d.aiScore : typeof d.score === 'number' ? d.score : null
          if (minScore9 && (score === null || score < 9)) continue
          const photos = Array.isArray(d.photos) ? d.photos : []
          if (hasPhotoOnly && photos.length === 0) continue
          const safeDate = d.dateISO || new Date().toISOString()

          localPosts.push({
            id: String(d.id),
            dayUuid: d.cloudId || String(d.id),
            dayNumber: d.id,
            date: safeDate,
            createdAt: safeDate,
            visibility: d.visibility === 'friends' ? 'friends' : d.visibility === 'private' ? 'private' : 'public',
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
              name: state.profile.displayName || 'Ты',
              username: state.profile.username || 'user',
              avatar: state.profile.avatarImage || null,
              avatarColor: state.profile.avatarColor || '#d76737',
              verified: Boolean(state.profile.verified),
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
      }))
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false)
      }
    }
  }, [
    debouncedQuery,
    tab,
    scope,
    activeTopic,
    minScore9,
    hasPhotoOnly,
    milestonesOnly,
    sort,
    peopleFilter,
    limit,
    days,
    currentUid,
    state.profile.displayName,
    state.profile.username,
    state.profile.avatarImage,
    state.profile.avatarColor,
    state.profile.verified,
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
    if (tab === 'people') {
      setTab('posts')
    }
    setLimit(24)
  }

  const handlePickScenario = (id: QuickScenario['id']) => {
    setLimit(24)
    if (id === 'top9') {
      setMinScore9((prev) => !prev)
      if (tab === 'people') setTab('posts')
    } else if (id === 'milestones') {
      setMilestonesOnly((prev) => {
        const next = !prev
        if (next) setTab('milestones')
        else if (tab === 'milestones') setTab('all')
        return next
      })
    } else if (id === 'photo') {
      setHasPhotoOnly((prev) => !prev)
      if (tab === 'people') setTab('posts')
    } else if (id === 'sport') {
      setActiveTopic((prev) => (prev === 'sport' ? null : 'sport'))
      if (tab === 'people') setTab('posts')
    } else if (id === 'business') {
      setActiveTopic((prev) => (prev === 'business' ? null : 'business'))
      if (tab === 'people') setTab('posts')
    }
  }

  const resetAllFilters = () => {
    playClick(soundEnabled)
    setQuery('')
    setDebouncedQuery('')
    setScope('all')
    setActiveTopic(null)
    setMinScore9(false)
    setHasPhotoOnly(false)
    setMilestonesOnly(false)
    setSort('recent')
    setPeopleFilter('all')
    setLimit(24)
    if (tab === 'milestones') setTab('all')
  }

  const hasActiveFilter =
    Boolean(debouncedQuery) ||
    scope !== 'all' ||
    Boolean(activeTopic) ||
    minScore9 ||
    hasPhotoOnly ||
    milestonesOnly ||
    sort !== 'recent'

  const visiblePeople = useMemo(
    () =>
      searchData.people.filter(
        (u) => u && u.id && !blockedIdsSet.has(String(u.id))
      ),
    [searchData.people, blockedIdsSet]
  )

  const showFilterRow = tab === 'all' || tab === 'posts' || tab === 'milestones'
  const showHighlights =
    tab === 'all' &&
    !hasActiveFilter &&
    searchData.highlights.length > 0

  const showPostsSection = tab === 'all' || tab === 'posts' || tab === 'milestones'
  const showPeopleSection = tab === 'all' || tab === 'people'

  const activeTopicMeta = activeTopic ? SMART_TOPIC_BY_ID[activeTopic] : null

  return (
    <div className="view-explore w-full max-w-full min-h-screen overflow-x-hidden pb-28 bg-[#000000] text-white">
      {/* Шапка */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 py-3 bg-[#000000]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
            onClick={() => onNavigate('home')}
            aria-label="Вернуться в ленту"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[18px] sm:text-xl font-bold tracking-tight text-white truncate">
              Умный поиск 2.0
            </h1>
            <p className="text-[12px] sm:text-[13px] text-white/50 truncate">
              Люди, темы и сильные дни сообщества Winlog
            </p>
          </div>
        </div>

        {onOpenFriends && (
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              onOpenFriends('friends')
            }}
            className="min-h-[34px] px-3 rounded-full bg-[#0a0a0d] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-semibold text-white/85 inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <Users size={13} className="text-[#d76737]" />
            <span className="hidden sm:inline">Друзья и группы</span>
            <span className="sm:hidden">Друзья</span>
          </button>
        )}
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 flex flex-col gap-5 min-w-0">
        {/* Умная строка поиска + быстрые сценарии + недавние */}
        <ExploreSearchBar
          value={query}
          onChange={(val) => setQuery(val)}
          onCommit={commitRecentSearch}
          onPickTopic={(tid) => handlePickTopic(tid)}
          onPickUser={(id, isMe) => onNavigate('profile', isMe ? null : id)}
          onPickScenario={handlePickScenario}
          topics={searchData.topics}
          suggestedUsers={visiblePeople}
          recentSearches={localRecent}
          onRemoveRecent={handleRemoveRecent}
          onClearRecent={handleClearRecent}
          activeScenarios={{
            top9: minScore9,
            milestones: milestonesOnly || tab === 'milestones',
            photo: hasPhotoOnly,
            sport: activeTopic === 'sport',
            business: activeTopic === 'business',
          }}
          soundEnabled={soundEnabled}
        />

        {/* 4 чистые вкладки: Всё | Люди | Записи | Вехи */}
        <div
          className="flex items-center gap-2 border-b border-white/[0.08] pb-3 overflow-x-auto no-scrollbar min-w-0"
          role="tablist"
          aria-label="Вкладки глобального поиска"
        >
          {(
            [
              { id: 'all', label: 'Всё', count: searchData.counts.all },
              { id: 'people', label: 'Люди', count: searchData.counts.people },
              { id: 'posts', label: 'Записи', count: searchData.counts.posts },
              { id: 'milestones', label: 'Вехи', count: searchData.counts.milestones },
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
                  if (item.id === 'milestones') setMilestonesOnly(true)
                  else if (tab === 'milestones') setMilestonesOnly(false)
                }}
                className={`min-h-[36px] px-4 py-1.5 rounded-full text-xs font-bold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
                  isActive
                    ? 'bg-[#d76737] text-black border-[#d76737]'
                    : 'bg-[#0a0a0d] text-white/75 border-white/[0.08] hover:text-white hover:border-white/20'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full tabular-nums ${
                    isActive ? 'bg-black/20 text-black font-extrabold' : 'bg-white/[0.08] text-white/60'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Компактная строка фильтров (Источник + Тогглы + Сортировка) */}
        {showFilterRow && (
          <div
            data-testid="explore-filter-row"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 min-w-0"
            aria-label="Фильтры записей"
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-white/40 shrink-0 pr-1">
              <SlidersHorizontal size={12} />
            </span>

            {/* Источник */}
            <div className="inline-flex items-center p-0.5 rounded-full bg-[#0a0a0d] border border-white/[0.08] shrink-0">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: 'friends', label: 'Друзья' },
                  { id: 'public', label: 'Публичные' },
                  { id: 'mine', label: 'Мои' },
                ] as Array<{ id: ExploreScope; label: string }>
              ).map((s) => {
                const active = scope === s.id
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      setScope(s.id)
                      setLimit(24)
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active ? 'bg-[#d76737] text-black' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>

            {/* Тогглы */}
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setMinScore9((prev) => !prev)
              }}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                minScore9
                  ? 'bg-[#d76737] text-black border-[#d76737]'
                  : 'bg-[#0a0a0d] text-white/75 border-white/[0.08] hover:text-white'
              }`}
            >
              <Star size={11} className={minScore9 ? 'fill-black' : 'text-[#d76737] fill-[#d76737]'} />
              <span>9–10</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setHasPhotoOnly((prev) => !prev)
              }}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                hasPhotoOnly
                  ? 'bg-[#d76737] text-black border-[#d76737]'
                  : 'bg-[#0a0a0d] text-white/75 border-white/[0.08] hover:text-white'
              }`}
            >
              <Camera size={11} />
              <span>С фото</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setMilestonesOnly((prev) => {
                  const next = !prev
                  if (!next && tab === 'milestones') setTab('posts')
                  return next
                })
              }}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                milestonesOnly || tab === 'milestones'
                  ? 'bg-[#d76737] text-black border-[#d76737]'
                  : 'bg-[#0a0a0d] text-white/75 border-white/[0.08] hover:text-white'
              }`}
            >
              <Trophy size={11} />
              <span>Вехи</span>
            </button>

            {/* Сортировка */}
            <div className="inline-flex items-center p-0.5 rounded-full bg-[#0a0a0d] border border-white/[0.08] shrink-0">
              {(
                [
                  { id: 'recent', label: 'Свежие' },
                  { id: 'top', label: 'Сильные' },
                ] as Array<{ id: ExploreSort; label: string }>
              ).map((s) => {
                const active = sort === s.id
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      setSort(s.id)
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-2.5 py-1.5 rounded-full text-[11px] font-bold text-[#d76737] hover:bg-[#d76737]/15 whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer"
              >
                <X size={12} />
                <span>Сбросить</span>
              </button>
            )}
          </div>
        )}

        {/* Живая панель тегов сообщества */}
        {tab !== 'people' && (
          <section
            data-testid="explore-topics-bar"
            className="flex flex-col gap-2.5 min-w-0"
            aria-label="Живые темы сообщества"
          >
            <div className="flex items-center justify-between text-[11px] font-bold text-white/50 uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <Hash size={13} className="text-[#d76737]" />
                <span>Темы сообщества</span>
              </span>
              {activeTopicMeta && (
                <button
                  type="button"
                  onClick={() => setActiveTopic(null)}
                  className="text-[#d76737] hover:underline normal-case tracking-normal font-semibold cursor-pointer"
                >
                  Сбросить {activeTopicMeta.tag}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {searchData.topics.map((topic) => {
                const isActive = activeTopic === topic.id
                return (
                  <button
                    key={topic.id}
                    type="button"
                    data-testid={`explore-topic-${topic.id}`}
                    onClick={() => handlePickTopic(topic.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                      isActive
                        ? 'bg-[#d76737] text-black border-[#d76737]'
                        : 'bg-[#0a0a0d] hover:bg-white/[0.06] text-white/85 border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <span aria-hidden="true">{topic.emoji}</span>
                    <span>{topic.tag}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full tabular-nums ${
                        isActive ? 'bg-black/20 text-black font-extrabold' : 'bg-white/[0.08] text-white/60'
                      }`}
                    >
                      {topic.count}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {/* Подборка вдохновляющих побед (когда строка поиска пуста на вкладке «Всё») */}
        {showHighlights && (
          <section
            data-testid="explore-highlights-section"
            className="flex flex-col gap-3 min-w-0"
            aria-label="Сильные публичные победы сообщества"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-white flex items-center gap-2">
                <Sparkles size={15} className="text-[#d76737]" />
                <span>Сильные победы сообщества</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  setTab('posts')
                }}
                className="text-xs font-semibold text-[#d76737] hover:underline cursor-pointer shrink-0"
              >
                Все записи →
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
              {searchData.highlights.slice(0, 4).map((post) => (
                <ExplorePostCard
                  key={`hl-${post.id}`}
                  post={post}
                  compact
                  onOpenAuthor={(authorId, isMe) => onNavigate('profile', isMe ? null : authorId)}
                  onOpenDayModal={(p) => setSelectedPostModal(p)}
                  onSelectTopic={(tid) => handlePickTopic(tid)}
                  onLightbox={onLightbox}
                />
              ))}
            </div>
          </section>
        )}

        {/* Найденные записи сообщества и пользователя */}
        {showPostsSection && (
          <section
            data-testid="explore-posts-section"
            className="flex flex-col gap-3 min-w-0"
            aria-label="Записи и победы"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-white flex items-center gap-2 min-w-0 truncate">
                {tab === 'milestones' || milestonesOnly ? (
                  <Trophy size={15} className="text-[#d76737] shrink-0" />
                ) : (
                  <Flame size={15} className="text-[#d76737] shrink-0" />
                )}
                <span className="truncate">
                  {activeTopicMeta
                    ? `Записи по теме ${activeTopicMeta.tag}`
                    : tab === 'milestones' || milestonesOnly
                      ? 'Вехи и юбилейные дни'
                      : debouncedQuery
                        ? `Записи по запросу «${debouncedQuery}»`
                        : 'Записи сообщества'}
                </span>
              </h2>
              <span className="text-xs font-bold text-white/55 px-2.5 py-1 rounded-full bg-[#0a0a0d] border border-white/[0.08] tabular-nums shrink-0">
                {searchData.totalPosts}
              </span>
            </div>

            {loading && searchData.posts.length === 0 ? (
              <div className="grid grid-cols-1 gap-3">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-36 rounded-2xl bg-[#0a0a0d] border border-white/[0.08] animate-pulse"
                  />
                ))}
              </div>
            ) : searchData.posts.length === 0 ? (
              <div className="rounded-2xl bg-[#0a0a0d] border border-white/[0.08] p-7 text-center">
                <p className="text-sm font-bold text-white">Записи по текущим фильтрам не найдены</p>
                <p className="text-xs text-white/50 mt-1">
                  Попробуй другую тему, очисти фильтры или переключи источник на «Все»
                </p>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="mt-3 min-h-[34px] px-4 rounded-full bg-[#d76737] text-black text-xs font-bold cursor-pointer"
                  >
                    Сбросить фильтры
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3 min-w-0">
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

                {searchData.posts.length < searchData.totalPosts && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        playClick(soundEnabled)
                        setLimit((prev) => prev + 24)
                      }}
                      className="min-h-[38px] px-5 rounded-full bg-[#0a0a0d] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
                    >
                      {loading && <Loader2 size={13} className="animate-spin text-[#d76737]" />}
                      <span>Показать ещё ({searchData.totalPosts - searchData.posts.length})</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* Раздел «Участники» */}
        {showPeopleSection && (
          <section
            data-testid="explore-people-section"
            className="flex flex-col gap-3 min-w-0"
            aria-label="Участники Winlog"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-white flex items-center gap-2">
                  <Users size={15} className="text-[#d76737]" />
                  <span>Участники Winlog</span>
                  <span className="text-xs font-bold text-white/55 px-2 py-0.5 rounded-full bg-[#0a0a0d] border border-white/[0.08] tabular-nums">
                    {visiblePeople.length}
                  </span>
                </h2>
              </div>

              {/* Компактный фильтр участников: Все / Друзья / По стрику */}
              <div className="inline-flex items-center p-0.5 rounded-full bg-[#0a0a0d] border border-white/[0.08] shrink-0">
                {(
                  [
                    { id: 'all', label: 'Все' },
                    { id: 'friends', label: 'Друзья' },
                    { id: 'streak', label: 'По стрику' },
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
                      className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        active ? 'bg-[#d76737] text-black' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {pf.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {loading && visiblePeople.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-[#0a0a0d] border border-white/[0.08] animate-pulse">
                <div className="w-8 h-8 rounded-full bg-white/10 mx-auto mb-2" />
                <div className="h-4 w-32 bg-white/10 rounded mx-auto mb-2" />
                <div className="h-3 w-48 bg-white/10 rounded mx-auto" />
              </div>
            ) : visiblePeople.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-[#0a0a0d] border border-white/[0.08]">
                <Users size={26} className="mx-auto text-white/30 mb-2" />
                <p className="font-bold text-sm text-white">Участники не найдены</p>
                <p className="text-xs text-white/50 mt-1 max-w-sm mx-auto">
                  {debouncedQuery
                    ? `По запросу «${debouncedQuery}» никто не найден.`
                    : 'Попробуй переключить фильтр участников на «Все».'}
                </p>
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-white/[0.08] bg-[#0a0a0d] rounded-2xl border border-white/[0.08] overflow-hidden">
                {visiblePeople.map((user) => {
                  const isFollowing = followingIds.includes(user.id) || Boolean(user.isFollowing)
                  return (
                    <li
                      key={user.id}
                      className="p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors min-w-0"
                    >
                      <button
                        type="button"
                        className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer"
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
                          size={42}
                          ring={isFollowing}
                          showVerified={false}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-[14px] sm:text-[15px] text-white flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{user.displayName}</span>
                            {user.verified && <VerifiedBadge size="xs" />}
                            {user.isMe && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#d76737]/20 text-[#d76737] font-semibold shrink-0">
                                ты
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-white/55 truncate mt-0.5">
                            @{user.username}
                            {!user.isPrivate && user.city ? ` · ${user.city}` : ''}
                            {!user.isPrivate && !user.streakHidden && user.streak > 0
                              ? ` · 🔥 ${user.streak}`
                              : ''}
                          </p>
                          {!user.isPrivate && user.bio && (
                            <p className="text-xs text-white/60 line-clamp-1 mt-1">
                              {user.bio}
                            </p>
                          )}
                        </div>
                      </button>

                      {!user.isMe && (() => {
                        const isMutual = friendIdsSet.has(user.id) || user.isMutualFriend
                        const reqInfo = resolvePeerMessageRequestStatus(msgRequests, user.id, state.blockedUserIds)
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
                          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => openMessageOrRequest(user)}
                              className={`min-h-[34px] px-3 rounded-full text-xs font-bold transition-all cursor-pointer select-none ${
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
                                  ? 'Запрос отправлен'
                                  : 'Запрос на переписку'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleFollow(user)}
                              className={`min-h-[34px] px-3.5 rounded-full text-xs font-bold transition-all flex items-center justify-center gap-1 flex-none select-none cursor-pointer ${
                                isFollowing
                                  ? 'border border-white/[0.18] text-white hover:border-red-500 hover:text-red-400 hover:bg-red-500/10'
                                  : 'bg-white text-black hover:bg-white/90 active:scale-95'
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
      </div>

      {/* Модальное окно детального просмотра дня из Поиска 2.0 */}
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
                    <div key={idx} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                      <p className="text-sm text-white/95 leading-relaxed break-words flex-1">
                        <span className="text-white/40 font-semibold mr-2">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {p.text}
                      </p>
                      {typeof p.scale === 'number' && p.scale > 0 && (
                        <span className="text-xs font-bold text-[#d76737] shrink-0 tabular-nums">
                          ★ {p.scale}
                        </span>
                      )}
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
                    <div key={idx} className="px-3.5 py-2.5 text-sm text-white/85 leading-relaxed break-words">
                      <span className="text-white/40 font-semibold mr-2">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {g.text}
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
                <span>Профиль автора</span>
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

      {/* Модальное окно запроса на переписку */}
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
