'use client'

import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowLeft, Check, Loader2, MessageSquare, ShieldAlert, X } from 'lucide-react'
import {
  acceptMessageRequestApi,
  rejectMessageRequestApi,
  type IncomingMessageRequestItem,
  type MessageRequestPeer,
} from '@/lib/ogonek/message-requests-client'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { buildProfilePath } from '@/lib/ogonek/routes'
import { ChatAvatar } from './chat-avatar'
import { VerifiedBadge } from '../ui'

interface Props {
  request: IncomingMessageRequestItem
  onBack?: () => void
  onOpenProfile?: (userId: string) => void
  onAccepted: (peerId: string, peer: MessageRequestPeer, introMessage?: any) => void
  onRejected: (blockedUserId: string) => void
  onNotify: (message: string) => void
  soundEnabled?: boolean
}

export function MessageRequestPane({
  request,
  onBack,
  onOpenProfile,
  onAccepted,
  onRejected,
  onNotify,
  soundEnabled = true,
}: Props) {
  const [accepting, setAccepting] = useState(false)
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false)
  const [rejecting, setRejecting] = useState(false)

  const peer = request?.peer ?? {
    id: request?.senderId || '',
    name: 'Пользователь',
    username: 'user',
    avatarUrl: null,
    avatarColor: '#d76737',
    verified: false,
  }

  const handleOpenSenderProfile = () => {
    playClick(soundEnabled)
    if (onOpenProfile) {
      onOpenProfile(request.senderId)
      return
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ogonek:navigate-view', {
          detail: {
            view: 'profile',
            userId: request.senderId,
            username: peer.username,
            url: buildProfilePath(request.senderId, { username: peer.username }),
          },
        })
      )
    }
  }

  const handleAccept = async () => {
    if (accepting || rejecting) return
    playClick(soundEnabled)
    setAccepting(true)
    const res = await acceptMessageRequestApi(request.id)
    setAccepting(false)
    if (!res.ok) {
      onNotify(res.error || 'Не удалось принять запрос')
      return
    }
    playSuccess(soundEnabled)
    onNotify('Запрос принят! Переписка открыта.')
    onAccepted(
      res.peerId || request.senderId,
      res.peer || request.peer,
      res.introMessage
    )
  }

  const handleConfirmReject = async () => {
    if (rejecting || accepting) return
    playClick(soundEnabled)
    setRejecting(true)
    const res = await rejectMessageRequestApi(request.id, request.senderId)
    setRejecting(false)
    if (!res.ok) {
      onNotify(res.error || 'Не удалось отклонить запрос')
      return
    }
    setRejectConfirmOpen(false)
    onNotify('Запрос отклонён, пользователь добавлен в чёрный список')
    onRejected(res.blockedUserId || request.senderId)
  }

  const createdLabel = (() => {
    try {
      return new Date(request.createdAt).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return ''
    }
  })()

  return (
    <div className="w-full h-full flex flex-col bg-[#060608] text-white min-w-0 relative">
      {/* Header */}
      <header className="h-[64px] px-3.5 sm:px-5 border-b border-white/[0.1] flex items-center justify-between gap-3 shrink-0 bg-[#060608]">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
              aria-label="Назад к списку чатов"
            >
              <ArrowLeft size={20} />
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenSenderProfile}
            className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition-opacity cursor-pointer"
          >
            <ChatAvatar
              friendId={request.senderId}
              fallbackAvatar={peer.avatarUrl}
              fallbackName={peer.name}
              size={40}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[15px] font-bold text-white truncate">
                  {peer.name}
                </span>
                {peer.verified && <VerifiedBadge size="xs" />}
              </div>
              <p className="text-[12px] text-white/50 truncate">
                @{peer.username} · Запрос на переписку
              </p>
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenSenderProfile}
          className="px-3 h-8 rounded-full border border-white/[0.14] bg-black hover:bg-white/[0.06] text-[12px] font-semibold text-white/80 shrink-0 cursor-pointer transition-colors"
        >
          Профиль
        </button>
      </header>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col justify-between gap-6">
        <div className="max-w-xl mx-auto w-full flex flex-col gap-4 pt-2">
          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] px-4 py-3 text-[13px] text-white/70 flex items-start gap-2.5 leading-relaxed">
            <MessageSquare size={16} className="text-[#d76737] shrink-0 mt-0.5" />
            <span>
              <span className="font-semibold text-white">{peer.name}</span> хочет начать
              с тобой переписку. Прими запрос, чтобы открыть обычный чат — отклонение заблокирует
              этого пользователя.
            </span>
          </div>

          <div className="flex items-end gap-2.5">
            <button
              type="button"
              onClick={handleOpenSenderProfile}
              className="shrink-0 cursor-pointer"
              aria-label={`Открыть профиль ${peer.name}`}
            >
              <ChatAvatar
                friendId={request.senderId}
                fallbackAvatar={peer.avatarUrl}
                fallbackName={peer.name}
                size={34}
              />
            </button>
            <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-[#121216] border border-white/[0.12] px-4 py-3 shadow-sm">
              <p className="text-[15px] text-white leading-relaxed whitespace-pre-wrap break-words">
                {request.introText || 'Привет! Хочу пообщаться в Winlog.'}
              </p>
              {createdLabel && (
                <p className="text-[11px] text-white/40 mt-1.5">{createdLabel}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom decision bar */}
      <footer className="p-4 sm:p-5 border-t border-white/[0.1] bg-[#060608] shrink-0">
        <div className="max-w-xl mx-auto rounded-2xl border border-white/[0.12] bg-black p-4 flex flex-col gap-3">
          <p className="text-[13px] text-white/70 text-center">
            Разрешить <span className="font-semibold text-white">{peer.name}</span> писать
            тебе в личные сообщения?
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setRejectConfirmOpen(true)
              }}
              disabled={accepting || rejecting}
              className="flex-1 h-11 rounded-full bg-white/[0.06] hover:bg-red-500/15 text-red-400 border border-red-500/25 font-semibold text-[14px] flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <X size={16} />
              <span>Отклонить</span>
            </button>

            <button
              type="button"
              onClick={handleAccept}
              disabled={accepting || rejecting}
              className="flex-1 h-11 rounded-full bg-[#d76737] hover:bg-[#e17445] text-black font-semibold text-[14px] flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-55"
            >
              {accepting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Принимаем…</span>
                </>
              ) : (
                <>
                  <Check size={16} />
                  <span>Принять</span>
                </>
              )}
            </button>
          </div>
        </div>
      </footer>

      {/* Confirmation dialog on Reject -> Block */}
      {rejectConfirmOpen && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/85 backdrop-blur-[4px]"
            onClick={() => {
              if (!rejecting) setRejectConfirmOpen(false)
            }}
            role="presentation"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Отклонить запрос и заблокировать?"
              className="w-full max-w-[420px] rounded-2xl bg-[#060608] border border-white/[0.14] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.95)] text-white flex flex-col gap-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
                  <ShieldAlert size={20} />
                </div>
                <h3 className="text-[17px] font-bold text-white leading-snug">
                  Отклонить запрос и заблокировать?
                </h3>
              </div>

              <p className="text-[13.5px] text-white/75 leading-relaxed">
                Если ты нажмёшь «Отклонить», этот пользователь попадёт в список заблокированных и
                больше не сможет отправлять тебе запросы и сообщения. При необходимости ты всегда
                сможешь разблокировать его в Настройках.
              </p>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setRejectConfirmOpen(false)}
                  disabled={rejecting}
                  className="px-5 h-10.5 min-h-[42px] rounded-full bg-black hover:bg-white/[0.06] border border-white/[0.16] text-white/85 text-[13px] font-semibold cursor-pointer transition-colors shrink-0"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReject}
                  disabled={rejecting}
                  className="flex-1 min-h-[42px] px-4 rounded-full bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white text-[13px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  {rejecting ? (
                    <Loader2 size={14} className="animate-spin shrink-0" />
                  ) : (
                    <AlertTriangle size={14} className="shrink-0" />
                  )}
                  <span>{rejecting ? 'Блокируем…' : 'Отклонить и заблокировать'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
