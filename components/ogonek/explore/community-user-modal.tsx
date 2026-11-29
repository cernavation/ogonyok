'use client'

import {
  Award,
  CalendarDays,
  Flame,
  Lock,
  MapPin,
  Send,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { ensureAndCopyMyInviteLink } from '@/lib/ogonek/invite-client'
import { canMessageUser, isProfilePrivateForViewer, canSeeStreakForViewer } from '@/lib/ogonek/privacy'
import {
  resolvePeerMessageRequestStatus,
  useMessageRequests,
} from '@/lib/ogonek/message-requests-client'
import { MessageRequestModal } from '../messenger/message-request-modal'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import {
  getProfile,
  getUserPublicDays,
  followUser,
  unfollowUser,
  type ProfileRecord,
  type PublicDayRecord,
} from '@/lib/supabase/api'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { ModalShell } from '../modal-shell'
import type { ExploreCategoryId } from '@/lib/ogonek/explore-content'
import { getInitials } from '@/lib/ogonek/initials'
import { DifficultyLevelBadge } from '../profile/difficulty-level-badge'

type Props = {
  userId: string
  onClose: () => void
  onNotify: (message: string) => void
  onOpenPost: (postId: string) => void
  onOpenCategory?: (id: ExploreCategoryId) => void
  soundEnabled?: boolean
}

function ProfileAvatar({ profile, size = 64 }: { profile: ProfileRecord; size?: number }) {
  const initials = getInitials(profile.display_name, profile.username)
  const colors = ['#ff7a18', '#1d9bf0', '#00ba7c', '#7856ff', '#f4212e', '#f59e0b']
  const color = colors[profile.username.charCodeAt(0) % colors.length]
  const avatar = profile.avatar_url || profile.avatar_image
  if (avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatar}
        alt={profile.display_name || profile.username}
        className="rounded-full object-cover border-2 border-[var(--border)]"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <div
      className="rounded-full flex items-center justify-center text-white font-bold shrink-0"
      style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}
    >
      {initials}
    </div>
  )
}

/**
 * КАРТОЧКА УЧАСТНИКА СООБЩЕСТВА.
 * Загружает реальный профиль из Supabase. Показывает визитку,
 * публичные дни и кнопки подписки/отписки.
 */
export function CommunityUserModal({
  userId,
  onClose,
  onNotify,
  onOpenPost,
  onOpenCategory,
  soundEnabled = true,
}: Props) {
  useBodyScrollLock(true)

  const { state, toggleExploreFollow, setProfileInviteCode } = useOgonekStore()

  const [profile, setProfile] = useState<ProfileRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [publicDays, setPublicDays] = useState<PublicDayRecord[]>([])
  const [followBusy, setFollowBusy] = useState(false)

  const currentUserId = state.auth?.activeAccountId ?? null
  const following = state.exploreFollowingIds ?? []
  const isReading = following.includes(userId)
  const isMutualFriend = (state.friendIds ?? []).includes(userId)
  const msgRequests = useMessageRequests(currentUserId)
  const [requestModalOpen, setRequestModalOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      getProfile(userId),
      getUserPublicDays(userId, false),
    ]).then(([prof, days]) => {
      if (!cancelled) {
        setProfile(prof)
        setPublicDays(days)
        setLoading(false)
      }
    }).catch(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [userId])

  const handleRead = async () => {
    if (!profile) return
    playClick(soundEnabled)
    const nextReading = !isReading
    toggleExploreFollow(userId)

    if (currentUserId) {
      setFollowBusy(true)
      try {
        if (nextReading) {
          const res = await followUser(currentUserId, userId)
          if (!res.ok) {
            toggleExploreFollow(userId)
            onNotify('Не удалось сохранить подписку')
          } else {
            onNotify(`Вы читаете @${profile.username} ✓`)
          }
        } else {
          const res = await unfollowUser(currentUserId, userId)
          if (!res.ok) {
            toggleExploreFollow(userId)
            onNotify('Не удалось обновить подписку')
          } else {
            onNotify(`Отписка от @${profile.username}`)
          }
        }
      } catch {
        toggleExploreFollow(userId)
        onNotify('Ошибка соединения')
      } finally {
        setFollowBusy(false)
      }
    } else {
      onNotify(nextReading ? `Вы читаете @${profile.username} ✓` : `Отписка от @${profile.username}`)
    }
  }

  const handleInvite = async () => {
    if (!profile) return
    playClick(soundEnabled)
    const res = await ensureAndCopyMyInviteLink(state.profile.inviteCode, setProfileInviteCode)
    if (res.ok) {
      playSuccess(soundEnabled)
      onNotify('Ссылка-приглашение в друзья скопирована!')
    } else if (res.error) {
      onNotify(res.error)
    }
  }

  if (loading) {
    return (
      <ModalShell title="Профиль" onClose={onClose}>
        <div className="xh-user">
          {/* Skeleton */}
          <div className="xh-user__head">
            <div className="w-16 h-16 rounded-full bg-[var(--bg-hover)] animate-pulse" />
            <div className="xh-user__identity space-y-2">
              <div className="h-4 w-32 rounded bg-[var(--bg-hover)] animate-pulse" />
              <div className="h-3 w-24 rounded bg-[var(--bg-hover)] animate-pulse" />
            </div>
          </div>
          <div className="h-3 w-full rounded bg-[var(--bg-hover)] animate-pulse mt-2" />
          <div className="h-3 w-3/4 rounded bg-[var(--bg-hover)] animate-pulse mt-1" />
        </div>
      </ModalShell>
    )
  }

  if (!profile) {
    return (
      <ModalShell title="Участник не найден" onClose={onClose}>
        <div className="xh-user__empty">
          <p>Профиль недоступен — пользователь не найден.</p>
          <button type="button" className="xh-btn xh-btn--ghost" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </ModalShell>
    )
  }

  const isMe = currentUserId === profile.id
  const isPrivateForViewer = isProfilePrivateForViewer({
    viewerId: currentUserId,
    targetProfile: profile,
    isMutualFriend,
  })
  const showStreak = canSeeStreakForViewer({
    viewerId: currentUserId,
    targetProfile: profile,
    isMutualFriend,
  })
  const displayName = profile.display_name || `@${profile.username}`
  const reqInfo = resolvePeerMessageRequestStatus(msgRequests, profile.id, state.blockedUserIds)
  const dmPerm = canMessageUser({
    viewerId: currentUserId,
    targetProfile: profile,
    isMutualFriend,
    messageRequestStatus: reqInfo.status,
    isBlocked: reqInfo.isBlocked,
  })

  const openChatWithUser = (uid: string) => {
    onClose()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ogonek:navigate-view', {
          detail: { view: 'messages', chatId: uid },
        })
      )
    }
  }

  return (
    <ModalShell title={displayName} onClose={onClose}>
      <div className="xh-user">
        <div className="xh-user__head">
          <ProfileAvatar profile={profile} size={64} />
          <div className="xh-user__identity">
            <p className="xh-user__name">
              {displayName}
              {isMe && <span className="xh-user__you">это ты</span>}
            </p>
            <div className="flex items-center gap-2">
              <p className="xh-user__handle">@{profile.username}</p>
              {(isMe || (!isPrivateForViewer && profile.privacy?.showDifficultyLevelPublicly !== false)) && (
                <DifficultyLevelBadge
                  level={profile.level || profile.settings?.level || profile.difficulty_level || 1}
                  isInteractive={false}
                  showNumber={true}
                />
              )}
            </div>
            {!isPrivateForViewer && (
              <div className="flex items-center gap-2 text-xs text-[var(--text-2)] mt-0.5">
                {(profile.country || profile.city) && (
                  <span className="flex items-center gap-1">
                    <MapPin size={12} /> {[profile.country, profile.city].filter(Boolean).join(', ')}
                  </span>
                )}
                {profile.age && <span>· {profile.age} лет</span>}
              </div>
            )}
          </div>
        </div>

        {!isPrivateForViewer && profile.bio && <p className="xh-user__bio">{profile.bio}</p>}

        {!isPrivateForViewer && (
          <div className="xh-user__stats">
            {showStreak && (
              <div className="xh-user__stat">
                <span className="xh-user__stat-value">🔥 {profile.streak}</span>
                <span className="xh-user__stat-label">дней подряд</span>
              </div>
            )}
            {(isMe || profile.privacy?.showDifficultyLevelPublicly !== false) && (
              <div className="xh-user__stat">
                <span className="xh-user__stat-value">
                  <Award size={16} /> {profile.level || profile.settings?.level || profile.difficulty_level || 1}
                </span>
                <span className="xh-user__stat-label">уровень</span>
              </div>
            )}
            <div className="xh-user__stat">
              <span className="xh-user__stat-value">
                <CalendarDays size={16} /> {publicDays.length}
              </span>
              <span className="xh-user__stat-label">публ. дней</span>
            </div>
          </div>
        )}

        {/* Публичные дни */}
        {!isPrivateForViewer && publicDays.length > 0 ? (
          <div className="xh-user__posts">
            <span className="xh-user__section-title">
              <Sparkles size={13} /> Публичные дни
            </span>
            <div className="xh-user__post-row">
              {publicDays.slice(0, 6).map((day) => (
                <div
                  key={day.id}
                  className="xh-user__post"
                  style={{ background: day.closed_at
                    ? 'linear-gradient(150deg, #ff7a18, #af002d)'
                    : 'linear-gradient(150deg, #374151, #1f2937)' }}
                >
                  <span className="xh-user__post-emoji" aria-hidden="true">
                    {day.closed_at ? '🔥' : '📝'}
                  </span>
                  <span className="xh-user__post-kicker">День #{day.day_number}</span>
                  <span className="xh-user__post-likes">
                    <Flame size={11} /> {day.day_date}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-[var(--text-3)] p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
            <Lock size={13} />
            <span>
              {isPrivateForViewer
                ? 'Закрытый профиль — записи видны только взаимным друзьям'
                : 'Записи скрыты настройками приватности'}
            </span>
          </div>
        )}

        <div className="xh-user__actions flex items-center flex-wrap gap-2.5 mt-4">
          <button
            type="button"
            className={`min-h-[40px] px-5 rounded-full text-[13px] font-bold transition-all flex items-center justify-center gap-2 select-none ${
              isMe
                ? 'opacity-60 cursor-default bg-white/5 border border-[#2f3336] text-[#71767b]'
                : isReading
                ? 'border border-[#536471] text-white hover:border-red-500 hover:text-red-500 hover:bg-red-500/10 cursor-pointer'
                : 'bg-white text-black hover:bg-white/90 cursor-pointer'
            }`}
            onClick={handleRead}
            disabled={isMe || followBusy}
          >
            {isReading ? <UserCheck size={16} /> : <UserPlus size={16} />}
            {isMe ? 'Это вы' : isReading ? 'Читаю' : 'Читать'}
          </button>

          {!isMe && (
            <button
              type="button"
              disabled={dmPerm.blocked}
              onClick={() => {
                playClick(soundEnabled)
                if (dmPerm.blocked) {
                  onNotify('Пользователь недоступен')
                  return
                }
                if (dmPerm.allowed) {
                  openChatWithUser(profile.id)
                  return
                }
                setRequestModalOpen(true)
              }}
              className={`min-h-[40px] px-5 rounded-full text-[13px] font-bold transition-all flex items-center justify-center gap-2 ${
                dmPerm.blocked
                  ? 'opacity-50 cursor-not-allowed border border-white/[0.1] text-white/50'
                  : dmPerm.pending
                  ? 'bg-white/[0.06] border border-white/[0.14] text-white/80 cursor-pointer'
                  : 'bg-[#d76737] text-black hover:opacity-90 cursor-pointer'
              }`}
            >
              <span>
                {dmPerm.blocked
                  ? 'Недоступен'
                  : dmPerm.pending
                  ? 'Запрос отправлен'
                  : dmPerm.allowed
                  ? 'Написать'
                  : 'Запрос на переписку'}
              </span>
            </button>
          )}

          <button type="button" className="xh-btn xh-btn--ghost" onClick={handleInvite}>
            <Send size={15} /> Позвать
          </button>
        </div>
      </div>

      <MessageRequestModal
        isOpen={requestModalOpen}
        targetUser={{
          id: profile.id,
          name: displayName,
          username: profile.username,
          avatarUrl: profile.avatar_image || profile.avatar_url || null,
          avatarColor: profile.avatar_color || '#d76737',
          verified: Boolean(profile.verified),
        }}
        existingStatus={reqInfo.status}
        isBlocked={reqInfo.isBlocked}
        onClose={() => setRequestModalOpen(false)}
        onOpenDirectChat={(uid) => openChatWithUser(uid)}
        onNotify={onNotify}
        soundEnabled={soundEnabled}
      />
    </ModalShell>
  )
}
