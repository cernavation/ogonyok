'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  CheckCheck,
  Inbox,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react'
import type { SupportInboxThread } from '@/app/api/admin/support-inbox/route'
import { safeImageSrc } from '@/lib/ogonek/safe-url'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { getSupabase } from '@/lib/supabase/client'
import { UserAvatar, VerifiedBadge } from '../ui'

type Props = {
  onUnreadChange?: (count: number) => void
  onOpenDirectChat: (user: SupportInboxThread['user']) => void
  onOpenPhoto?: (url: string) => void
  onNotify?: (msg: string) => void
  soundEnabled?: boolean
}

function formatInboxTime(iso: string): string {
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return d.toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

async function getAccessToken(): Promise<string | null> {
  try {
    const supabase = getSupabase()
    if (!supabase) return null
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token ?? null
  } catch {
    return null
  }
}

export function FounderSupportInbox({
  onUnreadChange,
  onOpenDirectChat,
  onOpenPhoto,
  onNotify,
  soundEnabled = true,
}: Props) {
  const [threads, setThreads] = useState<SupportInboxThread[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all')
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [sendingForUserId, setSendingForUserId] = useState<string | null>(null)

  const fetchInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      else setRefreshing(true)
      setErrorMsg(null)

      try {
        const token = await getAccessToken()
        if (!token) {
          setErrorMsg('Нет активной сессии')
          return
        }

        const res = await fetch('/api/admin/support-inbox', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        })
        const json = await res.json().catch(() => null)
        if (!res.ok || !json?.ok) {
          setErrorMsg(json?.error || 'Не удалось загрузить входящие обращения')
          return
        }

        const nextThreads = Array.isArray(json.threads)
          ? (json.threads as SupportInboxThread[])
          : []
        setThreads(nextThreads)
        onUnreadChange?.(Number(json.totalUnread || 0))

        setSelectedUserId((prev) => {
          if (prev && nextThreads.some((t) => t.userId === prev)) return prev
          const firstUnread = nextThreads.find((t) => t.unreadCount > 0)
          return firstUnread?.userId || nextThreads[0]?.userId || null
        })
      } catch {
        setErrorMsg('Ошибка сети при загрузке входящих')
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [onUnreadChange],
  )

  useEffect(() => {
    void fetchInbox(false)
  }, [fetchInbox])

  const markThreadRead = useCallback(
    async (targetUserId: string) => {
      setThreads((prev) => {
        const next = prev.map((t) =>
          t.userId === targetUserId
            ? {
                ...t,
                unreadCount: 0,
                messages: t.messages.map((m) => ({ ...m, founderRead: true })),
              }
            : t,
        )
        const total = next.reduce((acc, t) => acc + t.unreadCount, 0)
        onUnreadChange?.(total)
        return next
      })

      try {
        const token = await getAccessToken()
        if (!token) return
        await fetch('/api/admin/support-inbox', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'mark_read', targetUserId }),
        })
      } catch {}
    },
    [onUnreadChange],
  )

  const handleSelectThread = (thread: SupportInboxThread) => {
    playClick(soundEnabled)
    const willOpen = selectedUserId !== thread.userId
    setSelectedUserId(willOpen ? thread.userId : null)
    if (willOpen && thread.unreadCount > 0) {
      void markThreadRead(thread.userId)
    }
  }

  const handleSendReply = async (thread: SupportInboxThread) => {
    const draft = (replyDrafts[thread.userId] || '').trim()
    if (!draft || sendingForUserId) return

    playClick(soundEnabled)
    setSendingForUserId(thread.userId)

    try {
      const token = await getAccessToken()
      if (!token) {
        onNotify?.('Требуется авторизация')
        return
      }

      const res = await fetch('/api/admin/support-inbox/reply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetUserId: thread.userId,
          text: draft,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok || !json?.message) {
        onNotify?.(json?.error || 'Не удалось отправить ответ')
        return
      }

      playSuccess(soundEnabled)
      setReplyDrafts((prev) => ({ ...prev, [thread.userId]: '' }))
      setThreads((prev) => {
        const next = prev.map((t) =>
          t.userId === thread.userId
            ? {
                ...t,
                unreadCount: 0,
                lastMessageAt: json.message.createdAtISO,
                messages: [
                  ...t.messages.map((m) => ({ ...m, founderRead: true })),
                  json.message,
                ],
              }
            : t,
        )
        const total = next.reduce((acc, t) => acc + t.unreadCount, 0)
        onUnreadChange?.(total)
        return next
      })
      onNotify?.(`Ответ от Winlog отправлен @${thread.user.username} ✓`)
    } finally {
      setSendingForUserId(null)
    }
  }

  const visibleThreads =
    filterMode === 'unread' ? threads.filter((t) => t.unreadCount > 0) : threads
  const totalUnread = threads.reduce((acc, t) => acc + t.unreadCount, 0)

  return (
    <div
      data-testid="founder-support-inbox"
      className="w-full max-w-[820px] mx-auto flex flex-col gap-3 pb-4 text-white"
    >
      {/* Шапка входящих */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.12] bg-[#0d0d11] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-full bg-[#d76737]/15 border border-[#d76737]/30 flex items-center justify-center text-[#d76737] shrink-0">
            <Inbox size={15} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-white leading-tight">
              Обращения в официальный чат Winlog
            </p>
            <p className="text-[11px] text-white/50 truncate">
              {totalUnread > 0
                ? `${totalUnread} непрочитанных от пользователей`
                : `Всего диалогов: ${threads.length}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex rounded-full border border-white/[0.1] bg-[#060608] p-0.5">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                filterMode === 'all' ? 'bg-[#d76737] text-black' : 'text-white/60 hover:text-white'
              }`}
            >
              Все ({threads.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unread')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                filterMode === 'unread' ? 'bg-[#d76737] text-black' : 'text-white/60 hover:text-white'
              }`}
            >
              Новые ({totalUnread})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchInbox(true)}
            disabled={refreshing}
            aria-label="Обновить входящие"
            className="w-8 h-8 rounded-full border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.1] flex items-center justify-center text-white/70 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin text-[#d76737]' : ''} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-8 flex items-center justify-center gap-2 text-[13px] text-white/55">
          <Loader2 size={16} className="animate-spin text-[#d76737]" />
          <span>Загружаем обращения пользователей…</span>
        </div>
      ) : errorMsg ? (
        <div className="rounded-2xl border border-red-500/35 bg-red-500/10 p-4 text-[13px] text-red-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchInbox(false)}
            className="rounded-full bg-white/10 hover:bg-white/20 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
          >
            Повторить
          </button>
        </div>
      ) : visibleThreads.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-8 text-center space-y-2">
          <Inbox size={26} className="mx-auto text-white/30" />
          <p className="text-[14px] font-semibold text-white">
            {filterMode === 'unread' ? 'Непрочитанных обращений нет' : 'Пока нет обращений в Winlog'}
          </p>
          <p className="text-[12px] text-white/50">
            Как только кто-то напишет в официальный чат, сообщение сразу появится здесь.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {visibleThreads.map((thread) => {
            const isExpanded = selectedUserId === thread.userId
            const lastMsg = thread.messages[thread.messages.length - 1]
            const draft = replyDrafts[thread.userId] || ''
            const isSending = sendingForUserId === thread.userId

            return (
              <div
                key={thread.userId}
                data-testid={`founder-inbox-thread-${thread.user.username}`}
                className={`rounded-2xl border transition-colors bg-[#0d0d11] overflow-hidden ${
                  thread.unreadCount > 0
                    ? 'border-[#d76737]/50'
                    : 'border-white/[0.12]'
                }`}
              >
                {/* Заголовок диалога */}
                <button
                  type="button"
                  onClick={() => handleSelectThread(thread)}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <UserAvatar
                      src={thread.user.avatar}
                      name={thread.user.displayName}
                      username={thread.user.username}
                      avatarColor={thread.user.avatarColor}
                      size={40}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-semibold text-[14px] text-white">
                          {thread.user.displayName}
                        </span>
                        {thread.user.verified && <VerifiedBadge size="xs" />}
                        <span className="truncate text-[12px] text-white/45">
                          @{thread.user.username}
                        </span>
                      </div>
                      <p className="truncate text-[12px] text-white/60 mt-0.5">
                        {lastMsg
                          ? `${lastMsg.sender === 'priday' ? 'Winlog: ' : ''}${
                              lastMsg.text || (lastMsg.mediaUrl ? '📎 Вложение' : '')
                            }`
                          : 'Нет сообщений'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-[11px] text-white/40 whitespace-nowrap">
                      {formatInboxTime(thread.lastMessageAt)}
                    </span>
                    {thread.unreadCount > 0 ? (
                      <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#d76737] text-black text-[11px] font-bold tabular-nums">
                        {thread.unreadCount}
                      </span>
                    ) : (
                      <CheckCheck size={14} className="text-white/35" />
                    )}
                  </div>
                </button>

                {/* Переписка и быстрый ответ */}
                {isExpanded && (
                  <div className="border-t border-white/[0.08] bg-[#060608] p-3.5 space-y-3">
                    <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
                      {thread.messages.map((msg) => {
                        const isFromUser = msg.sender === 'user'
                        const previewSrc = msg.mediaUrl ? safeImageSrc(msg.mediaUrl, '') : ''
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isFromUser ? 'items-start' : 'items-end'}`}
                          >
                            <div
                              className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed break-words ${
                                isFromUser
                                  ? 'bg-[#121218] border border-white/[0.1] text-white'
                                  : 'bg-[#d76737]/15 border border-[#d76737]/35 text-white'
                              }`}
                            >
                              {!isFromUser && (
                                <div className="flex items-center gap-1 text-[10px] font-semibold text-[#d76737] mb-0.5">
                                  <Sparkles size={10} />
                                  <span>{msg.isAutoReply ? 'Автоответ Winlog' : 'Ответ Winlog'}</span>
                                </div>
                              )}
                              {previewSrc && (
                                <button
                                  type="button"
                                  onClick={() => onOpenPhoto?.(previewSrc)}
                                  className="block mb-1.5 rounded-xl overflow-hidden border border-white/[0.12] cursor-pointer"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={previewSrc}
                                    alt="Вложение"
                                    className="max-h-40 w-auto object-cover"
                                  />
                                </button>
                              )}
                              {msg.text && <p className="whitespace-pre-wrap">{msg.text}</p>}
                            </div>
                            <span className="text-[10px] text-white/35 mt-0.5 px-1">
                              {formatInboxTime(msg.createdAtISO)}
                            </span>
                          </div>
                        )
                      })}
                    </div>

                    {/* Форма быстрого ответа от Winlog + переход в ЛС */}
                    <div className="space-y-2 pt-1 border-t border-white/[0.08]">
                      <textarea
                        rows={2}
                        data-testid={`founder-inbox-reply-input-${thread.user.username}`}
                        value={draft}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [thread.userId]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault()
                            void handleSendReply(thread)
                          }
                        }}
                        placeholder={`Ответить @${thread.user.username} от имени Winlog…`}
                        className="w-full rounded-xl border border-white/[0.12] bg-[#0d0d11] px-3 py-2 text-[13px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#d76737] resize-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          data-testid={`founder-inbox-dm-${thread.user.username}`}
                          onClick={() => {
                            playClick(soundEnabled)
                            onOpenDirectChat(thread.user)
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] px-3.5 py-2 text-[12px] font-medium text-white transition-colors cursor-pointer"
                        >
                          <MessageCircle size={13} />
                          <span>Открыть ЛС с пользователем</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`founder-inbox-send-${thread.user.username}`}
                          disabled={!draft.trim() || isSending}
                          onClick={() => void handleSendReply(thread)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black font-semibold text-[12px] px-4 py-2 transition-colors cursor-pointer disabled:opacity-45"
                        >
                          {isSending ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Send size={13} />
                          )}
                          <span>Ответить от Winlog</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
