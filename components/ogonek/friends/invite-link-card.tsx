'use client'

import React, { useEffect, useState } from 'react'
import { Check, Copy, Link2, Loader2, RefreshCw } from 'lucide-react'
import { buildInviteUrl } from '@/lib/ogonek/profile-share'
import {
  ensureAndCopyMyInviteLink,
  fetchMyInviteCode,
  isValidInviteCodeClient,
  resetMyInviteCode,
} from '@/lib/ogonek/invite-client'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'

interface InviteLinkCardProps {
  onNotify?: (message: string) => void
  soundEnabled?: boolean
  compact?: boolean
  className?: string
}

export function InviteLinkCard({
  onNotify,
  soundEnabled = true,
  compact = false,
  className = '',
}: InviteLinkCardProps) {
  const { state, setProfileInviteCode } = useOgonekStore()
  const activeId = state.auth?.activeAccountId
  const isGuest =
    !state.auth?.signedIn ||
    !activeId ||
    activeId.startsWith('anon-') ||
    activeId.startsWith('acct-guest')

  const inviteCode = isValidInviteCodeClient(state.profile.inviteCode)
    ? String(state.profile.inviteCode).trim().toLowerCase()
    : null

  const [loadingCode, setLoadingCode] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [copied, setCopied] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (isGuest || inviteCode) return
    let cancelled = false
    setLoadingCode(true)
    setLoadError(null)

    fetchMyInviteCode()
      .then((res) => {
        if (cancelled) return
        if (res.ok && res.inviteCode) {
          setProfileInviteCode(res.inviteCode)
        } else if (res.error) {
          setLoadError(res.error)
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false)
      })

    return () => {
      cancelled = true
    }
  }, [isGuest, inviteCode, setProfileInviteCode])

  const inviteUrl = inviteCode ? buildInviteUrl(inviteCode) : null
  const displayUrl = inviteUrl
    ? inviteUrl.replace(/^https?:\/\//i, '')
    : 'winlog.life/invite/...'

  const handleCopy = async () => {
    if (isGuest) {
      onNotify?.('Войди в аккаунт Winlog, чтобы получить ссылку-приглашение')
      return
    }
    playClick(soundEnabled)
    setLoadError(null)
    const res = await ensureAndCopyMyInviteLink(inviteCode, (resolved) => {
      setProfileInviteCode(resolved)
    })
    if (res.ok) {
      setCopied(true)
      playSuccess(soundEnabled)
      onNotify?.('Ссылка-приглашение скопирована!')
      setTimeout(() => setCopied(false), 2200)
    } else if (res.error) {
      setLoadError(res.error)
      onNotify?.(res.error)
    }
  }

  const handleReset = async () => {
    if (isGuest || resetting) return
    playClick(soundEnabled)
    setResetting(true)
    setLoadError(null)

    const res = await resetMyInviteCode()
    setResetting(false)

    if (res.ok && res.inviteCode) {
      setProfileInviteCode(res.inviteCode)
      setCopied(false)
      playSuccess(soundEnabled)
      onNotify?.('Создана новая ссылка-приглашение. Старая больше не работает.')
    } else {
      const msg = res.error || 'Не удалось обновить ссылку-приглашение'
      setLoadError(msg)
      onNotify?.(msg)
    }
  }

  return (
    <div
      className={`rounded-2xl border border-white/[0.12] bg-[#060608] ${
        compact ? 'p-3.5' : 'p-4'
      } flex flex-col gap-3 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-white flex items-center gap-2">
            <Link2 size={15} className="text-[#d76737] shrink-0" />
            <span>Ссылка-приглашение в друзья</span>
          </h3>
          {!compact && (
            <p className="text-[12px] text-white/55 mt-1 leading-relaxed">
              Поделись персональной ссылкой с тем, кого хочешь добавить в друзья и открыть переписку.
              При сбросе старая ссылка перестаёт работать мгновенно.
            </p>
          )}
        </div>
      </div>

      {isGuest ? (
        <div className="rounded-xl border border-white/[0.08] bg-black px-3.5 py-2.5 text-[12px] text-white/60">
          Войди в аккаунт Winlog, чтобы получить персональную ссылку-приглашение.
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-black px-3.5 py-2.5">
            <span
              className="flex-1 min-w-0 truncate font-mono text-[13px] text-white/85"
              title={inviteUrl || undefined}
            >
              {loadingCode && !inviteCode ? 'Генерируем ссылку…' : displayUrl}
            </span>
            {loadingCode && !inviteCode && (
              <Loader2 size={14} className="text-[#d76737] animate-spin shrink-0" />
            )}
          </div>

          {loadError && (
            <p className="text-[12px] text-amber-400/90 leading-snug">{loadError}</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={loadingCode || resetting}
              className="flex-1 min-w-[165px] h-10 px-4 rounded-full bg-[#d76737] hover:bg-[#e17445] disabled:opacity-60 text-black text-[13px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? 'Скопировано!' : 'Скопировать ссылку'}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              disabled={loadingCode || resetting}
              className="h-10 px-4 rounded-full bg-black hover:bg-white/[0.06] disabled:opacity-60 border border-white/[0.16] text-white/90 text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw size={13} className={resetting ? 'animate-spin' : ''} />
              <span>{resetting ? 'Обновляем…' : 'Сбросить и создать новую'}</span>
            </button>
          </div>
        </>
      )}
    </div>
  )
}
