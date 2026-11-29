'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Check,
  Copy,
  Flame,
  Loader2,
  MessageCircle,
  UserPlus,
} from 'lucide-react'
import { resolveBrowserSession } from '@/lib/ogonek/client-session'
import { getInitials } from '@/lib/ogonek/initials'
import { buildChatUrl, buildProfilePath, ROUTE_PATHS } from '@/lib/ogonek/routes'
import {
  acceptInviteCodeApi,
  clearPendingInviteCode,
  fetchInviteInfo,
  savePendingInviteCode,
  writeTextToClipboard,
  type SafeInviterInfo,
} from '@/lib/ogonek/invite-client'
import { buildInviteUrl } from '@/lib/ogonek/profile-share'
import { playClick, playSuccess } from '@/lib/ogonek/sound'

interface Props {
  code: string
  initialInviter: SafeInviterInfo | null
}

function WinlogHeaderBrand() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-2 text-white hover:opacity-90 transition-opacity"
    >
      <Flame size={20} className="fill-[#d76737] text-[#d76737]" />
      <span className="text-[16px] font-bold tracking-tight text-white">Winlog</span>
    </Link>
  )
}

export function InviteClientCard({ code, initialInviter }: Props) {
  const router = useRouter()

  const [inviter, setInviter] = useState<SafeInviterInfo | null>(initialInviter)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isSelf, setIsSelf] = useState(false)
  const [isAlreadyFriend, setIsAlreadyFriend] = useState(false)
  const [isBlocked, setIsBlocked] = useState(false)
  const [isInvalidLink, setIsInvalidLink] = useState(!initialInviter)

  const [submitting, setSubmitting] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [copiedSelf, setCopiedSelf] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function resolveInviteState() {
      setCheckingAuth(true)
      try {
        const [session, info] = await Promise.all([
          resolveBrowserSession(),
          fetchInviteInfo(code),
        ])
        if (!active) return

        const signedIn = Boolean(session?.authenticated && session.userId)
        setIsAuthenticated(signedIn)

        if (!info.valid || !info.inviter) {
          setInviter(null)
          setIsInvalidLink(true)
          clearPendingInviteCode()
          return
        }

        setInviter(info.inviter)
        setIsInvalidLink(false)
        setIsSelf(Boolean(info.isSelf))
        setIsAlreadyFriend(Boolean(info.isAlreadyFriend))
        setIsBlocked(Boolean(info.isBlocked))

        if (!signedIn) {
          savePendingInviteCode(code)
        } else if (info.isSelf || info.isAlreadyFriend || info.isBlocked) {
          clearPendingInviteCode()
        }
      } catch {
        if (!active) return
        if (!initialInviter) {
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
  }, [code, initialInviter])

  const showToast = (msg: string) => {
    setToastMsg(msg)
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur))
    }, 3200)
  }

  const handleAcceptInvite = async () => {
    if (!inviter || submitting) return
    playClick(true)
    setSubmitting(true)
    setErrorMsg(null)

    const res = await acceptInviteCodeApi(code)
    if (!res.ok) {
      setSubmitting(false)
      if (res.isSelf) {
        setIsSelf(true)
        clearPendingInviteCode()
        return
      }
      setErrorMsg(res.error || 'Не удалось принять приглашение')
      return
    }

    clearPendingInviteCode()
    playSuccess(true)
    setAccepted(true)
    setIsAlreadyFriend(true)
    setSubmitting(false)
    showToast('Вы теперь друзья!')

    const targetId = res.friend?.id || inviter.id
    setTimeout(() => {
      router.push(buildChatUrl(targetId, { toast: 'friends_added' }))
    }, 550)
  }

  const handleCopySelfLink = async () => {
    playClick(true)
    const ok = await writeTextToClipboard(buildInviteUrl(code))
    if (ok) {
      playSuccess(true)
      setCopiedSelf(true)
      showToast('Ссылка-приглашение скопирована!')
      setTimeout(() => setCopiedSelf(false), 2200)
    }
  }

  const redirectPath = `/invite/${encodeURIComponent(code)}`

  return (
    <div className="relative">
      {toastMsg && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#0c0c0f] border border-white/[0.14] text-[13px] font-semibold text-white shadow-[0_12px_40px_rgba(0,0,0,0.85)] flex items-center gap-2">
          <Check size={15} className="text-[#d76737] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="rounded-3xl bg-[#060608] border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.9)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <WinlogHeaderBrand />
          <span className="text-[11px] font-medium text-white/45 tracking-wide">
            winlog.life
          </span>
        </div>

        <div className="p-6 sm:p-7 flex flex-col items-center text-center">
          {checkingAuth && !inviter && !isInvalidLink ? (
            <div className="py-12 flex flex-col items-center gap-3">
              <Loader2 size={28} className="text-[#d76737] animate-spin" />
              <p className="text-[13px] text-white/60">Проверяем приглашение…</p>
            </div>
          ) : isInvalidLink || !inviter ? (
            <>
              <div className="w-14 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.1] flex items-center justify-center mb-4">
                <AlertCircle size={26} className="text-[#d76737]" />
              </div>
              <h1 className="text-[20px] font-bold text-white tracking-tight mb-2">
                Ссылка недействительна или была обновлена
              </h1>
              <p className="text-[14px] text-white/60 leading-relaxed mb-6">
                Возможно, пользователь сбросил приглашение и создал новую ссылку. Попроси отправить актуальную.
              </p>
              <Link
                href={isAuthenticated ? '/app' : '/'}
                className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e17445] text-black font-bold text-[14px] flex items-center justify-center gap-2 transition-colors"
              >
                <span>Перейти в Winlog</span>
                <ArrowRight size={16} />
              </Link>
            </>
          ) : (
            <>
              <div className="relative mb-4">
                {inviter.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={inviter.avatar}
                    alt={inviter.name}
                    className="w-20 h-20 rounded-full object-cover border-2 border-white/[0.14]"
                  />
                ) : (
                  <div
                    className="w-20 h-20 rounded-full flex items-center justify-center text-black font-bold text-2xl border-2 border-white/[0.14]"
                    style={{ background: inviter.avatarColor || '#d76737' }}
                  >
                    {getInitials(inviter.name, inviter.username)}
                  </div>
                )}
              </div>

              <div className="inline-flex items-center gap-1.5 mb-1 max-w-full">
                <h1 className="text-[22px] font-bold text-white tracking-tight truncate">
                  {inviter.name}
                </h1>
                {inviter.verified && (
                  <BadgeCheck size={18} className="text-[#d76737] shrink-0" />
                )}
              </div>

              <p className="text-[14px] text-white/50 mb-4">@{inviter.username}</p>

              {isSelf ? (
                <>
                  <div className="w-full rounded-2xl bg-white/[0.03] border border-white/[0.1] px-4 py-3 mb-5">
                    <p className="text-[13px] font-semibold text-white mb-1">
                      Это твоя ссылка-приглашение
                    </p>
                    <p className="text-[12px] text-white/55">
                      Скопируй её и отправь человеку, чтобы он сразу добавился к тебе в друзья.
                    </p>
                  </div>

                  <div className="w-full flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={handleCopySelfLink}
                      className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e17445] text-black font-bold text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {copiedSelf ? <Check size={16} /> : <Copy size={16} />}
                      <span>{copiedSelf ? 'Скопировано!' : 'Скопировать ссылку'}</span>
                    </button>

                    <Link
                      href={ROUTE_PATHS.feed}
                      className="w-full h-11 rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.14] text-white/90 font-semibold text-[14px] flex items-center justify-center gap-2 transition-colors"
                    >
                      <span>Открыть Winlog</span>
                    </Link>
                  </div>
                </>
              ) : isBlocked ? (
                <>
                  <p className="text-[14px] text-white/60 leading-relaxed mb-6">
                    Приглашение недоступно из-за настроек приватности или блокировки.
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
                  <p className="text-[15px] text-white/80 leading-relaxed mb-6">
                    <span className="font-semibold text-white">{inviter.name}</span> приглашает тебя в друзья в Winlog.
                  </p>

                  {errorMsg && (
                    <div className="w-full mb-4 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-[13px] text-rose-300">
                      {errorMsg}
                    </div>
                  )}

                  {checkingAuth ? (
                    <div className="w-full h-11 rounded-full bg-white/[0.06] flex items-center justify-center gap-2 text-[13px] text-white/70">
                      <Loader2 size={16} className="animate-spin text-[#d76737]" />
                      <span>Проверяем статус дружбы…</span>
                    </div>
                  ) : isAlreadyFriend || accepted ? (
                    <div className="w-full flex flex-col gap-2.5">
                      <div className="w-full rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-[13px] font-semibold text-emerald-300 mb-1 flex items-center justify-center gap-1.5">
                        <Check size={15} />
                        <span>Вы теперь друзья!</span>
                      </div>
                      <Link
                        href={buildChatUrl(inviter.id, { toast: 'friends_added' })}
                        className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e17445] text-black font-bold text-[14px] flex items-center justify-center gap-2 transition-colors"
                      >
                        <MessageCircle size={16} />
                        <span>Открыть переписку</span>
                      </Link>
                      <Link
                        href={buildProfilePath(inviter.id, { username: inviter.username, toast: 'friends_added' })}
                        className="w-full h-11 rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.14] text-white/90 font-semibold text-[14px] flex items-center justify-center gap-2 transition-colors"
                      >
                        <span>Открыть профиль</span>
                      </Link>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleAcceptInvite}
                      disabled={submitting}
                      className="w-full h-12 rounded-full bg-[#d76737] hover:bg-[#e17445] disabled:opacity-65 text-black font-bold text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Добавляем в друзья…</span>
                        </>
                      ) : (
                        <>
                          <UserPlus size={16} />
                          <span>Принять приглашение и добавить в друзья</span>
                        </>
                      )}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p className="text-[15px] text-white/80 leading-relaxed mb-6">
                    <span className="font-semibold text-white">{inviter.name}</span> приглашает тебя в друзья в Winlog.
                  </p>

                  <div className="w-full flex flex-col gap-2.5">
                    <Link
                      href={`/register?redirect=${encodeURIComponent(redirectPath)}`}
                      onClick={() => savePendingInviteCode(code)}
                      className="w-full h-12 rounded-full bg-[#d76737] hover:bg-[#e17445] text-black font-bold text-[14px] flex items-center justify-center gap-2 transition-colors"
                    >
                      <UserPlus size={16} />
                      <span>Войти или создать аккаунт Winlog</span>
                    </Link>

                    <Link
                      href={`/login?redirect=${encodeURIComponent(redirectPath)}`}
                      onClick={() => savePendingInviteCode(code)}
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
