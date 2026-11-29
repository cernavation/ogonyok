'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Check, Clock, ExternalLink, Globe, Info, Loader2, Send } from 'lucide-react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { OgonekProfile } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'

const PRESET_TIMES = ['09:00', '14:00', '21:00']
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
  const { state } = useOgonekStore()
  const activeUserId = state.auth?.activeAccountId

  const envBotUsername = (process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || '').replace(/^@/, '').trim()
  const [detectedTz, setDetectedTz] = useState<string>(profile.timezone || 'Europe/Chisinau')

  useEffect(() => {
    const browserTz = detectBrowserTimezone()
    setDetectedTz(profile.timezone || browserTz)
  }, [profile.timezone])

  const initialParts = useMemo(
    () => parseTimeParts(profile.telegramReminderTime || profile.reminderTimes?.[0]),
    [profile.telegramReminderTime, profile.reminderTimes]
  )

  const [chatId, setChatId] = useState(profile.telegramChatId || '')
  const [hour, setHour] = useState(initialParts.hour)
  const [minute, setMinute] = useState(initialParts.minute)
  const [enabled, setEnabled] = useState<boolean>(
    typeof profile.telegramReminderEnabled === 'boolean'
      ? profile.telegramReminderEnabled
      : Boolean(profile.telegramChatId)
  )
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [openingBot, setOpeningBot] = useState(false)
  const [showChatIdGuide, setShowChatIdGuide] = useState(false)
  const [testFeedback, setTestFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    setChatId(profile.telegramChatId || '')
    const parts = parseTimeParts(profile.telegramReminderTime || profile.reminderTimes?.[0])
    setHour(parts.hour)
    setMinute(parts.minute)
    setEnabled(
      typeof profile.telegramReminderEnabled === 'boolean'
        ? profile.telegramReminderEnabled
        : Boolean(profile.telegramChatId)
    )
  }, [profile.telegramChatId, profile.telegramReminderTime, profile.reminderTimes, profile.telegramReminderEnabled])

  const selectedTime = `${hour}:${minute}`

  const persistReminderSettings = async (override?: {
    chatId?: string | null
    time?: string
    enabled?: boolean
  }) => {
    const nextChatId = (override?.chatId !== undefined ? override.chatId : chatId)?.trim() || null
    const nextTime = override?.time ?? selectedTime
    const nextEnabled = override?.enabled !== undefined ? override.enabled : enabled
    const browserTz = detectBrowserTimezone()

    setSaving(true)
    try {
      await onUpdateProfile?.({
        telegramChatId: nextChatId,
        telegramReminderTime: nextTime,
        telegramReminderEnabled: nextEnabled,
        reminderTimes: [nextTime],
        timezone: browserTz,
      })
      setDetectedTz(browserTz)
      playSuccess(soundEnabled)
      onNotify(`Напоминания Telegram сохранены (${nextTime}, ${browserTz})`)
    } catch {
      onNotify('Не удалось сохранить настройки Telegram')
    } finally {
      setSaving(false)
    }
  }

  const handleOpenBot = async () => {
    if (!envBotUsername) return
    playClick(soundEnabled)
    setOpeningBot(true)
    try {
      let targetUrl = `https://t.me/${envBotUsername}`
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
    } catch {
      window.open(`https://t.me/${envBotUsername}`, '_blank', 'noopener,noreferrer')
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
          ? 'Бот ещё не может тебе написать: сначала нажми «Открыть бота в Telegram», кликни Запустить (/start) в @winlog_life_bot, а затем нажми «Проверить связь».'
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

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Send size={15} className="text-[#d76737] shrink-0" />
            <span>Напоминания в Telegram</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
            Пришлём мягкое напоминание ровно в выбранную минуту, если день ещё не закрыт.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Включить напоминания в Telegram"
          onClick={() => {
            const next = !enabled
            setEnabled(next)
            void persistReminderSettings({ enabled: next })
          }}
          className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
            enabled ? 'bg-[#d76737]' : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full transition-transform ${
              enabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[var(--text-secondary)]'
            }`}
          />
        </button>
      </div>

      {/* Подключение бота или ввод Chat ID */}
      <div className="flex flex-col gap-2">
        {envBotUsername ? (
          <div className="flex items-center justify-between gap-2 flex-wrap p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <div className="min-w-0">
              <div className="text-[12px] font-bold text-[var(--text-primary)]">
                Бот @{envBotUsername}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Открой бота и нажми /start или вставь Chat ID вручную
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenBot}
              disabled={openingBot}
              className="h-9 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              {openingBot ? <Loader2 size={13} className="animate-spin" /> : <ExternalLink size={13} />}
              <span>Открыть бота в Telegram</span>
            </button>
          </div>
        ) : (
          <p className="text-[12px] text-[var(--text-secondary)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl px-3 py-2.5">
            Получите свой числовой <span className="font-semibold text-[var(--text-primary)]">Chat ID</span> в боте <span className="font-semibold text-[var(--text-primary)]">@userinfobot</span> в Telegram и вставьте ниже.
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1 flex items-center gap-1.5">
            <input
              type="text"
              value={chatId}
              onChange={(e) => {
                setChatId(e.target.value)
                if (testFeedback) setTestFeedback(null)
              }}
              placeholder="Telegram Chat ID (например, 123456789)"
              className="flex-1 min-w-0 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none"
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
                  ? 'border-[#d76737]/60 bg-[#d76737]/15 text-[#d76737]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Info size={15} />
            </button>
          </div>
          <button
            type="button"
            onClick={handleSendTest}
            disabled={testing || !chatId.trim()}
            className="h-10 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-45 text-[var(--text-primary)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            {testing ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            <span>Проверить связь</span>
          </button>
        </div>

        {showChatIdGuide && (
          <div
            data-testid="telegram-chat-id-guide"
            className="rounded-xl border border-[#d76737]/30 bg-[#d76737]/[0.07] px-3.5 py-2.5 text-[12px] text-[var(--text-primary)] leading-relaxed flex flex-col gap-1"
          >
            <div>
              1) Открой <span className="font-semibold text-[#d76737]">@winlog_life_bot</span> и нажми{' '}
              <code className="px-1 py-0.5 rounded bg-black/20 font-mono text-[11px]">/start</code> — бот сразу пришлёт твой Chat ID (или привяжется автоматически).
            </div>
            <div>
              2) Вставь цифры сюда и нажми <span className="font-semibold">«Проверить связь»</span>.
            </div>
          </div>
        )}

        {testFeedback && (
          <div
            data-testid="telegram-test-feedback"
            className={`rounded-xl border px-3.5 py-2.5 text-[12px] leading-snug ${
              testFeedback.kind === 'success'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-[#d76737]/40 bg-[#d76737]/10 text-[var(--text-primary)]'
            }`}
          >
            {testFeedback.text}
          </div>
        )}
      </div>

      {/* Точное время (ЧЧ : ММ) + быстрые пресеты */}
      <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[12px] font-bold text-[var(--text-primary)] flex items-center gap-1.5">
            <Clock size={14} className="text-[#d76737]" />
            <span>Точное время напоминания</span>
          </span>
          <span className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1">
            <Globe size={12} />
            <span>Часовой пояс: {detectedTz}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
            <select
              aria-label="Часы напоминания"
              value={hour}
              onChange={(e) => setHour(e.target.value)}
              className="bg-transparent text-[14px] font-bold text-[var(--text-primary)] outline-none cursor-pointer tabular-nums"
            >
              {HOURS.map((h) => (
                <option key={h} value={h} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                  {h}
                </option>
              ))}
            </select>
            <span className="text-[var(--text-secondary)] font-bold">:</span>
            <select
              aria-label="Минуты напоминания"
              value={minute}
              onChange={(e) => setMinute(e.target.value)}
              className="bg-transparent text-[14px] font-bold text-[var(--text-primary)] outline-none cursor-pointer tabular-nums"
            >
              {MINUTES.map((m) => (
                <option key={m} value={m} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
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
                  className={`h-8 px-3 rounded-full text-[12px] font-bold border transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'bg-[#d76737] border-[#d76737] text-black'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {preset}
                </button>
              )
            })}
          </div>
        </div>

        <div className="pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void persistReminderSettings()}
            className="h-9 px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-50 text-black text-[13px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={14} />}
            <span>Сохранить расписание</span>
          </button>
        </div>
      </div>
    </div>
  )
}
