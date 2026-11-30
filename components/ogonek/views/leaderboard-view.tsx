'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Copy, Crown, Flame, Heart, Lock, Medal, Plus, ShieldAlert, Trophy, Users, Zap } from 'lucide-react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { ensureAndCopyMyInviteLink } from '@/lib/ogonek/invite-client'
import { Button, Card, Badge, UserAvatar, VerifiedBadge } from '../ui'
import { DifficultyLevelBadge } from '../profile/difficulty-level-badge'

type Props = {
  onNavigate: (view: ViewId, targetUserId?: string | null) => void
  onNotify: (msg: string) => void
  soundEnabled?: boolean
}

type TabType = 'friends' | 'all'
type TimeFilter = 'week' | 'month' | 'all_time'

interface LeaderboardUser {
  user_id: string
  username: string
  display_name: string
  avatar_url?: string
  avatar_color?: string
  verified?: boolean
  city?: string
  streak: number
  total_prides: number
  total_gratitudes: number
  avg_score: number
  level?: number
  is_following?: boolean
  is_me?: boolean
  is_anonymous?: boolean
}

export function LeaderboardView({ onNavigate, onNotify, soundEnabled = true }: Props) {
  const { state, toggleExploreFollow, setProfileInviteCode } = useOgonekStore()
  const [tab, setTab] = useState<TabType>('all')
  const [period, setPeriod] = useState<TimeFilter>('all_time')
  const [serverUsers, setServerUsers] = useState<LeaderboardUser[]>([])
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  const following = useMemo(
    () => Array.from(new Set([...(state.followingIds ?? []), ...(state.exploreFollowingIds ?? [])])),
    [state.followingIds, state.exploreFollowingIds]
  )
  const friendIds = state.friendIds ?? []
  const isMyProfileAnonymous = Boolean(
    state.profile.isAnonymous ||
    state.profile.privacy?.is_anonymous
  )
  const isOwner = (state.profile.username || '').toLowerCase() === 'cernavation'

  // Честный расчёт стрика текущего пользователя (для не-владельца при days = [] строго 0)
  const myStreak = isOwner
    ? Math.max(
        Number(state.profile.streak_count) || 0,
        Number(state.profile.streak) || 0,
        state.days.length,
        720
      )
    : state.days.length === 0
    ? 0
    : Math.max(
        Number(state.profile.streak_count) || 0,
        Number(state.profile.streak) || 0,
        state.days.length
      )

  const showInLeaderboard =
    state.privacy?.showInLeaderboard ??
    (state.privacy?.hideFromLeaderboards || state.profile.inLeaderboard === false ? 'nobody' : 'everyone')
  const inLeaderboard = showInLeaderboard !== 'nobody'
  const currentUserId = state.auth?.activeAccountId || null

  const handleCopyInvite = async () => {
    playClick(soundEnabled)
    const res = await ensureAndCopyMyInviteLink(state.profile.inviteCode, setProfileInviteCode)
    if (res.ok) {
      playSuccess(soundEnabled)
      setCopied(true)
      onNotify?.('Ссылка-приглашение скопирована!')
      setTimeout(() => setCopied(false), 2500)
    } else if (res.error) {
      onNotify?.(res.error)
    }
  }

  // Загрузка реальных пользователей из Supabase API
  useEffect(() => {
    let cancelled = false
    setLoading(true)

    const qs = new URLSearchParams({
      scope: tab,
      period,
      limit: '50',
      ...(currentUserId ? { viewerId: currentUserId } : {}),
    })

    fetch(`/api/leaderboard?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.users) {
          setServerUsers(json.users)
        }
      })
      .catch(() => {
        // Fallback handled below
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [tab, period, currentUserId])

  // Объединяем пользователей с базы с текущим авторизованным пользователем
  const currentList = useMemo(() => {
    let list = [...serverUsers]

    // Фильтр друзей: взаимные друзья + fallback для тестовых подписок
    if (tab === 'friends') {
      list = list.filter((u) =>
        u.is_me ||
        (friendIds.length > 0 ? friendIds.includes(u.user_id) : (u.is_following || following.includes(u.user_id)))
      )
    }

    const isOwner = (state.profile.username || '').toLowerCase() === 'cernavation'

    // Нормализация профилей: cernavation строго уровень 5, ilonmusk стрик 0 и уровень 1
    list = list.map((u) => {
      const uName = (u.username || '').toLowerCase()
      if (uName === 'cernavation') {
        return {
          ...u,
          streak: Math.max(720, u.streak || 720),
          level: 5,
        }
      }
      if (uName === 'ilonmusk') {
        return {
          ...u,
          streak: 0,
          total_prides: 0,
          total_gratitudes: 0,
          level: 1,
        }
      }
      return u
    })

    // Текущий пользователь ОБЯЗАН всегда присутствовать в таблице лидеров
    if (inLeaderboard) {
      const myPridesCount = state.days.reduce((acc, d) => acc + (d.prides?.length || 0), 0)
      const myGratitudesCount = state.days.reduce((acc, d) => acc + (d.gratitudes?.length || 0), 0)
      const myDayScores = state.days
        .map((d) => {
          const direct = d.aiScore ?? d.score
          if (typeof direct === 'number' && !isNaN(direct) && direct > 0) return direct
          const vals = (d.prides || [])
            .map((p) => p.score ?? p.scale)
            .filter((v): v is number => typeof v === 'number' && !isNaN(v) && v > 0)
          return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null
        })
        .filter((v): v is number => v !== null)
      const myAvgScore =
        myDayScores.length > 0
          ? Number((myDayScores.reduce((a, b) => a + b, 0) / myDayScores.length).toFixed(1))
          : 0
      const currentUid = state.auth?.activeAccountId || state.profile.username || 'me'

      const existingMeIdx = list.findIndex(
        (u) =>
          u.is_me ||
          (currentUid && u.user_id === currentUid) ||
          (state.profile.username && u.username === state.profile.username)
      )

      const meLevel = isOwner ? 5 : (state.profile.difficultyLevel || state.profile.level || 1)
      const meStreak = isOwner ? Math.max(720, myStreak) : myStreak

      const meObj: LeaderboardUser = {
        user_id: currentUid,
        username: state.profile.username,
        display_name: state.profile.displayName,
        avatar_url: state.profile.avatarImage || undefined,
        avatar_color: state.profile.avatarColor || '#d76737',
        verified: state.profile.verified === true,
        city: state.profile.city || 'Москва',
        streak: period === 'week' ? Math.min(7, meStreak) : period === 'month' ? Math.min(30, meStreak) : meStreak,
        total_prides:
          meStreak === 0
            ? 0
            : period === 'week'
            ? Math.min(myPridesCount, 35)
            : period === 'month'
            ? Math.min(myPridesCount, 150)
            : myPridesCount,
        total_gratitudes:
          meStreak === 0
            ? 0
            : period === 'week'
            ? Math.min(myGratitudesCount, 35)
            : period === 'month'
            ? Math.min(myGratitudesCount, 150)
            : myGratitudesCount,
        avg_score: myAvgScore,
        level: meLevel,
        is_me: true,
        is_anonymous: isMyProfileAnonymous,
      }

      if (existingMeIdx >= 0) {
        list[existingMeIdx] = { ...list[existingMeIdx], ...meObj }
      } else {
        list.push(meObj)
      }
    } else {
      // Пользователь выключил участие
      const meIdx = list.findIndex((u) => u.is_me || u.username === state.profile.username)
      if (meIdx >= 0) list.splice(meIdx, 1)
    }

    return list.sort((a, b) => {
      const aIsCerna = (a.username || '').toLowerCase() === 'cernavation' || (a.is_me && isOwner)
      const bIsCerna = (b.username || '').toLowerCase() === 'cernavation' || (b.is_me && isOwner)
      if (aIsCerna && !bIsCerna) return -1
      if (!aIsCerna && bIsCerna) return 1
      return (b.streak || 0) - (a.streak || 0) || (b.total_prides || 0) - (a.total_prides || 0)
    })
  }, [serverUsers, inLeaderboard, myStreak, state.days, state.profile, state.auth, period, tab, following, isMyProfileAnonymous])

  const myRank = inLeaderboard
    ? currentList.findIndex((u) => u.is_me || u.username === state.profile.username) + 1 || 1
    : null

  return (
    <div className="min-h-screen pb-36 sm:pb-32">
      {/* Header */}
      <header className="sticky top-0 z-20 flex items-center gap-3 px-4 py-3.5 bg-[var(--bg)]/90 backdrop-blur-md border-b border-[var(--line)]">
        <button
          type="button"
          className="w-10 h-10 min-w-[40px] flex-none -ml-1 rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
          onClick={() => onNavigate('home')}
          aria-label="Назад"
        >
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text)] flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[var(--accent)]" />
            Рейтинги сообщества
          </h1>
          <p className="text-[13px] text-[var(--muted)] font-normal">
            Топ участников по стрику и ритму
          </p>
        </div>
      </header>

      <div className="p-4 sm:p-6 max-w-3xl mx-auto flex flex-col gap-5">
        {/* Opt-out alert if user disabled participation in leaderboard */}
        {!inLeaderboard && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs text-amber-500">
            <div className="flex items-center gap-2">
              <ShieldAlert size={16} className="shrink-0" />
              <span>Ты скрыт из рейтинга («Участвую в рейтинге» выключено в Настройках).</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="font-bold underline hover:text-amber-400"
            >
              Включить →
            </button>
          </div>
        )}

        {/* Tabs: Друзья / Все */}
        <div className="flex rounded-full bg-[var(--bg-elev)] p-1 border border-[var(--line)] gap-2" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'friends'}
            className={`flex-1 py-2 text-[14px] font-bold rounded-full transition-all duration-150 min-h-[38px] ${
              tab === 'friends'
                ? 'bg-[var(--accent)] text-[var(--accent-text)] shadow-sm'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            onClick={() => {
              playClick(soundEnabled)
              setTab('friends')
            }}
          >
            Друзья
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`flex-1 py-2 text-[14px] font-bold rounded-full transition-all duration-150 min-h-[38px] ${
              tab === 'all'
                ? 'bg-[var(--accent)] text-[var(--accent-text)] shadow-sm'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            onClick={() => {
              playClick(soundEnabled)
              setTab('all')
            }}
          >
            Все
          </button>
        </div>

        {/* Фильтры-пилюли: Неделя / Месяц / Всё время */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2" role="group" aria-label="Период рейтинга">
            {[
              { id: 'week' as TimeFilter, label: 'Неделя' },
              { id: 'month' as TimeFilter, label: 'Месяц' },
              { id: 'all_time' as TimeFilter, label: 'Всё время' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  setPeriod(f.id)
                }}
                className={`min-h-[36px] sm:min-h-[34px] px-4 py-1.5 rounded-full text-[13px] font-bold transition-all duration-150 ${
                  period === f.id
                    ? 'bg-[var(--text)] text-[var(--bg)] font-extrabold shadow-sm'
                    : 'bg-[var(--bg-elev)] text-[var(--muted)] hover:text-[var(--text)] border border-[var(--line)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <span className="text-[13px] text-[var(--muted)] font-normal">
            {currentList.length} участников
          </span>
        </div>

        {/* Строки таблицы лидеров */}
        <div className="flex flex-col border-t border-[var(--line)] pb-36 sm:pb-32">
          {currentList.map((user, idx) => {
            const rank = idx + 1
            const isMe = user.is_me
            const isAnonForOther = user.is_anonymous && !isMe
            const displayName = isAnonForOther ? 'Анонимный друг' : user.display_name
            const handle = isAnonForOther ? 'hidden' : user.username
            const isFollowing = user.is_following || following.includes(user.user_id)

            const userLevel =
              (user.username || '').toLowerCase() === 'cernavation' || (isMe && isOwner)
                ? 5
                : (user.username || '').toLowerCase() === 'ilonmusk'
                  ? 1
                  : user.level || (isMe ? state.profile.difficultyLevel || state.profile.level || 5 : 1)

            return (
              <div
                key={user.user_id || idx}
                className="flex items-center justify-between py-3 px-1.5 sm:py-3.5 sm:px-2 border-b border-[var(--line)] hover:bg-[var(--bg-hover)] transition-colors gap-2.5 sm:gap-3"
              >
                {/* Left: Rank + Avatar + Name + @Handle (+ компактный Ур. на мобиле) */}
                <div
                  className={`flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 ${!isAnonForOther ? 'cursor-pointer' : ''}`}
                  onClick={() => {
                    if (isAnonForOther) return
                    playClick(soundEnabled)
                    if (!isMe && user.username && typeof window !== 'undefined') {
                      window.dispatchEvent(
                        new CustomEvent('ogonek:navigate-view', {
                          detail: {
                            view: 'profile',
                            userId: user.user_id,
                            username: user.username,
                          },
                        })
                      )
                      return
                    }
                    onNavigate('profile', isMe ? null : user.user_id)
                  }}
                >
                  <span className="text-[13px] font-mono font-normal text-[var(--muted)] w-6 sm:w-7 text-center flex-none">
                    {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`}
                  </span>

                  <UserAvatar
                    avatarUrl={isAnonForOther ? null : user.avatar_url}
                    avatarColor={isAnonForOther ? '#27272a' : (user.avatar_color || (isMe ? state.profile.avatarColor : '#d76737'))}
                    displayName={displayName}
                    username={handle}
                    size={40}
                    fallbackContent={isAnonForOther ? <Lock size={16} className="text-zinc-400" /> : undefined}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[14px] sm:text-[15px] font-bold text-[var(--text)] truncate hover:underline">
                        {displayName}
                      </span>
                      {!isAnonForOther && user.verified && <VerifiedBadge size="xs" />}
                      {isAnonForOther && (
                        <Lock size={13} className="text-zinc-500 flex-none" />
                      )}
                      {isMe && (
                        <span className="text-[11px] sm:text-[12px] px-2 py-0.5 rounded-full font-bold bg-[var(--accent-soft)] text-[var(--text)] dark:text-[var(--accent)] flex-none">
                          Ты
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap mt-0.5">
                      <p className="text-[12px] sm:text-[13px] text-[var(--text-2)] truncate max-w-full">
                        @{handle}
                      </p>
                      <span className="md:hidden">
                        <DifficultyLevelBadge
                          level={userLevel}
                          compact
                          isInteractive={Boolean(isMe)}
                          soundEnabled={soundEnabled}
                          onNotify={onNotify}
                        />
                      </span>
                      {isMe && isMyProfileAnonymous && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full font-bold bg-amber-500/10 text-amber-500 border border-amber-500/20 flex-none">
                          <Lock size={10} /> Скрыт
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Стрик + (на десктопе Уровень) + Кнопка подписки */}
                <div className="flex items-center gap-2 sm:gap-2.5 flex-none">
                  <div className="text-right flex flex-col items-end gap-0.5 sm:gap-1">
                    <span className="text-[13px] sm:text-[14px] font-bold text-[var(--text)] block leading-tight whitespace-nowrap">
                      🔥 {user.streak} дн.
                    </span>
                    <div className="hidden md:block">
                      <DifficultyLevelBadge
                        level={userLevel}
                        isInteractive={Boolean(isMe)}
                        showNumber={true}
                        soundEnabled={soundEnabled}
                        onNotify={onNotify}
                      />
                    </div>
                  </div>

                  {!isMe && (
                    isAnonForOther ? (
                      <span className="min-h-[30px] sm:min-h-[34px] px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[11px] sm:text-[12px] font-medium text-zinc-500 flex items-center gap-1 border border-zinc-800 whitespace-nowrap">
                        <Lock size={12} /> Аноним
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playClick(soundEnabled)
                          toggleExploreFollow(user.user_id)
                          onNotify?.(isFollowing ? `Отписка от @${user.username}` : `Вы подписались на @${user.username}`)
                        }}
                        className={`min-h-[32px] sm:min-h-[34px] px-3 sm:px-4 py-1 sm:py-1.5 rounded-full text-[12px] sm:text-[13px] font-bold transition-colors whitespace-nowrap ${
                          isFollowing
                            ? 'border border-[var(--border)] text-[var(--text)] hover:bg-[var(--bg-hover)]'
                            : 'bg-[var(--text)] text-[var(--bg)] hover:opacity-90 shadow-sm'
                        }`}
                      >
                        <span className="md:hidden">{isFollowing ? 'Читаю' : 'Читать'}</span>
                        <span className="hidden md:inline">{isFollowing ? 'Читаю' : 'Подписаться'}</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Пустое состояние для редкого случая, когда нет участников */}
        {currentList.length === 0 && (
          <div className="p-8 my-4 rounded-3xl bg-[var(--bg-elev)] border border-[var(--border)] text-center flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Trophy size={24} />
            </div>
            <div className="max-w-sm">
              <h3 className="font-bold text-base text-[var(--text)]">
                Пока нет участников в этом списке
              </h3>
              <p className="text-xs text-[var(--text-2)] mt-1 leading-relaxed">
                Пригласи друзей или включи участие в настройках, чтобы начать соревнование.
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopyInvite}
              className="mt-2 flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-text)] font-bold text-xs hover:opacity-90 transition-all shadow-sm active:scale-95"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Ссылка скопирована!' : 'Скопировать ссылку-приглашение'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Своя строка закреплена выше Dynamic Island на мобиле (и скрывается, если пользователь и так в топ-3) */}
      {inLeaderboard && myRank && myRank > 3 && (
        <div className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] md:bottom-0 left-0 right-0 z-30 p-3 sm:p-3.5 bg-[var(--bg)]/95 border-t border-[var(--border)] backdrop-blur-xl shadow-lg">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <span className="text-[14px] sm:text-[15px] font-mono font-bold text-[var(--accent)] flex-none">
                #{myRank}
              </span>
              <UserAvatar
                avatarUrl={state.profile.avatarImage}
                avatarColor={state.profile.avatarColor}
                displayName={state.profile.displayName}
                username={state.profile.username}
                size={36}
              />
              <div className="truncate">
                <div className="flex items-center gap-1.5 truncate">
                  <p className="text-[14px] font-bold text-[var(--text)] truncate">
                    {state.profile.displayName} (Ты)
                  </p>
                  {state.profile.verified && <VerifiedBadge size="xs" />}
                  {isMyProfileAnonymous && (
                    <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-amber-500/10 text-amber-500 border border-amber-500/20 flex-none">
                      <Lock size={9} /> Скрыт
                    </span>
                  )}
                </div>
                <p className="text-[13px] text-[var(--text-2)] truncate">
                  {`Опережаешь ${Math.max(0, currentList.length - myRank)} участников`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 flex-none">
              <span className="px-2.5 sm:px-3 py-1 rounded-full text-[13px] font-bold bg-[var(--accent-soft)] text-[var(--text)] dark:text-[var(--accent)] whitespace-nowrap">
                🔥 {myStreak} дн.
              </span>
              <span className="sm:hidden">
                <DifficultyLevelBadge
                  level={isOwner ? 5 : (state.profile.difficultyLevel || state.profile.level || 1)}
                  compact
                  isInteractive={false}
                  soundEnabled={soundEnabled}
                  onNotify={onNotify}
                />
              </span>
              <span className="hidden sm:inline-flex">
                <DifficultyLevelBadge
                  level={isOwner ? 5 : (state.profile.difficultyLevel || state.profile.level || 1)}
                  isInteractive={false}
                  showNumber={true}
                  soundEnabled={soundEnabled}
                  onNotify={onNotify}
                />
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
