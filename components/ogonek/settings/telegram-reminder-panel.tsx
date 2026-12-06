'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  Check,
  ChevronDown,
  Clock,
  ExternalLink,
  Flame,
  Globe,
  Info,
  Loader2,
  RefreshCw,
  Send,
  Webhook,
} from 'lucide-react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import {
  normalizeTelegramPrefs,
  TELEGRAM_EVENT_PREF_OPTIONS,
  type TelegramPrefs,
} from '@/lib/ogonek/telegram-prefs'
import type { OgonekProfile } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { getSupabase } from '@/lib/supabase/client'
import { getProfile } from '@/lib/supabase/api'

const PRESET_TIMES = ['21:00', '22:00', '23:00'] as const
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Chisinau'
  } catch {
    return 'Europe/Chisinau'
  }
}

function parseTimeParts(raw?: string | null): { hour: string; minute: string } {
  if (typeof raw === 'string' && /^\d{1,2}:\d{2}$/.test(raw.trim())) {
    const [hRaw, mRaw] = raw.trim().split(':')
    const h = Math.min(23, Math.max(0, Number(hRaw)))
    const m = Math.min(59, Math.max(0, Number(mRaw)))
    return {
      hour: String(h).padStart(2, '0'),
      minute: String(m).padStart(2, '0'),
    }
  }
  return { hour: '21', minute: '00' }
}

type WebhookStatusInfo = {
  url: string
  pending_update_count: number
  last_error_message: string | null
  last_error_date: number | null
}

type Props = {
  profile: OgonekProfile
  onUpdateProfile?: (patch: Partial<OgonekProfile>) => void
  onNotify: (msg: string) => void
  soundEnabled?: boolean
}

export function TelegramReminderPanel({
  profile,
  onUpdateProfile,
  onNotify,
  soundEnabled = true,
}: Props) {
  const { state, loadProfileFromCloud } = useOgonekStore()
  const activeUserId = state.auth?.activeAccountId || null
  const isFounder = (profile.username || '').trim().toLowerCase() === 'cernavation'
  const botUsername = (
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || 'winlog_life_bot'
  )
    .replace(/^@+/, '')
    .trim()

  const [detectedTz, setDetectedTz] = useState<string>(profile.timezone || 'Europe/Chisinau')
  useEffect(() => {
    setDetectedTz(profile.timezone || detectBrowserTimezone())
  }, [profile.timezone])

  const initialParts = useMemo(
    () => parseTimeParts(profile.telegramReminderTime || profile.reminderTimes?.[0]),
    [profile.telegramReminderTime, profile.reminderTimes],
  )

  const [chatId, setChatId] = useState(profile.telegramChatId || '')
  const [telegramUsername, setTelegramUsername] = useState(profile.telegramUsername || '')
  const [hour, setHour] = useState(initialParts.hour)
  const [minute, setMinute] = useState(initialParts.minute)
  const [enabled, setEnabled] = useState<boolean>(
    typeof profile.telegramReminderEnabled === 'boolean'
      ? profile.telegramReminderEnabled
      : Boolean(profile.telegramChatId),
  )
  const [prefs, setPrefs] = useState<TelegramPrefs>(() =>
    normalizeTelegramPrefs(profile.telegramPrefs, profile.privacy),
  )

  const [manualOpen, setManualOpen] = useState(false)
  const [showChatIdGuide, setShowChatIdGuide] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [openingBot, setOpeningBot] = useState(false)
  const [awaitingAutoLink, setAwaitingAutoLink] = useState(false)
  const [testFeedback, setTestFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  )

  const [webhookLoading, setWebhookLoading] = useState(false)
  const [webhookSettingUp, setWebhookSettingUp] = useState(false)
  const [webhookInfo, setWebhookInfo] = useState<WebhookStatusInfo | null>(null)
  const [webhookError, setWebhookError] = useState<string | null>(null)

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const pollStopAtRef = useRef<number>(0)

  useEffect(() => {
    setChatId(profile.telegramChatId || '')
    setTelegramUsername(profile.telegramUsername || '')
    const parts = parseTimeParts(profile.telegramReminderTime || profile.reminderTimes?.[0])
    setHour(parts.hour)
    setMinute(parts.minute)
    setEnabled(
      typeof profile.telegramReminderEnabled === 'boolean'
        ? profile.telegramReminderEnabled
        : Boolean(profile.telegramChatId),
    )
    setPrefs(normalizeTelegramPrefs(profile.telegramPrefs, profile.privacy))
  }, [
    profile.telegramChatId,
    profile.telegramUsername,
    profile.telegramReminderTime,
    profile.reminderTimes,
    profile.telegramReminderEnabled,
    profile.telegramPrefs,
    profile.privacy,
  ])

  const stopAutoLinkPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
    setAwaitingAutoLink(false)
  }, [])

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current)
    }
  }, [])

  // Realtime-подхват привязки Telegram в profiles
  useEffect(() => {
    if (!activeUserId || !awaitingAutoLink) return
    const supabase = getSupabase()
    if (!supabase) return
    let channel: any = null
    try {
      channel = supabase
        .channel(`tg-link-${activeUserId}-${Date.now().toString(36)}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'profiles',
            filter: `id=eq.${activeUserId}`,
          },
          (payload: any) => {
            const nextChatId = String(payload?.new?.telegram_chat_id || '').trim()
            if (nextChatId) {
              setChatId(nextChatId)
              if (payload?.new?.telegram_username) {
                setTelegramUsername(String(payload.new.telegram_username))
              }
              setEnabled(true)
              stopAutoLinkPolling()
              void loadProfileFromCloud?.(activeUserId)
              playSuccess(soundEnabled)
              onNotify('Telegram-бот @winlog_life_bot успешно подключён!')
            }
          },
        )
        .subscribe()
    } catch {}
    return () => {
      if (channel) {
        try {
          void supabase.removeChannel(channel)
        } catch {}
      }
    }
  }, [activeUserId, awaitingAutoLink, loadProfileFromCloud, onNotify, soundEnabled, stopAutoLinkPolling])

  const selectedTime = `${hour}:${minute}`
  const isConnected = Boolean((profile.telegramChatId || chatId).trim())

  const persistSettings = async (override?: {
    chatId?: string | null
    time?: string
    enabled?: boolean
    prefs?: TelegramPrefs
    toastMsg?: string
  }) => {
    const nextChatId = (override?.chatId !== undefined ? override.chatId : chatId)?.trim() || null
    const nextTime = override?.time ?? selectedTime
    const nextEnabled = override?.enabled !== undefined ? override.enabled : enabled
    const nextPrefs = override?.prefs ?? prefs
    const browserTz = detectBrowserTimezone()

    setSaving(true)
    try {
      await onUpdateProfile?.({
        telegramChatId: nextChatId,
        telegramReminderTime: nextTime,
        telegramReminderEnabled: nextEnabled,
        telegramPrefs: nextPrefs,
        reminderTimes: [nextTime],
        timezone: browserTz,
      })
      setDetectedTz(browserTz)
      playSuccess(soundEnabled)
      onNotify(
        override?.toastMsg || `Напоминания Telegram сохранены (${nextTime}, ${browserTz})`,
      )
    } catch {
      onNotify('Не удалось сохранить настройки Telegram')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleCategory = (key: keyof TelegramPrefs) => {
    playClick(soundEnabled)
    const nextPrefs: TelegramPrefs = {
      ...prefs,
      [key]: !prefs[key],
      ...(key === 'dailyReminder' ? {} : {}),
    }
    setPrefs(nextPrefs)
    onUpdateProfile?.({
      telegramPrefs: nextPrefs,
    })
    onNotify('Настройки уведомлений Telegram обновлены')
  }

  const startAutoLinkPolling = useCallback(() => {
    if (!activeUserId) return
    if (pollTimerRef.current) clearInterval(pollTimerRef.current)
    setAwaitingAutoLink(true)
    pollStopAtRef.current = Date.now() + 120_000

    pollTimerRef.current = setInterval(async () => {
      if (Date.now() > pollStopAtRef.current) {
        stopAutoLinkPolling()
        return
      }
      try {
        const fresh = await getProfile(activeUserId)
        const remoteChatId = String(fresh?.telegram_chat_id || '').trim()
        if (remoteChatId && remoteChatId !== (profile.telegramChatId || '').trim()) {
          setChatId(remoteChatId)
          if (fresh?.telegram_username) setTelegramUsername(String(fresh.telegram_username))
          setEnabled(true)
          stopAutoLinkPolling()
          void loadProfileFromCloud?.(activeUserId)
          playSuccess(soundEnabled)
          onNotify('Telegram-бот @winlog_life_bot успешно подключён!')
        }
      } catch {}
    }, 3000)
  }, [activeUserId, loadProfileFromCloud, onNotify, profile.telegramChatId, soundEnabled, stopAutoLinkPolling])

  const handleOpenBot = async () => {
    playClick(soundEnabled)
    setOpeningBot(true)
    try {
      let targetUrl = `https://t.me/${botUsername}`
      if (activeUserId) {
        const res = await fetch('/api/telegram/link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: activeUserId }),
        })
        const data = await res.json().catch(() => ({}))
        if (data?.link) targetUrl = data.link
      }
      window.open(targetUrl, '_blank', 'noopener,noreferrer')
      startAutoLinkPolling()
      onNotify('Открой бота в Telegram и нажми /start — мы подхватим привязку автоматически')
    } catch {
      window.open(`https://t.me/${botUsername}`, '_blank', 'noopener,noreferrer')
    } finally {
      setOpeningBot(false)
    }
  }

  const handleSendTest = async () => {
    const cleanId = chatId.trim()
    if (!cleanId) {
      onNotify('Укажите ваш Telegram Chat ID')
      return
    }
    setTesting(true)
    setTestFeedback(null)
    playClick(soundEnabled)
    try {
      const res = await fetch('/api/telegram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: cleanId, userId: activeUserId }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.success) {
        playSuccess(soundEnabled)
        const okMsg = 'Тестовое сообщение отправлено в Telegram'
        setTestFeedback({ kind: 'success', text: okMsg })
        onNotify(okMsg)
      } else {
        const rawErr = String(data?.error || '')
        const isNotStarted =
          data?.code === 'telegram_start_required' ||
          /chat not found|bot was blocked by the user/i.test(rawErr)
        const msg = isNotStarted
          ? 'Бот ещё не может отправить сообщение: сначала нажми «Открыть бота в Telegram» и отправь /start в @winlog_life_bot, а затем нажми «Проверить связь».'
          : rawErr || 'Не удалось отправить сообщение в Telegram'
        setTestFeedback({ kind: 'error', text: msg })
        onNotify(msg)
      }
    } catch {
      const msg = 'Ошибка соединения с Telegram API'
      setTestFeedback({ kind: 'error', text: msg })
      onNotify(msg)
    } finally {
      setTesting(false)
    }
  }

  const getAuthToken = async (): Promise<string | null> => {
    try {
      const supabase = getSupabase()
      if (!supabase) return null
      const { data } = await supabase.auth.getSession()
      return data?.session?.access_token || null
    } catch {
      return null
    }
  }

  const loadWebhookInfo = useCallback(async () => {
    if (!isFounder) return
    setWebhookLoading(true)
    setWebhookError(null)
    try {
      const token = await getAuthToken()
      if (!token) return
      const res = await fetch('/api/telegram/setup', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.webhookInfo) {
        setWebhookInfo(data.webhookInfo)
      } else if (data?.error) {
        setWebhookError(String(data.error))
      }
    } catch {
      setWebhookError('Не удалось получить статус webhook')
    } finally {
      setWebhookLoading(false)
    }
  }, [isFounder])

  useEffect(() => {
    if (isFounder) {
      void loadWebhookInfo()
    }
  }, [isFounder, loadWebhookInfo])

  const handleSetupWebhook = async () => {
    playClick(soundEnabled)
    setWebhookSettingUp(true)
    setWebhookError(null)
    try {
      const token = await getAuthToken()
      if (!token) {
        setWebhookError('Требуется авторизованная сессия')
        return
      }
      const res = await fetch('/api/telegram/setup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.success) {
        if (data.webhookInfo) setWebhookInfo(data.webhookInfo)
        playSuccess(soundEnabled)
        onNotify('Webhook @winlog_life_bot активирован и команды обновлены!')
      } else {
        const errText = data?.webhookError || data?.error || 'Не удалось настроить webhook'
        setWebhookError(String(errText))
        onNotify(String(errText))
      }
    } catch {
      setWebhookError('Ошибка сети при настройке webhook')
      onNotify('Ошибка сети при настройке webhook')
    } finally {
      setWebhookSettingUp(false)
    }
  }

  return (
    <div className="flex flex-col gap-3.5" data-testid="telegram-bot-block">
      {/* ── Карточка 1: Подключение ───────────────────────────────────────── */}
      <div
        data-testid="telegram-connection-card"
        className="rounded-2xl border border-white/[0.1] bg-[#0a0a0d] p-4 flex flex-col gap-3.5"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Send size={15} className="text-[#d76737] shrink-0" />
              <h4 className="text-[14px] font-bold text-[#f4f4f6]">
                Подключение @{botUsername}
              </h4>
              {isConnected ? (
                <span
                  data-testid="telegram-status-badge"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-300"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Подключён</span>
                </span>
              ) : (
                <span
                  data-testid="telegram-status-badge"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/[0.04] border border-white/[0.1] text-white/70"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-white/40" />
                  <span>Не подключён</span>
                </span>
              )}
            </div>
            <p className="text-[12px] text-white/70 mt-1 leading-snug">
              {isConnected
                ? `Привязан${telegramUsername ? ` @${telegramUsername}` : ''} · Chat ID ${chatId || profile.telegramChatId}`
                : 'Подключи Telegram в 1 клик, чтобы получать мягкие напоминания и важные события Winlog.'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenBot}
            disabled={openingBot}
            data-testid="telegram-connect-btn"
            className="min-h-10 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-60 text-black text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            {openingBot ? (
              <Loader2 size={14} className="animate-spin text-black" />
            ) : (
              <ExternalLink size={14} className="text-black" />
            )}
            <span>
              {isConnected ? 'Открыть бота в Telegram' : 'Подключить в 1 клик (Открыть бота)'}
            </span>
          </button>
        </div>

        {awaitingAutoLink && (
          <div className="rounded-xl border border-[#d76737]/40 bg-[#d76737]/10 px-3.5 py-2 text-[12px] text-[#f4f4f6] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 min-w-0">
              <Loader2 size={13} className="animate-spin text-[#d76737] shrink-0" />
              <span className="truncate">Ожидаем нажатие /start в @winlog_life_bot…</span>
            </span>
            <button
              type="button"
              onClick={stopAutoLinkPolling}
              className="text-[11px] font-semibold text-white/70 hover:text-white cursor-pointer shrink-0"
            >
              Скрыть
            </button>
          </div>
        )}

        {/* Сворачиваемая строка: Ввести Chat ID вручную */}
        <div className="pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              setManualOpen((v) => !v)
            }}
            aria-expanded={manualOpen}
            data-testid="telegram-manual-toggle"
            className="w-full min-h-8 flex items-center justify-between text-left text-[12px] font-semibold text-white/75 hover:text-white transition-colors cursor-pointer"
          >
            <span>Ввести Chat ID вручную</span>
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 ${manualOpen ? 'rotate-180 text-[#d76737]' : ''}`}
            />
          </button>

          {manualOpen && (
            <div className="mt-3 flex flex-col gap-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 flex items-center gap-1.5 min-w-0">
                  <input
                    type="text"
                    value={chatId}
                    onChange={(e) => {
                      setChatId(e.target.value)
                      if (testFeedback) setTestFeedback(null)
                    }}
                    placeholder="Telegram Chat ID (например, 123456789)"
                    className="flex-1 min-w-0 h-10 rounded-xl bg-[#060608] border border-white/[0.1] focus:border-[#d76737] px-3.5 text-[13px] text-[#f4f4f6] placeholder:text-white/45 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      setShowChatIdGuide((v) => !v)
                    }}
                    aria-expanded={showChatIdGuide}
                    aria-label="Как получить Telegram Chat ID"
                    title="Как получить Chat ID"
                    data-testid="telegram-chat-id-info-btn"
                    className={`w-10 h-10 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                      showChatIdGuide
                        ? 'border-[#d76737]/70 bg-[#d76737]/15 text-[#d76737]'
                        : 'border-white/[0.1] bg-[#060608] hover:bg-white/[0.06] text-white/75 hover:text-white'
                    }`}
                  >
                    <Info size={15} />
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void persistSettings({
                        chatId: chatId.trim(),
                        toastMsg: 'Telegram Chat ID сохранён',
                      })
                    }
                    disabled={saving || !chatId.trim()}
                    className="h-10 px-4 rounded-xl bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-45 text-black text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Check size={13} className="text-black" />
                    <span>Сохранить</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendTest}
                    disabled={testing || !chatId.trim()}
                    className="h-10 px-4 rounded-xl border border-white/[0.1] bg-[#060608] hover:bg-white/[0.06] disabled:opacity-45 text-[#f4f4f6] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {testing ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                    <span>Проверить связь</span>
                  </button>
                </div>
              </div>

              {showChatIdGuide && (
                <div
                  data-testid="telegram-chat-id-guide"
                  className="rounded-xl border border-[#d76737]/35 bg-[#d76737]/[0.08] px-3.5 py-2.5 text-[12px] text-[#f4f4f6] leading-relaxed flex flex-col gap-1"
                >
                  <div>
                    1. Открой бота <span className="font-semibold text-[#d76737]">@winlog_life_bot</span> и нажми{' '}
                    <code className="px-1.5 py-0.5 rounded bg-black/40 text-white text-[11px]">/start</code> или{' '}
                    <code className="px-1.5 py-0.5 rounded bg-black/40 text-white text-[11px]">/id</code>.
                  </div>
                  <div>
                    2. Нажми на присланные цифры (скопируются в 1 тап), вставь сюда и нажми{' '}
                    <span className="font-semibold">«Проверить связь»</span>.
                  </div>
                </div>
              )}

              {testFeedback && (
                <div
                  data-testid="telegram-test-feedback"
                  className={`rounded-xl border px-3.5 py-2.5 text-[12px] leading-snug ${
                    testFeedback.kind === 'success'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-[#d76737]/45 bg-[#d76737]/10 text-[#f4f4f6]'
                  }`}
                >
                  {testFeedback.text}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Карточка 2: Ежедневное напоминание ────────────────────────────── */}
      <div
        data-testid="telegram-schedule-card"
        className="rounded-2xl border border-white/[0.1] bg-[#0a0a0d] p-4 flex flex-col gap-3.5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-[14px] font-bold text-[#f4f4f6] flex items-center gap-2">
              <Clock size={15} className="text-[#d76737] shrink-0" />
              <span>Ежедневное напоминание</span>
            </h4>
            <p className="text-[12px] text-white/70 mt-0.5 leading-snug">
              Пришлём мягкое напоминание с кнопками «Уже записал» и «Через 10/30 мин», только если день ещё не закрыт.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Включить ежедневные напоминания в Telegram"
            onClick={() => {
              const next = !enabled
              setEnabled(next)
              const nextPrefs = { ...prefs, dailyReminder: next }
              setPrefs(nextPrefs)
              void persistSettings({
                enabled: next,
                prefs: nextPrefs,
                toastMsg: next ? 'Ежедневные напоминания включены' : 'Ежедневные напоминания выключены',
              })
            }}
            className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
              enabled ? 'bg-[#d76737]' : 'bg-white/[0.08] border border-white/[0.12]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full transition-transform ${
                enabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-white/[0.08]">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.1] bg-[#060608] px-2.5 h-9">
              <select
                aria-label="Часы напоминания"
                value={hour}
                onChange={(e) => setHour(e.target.value)}
                className="bg-transparent text-[14px] font-bold text-[#f4f4f6] outline-none cursor-pointer tabular-nums"
              >
                {HOURS.map((h) => (
                  <option key={h} value={h} className="bg-[#0a0a0d] text-[#f4f4f6]">
                    {h}
                  </option>
                ))}
              </select>
              <span className="text-white/60 font-bold">:</span>
              <select
                aria-label="Минуты напоминания"
                value={minute}
                onChange={(e) => setMinute(e.target.value)}
                className="bg-transparent text-[14px] font-bold text-[#f4f4f6] outline-none cursor-pointer tabular-nums"
              >
                {MINUTES.map((m) => (
                  <option key={m} value={m} className="bg-[#0a0a0d] text-[#f4f4f6]">
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {PRESET_TIMES.map((preset) => {
                const active = selectedTime === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      const [ph, pm] = preset.split(':')
                      setHour(ph)
                      setMinute(pm)
                    }}
                    className={`h-9 px-3 rounded-full text-[12px] font-bold border transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#d76737] border-[#d76737] text-black'
                        : 'border-white/[0.1] bg-[#060608] text-[#f4f4f6] hover:border-white/[0.25]'
                    }`}
                  >
                    {preset}
                  </button>
                )
              })}
            </div>
          </div>

          <span className="text-[12px] text-white/70 inline-flex items-center gap-1.5">
            <Globe size={13} className="text-[#d76737] shrink-0" />
            <span>{detectedTz}</span>
          </span>
        </div>

        {/* Защита стрика в 23:00 */}
        <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-white/[0.08]">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#f4f4f6] flex items-center gap-1.5">
              <Flame size={14} className="text-[#d76737] shrink-0" />
              <span>Защита стрика за 1 час до полуночи (23:00)</span>
            </div>
            <p className="text-[12px] text-white/70 mt-0.5 leading-snug">
              Если в 23:00 день ещё не закрыт, пришлём короткое предупреждение не потерять серию.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={prefs.streakGuard}
            aria-label="Защита стрика за 1 час до полуночи (23:00)"
            onClick={() => handleToggleCategory('streakGuard')}
            className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
              prefs.streakGuard ? 'bg-[#d76737]' : 'bg-white/[0.08] border border-white/[0.12]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full transition-transform ${
                prefs.streakGuard ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
              }`}
            />
          </button>
        </div>

        <div className="pt-1 flex items-center justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void persistSettings()}
            data-testid="telegram-save-schedule-btn"
            className="h-9 px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-50 text-black text-[13px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {saving ? (
              <Loader2 size={13} className="animate-spin text-black" />
            ) : (
              <Check size={14} className="text-black" />
            )}
            <span>Сохранить</span>
          </button>
        </div>
      </div>

      {/* ── Карточка 3: Что присылать в Telegram ──────────────────────────── */}
      <div
        data-testid="telegram-events-card"
        className="rounded-2xl border border-white/[0.1] bg-[#0a0a0d] p-4 flex flex-col gap-3"
      >
        <div>
          <h4 className="text-[14px] font-bold text-[#f4f4f6] flex items-center gap-2">
            <Bell size={15} className="text-[#d76737] shrink-0" />
            <span>Что присылать в Telegram</span>
          </h4>
          <p className="text-[12px] text-white/70 mt-0.5 leading-snug">
            Выбери события Winlog, о которых бот будет сообщать прямо в Telegram.
          </p>
        </div>

        <div className="divide-y divide-white/[0.08]">
          {TELEGRAM_EVENT_PREF_OPTIONS.map((opt) => {
            const active = Boolean(prefs[opt.key])
            return (
              <div
                key={opt.key}
                className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#f4f4f6]">{opt.label}</div>
                  <div className="text-[12px] text-white/70 leading-snug">{opt.description}</div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  aria-label={opt.label}
                  data-testid={`telegram-pref-${opt.key}`}
                  onClick={() => handleToggleCategory(opt.key)}
                  className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
                    active ? 'bg-[#d76737]' : 'bg-white/[0.08] border border-white/[0.12]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full transition-transform ${
                      active ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                    }`}
                  />
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Только для основателя @cernavation: статус и активация webhook ──── */}
      {isFounder && (
        <div
          data-testid="telegram-founder-webhook-card"
          className="rounded-2xl border border-white/[0.1] bg-[#0a0a0d] p-4 flex flex-col gap-3"
        >
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-[#f4f4f6] flex items-center gap-2">
                <Webhook size={14} className="text-[#d76737] shrink-0" />
                <span>Webhook бота (только @cernavation)</span>
              </div>
              {webhookLoading ? (
                <div className="text-[12px] text-white/70 mt-1 flex items-center gap-1.5">
                  <Loader2 size={12} className="animate-spin" />
                  <span>Загружаем getWebhookInfo…</span>
                </div>
              ) : webhookInfo ? (
                <div className="text-[12px] text-white/70 mt-1 space-y-0.5 break-all">
                  <div>
                    URL:{' '}
                    <span className="text-[#f4f4f6] font-semibold">
                      {webhookInfo.url || 'не зарегистрирован'}
                    </span>
                  </div>
                  <div>
                    Ожидают доставки: <span className="text-[#f4f4f6]">{webhookInfo.pending_update_count}</span>
                    {webhookInfo.last_error_message
                      ? ` · Ошибка: ${webhookInfo.last_error_message}`
                      : ' · Ошибок нет'}
                  </div>
                </div>
              ) : (
                <div className="text-[12px] text-white/70 mt-1">
                  {webhookError || 'Статус webhook можно проверить и обновить кнопкой справа.'}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => void loadWebhookInfo()}
                disabled={webhookLoading}
                aria-label="Обновить статус webhook"
                className="h-9 w-9 rounded-full border border-white/[0.1] bg-[#060608] hover:bg-white/[0.06] text-white/80 inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <RefreshCw size={13} className={webhookLoading ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                onClick={() => void handleSetupWebhook()}
                disabled={webhookSettingUp}
                data-testid="telegram-setup-webhook-btn"
                className="h-9 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-50 text-black text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {webhookSettingUp ? (
                  <Loader2 size={13} className="animate-spin text-black" />
                ) : (
                  <Webhook size={13} className="text-black" />
                )}
                <span>Активировать / обновить webhook</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
