'use client'

import { AnimatePresence } from 'framer-motion'
import { Check, Eye, Plus, RefreshCw, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FRIEND_PROFILES, getFriend } from '@/lib/ogonek/friends'
import { playClick } from '@/lib/ogonek/sound'
import {
  buildFriendStories,
  formatStoryAge,
  friendStoryToViewable,
  myStoriesToViewable,
  type StoryTemplateContext,
  type ViewableStory,
} from '@/lib/ogonek/stories'
import { buildFriendDigest } from '@/lib/ogonek/story-digest'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import type { MyStory } from '@/lib/ogonek/types'
import { calculateStreak } from '@/lib/ogonek/streak'
import { getInitials } from '@/lib/ogonek/initials'
import dynamic from 'next/dynamic'
import {
  getActiveStories,
  getStoryByIdFromDb,
  subscribeToStories,
  type StoryRecord,
} from '@/lib/supabase/api'
import { UserAvatar, VerifiedBadge } from './ui'

// Динамические импорты модалок историй (Zero Lag)
const StoryComposerModal = dynamic(
  () => import('./story-composer-modal').then((m) => m.StoryComposerModal),
  { ssr: false }
)
const StoryViewerModal = dynamic(
  () => import('./story-viewer-modal').then((m) => m.StoryViewerModal),
  { ssr: false }
)
const StoryAllGridModal = dynamic(
  () => import('./story-all-grid-modal').then((m) => m.StoryAllGridModal),
  { ssr: false }
)

type Props = {
  /** 'feed' — горизонтальная лента вверху главной; 'rail' — карточка справа */
  variant?: 'feed' | 'rail'
  onNotify: (message: string) => void
  soundEnabled?: boolean
  onOpenProfile?: (userId?: string | null) => void
}

function firstName(name: string): string {
  return (name || '').split(/\s+/)[0] || name
}

export function StoriesBar({
  variant = 'feed',
  onNotify,
  soundEnabled = true,
  onOpenProfile,
}: Props) {
  const {
    state,
    markStoryViewed,
    markStoriesViewed,
    resetStoryViews,
    postMyStory,
    updateMyStory,
    removeMyStory,
    toggleReaction,
    getMyReactionsFor,
    getReactionsFor,
    addComment,
  } = useOgonekStore()

  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [viewerSlideIndex, setViewerSlideIndex] = useState<number>(0)
  const [composerOpen, setComposerOpen] = useState(false)
  const [editingStory, setEditingStory] = useState<MyStory | null>(null)
  const [allGridOpen, setAllGridOpen] = useState(false)
  const [deepLinkStory, setDeepLinkStory] = useState<ViewableStory | null>(null)
  const handledDeepLinkRef = useRef<string | null>(null)
  const wasViewerOpenRef = useRef(false)

  const profile = state.profile
  const myAvatarSrc = usePhotoUrl(profile.avatarImage)
  const followingIds = state.followingIds ?? []
  const viewedStoryIds = state.viewedStoryIds ?? []
  const currentUserId = state.auth?.activeAccountId ?? null

  const [remoteStories, setRemoteStories] = useState<StoryRecord[]>([])
  const [remoteLoaded, setRemoteLoaded] = useState(false)

  // Загрузка активных сторис (12ч/24ч/48ч) из базы Supabase + Realtime подписка
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const list = await getActiveStories()
        if (!cancelled) {
          setRemoteStories(list)
          setRemoteLoaded(true)
        }
      } catch {
        if (!cancelled) setRemoteLoaded(true)
      }
    }

    load()
    const unsubscribe = subscribeToStories(() => {
      load()
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  // Активные личные сторис (учитываем индивидуальный expiresAtISO: 12ч / 24ч / 48ч)
  const activeMyStories = useMemo(() => {
    const now = Date.now()
    const defaultLifetimeMs = 24 * 60 * 60 * 1000
    const localActive = (state.myStories ?? [])
      .filter((s) => {
        const createdTs = new Date(s.createdAtISO).getTime()
        if (Number.isNaN(createdTs)) return false
        const expiresTs = s.expiresAtISO
          ? new Date(s.expiresAtISO).getTime()
          : createdTs + (s.lifetimeHours ? s.lifetimeHours * 60 * 60 * 1000 : defaultLifetimeMs)
        return !Number.isNaN(expiresTs) && expiresTs > now
      })
      .map((s) => ({ ...s }))

    // Дополняем и синхронизируем серверными личными сторис (dbId, updatedAtISO, canvasData)
    if (currentUserId) {
      const remoteMine = remoteStories.filter((s) => s.user_id === currentUserId)
      for (const r of remoteMine) {
        const clientOrDbId = r.client_id || r.id
        const existingIdx = localActive.findIndex(
          (l) => l.id === clientOrDbId || l.id === r.id || l.dbId === r.id
        )
        if (existingIdx >= 0) {
          localActive[existingIdx] = {
            ...localActive[existingIdx],
            dbId: localActive[existingIdx].dbId || r.id,
            updatedAtISO: localActive[existingIdx].updatedAtISO ?? r.updated_at ?? null,
            expiresAtISO: localActive[existingIdx].expiresAtISO ?? r.expires_at ?? undefined,
          }
          continue
        }
        const createdTs = new Date(r.created_at).getTime()
        const expiresTs = r.expires_at ? new Date(r.expires_at).getTime() : createdTs + defaultLifetimeMs
        if (Number.isNaN(expiresTs) || expiresTs <= now) continue
        localActive.push({
          id: clientOrDbId,
          dbId: r.id,
          emoji: r.emoji,
          kicker: r.kicker,
          headline: r.headline,
          detail: r.detail,
          from: r.from_color,
          to: r.to_color,
          accent: r.accent,
          photo: r.photo ?? null,
          backgroundId: r.background_id ?? undefined,
          background: r.background ?? r.background_id ?? null,
          ambientEmojis: r.ambient_emojis ?? [],
          canvasData: r.canvas_data ?? null,
          sourceDayId: r.source_day_id ?? null,
          sourcePrideIndex: r.source_pride_index ?? null,
          visibility: (r.visibility as any) || 'public',
          createdAtISO: r.created_at,
          updatedAtISO: r.updated_at ?? null,
          expiresAtISO: r.expires_at,
        })
      }
    }

    return localActive
  }, [state.myStories, remoteStories, currentUserId])

  const myStories = activeMyStories

  const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === '1'

  const buildRemoteViewableGroup = useCallback(
    (userId: string, storiesList: StoryRecord[], kindOverride?: 'mine' | 'friend'): ViewableStory => {
      const author = storiesList[0]?.author
      const isMine = kindOverride === 'mine' || (!!currentUserId && userId === currentUserId)
      const name = isMine ? profile.displayName : author?.display_name || author?.username || 'Друг'
      const username = isMine ? profile.username : author?.username || 'user'
      const initials = getInitials(name, username)
      const avatarUrl = author?.avatar_image || author?.avatar_url || null
      const avatarColor = isMine ? profile.avatarColor : author?.avatar_color || '#d76737'
      const verified = isMine ? Boolean(profile.verified) : Boolean(author?.verified)

      const sorted = [...storiesList].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      )

      return {
        id: isMine ? 'my-story' : `remote-story-${userId}`,
        kind: isMine ? 'mine' : 'friend',
        friendId: isMine ? undefined : userId,
        name,
        username,
        initials,
        avatarUrl,
        avatarColor,
        verified,
        postedLabel: formatStoryAge(sorted[sorted.length - 1].created_at),
        slides: sorted.map((s) => ({
          id: s.client_id || s.id,
          dbId: s.id,
          emoji: s.emoji || '🔥',
          kicker: s.kicker || '',
          headline: s.headline || '',
          detail: s.detail || '',
          from: s.from_color || '#2a1206',
          to: s.to_color || '#7a2f0c',
          accent: s.accent || '#ffa600',
          photo: s.photo ?? null,
          background: s.background ?? s.background_id ?? null,
          ambientEmojis: s.ambient_emojis ?? [],
          canvasData: s.canvas_data ?? null,
          createdAtISO: s.created_at,
          updatedAtISO: s.updated_at ?? null,
          expiresAtISO: s.expires_at ?? null,
          visibility: (s.visibility as any) || 'public',
        })),
        digest: buildFriendDigest({
          id: userId,
          name,
          username,
          initials,
          avatarColor,
          bio: author?.bio || '',
          city: author?.city || '',
          streak: author?.streak_count ?? author?.streak ?? 0,
          together: 0,
          mutual: 0,
          verified,
          lastActive: 'недавно',
          lastSeenAt: author?.last_seen_at || null,
          presence: 'offline',
        }),
      }
    },
    [currentUserId, profile.displayName, profile.username, profile.avatarColor, profile.verified]
  )

  // Превращаем удалённые активные сторис других пользователей в ViewableStory
  const remoteViewables = useMemo(() => {
    const now = Date.now()
    const defaultLifetimeMs = 24 * 60 * 60 * 1000

    // Исключаем свои сторис и просроченные
    const others = remoteStories.filter((s) => {
      if (currentUserId && s.user_id === currentUserId) return false
      const createdTs = new Date(s.created_at).getTime()
      const expiresTs = s.expires_at ? new Date(s.expires_at).getTime() : createdTs + defaultLifetimeMs
      return !Number.isNaN(expiresTs) && expiresTs > now
    })

    const byUser = new Map<string, StoryRecord[]>()
    for (const s of others) {
      const list = byUser.get(s.user_id) || []
      list.push(s)
      byUser.set(s.user_id, list)
    }

    const result: ViewableStory[] = []
    for (const [userId, stories] of byUser.entries()) {
      result.push(buildRemoteViewableGroup(userId, stories, 'friend'))
    }

    return result
  }, [remoteStories, currentUserId, buildRemoteViewableGroup])

  // В обычном режиме показываем только реальные подписки; демо-персонажи только при NEXT_PUBLIC_DEMO_MODE=1
  const friendStories = useMemo(() => {
    if (followingIds.length > 0) {
      return buildFriendStories(followingIds)
    }
    if (isDemo) {
      return buildFriendStories(FRIEND_PROFILES.map((f) => f.id))
    }
    return []
  }, [followingIds, isDemo])

  const myViewable = useMemo(
    () =>
      myStoriesToViewable(
        myStories,
        {
          displayName: profile.displayName,
          username: profile.username,
          avatarColor: profile.avatarColor,
          verified: profile.verified,
          city: profile.city,
          streak: calculateStreak(state.days),
        },
        state.days[0] ?? null
      ),
    [myStories, profile, state.days]
  )

  // Друзья: реальные сторис из Supabase + демо-подписки. Непросмотренные — вперёд (как в Instagram)
  const friendViewables = useMemo(() => {
    const list = friendStories
      .map((story) => {
        const friend = getFriend(story.friendId)
        return friend ? friendStoryToViewable(friend, story) : null
      })
      .filter((v): v is ViewableStory => v !== null)

    // Объединяем реальные сторис из Supabase и локальные, дедуплицируя по friendId
    const seenFriends = new Set<string>()
    const combined: ViewableStory[] = []

    for (const rv of remoteViewables) {
      if (rv.friendId && !seenFriends.has(rv.friendId)) {
        seenFriends.add(rv.friendId)
        combined.push(rv)
      }
    }

    for (const lv of list) {
      if (lv.friendId && !seenFriends.has(lv.friendId)) {
        seenFriends.add(lv.friendId)
        combined.push(lv)
      }
    }

    return combined.sort((a, b) => {
      const av = a.friendId ? viewedStoryIds.includes(a.friendId) : false
      const bv = b.friendId ? viewedStoryIds.includes(b.friendId) : false
      if (av === bv) return 0
      return av ? 1 : -1
    })
  }, [friendStories, remoteViewables, viewedStoryIds])

  const viewables = useMemo(
    () => (myViewable ? [myViewable, ...friendViewables] : friendViewables),
    [myViewable, friendViewables]
  )

  const isViewerOpen =
    deepLinkStory !== null ||
    (viewerIndex !== null && viewables.length > 0) ||
    allGridOpen ||
    composerOpen
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (wasViewerOpenRef.current !== isViewerOpen) {
      wasViewerOpenRef.current = isViewerOpen
      window.dispatchEvent(
        new CustomEvent('ogonek:story-viewer-change', { detail: { open: isViewerOpen } })
      )
    }
  }, [isViewerOpen])

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && wasViewerOpenRef.current) {
        wasViewerOpenRef.current = false
        window.dispatchEvent(
          new CustomEvent('ogonek:story-viewer-change', { detail: { open: false } })
        )
      }
    }
  }, [])

  const unviewedCount = useMemo(
    () => friendViewables.filter((v) => v.friendId && !viewedStoryIds.includes(v.friendId)).length,
    [friendViewables, viewedStoryIds]
  )

  const storyContext: StoryTemplateContext = useMemo(() => {
    const latest = state.days[0]
    return {
      displayName: profile.displayName,
      streak: calculateStreak(state.days),
      latestTitle: latest?.prides?.[0]?.text || latest?.title || 'Новый день силы',
      latestDayId: latest?.id ?? null,
      totalPrides: state.days.reduce((sum, d) => sum + (d.prides ? d.prides.length : 0), 0),
      totalGratitudes: state.days.reduce((sum, d) => sum + (d.gratitudes ? d.gratitudes.length : 0), 0),
      monthlyGoal: profile.monthlyGoal,
    }
  }, [state.days, profile.displayName, profile.monthlyGoal])

  const openFriendStory = useCallback(
    (friendId: string) => {
      playClick(soundEnabled)
      setDeepLinkStory(null)
      setViewerSlideIndex(0)
      const index = viewables.findIndex((v) => v.friendId === friendId)
      if (index >= 0) setViewerIndex(index)
    },
    [viewables, soundEnabled]
  )

  const openMyStory = useCallback(() => {
    playClick(soundEnabled)
    setDeepLinkStory(null)
    setViewerSlideIndex(0)
    if (myStories.length === 0) {
      setEditingStory(null)
      setComposerOpen(true)
      return
    }
    setViewerIndex(viewables.findIndex((v) => v.kind === 'mine'))
  }, [myStories.length, viewables, soundEnabled])

  const openAll = useCallback(() => {
    playClick(soundEnabled)
    setAllGridOpen(true)
  }, [soundEnabled])

  const handleCloseViewer = useCallback(() => {
    setViewerIndex(null)
    setDeepLinkStory(null)
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      if (params.has('story')) {
        params.delete('story')
        const search = params.toString() ? `?${params.toString()}` : ''
        window.history.replaceState(null, '', `${window.location.pathname}${search}`)
      }
    }
  }, [])

  const handleEditStory = useCallback(
    (targetStory: MyStory) => {
      playClick(soundEnabled)
      setViewerIndex(null)
      setDeepLinkStory(null)
      const matched =
        myStories.find(
          (m) =>
            m.id === targetStory.id ||
            (targetStory.dbId && (m.dbId === targetStory.dbId || m.id === targetStory.dbId))
        ) || targetStory
      setEditingStory(matched)
      setComposerOpen(true)
    },
    [myStories, soundEnabled]
  )

  const openDeepLinkedStory = useCallback(
    async (storyId: string) => {
      const clean = storyId.trim()
      if (!clean) return

      for (let vi = 0; vi < viewables.length; vi++) {
        const si = viewables[vi].slides.findIndex((sl) => sl.id === clean || sl.dbId === clean)
        if (si >= 0) {
          setDeepLinkStory(null)
          setViewerSlideIndex(si)
          setViewerIndex(vi)
          return
        }
      }

      if (!remoteLoaded) return
      const record = await getStoryByIdFromDb(clean)
      if (!record) {
        onNotify('Сторис не найдена или срок её показа истёк')
        return
      }
      const isMine = !!currentUserId && record.user_id === currentUserId
      const built = buildRemoteViewableGroup(record.user_id, [record], isMine ? 'mine' : 'friend')
      setViewerIndex(null)
      setViewerSlideIndex(0)
      setDeepLinkStory(built)
    },
    [viewables, remoteLoaded, currentUserId, buildRemoteViewableGroup, onNotify]
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const paramStoryId = new URLSearchParams(window.location.search).get('story')
    if (paramStoryId && handledDeepLinkRef.current !== paramStoryId) {
      const inViewables = viewables.some((v) =>
        v.slides.some((sl) => sl.id === paramStoryId || sl.dbId === paramStoryId)
      )
      if (inViewables || remoteLoaded) {
        handledDeepLinkRef.current = paramStoryId
        void openDeepLinkedStory(paramStoryId)
      }
    }
  }, [viewables, remoteLoaded, openDeepLinkedStory])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOpenStoryEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId?: string }>).detail
      if (detail?.storyId) {
        handledDeepLinkRef.current = detail.storyId
        void openDeepLinkedStory(detail.storyId)
      }
    }
    window.addEventListener('ogonek:open-story', onOpenStoryEvent as EventListener)
    return () => {
      window.removeEventListener('ogonek:open-story', onOpenStoryEvent as EventListener)
    }
  }, [openDeepLinkedStory])

  const handleMarkAll = useCallback(() => {
    playClick(soundEnabled)
    markStoriesViewed(friendViewables.map((v) => v.friendId).filter((id): id is string => !!id))
    onNotify('Все истории отмечены просмотренными')
  }, [friendViewables, markStoriesViewed, onNotify, soundEnabled])

  const handleResetViews = useCallback(() => {
    playClick(soundEnabled)
    resetStoryViews()
    onNotify('Кружочки снова зажглись — истории как непросмотренные')
  }, [resetStoryViews, onNotify, soundEnabled])

  const shellClass = variant === 'rail' ? 'stories-rail' : 'stories-feed'

  return (
    <section className={shellClass} aria-label="Сторис друзей">
      {variant === 'rail' && (
        <header className="stories-rail__head">
          <h2 className="stories-rail__title">
            <Sparkles size={17} className="text-[#d76737]" aria-hidden="true" />
            Сторис друзей
          </h2>
          <span className="stories-rail__badge">
            {unviewedCount > 0 ? `${unviewedCount} новых` : 'все просмотрены'}
          </span>
        </header>
      )}

      <div className="stories-scroller" role="list">
        {/* Моя история + */}
        <div className="stories-item" role="listitem">
          <button
            type="button"
            className={`story-ring ${myStories.length > 0 ? 'is-mine-active' : 'is-empty'}`}
            onClick={openMyStory}
            aria-label={
              myStories.length > 0
                ? 'Смотреть мою историю'
                : 'Создать мою историю'
            }
          >
            <span
              className="story-ring__ring"
              style={myStories.length > 0 ? undefined : { background: 'transparent' }}
            >
              <span className="story-ring__inner">
                <span
                  className="story-ring__avatar"
                  style={{ background: myAvatarSrc ? 'transparent' : profile.avatarColor }}
                >
                  <UserAvatar
                    avatarUrl={myAvatarSrc}
                    avatarColor={profile.avatarColor}
                    displayName={profile.displayName}
                    username={profile.username}
                    size={52}
                    fillContainer
                    bordered={false}
                  />
                </span>
              </span>
            </span>
            <span className="story-ring__plus" aria-hidden="true">
              <Plus size={13} strokeWidth={3} />
            </span>
            <span className="story-ring__name w-20 text-[11px] leading-tight text-center whitespace-nowrap">Моя история</span>
          </button>
        </div>

        {/* Кружочки друзей */}
        {friendViewables.map((viewable) => {
          const viewed = viewable.friendId ? viewedStoryIds.includes(viewable.friendId) : false
          return (
            <div className="stories-item" role="listitem" key={viewable.id}>
              <button
                type="button"
                className={`story-ring ${viewed ? 'is-viewed' : 'is-unviewed'}`}
                onClick={() => viewable.friendId && openFriendStory(viewable.friendId)}
                aria-label={`${viewed ? 'Смотреть' : 'Новая история'}: ${viewable.name}`}
              >
                <span
                  className="story-ring__ring"
                  style={{ background: viewed ? '#3a3f45' : 'var(--accent, #d76737)' }}
                >
                  <span className="story-ring__inner">
                    <span
                      className="story-ring__avatar"
                      style={{ background: viewable.avatarUrl ? 'transparent' : viewable.avatarColor }}
                    >
                      <UserAvatar
                        avatarUrl={viewable.avatarUrl}
                        avatarColor={viewable.avatarColor}
                        displayName={viewable.name}
                        username={viewable.username}
                        initials={viewable.initials}
                        size={56}
                        fillContainer
                        bordered={false}
                      />
                    </span>
                  </span>
                </span>
                {viewable.verified && (
                  <span className="absolute top-[44px] left-[6px] z-10 inline-flex" aria-hidden="true">
                    <VerifiedBadge px={18} bordered />
                  </span>
                )}
                <span className="story-ring__name w-20 text-[11px] leading-tight text-center whitespace-nowrap">{firstName(viewable.name)}</span>
              </button>
            </div>
          )
        })}

        {/* Кнопка «всё» — как продолжение ленты кружочков */}
        <div className="stories-item" role="listitem">
          <button
            type="button"
            className="story-ring is-all"
            onClick={openAll}
            aria-label="Смотреть все истории по порядку"
          >
            <span className="story-ring__ring" style={{ background: 'transparent' }}>
              <span className="story-ring__inner">
                <Eye size={18} className="text-white/65 hover:text-white transition-colors" aria-hidden="true" />
              </span>
            </span>
            <span className="story-ring__name w-20 text-[11px] leading-tight text-center whitespace-nowrap">Все истории</span>
          </button>
        </div>
      </div>

      {variant === 'rail' && (
        <div className="stories-rail__actions">
          <button type="button" className="stories-rail__action" onClick={handleMarkAll}>
            <Eye size={14} /> Посмотреть всё
          </button>
          <button type="button" className="stories-rail__action" onClick={handleResetViews}>
            <RefreshCw size={14} /> Сбросить
          </button>
          {onOpenProfile && (
            <button type="button" className="stories-rail__action" onClick={() => { playClick(soundEnabled); onOpenProfile() }}>
              Профиль →
            </button>
          )}
        </div>
      )}

      <AnimatePresence>
        {allGridOpen && (
          <StoryAllGridModal
            stories={viewables}
            viewedStoryIds={viewedStoryIds}
            myAvatarSrc={myAvatarSrc}
            currentUserId={currentUserId}
            onOpenStory={(storyIdx, slideIdx = 0) => {
              setAllGridOpen(false)
              setDeepLinkStory(null)
              setViewerSlideIndex(slideIdx)
              setViewerIndex(storyIdx)
            }}
            onCreateStory={() => {
              setAllGridOpen(false)
              setEditingStory(null)
              setComposerOpen(true)
            }}
            onClose={() => setAllGridOpen(false)}
            soundEnabled={soundEnabled}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {composerOpen && (
          <StoryComposerModal
            context={storyContext}
            myStories={myStories}
            myDays={state.days}
            editingStory={editingStory}
            myAvatarSrc={myAvatarSrc}
            displayName={profile.displayName}
            username={profile.username}
            verified={profile.verified === true}
            onPublish={postMyStory}
            onUpdate={updateMyStory}
            onDelete={removeMyStory}
            onClose={() => {
              setComposerOpen(false)
              setEditingStory(null)
            }}
            onNotify={onNotify}
            soundEnabled={soundEnabled}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(deepLinkStory !== null || (viewerIndex !== null && viewables.length > 0)) && (
          <StoryViewerModal
            stories={deepLinkStory ? [deepLinkStory] : viewables}
            startIndex={deepLinkStory ? 0 : (viewerIndex ?? 0)}
            startSlideIndex={deepLinkStory ? 0 : viewerSlideIndex}
            myAvatarSrc={myAvatarSrc}
            currentUserId={currentUserId}
            onClose={handleCloseViewer}
            onOpenUserProfile={onOpenProfile}
            onStoryViewed={markStoryViewed}
            onEditStory={handleEditStory}
            onDeleteStory={removeMyStory}
            onToggleReaction={toggleReaction}
            myReactionsFor={getMyReactionsFor}
            reactionCountsFor={getReactionsFor}
            onSendReply={(target, text) => {
              addComment(target, text)
            }}
            onNotify={onNotify}
            soundEnabled={soundEnabled}
          />
        )}
      </AnimatePresence>
    </section>
  )
}
