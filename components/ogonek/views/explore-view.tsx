'use client'

import {
  ArrowLeft,
  Flame,
  Hash,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { playClick } from '@/lib/ogonek/sound'
import {
  normalizeExploreQuery,
  type ExploreTag,
} from '@/lib/ogonek/explore-content'
import {
  canMessageUser,
  canSeeStreakForViewer,
  isProfilePrivateForViewer,
  resolveAllowMessagesFrom,
} from '@/lib/ogonek/privacy'
import {
  useMessageRequests,
  resolvePeerMessageRequestStatus,
} from '@/lib/ogonek/message-requests-client'
import { MessageRequestModal, type MessageRequestTargetUser } from '../messenger/message-request-modal'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import {
  searchProfiles,
  getRecentProfiles,
  type ProfileRecord,
} from '@/lib/supabase/api'
import { getInitials } from '@/lib/ogonek/initials'
import type { Day, ViewId } from '@/lib/ogonek/types'
import { DayCard } from '../day-card'
import {
  CommunityAvatar,
  ExploreSearchBar,
} from '../explore'
import { VerifiedBadge } from '../ui'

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

/**
 * ЧИСТЫЙ РАЗДЕЛ ПОИСКА И ИССЛЕДОВАНИЯ (ТРЕБОВАНИЕ 3):
 * - Удалены все хардкодные боты ("Хана Мори", "Эрик Нордстрём" и др.)
 * - Удалены вымышленные "18.4K участников"
 * - Отображаются ТОЛЬКО реальные зарегистрированные пользователи из базы Supabase
 * - Отображаются ТОЛЬКО реальные теги из опубликованных дней дневника
 */
export function ExploreView({
  days,
  onNavigate,
  onLightbox,
  onNotify,
  onSelectDay,
  onEditDay,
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

  const [query, setQuery] = useState('')
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [dbProfiles, setDbProfiles] = useState<ProfileRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [requestTarget, setRequestTarget] = useState<{
    user: MessageRequestTargetUser
    status: 'none' | 'pending' | 'accepted' | 'rejected'
    isBlocked: boolean
  } | null>(null)

  const currentUid = state.auth?.activeAccountId ?? null
  const msgRequests = useMessageRequests(currentUid)

  const recentSearches = state.exploreRecentSearches ?? []
  const followingIds = useMemo(
    () => Array.from(new Set([...(state.followingIds ?? []), ...(state.exploreFollowingIds ?? [])])),
    [state.followingIds, state.exploreFollowingIds]
  )

  // Синхронизация графа подписок из Supabase при монтировании (SSOT: таблица `follows`)
  useEffect(() => {
    const currentUid = state.auth?.activeAccountId
    if (!currentUid || currentUid.startsWith('anon-') || currentUid.startsWith('acct-guest')) return
    void syncSocialGraphFromCloud?.(currentUid)
  }, [state.auth?.activeAccountId, syncSocialGraphFromCloud])

  const handleToggleFollow = (targetUser: { id: string; username: string }) => {
    playClick(soundEnabled)
    const nowFollowing = toggleExploreFollow(targetUser.id)
    onNotify(nowFollowing ? `Вы читаете @${targetUser.username} ✓` : `Отписка от @${targetUser.username}`)
  }

  const openMessageOrRequest = (targetUser: {
    id: string
    name: string
    username: string
    avatarUrl?: string
    avatarColor?: string
    verified?: boolean
    profileRecord?: ProfileRecord
  }) => {
    playClick(soundEnabled)
    const isMutual = friendIdsSet.has(targetUser.id)
    const reqInfo = resolvePeerMessageRequestStatus(msgRequests, targetUser.id, state.blockedUserIds)
    const perm = canMessageUser({
      viewerId: currentUid,
      targetProfile: targetUser.profileRecord || { id: targetUser.id },
      isMutualFriend: isMutual,
      messageRequestStatus: reqInfo.status,
      isBlocked: reqInfo.isBlocked,
    })

    if (perm.allowed) {
      startChatWithFriend(targetUser.id, {
        name: targetUser.name,
        username: targetUser.username,
        avatarUrl: targetUser.avatarUrl || undefined,
        avatarColor: targetUser.avatarColor,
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
        name: targetUser.name,
        username: targetUser.username,
        avatarUrl: targetUser.avatarUrl || null,
        avatarColor: targetUser.avatarColor || '#d76737',
        verified: targetUser.verified,
      },
      status: reqInfo.status,
      isBlocked: reqInfo.isBlocked,
    })
  }

  // Извлечение РЕАЛЬНЫХ тегов из опубликованных дней
  const realTags: ExploreTag[] = useMemo(() => {
    const counts = new Map<string, number>()
    for (const day of (Array.isArray(days) ? days : [])) {
      if (Array.isArray(day?.tags)) {
        for (const raw of day.tags) {
          const clean = typeof raw === 'string' ? raw.trim() : ''
          if (clean) {
            const formatted = clean.startsWith('#') ? clean : `#${clean}`
            counts.set(formatted, (counts.get(formatted) ?? 0) + 1)
          }
        }
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
  }, [days])

  // Загрузка реальных профилей из базы Supabase (при поиске или пустом запросе)
  useEffect(() => {
    let cancelled = false
    const clean = query.trim().replace(/^@/, '')

    const run = async () => {
      setLoading(true)
      try {
        const viewerKey = state.auth?.activeAccountId || state.profile.username
        const list = clean
          ? await searchProfiles(clean, viewerKey)
          : await getRecentProfiles(24, viewerKey)
        if (!cancelled) {
          setDbProfiles(list)
        }
      } catch {
        if (!cancelled) setDbProfiles([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    const timer = setTimeout(run, clean ? 250 : 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, state.profile.username, state.auth?.activeAccountId])

  const hasQuery = query.trim().length > 0

  // Теги, подходящие под запрос
  const matchingTags = useMemo(() => {
    const q = normalizeExploreQuery(query)
    if (!q) return realTags
    return realTags.filter((t) => normalizeExploreQuery(t.tag).includes(q))
  }, [realTags, query])

  // Записи дневника, подходящие под поиск или выбранный тег
  const ownResults = useMemo(() => {
    const safeDays = Array.isArray(days) ? days : []
    const q = normalizeExploreQuery(query)
    if (q) {
      return safeDays
        .filter((day) => {
          if (!day) return false
          if (day.title && normalizeExploreQuery(day.title).includes(q)) return true
          if (Array.isArray(day.tags) && day.tags.some((t) => typeof t === 'string' && normalizeExploreQuery(t).includes(q))) return true
          if (Array.isArray(day.prides) && day.prides.some((p) => p?.text && normalizeExploreQuery(p.text).includes(q))) return true
          if (
            Array.isArray(day.gratitudes) &&
            day.gratitudes.some((g) => {
              const gText = typeof g === 'string' ? g : g?.text
              return Boolean(gText && normalizeExploreQuery(gText).includes(q))
            })
          ) {
            return true
          }
          return false
        })
        .slice(0, 20)
    }

    if (activeTag) {
      const target = normalizeExploreQuery(activeTag)
      return safeDays.filter((d) =>
        Array.isArray(d?.tags) && d.tags.some((t) => typeof t === 'string' && normalizeExploreQuery(t) === target)
      )
    }

    return []
  }, [days, query, activeTag])

  // Реальные пользователи из базы Supabase: открытый глобальный поиск (скрыты только заблокированные в ЧС)
  const friendIdsSet = useMemo(() => new Set(Array.isArray(state.friendIds) ? state.friendIds : []), [state.friendIds])
  const blockedIdsSet = useMemo(
    () =>
      new Set([
        ...(Array.isArray(state.blockedUserIds) ? state.blockedUserIds : []),
        ...(Array.isArray(msgRequests?.blockedPeerIds) ? msgRequests.blockedPeerIds : []),
      ]),
    [state.blockedUserIds, msgRequests?.blockedPeerIds]
  )
  const communityUsers = useMemo(() => {
    const safeProfiles = Array.isArray(dbProfiles) ? dbProfiles : []
    return safeProfiles
      .filter((p) => p && p.id && !blockedIdsSet.has(String(p.id)))
      .map((p) => {
        const uname = p.username || 'user'
        const isMutual = friendIdsSet.has(String(p.id))
        const isPrivate = isProfilePrivateForViewer({
          viewerId: currentUid,
          targetProfile: p,
          isMutualFriend: isMutual,
        })
        const showStreak = canSeeStreakForViewer({
          viewerId: currentUid,
          targetProfile: p,
          isMutualFriend: isMutual,
        })
        return {
          id: p.id,
          name: p.display_name || `@${uname}`,
          username: uname,
          initials: getInitials(p.display_name, uname),
          avatarUrl: p.avatar_image || p.avatar_url || '',
          avatarColor: p.avatar_color || '#d76737',
          city: isPrivate ? '' : p.city || '',
          streak: showStreak ? (p.streak_count ?? p.streak ?? 0) : 0,
          streakHidden: !showStreak,
          isPrivate,
          verified: Boolean(p.verified),
          bio: isPrivate ? '' : p.bio || '',
          allowMessagesFrom: resolveAllowMessagesFrom(p),
          profileRecord: p,
          followers: 0,
          tags: [],
          isMe: Boolean(state.profile?.username) && uname === state.profile.username,
        }
      })
  }, [dbProfiles, state.profile?.username, currentUid, friendIdsSet, blockedIdsSet])

  const clearQuery = () => {
    setQuery('')
    setActiveTag(null)
  }

  const handlePickTag = (tag: string) => {
    playClick(soundEnabled)
    if (activeTag === tag) {
      setActiveTag(null)
    } else {
      setActiveTag(tag)
      setQuery('')
    }
  }

  const totalFound = communityUsers.length + ownResults.length

  return (
    <div className="view-explore min-h-screen pb-24 text-[var(--text)]">
      {/* Header */}
      <header className="sticky top-0 z-20 flex items-center gap-3 px-4 py-3 bg-[var(--bg)]/90 backdrop-blur-md border-b border-[var(--line)]">
        <button
          type="button"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
          onClick={() => onNavigate('home')}
          aria-label="Вернуться на главную"
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text)]">
            Поиск и участники
          </h1>
          <p className="text-[13px] text-[var(--muted)] font-normal">
            Люди и сообщества, которые держат свой огонь каждый день
          </p>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 flex flex-col gap-6">
        {/* Search Bar */}
        <ExploreSearchBar
          value={query}
          onChange={(val) => {
            setQuery(val)
            if (activeTag) setActiveTag(null)
          }}
          onCommit={addExploreSearch}
          onPickTag={handlePickTag}
          onPickCategory={() => {}}
          onPickUser={(id) => onNavigate('profile', id)}
          onPickPost={() => {}}
          recentSearches={recentSearches}
          onRemoveRecent={removeExploreSearch}
          onClearRecent={clearExploreSearches}
          soundEnabled={soundEnabled}
        />

        {/* Вкладки: Все | Люди (Шаг 06: переход к поиску пользователей) */}
        <div className="flex items-center gap-2 border-b border-[var(--line)] pb-3" role="tablist" aria-label="Фильтры раздела поиска">
          <button
            type="button"
            className="px-4 py-1.5 rounded-full text-xs font-bold bg-[var(--accent)] text-white shadow-sm"
          >
            Все
          </button>
          <button
            type="button"
            onClick={() => onOpenFriends?.('search')}
            className="px-4 py-1.5 rounded-full text-xs font-bold bg-[var(--surface2)] hover:bg-[var(--line)] text-[var(--text)] border border-[var(--line)] transition-all flex items-center gap-1.5"
            aria-label="Вкладка Люди"
          >
            <Users size={13} className="text-[var(--accent)]" />
            <span>Люди</span>
          </button>
        </div>

        {/* Selected tag filter banner */}
        {activeTag && (
          <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-sm">
            <span className="flex items-center gap-2 font-bold text-[var(--text)]">
              <Hash size={16} className="text-[var(--accent)]" />
              Фильтр по тегу: <span className="text-[var(--accent)]">{activeTag}</span>
              <span className="text-xs text-[var(--text-2)] font-normal">
                ({ownResults.length} {ownResults.length === 1 ? 'запись' : 'записей'})
              </span>
            </span>
            <button
              type="button"
              onClick={() => setActiveTag(null)}
              className="px-2.5 py-1 rounded-full text-xs font-bold text-[var(--text)] hover:bg-[var(--bg)] transition-colors inline-flex items-center gap-1"
            >
              <X size={13} />
              Сбросить
            </button>
          </div>
        )}

        {/* Real Tags Cloud (от реальных дней) */}
        {realTags.length > 0 && !hasQuery && (
          <section className="flex flex-col gap-2.5" aria-label="Реальные теги из дней">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--text-2)] uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <Hash size={13} /> Теги из опубликованных дней ({realTags.length})
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {realTags.map(({ tag, count }) => {
                const isActive = activeTag === tag
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handlePickTag(tag)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-[var(--accent)] text-[var(--accent-text)] border-[var(--accent)] shadow-sm'
                        : 'bg-[var(--bg-elev)] hover:bg-[var(--bg-hover)] text-[var(--text)] border-[var(--border)]'
                    }`}
                  >
                    <span>{tag}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                        isActive ? 'bg-black/20 text-white' : 'bg-[var(--surface2)] text-[var(--text-2)]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {/* Search Results Mode */}
        {hasQuery && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between text-xs text-[var(--muted)] pb-2 border-b border-[var(--line)]">
              <span>
                Результаты поиска по запросу «<b>{query.trim()}</b>»: найдено <b>{totalFound}</b>
              </span>
              <button
                type="button"
                className="font-bold text-[var(--accent)] hover:underline"
                onClick={clearQuery}
              >
                Очистить
              </button>
            </div>

            {totalFound === 0 && !loading && (
              <div className="p-8 text-center rounded-2xl bg-[var(--bg-elev)] border border-[var(--line)]">
                <p className="font-bold text-[15px] text-[var(--text)]">Участники не найдены</p>
                <p className="text-[13px] text-[var(--muted)] font-normal mt-1">
                  По запросу «{query.trim()}» участников не найдено.
                </p>
              </div>
            )}

            {/* Matching Real Tags */}
            {matchingTags.length > 0 && (
              <section className="flex flex-col gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-2)] flex items-center gap-1.5">
                  <Hash size={13} /> Подходящие теги
                </span>
                <div className="flex flex-wrap gap-2">
                  {matchingTags.map((t) => (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => handlePickTag(t.tag)}
                      className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--bg-elev)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--text)] flex items-center gap-1.5"
                    >
                      <span>{t.tag}</span>
                      <span className="text-[10px] text-[var(--muted)] font-normal">({t.count})</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Users from Supabase */}
            {communityUsers.length > 0 && (
              <section className="flex flex-col gap-2" aria-label="Пользователи из базы данных">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-2)] flex items-center gap-1.5">
                  <Users size={13} /> Пользователи ({communityUsers.length})
                </span>
                <ul className="flex flex-col divide-y divide-[var(--line)] bg-[var(--bg-elev)] rounded-2xl border border-[var(--line)] overflow-hidden">
                  {communityUsers.map((user) => {
                    const isFollowing = followingIds.includes(user.id)
                    return (
                      <li
                        key={user.id}
                        className="p-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <button
                          type="button"
                          className="flex items-center gap-3 text-left min-w-0 flex-1"
                          onClick={() => {
                            if (user.isMe) {
                              onNavigate('profile', null)
                            } else {
                              onNavigate('profile', user.id)
                            }
                          }}
                        >
                          <CommunityAvatar user={user} size={42} ring={isFollowing} showVerified={false} />
                          <div className="min-w-0">
                            <p className="font-bold text-[14px] text-[var(--text)] flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{user.name}</span>
                              {user.verified && <VerifiedBadge size="xs" />}
                              {user.isMe && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold shrink-0">
                                  ты
                                </span>
                              )}
                            </p>
                            <p className="text-[13px] text-[var(--muted)] font-normal truncate">
                              @{user.username} {user.city ? `· ${user.city}` : ''} {user.streak > 0 ? `· 🔥 ${user.streak}` : ''}
                            </p>
                          </div>
                        </button>

                        {!user.isMe && (() => {
                          const isMutual = friendIdsSet.has(user.id)
                          const reqInfo = resolvePeerMessageRequestStatus(msgRequests, user.id, state.blockedUserIds)
                          const dmPerm = canMessageUser({
                            viewerId: currentUid,
                            targetProfile: user.profileRecord || { id: user.id, allow_messages_from: user.allowMessagesFrom },
                            isMutualFriend: isMutual,
                            messageRequestStatus: reqInfo.status,
                            isBlocked: reqInfo.isBlocked,
                          })
                          return (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => openMessageOrRequest(user)}
                                className={`min-h-[34px] px-3 rounded-full text-xs font-bold transition-all cursor-pointer select-none ${
                                  dmPerm.allowed
                                    ? 'bg-[#d76737] text-black hover:opacity-90'
                                    : dmPerm.pending
                                    ? 'border border-white/[0.14] bg-white/[0.04] text-white/65'
                                    : 'border border-[#d76737]/45 text-[#f28b5e] hover:bg-[#d76737]/15'
                                }`}
                              >
                                {dmPerm.allowed ? 'Написать' : dmPerm.pending ? 'Запрос отправлен' : 'Запрос'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleFollow(user)}
                                className={`min-h-[34px] px-4 rounded-full text-xs font-bold transition-all flex items-center justify-center gap-1 flex-none select-none cursor-pointer ${
                                  isFollowing
                                    ? 'border border-[#536471] text-white hover:border-red-500 hover:text-red-500 hover:bg-red-500/10'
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
              </section>
            )}

            {/* Matching Diary Days */}
            {ownResults.length > 0 && (
              <section className="flex flex-col gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-2)] flex items-center gap-1.5">
                  <Flame size={13} className="text-[#ff6b35]" /> Записи летописи ({ownResults.length})
                </span>
                <div className="flex flex-col gap-4">
                  {ownResults.map((day) => (
                    <DayCard
                      key={day.id}
                      day={day}
                      onLightbox={onLightbox}
                      onNotify={onNotify}
                      onEdit={onEditDay}
                      soundEnabled={soundEnabled}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Default View Mode (когда строка поиска пуста) */}
        {!hasQuery && (
          <div className="flex flex-col gap-6">
            {/* Tag Filtered Results (если выбран конкретный тег) */}
            {activeTag && ownResults.length > 0 && (
              <section className="flex flex-col gap-3">
                <div className="flex flex-col gap-4">
                  {ownResults.map((day) => (
                    <DayCard
                      key={day.id}
                      day={day}
                      onLightbox={onLightbox}
                      onNotify={onNotify}
                      onEdit={onEditDay}
                      soundEnabled={soundEnabled}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Real Registered Users List from Supabase */}
            <section className="flex flex-col gap-3" aria-label="Участники Winlog">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-[var(--text)] flex items-center gap-2">
                    <Users size={16} className="text-[var(--accent)]" />
                    Зарегистрированные участники
                  </h2>
                  <p className="text-xs text-[var(--text-2)] mt-0.5">
                    Люди и сообщества, которые держат свой огонь каждый день
                  </p>
                </div>
                {communityUsers.length > 0 && (
                  <span className="text-xs font-bold text-[var(--text-2)] px-2.5 py-1 rounded-full bg-[var(--bg-elev)] border border-[var(--border)]">
                    {communityUsers.length} участников
                  </span>
                )}
              </div>

              {loading && communityUsers.length === 0 ? (
                <div className="p-8 text-center rounded-3xl bg-[var(--bg-elev)] border border-[var(--border)] animate-pulse">
                  <div className="w-8 h-8 rounded-full bg-[var(--border)] mx-auto mb-2" />
                  <div className="h-4 w-32 bg-[var(--border)] rounded mx-auto mb-2" />
                  <div className="h-3 w-48 bg-[var(--border)] rounded mx-auto" />
                </div>
              ) : communityUsers.length === 0 ? (
                <div className="p-8 text-center rounded-3xl bg-[var(--bg-elev)] border border-[var(--border)]">
                  <Users size={28} className="mx-auto text-[var(--text-3)] mb-2" />
                  <p className="font-bold text-[15px] text-[var(--text)]">Пока нет других участников</p>
                  <p className="text-xs text-[var(--text-2)] mt-1 max-w-sm mx-auto">
                    Вы — один из первых пользователей! Поделитесь ссылкой на Winlog с друзьями, чтобы они зарегистрировались.
                  </p>
                </div>
              ) : (
                <ul className="flex flex-col divide-y divide-[var(--border)] bg-[var(--bg-elev)] rounded-3xl border border-[var(--border)] overflow-hidden">
                  {communityUsers.map((user) => {
                    const isFollowing = followingIds.includes(user.id)
                    return (
                      <li
                        key={user.id}
                        className="p-4 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <button
                          type="button"
                          className="flex items-center gap-3 text-left min-w-0 flex-1"
                          onClick={() => {
                            if (user.isMe) {
                              onNavigate('profile', null)
                            } else {
                              onNavigate('profile', user.id)
                            }
                          }}
                        >
                          <CommunityAvatar user={user} size={44} ring={isFollowing} showVerified={false} />
                          <div className="min-w-0">
                            <p className="font-bold text-[15px] text-[var(--text)] flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{user.name}</span>
                              {user.verified && <VerifiedBadge size="sm" />}
                              {user.isMe && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold shrink-0">
                                  ты
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[var(--text-2)] truncate mt-0.5">
                              @{user.username} {!user.isPrivate && user.city ? `· ${user.city}` : ''} {!user.isPrivate && !user.streakHidden && user.streak > 0 ? `· 🔥 ${user.streak}` : ''}
                            </p>
                            {!user.isPrivate && user.bio && (
                              <p className="text-xs text-[var(--text)] line-clamp-1 mt-1 text-zinc-400">
                                {user.bio}
                              </p>
                            )}
                          </div>
                        </button>

                        {!user.isMe && (() => {
                          const isMutual = friendIdsSet.has(user.id)
                          const reqInfo = resolvePeerMessageRequestStatus(msgRequests, user.id, state.blockedUserIds)
                          const dmPerm = canMessageUser({
                            viewerId: currentUid,
                            targetProfile: user.profileRecord || { id: user.id, allow_messages_from: user.allowMessagesFrom },
                            isMutualFriend: isMutual,
                            messageRequestStatus: reqInfo.status,
                            isBlocked: reqInfo.isBlocked,
                          })
                          return (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => openMessageOrRequest(user)}
                                className={`min-h-[36px] px-3 rounded-full text-xs font-bold transition-all cursor-pointer select-none ${
                                  dmPerm.allowed
                                    ? 'bg-[#d76737] text-black hover:opacity-90'
                                    : dmPerm.pending
                                    ? 'border border-white/[0.14] bg-white/[0.04] text-white/65'
                                    : 'border border-[#d76737]/45 text-[#f28b5e] hover:bg-[#d76737]/15'
                                }`}
                              >
                                {dmPerm.allowed ? 'Написать' : dmPerm.pending ? 'Запрос отправлен' : 'Запрос'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleFollow(user)}
                                className={`min-h-[36px] px-4 rounded-full text-xs font-bold transition-all flex items-center justify-center gap-1 flex-none select-none cursor-pointer ${
                                  isFollowing
                                    ? 'border border-[#536471] text-white hover:border-red-500 hover:text-red-500 hover:bg-red-500/10'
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
          </div>
        )}
      </div>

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
