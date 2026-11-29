'use client'

import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ban, Clock, Loader2, MessageSquarePlus, Send, X } from 'lucide-react'
import {
  sendMessageRequestApi,
} from '@/lib/ogonek/message-requests-client'
import type { MessageRequestStatus } from '@/lib/ogonek/privacy'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { UserAvatar, VerifiedBadge } from '../ui'

export interface MessageRequestTargetUser {
  id: string
  name: string
  username: string
  avatarUrl?: string | null
  avatarColor?: string | null
  verified?: boolean
}

interface Props {
  isOpen: boolean
  targetUser: MessageRequestTargetUser | null
  existingStatus?: MessageRequestStatus
  isBlocked?: boolean
  onClose: () => void
  onOpenDirectChat?: (userId: string) => void
  onSent?: (mode: 'direct' | 'pending') => void
  onNotify: (message: string) => void
  soundEnabled?: boolean
}

export function MessageRequestModal({
  isOpen,
  targetUser,
  existingStatus = 'none',
  isBlocked = false,
  onClose,
  onOpenDirectChat,
  onSent,
  onNotify,
  soundEnabled = true,
}: Props) {
  const [introText, setIntroText] = useState('')
  const [sending, setSending] = useState(false)
  const [localPending, setLocalPending] = useState(existingStatus === 'pending')
  const [localBlocked, setLocalBlocked] = useState(isBlocked)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return
    setIntroText('')
    setErrorMsg(null)
    setSending(false)
    setLocalPending(existingStatus === 'pending')
    setLocalBlocked(isBlocked)
  }, [isOpen, targetUser?.id, existingStatus, isBlocked])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, sending, onClose])

  if (!isOpen || !targetUser || typeof document === 'undefined') return null

  const firstName = targetUser.name?.trim() || `@${targetUser.username}`
  const isPending = localPending || existingStatus === 'pending'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending || isPending || localBlocked) return
    const clean = introText.trim()
    if (!clean) {
      setErrorMsg('Напиши короткое приветственное сообщение')
      return
    }

    playClick(soundEnabled)
    setSending(true)
    setErrorMsg(null)

    const res = await sendMessageRequestApi(targetUser.id, clean)
    setSending(false)

    if (!res.ok) {
      if (res.blocked) {
        setLocalBlocked(true)
        setErrorMsg('Пользователь недоступен')
        return
      }
      if (res.pending) {
        setLocalPending(true)
        setErrorMsg(null)
        onNotify('Запрос отправлен · ждём ответа')
        return
      }
      setErrorMsg(res.error || 'Не удалось отправить запрос на переписку')
      return
    }

    playSuccess(soundEnabled)
    if (res.mode === 'direct') {
      onNotify('Диалог открыт!')
      onSent?.('direct')
      onClose()
      onOpenDirectChat?.(targetUser.id)
      return
    }

    setLocalPending(true)
    onNotify('Запрос на переписку отправлен!')
    onSent?.('pending')
    onClose()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/85 backdrop-blur-[4px]"
      onClick={() => {
        if (!sending) onClose()
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Запрос на переписку для ${firstName}`}
        className="w-full max-w-md rounded-2xl bg-[#060608] border border-white/[0.14] p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.95)] text-white relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={sending}
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          aria-label="Закрыть"
        >
          <X size={17} />
        </button>

        <div className="flex items-center gap-3 mb-4 pr-8">
          <UserAvatar
            avatarUrl={targetUser.avatarUrl}
            avatarColor={targetUser.avatarColor || '#d76737'}
            displayName={targetUser.name}
            username={targetUser.username}
            size={48}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-[17px] font-bold text-white truncate">{firstName}</h2>
              {targetUser.verified && <VerifiedBadge size="xs" />}
            </div>
            <p className="text-[13px] text-white/50 truncate">@{targetUser.username}</p>
          </div>
        </div>

        {localBlocked ? (
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.1] p-4 flex flex-col items-center text-center gap-2.5">
            <Ban size={22} className="text-white/50" />
            <p className="text-[14px] font-semibold text-white">Пользователь недоступен</p>
            <p className="text-[12px] text-white/55">
              Отправка запросов на переписку и сообщений ограничена настройками блокировки.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 px-5 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-white text-[13px] font-semibold cursor-pointer transition-colors"
            >
              Закрыть
            </button>
          </div>
        ) : isPending ? (
          <div className="rounded-xl bg-[#d76737]/10 border border-[#d76737]/30 p-4 flex flex-col items-center text-center gap-2.5">
            <Clock size={22} className="text-[#d76737]" />
            <p className="text-[14px] font-bold text-white">Запрос отправлен · ждём ответа</p>
            <p className="text-[12.5px] text-white/65 leading-relaxed">
              Как только {firstName} одобрит твой запрос, у вас откроется полноценный личный чат.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 px-5 h-9 rounded-full bg-black border border-white/[0.14] hover:bg-white/[0.06] text-white text-[13px] font-semibold cursor-pointer transition-colors"
            >
              Понятно
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 text-[13px] text-white/75 leading-relaxed flex items-start gap-2.5">
              <MessageSquarePlus size={16} className="text-[#d76737] shrink-0 mt-0.5" />
              <span>
                У <span className="font-semibold text-white">{firstName}</span> ограничены входящие
                сообщения. Отправь запрос на переписку — после одобрения вы сможете общаться
                свободно.
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="message-request-intro"
                className="text-[12px] font-semibold text-white/60"
              >
                Первое сообщение
              </label>
              <textarea
                id="message-request-intro"
                rows={3}
                maxLength={32768}
                value={introText}
                onChange={(e) => {
                  setIntroText(e.target.value)
                  if (errorMsg) setErrorMsg(null)
                }}
                placeholder="Например: Привет, это Лёша!"
                className="w-full rounded-xl bg-black border border-white/[0.14] focus:border-[#d76737] px-3.5 py-2.5 text-[15px] sm:text-[14px] text-white placeholder:text-white/30 outline-none resize-none max-h-[180px] overflow-y-auto transition-colors"
                autoFocus
              />
              <div className="flex items-center justify-between text-[11px] text-white/40">
                <span>После принятия сообщение появится в чате первым</span>
                <span>{introText.length}/32768</span>
              </div>
            </div>

            {errorMsg && (
              <p className="text-[12.5px] text-red-400 font-medium">{errorMsg}</p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={sending}
                className="h-10 px-4 rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.14] text-white/80 text-[13px] font-semibold cursor-pointer transition-colors"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={sending || !introText.trim()}
                className="flex-1 h-10 px-5 rounded-full bg-[#d76737] hover:bg-[#e17445] disabled:opacity-55 text-black text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {sending ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Отправляем…</span>
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>Отправить запрос</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  )
}
