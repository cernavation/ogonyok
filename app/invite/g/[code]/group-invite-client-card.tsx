'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  ArrowRight,
  Check,
  Flame,
  Loader2,
  MessageCircle,
  Users,
} from 'lucide-react'
import { resolveBrowserSession } from '@/lib/ogonek/client-session'
import { buildGroupChatUrl, ROUTE_PATHS } from '@/lib/ogonek/routes'
import {
  clearPendingGroupInviteCode,
  fetchGroupInviteInfo,
  joinGroupByInviteCodeApi,
  savePendingGroupInviteCode,
  type SafeGroupInviteInfo,
} from '@/lib/ogonek/group-invite-client'
import { playClick, playSuccess } from '@/lib/ogonek/sound'

interface Props {
  code: string
  initialGroup: SafeGroupInviteInfo | null
}

function formatMembersLabel(count: number): string {
  const mod100 = count % 100
  const mod10 = count % 10
  if (mod100 >= 11 && mod100 <= 14) return `${count} участников`
  if (mod10 === 1) return `${count} участник`
  if (mod10 >= 2 && mod10 <= 4) return `${count} участника`
  return `${count} участников`
}

export function GroupInviteClientCard({ code, initialGroup }: Props) {
  const router = useRouter()

  const [group, setGroup] = useState<SafeGroupInviteInfo | null>(initialGroup)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isAlreadyMember, setIsAlreadyMember] = useState(false)
  const [isBlocked, setIsBlocked] = useState(false)
  const [isInvalidLink, setIsInvalidLink] = useState(!initialGroup)

  const [submitting, setSubmitting] = useState(false)
  const [joined, setJoined] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function resolveInviteState() {
      setCheckingAuth(true)
      try {
        const [session, info] = await Promise.all([
          resolveBrowserSession(),
          fetchGroupInviteInfo(code),
        ])
        if (!active) return

        const signedIn = Boolean(session?.authenticated && session.userId)
        setIsAuthenticated(signedIn)

        if (!info.valid || !info.group) {
          setGroup(null)
          setIsInvalidLink(true)
          clearPendingGroupInviteCode()
          return
        }

        setGroup(info.group)
        setIsInvalidLink(false)
        setIsAlreadyMember(Boolean(info.isAlreadyMember))
        setIsBlocked(Boolean(info.isBlocked))

        if (!signedIn) {
          savePendingGroupInviteCode(code)
        } else if (info.isAlreadyMember || info.isBlocked) {
          clearPendingGroupInviteCode()
        }
      } catch {
        if (!active) return
        if (!initialGroup) {
          setIsInvalidLink(true)
        }
      } finally {
        if (active) setCheckingAuth(false)
      }
    }

    void resolveInviteState()
    return () => {
      active = false
    }
  }, [code, initialGroup])

  const showToast = (msg: string) => {
    setToastMsg(msg)
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur))
    }, 3200)
  }

  const handleJoinGroup = async () => {
    if (!group || submitting) return
    playClick(true)
    setSubmitting(true)
    setErrorMsg(null)

    const res = await joinGroupByInviteCodeApi(code)
    if (!res.ok) {
      setSubmitting(false)
      setErrorMsg(res.error || 'Не удалось вступить в группу')
      return
    }

    clearPendingGroupInviteCode()
    playSuccess(true)
    setJoined(true)
    setIsAlreadyMember(true)
    if (res.group) {
      setGroup(res.group)
    }
    setSubmitting(false)
    showToast('Вы вступили в группу!')

    const targetGroupId = res.group?.id || group.id
    setTimeout(() => {
      router.push(buildGroupChatUrl(targetGroupId, 'group_joined'))
    }, 450)
  }

  const redirectPath = `/invite/g/${encodeURIComponent(code)}`

  return (
    <div className="relative">
      {toastMsg && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[var(--surface,#0a0a0c)] border border-[var(--border,rgba(255,255,255,0.14))] text-[13px] font-semibold text-[var(--text,#fff)] shadow-[0_12px_40px_rgba(0,0,0,0.45)] flex items-center gap-2">
          <Check size={15} className="text-[var(--accent,#d76737)] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="rounded-3xl bg-[#060608] border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.28)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-white hover:opacity-90 transition-opacity"
          >
            <Flame size={20} className="fill-[var(--accent,#d76737)] text-[var(--accent,#d76737)]" />
            <span className="text-[16px] font-bold tracking-tight text-white">Winlog</span>
          </Link>
          <span className="text-[11px] font-medium text-white/45 tracking-wide">
            Приглашение в группу
          </span>
        </div>

        <div className="p-6 sm:p-7 flex flex-col items-center text-center">
          {checkingAuth && !group && !isInvalidLink ? (
            <div className="py-12 flex flex-col items-center gap-3">
              <Loader2 size={28} className="text-[var(--accent,#d76737)] animate-spin" />
              <p className="text-[13px] text-white/60">Проверяем приглашение в группу…</p>
            </div>
          ) : isInvalidLink || !group ? (
            <>
              <div className="w-14 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.1] flex items-center justify-center mb-4">
                <AlertCircle size={26} className="text-[var(--accent,#d76737)]" />
              </div>
              <h1 className="text-[20px] font-bold text-white tracking-tight mb-2">
                Ссылка недействительна или была обновлена
              </h1>
              <p className="text-[14px] text-white/60 leading-relaxed mb-6">
                Возможно, администратор группы сбросил или отключил приглашение. Попроси отправить актуальную ссылку.
              </p>
              <Link
                href={isAuthenticated ? ROUTE_PATHS.messages : '/'}
                className="w-full h-11 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e17445)] text-[var(--accent-contrast,#000)] font-bold text-[14px] flex items-center justify-center gap-2 transition-colors"
              >
                <span>Перейти в Winlog</span>
                <ArrowRight size={16} />
              </Link>
            </>
          ) : (
            <>
              <div className="relative mb-4">
                {group.avatarImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={group.avatarImage}
                    alt={group.title}
                    className="w-20 h-20 rounded-full object-cover border-2 border-white/[0.14]"
                  />
                ) : (
                  <div
                    className="w-20 h-20 rounded-full flex items-center justify-center text-3xl border-2 border-white/[0.14]"
                    style={{ background: group.avatarColor || '#16181c' }}
                  >
                    {group.avatarEmoji || '👥'}
                  </div>
                )}
              </div>

              <h1 className="text-[22px] font-bold text-white tracking-tight max-w-full truncate mb-1">
                {group.title}
              </h1>

              <p className="text-[13px] text-white/55 mb-3 inline-flex items-center gap-1.5">
                <Users size={13} className="text-[var(--accent,#d76737)]" />
                <span>{formatMembersLabel(group.memberCount)}</span>
              </p>

              {group.description && (
                <p className="text-[13.5px] text-white/75 leading-relaxed mb-5 max-w-xs break-words">
                  {group.description}
                </p>
              )}

              {isBlocked ? (
                <>
                  <p className="text-[14px] text-white/60 leading-relaxed mb-6">
                    Вступление в группу недоступно из-за настроек приватности или блокировки.
                  </p>
                  <Link
                    href={ROUTE_PATHS.feed}
                    className="w-full h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.12] text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Вернуться в Winlog</span>
                  </Link>
                </>
              ) : isAuthenticated ? (
                <>
                  {!group.description && (
                    <p className="text-[14px] text-white/70 leading-relaxed mb-5">
                      Тебя приглашают вступить в групповой чат «{group.title}» в Winlog.
                    </p>
                  )}

                  {errorMsg && (
                    <div className="w-full mb-4 rounded-xl border border-[var(--danger,#f4212e)]/35 bg-[var(--danger-soft,rgba(244,33,46,0.12))] px-3.5 py-2.5 text-[13px] text-[var(--danger,#f4212e)]">
                      {errorMsg}
                    </div>
                  )}

                  {checkingAuth ? (
                    <div className="w-full h-11 rounded-full bg-white/[0.06] flex items-center justify-center gap-2 text-[13px] text-white/70">
                      <Loader2 size={16} className="animate-spin text-[var(--accent,#d76737)]" />
                      <span>Проверяем участие…</span>
                    </div>
                  ) : isAlreadyMember || joined ? (
                    <div className="w-full flex flex-col gap-2.5">
                      <div className="w-full rounded-xl border border-[var(--success,#00ba7c)]/30 bg-[var(--success-soft,rgba(0,186,124,0.12))] px-3.5 py-2 text-[13px] font-semibold text-[var(--success,#00ba7c)] mb-1 flex items-center justify-center gap-1.5">
                        <Check size={15} />
                        <span>{joined ? 'Вы вступили в группу!' : 'Вы уже в этой группе'}</span>
                      </div>
                      <Link
                        href={buildGroupChatUrl(group.id, joined ? 'group_joined' : undefined)}
                        className="w-full h-11 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e17445)] text-[var(--accent-contrast,#000)] font-bold text-[14px] flex items-center justify-center gap-2 transition-colors"
                      >
                        <MessageCircle size={16} />
                        <span>Открыть чат группы</span>
                      </Link>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleJoinGroup}
                      disabled={submitting}
                      className="w-full h-12 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e17445)] disabled:opacity-65 text-[var(--accent-contrast,#000)] font-bold text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Вступаем в группу…</span>
                        </>
                      ) : (
                        <>
                          <Users size={16} />
                          <span>Вступить в группу</span>
                        </>
                      )}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p className="text-[14px] text-white/75 leading-relaxed mb-6">
                    Войди в Winlog, чтобы вступить в группу «<span className="font-semibold text-white">{group.title}</span>».
                  </p>

                  <div className="w-full flex flex-col gap-2.5">
                    <Link
                      href={`/register?redirect=${encodeURIComponent(redirectPath)}`}
                      onClick={() => savePendingGroupInviteCode(code)}
                      className="w-full h-12 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e17445)] text-[var(--accent-contrast,#000)] font-bold text-[14px] flex items-center justify-center gap-2 transition-colors"
                    >
                      <Users size={16} />
                      <span>Войти или создать аккаунт Winlog</span>
                    </Link>

                    <Link
                      href={`/login?redirect=${encodeURIComponent(redirectPath)}`}
                      onClick={() => savePendingGroupInviteCode(code)}
                      className="w-full h-10 rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.14] text-white/85 font-semibold text-[13px] flex items-center justify-center transition-colors"
                    >
                      Уже есть аккаунт? Войти
                    </Link>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
