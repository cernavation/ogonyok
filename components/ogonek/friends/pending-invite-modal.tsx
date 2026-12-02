'use client'

import React, { useEffect, useState } from 'react'
import { BadgeCheck, Loader2, UserPlus, Users, X } from 'lucide-react'
import { getInitials } from '@/lib/ogonek/initials'
import {
  acceptInviteCodeApi,
  clearPendingInviteCode,
  fetchInviteInfo,
  getPendingInviteCode,
  type SafeInviterInfo,
} from '@/lib/ogonek/invite-client'
import {
  clearPendingGroupInviteCode,
  fetchGroupInviteInfo,
  getPendingGroupInviteCode,
  joinGroupByInviteCodeApi,
  type SafeGroupInviteInfo,
} from '@/lib/ogonek/group-invite-client'
import { playClick, playSuccess } from '@/lib/ogonek/sound'

interface Props {
  activeUserId?: string | null
  signedIn: boolean
  wizardOpen: boolean
  soundEnabled?: boolean
  onAccepted: (friend: SafeInviterInfo) => void
  onJoinedGroup?: (group: SafeGroupInviteInfo, threadId: string) => void
  onNotify: (message: string) => void
}

type PendingInviteState =
  | { kind: 'friend'; code: string; inviter: SafeInviterInfo }
  | { kind: 'group'; code: string; group: SafeGroupInviteInfo }

export function PendingInviteWatcherModal({
  activeUserId,
  signedIn,
  wizardOpen,
  soundEnabled = true,
  onAccepted,
  onJoinedGroup,
  onNotify,
}: Props) {
  const [pending, setPending] = useState<PendingInviteState | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const isGuest =
      !signedIn ||
      !activeUserId ||
      activeUserId.startsWith('anon-') ||
      activeUserId.startsWith('acct-guest')
    if (isGuest || wizardOpen) return

    const groupCode = getPendingGroupInviteCode()
    const friendCode = getPendingInviteCode()
    if (!groupCode && !friendCode) return

    let cancelled = false

    async function resolvePending() {
      if (groupCode) {
        const info = await fetchGroupInviteInfo(groupCode)
        if (cancelled) return
        if (info.valid && info.group && !info.isAlreadyMember && !info.isBlocked) {
          setPending({ kind: 'group', code: groupCode, group: info.group })
          return
        }
        clearPendingGroupInviteCode()
      }

      if (friendCode) {
        const info = await fetchInviteInfo(friendCode)
        if (cancelled) return
        if (info.valid && info.inviter && !info.isSelf && !info.isAlreadyFriend && !info.isBlocked) {
          setPending({ kind: 'friend', code: friendCode, inviter: info.inviter })
          return
        }
        clearPendingInviteCode()
      }
    }

    void resolvePending()
    return () => {
      cancelled = true
    }
  }, [signedIn, activeUserId, wizardOpen])

  if (!pending) return null

  const handleDismiss = () => {
    playClick(soundEnabled)
    if (pending.kind === 'group') {
      clearPendingGroupInviteCode()
    } else {
      clearPendingInviteCode()
    }
    setPending(null)
  }

  const handleAccept = async () => {
    if (submitting) return
    playClick(soundEnabled)
    setSubmitting(true)

    if (pending.kind === 'group') {
      const res = await joinGroupByInviteCodeApi(pending.code)
      setSubmitting(false)
      clearPendingGroupInviteCode()
      if (!res.ok) {
        onNotify(res.error || 'Не удалось вступить в группу')
        setPending(null)
        return
      }
      playSuccess(soundEnabled)
      const joinedGroup = res.group || pending.group
      const threadId = res.threadId || `group-${joinedGroup.id}`
      setPending(null)
      onJoinedGroup?.(joinedGroup, threadId)
      return
    }

    const res = await acceptInviteCodeApi(pending.code)
    setSubmitting(false)

    clearPendingInviteCode()
    if (!res.ok) {
      onNotify(res.error || 'Не удалось принять приглашение')
      setPending(null)
      return
    }

    playSuccess(soundEnabled)
    const friend = res.friend || pending.inviter
    setPending(null)
    onAccepted(friend)
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/85 backdrop-blur-[4px]"
      onClick={handleDismiss}
      role="dialog"
      aria-modal="true"
      aria-label={
        pending.kind === 'group'
          ? 'Приглашение в группу · Winlog'
          : 'Приглашение в друзья · Winlog'
      }
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#060608] border border-white/[0.14] p-6 shadow-[0_20px_50px_rgba(0,0,0,0.32)] relative flex flex-col items-center text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          aria-label="Закрыть"
        >
          <X size={16} />
        </button>

        {pending.kind === 'group' ? (
          <>
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--accent-soft,rgba(215,103,55,0.14))] border border-[var(--accent,#d76737)]/35 text-[var(--accent,#d76737)] text-[11px] font-semibold mb-4">
              Приглашение в группу · Winlog
            </span>

            {pending.group.avatarImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={pending.group.avatarImage}
                alt={pending.group.title}
                className="w-16 h-16 rounded-full object-cover border-2 border-white/[0.14] mb-3"
              />
            ) : (
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center text-2xl border-2 border-white/[0.14] mb-3"
                style={{ background: pending.group.avatarColor || '#16181c' }}
              >
                {pending.group.avatarEmoji || '👥'}
              </div>
            )}

            <h2 className="text-[18px] font-bold text-white max-w-full truncate mb-1">
              {pending.group.title}
            </h2>
            <p className="text-[12.5px] text-white/50 mb-4">
              Участников: {pending.group.memberCount}
            </p>
            <p className="text-[14px] text-white/80 leading-relaxed mb-5">
              {pending.group.description || `Тебя пригласили в группу «${pending.group.title}».`}
            </p>

            <div className="w-full flex flex-col gap-2">
              <button
                type="button"
                onClick={handleAccept}
                disabled={submitting}
                className="w-full h-11 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e17445)] disabled:opacity-65 text-[var(--accent-contrast,#000)] font-bold text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Вступаем в группу…</span>
                  </>
                ) : (
                  <>
                    <Users size={15} />
                    <span>Вступить в группу</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDismiss}
                className="w-full h-10 rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.14] text-white/75 font-semibold text-[13px] transition-colors cursor-pointer"
              >
                Позже
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#d76737]/15 border border-[#d76737]/35 text-[#f28b5e] text-[11px] font-semibold mb-4">
              Приглашение в друзья · Winlog
            </span>

            {pending.inviter.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={pending.inviter.avatar}
                alt={pending.inviter.name}
                className="w-16 h-16 rounded-full object-cover border-2 border-white/[0.14] mb-3"
              />
            ) : (
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center text-black font-bold text-xl border-2 border-white/[0.14] mb-3"
                style={{ background: pending.inviter.avatarColor || '#d76737' }}
              >
                {getInitials(pending.inviter.name, pending.inviter.username)}
              </div>
            )}

            <div className="inline-flex items-center gap-1.5 mb-0.5 max-w-full">
              <h2 className="text-[18px] font-bold text-white truncate">{pending.inviter.name}</h2>
              {pending.inviter.verified && (
                <BadgeCheck size={16} className="text-[#d76737] shrink-0" />
              )}
            </div>
            <p className="text-[13px] text-white/50 mb-4">@{pending.inviter.username}</p>

            <p className="text-[14px] text-white/80 leading-relaxed mb-5">
              {pending.inviter.name} приглашает тебя в друзья в Winlog.
            </p>

            <div className="w-full flex flex-col gap-2">
              <button
                type="button"
                onClick={handleAccept}
                disabled={submitting}
                className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e17445] disabled:opacity-65 text-black font-bold text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Добавляем в друзья…</span>
                  </>
                ) : (
                  <>
                    <UserPlus size={15} />
                    <span>Принять приглашение и добавить в друзья</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDismiss}
                className="w-full h-10 rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.14] text-white/75 font-semibold text-[13px] transition-colors cursor-pointer"
              >
                Позже
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
