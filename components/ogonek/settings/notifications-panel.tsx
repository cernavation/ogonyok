'use client'

import React, { useEffect, useState } from 'react'
import { Bell, Moon, Send, Volume2, VolumeX } from 'lucide-react'
import {
  playChatMessageSound,
  playClick,
  playFriendRequestSound,
  playSuccess,
} from '@/lib/ogonek/sound'
import { normalizeTelegramPrefs } from '@/lib/ogonek/telegram-prefs'
import type { OgonekProfile } from '@/lib/ogonek/types'
import { TelegramReminderPanel } from './telegram-reminder-panel'

type Props = {
  profile: OgonekProfile
  soundEnabled: boolean
  soundVolume?: number
  focusTelegram?: boolean
  onSetSoundEnabled: (enabled: boolean) => void
  onSetSoundVolume?: (volume: number) => void
  onUpdateProfile?: (patch: Partial<OgonekProfile>) => void
  onNotify: (msg: string) => void
}

const DND_STORAGE_KEY = 'ogonek.dnd.settings'

interface DndSettings {
  enabled: boolean
  from: string
  to: string
}

type NotificationsTab = 'all' | 'telegram' | 'site'

export function NotificationsPanel({
  profile,
  soundEnabled,
  soundVolume = 0.8,
  focusTelegram = false,
  onSetSoundEnabled,
  onSetSoundVolume,
  onUpdateProfile,
  onNotify,
}: Props) {
  const [activeTab, setActiveTab] = useState<NotificationsTab>(focusTelegram ? 'telegram' : 'all')

  useEffect(() => {
    if (focusTelegram) setActiveTab('telegram')
  }, [focusTelegram])

  const [dnd, setDnd] = useState<DndSettings>(() => {
    const prefs = normalizeTelegramPrefs(profile.telegramPrefs, profile.privacy)
    if (typeof prefs.quietHoursEnabled === 'boolean' && (prefs.quietHoursEnabled || profile.telegramPrefs)) {
      return {
        enabled: Boolean(prefs.quietHoursEnabled),
        from: prefs.quietHoursFrom || '23:00',
        to: prefs.quietHoursTo || '08:00',
      }
    }
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(DND_STORAGE_KEY)
        if (stored) return JSON.parse(stored)
      } catch {}
    }
    return { enabled: false, from: '23:00', to: '08:00' }
  })

  const prefs = normalizeTelegramPrefs(profile.telegramPrefs, profile.privacy)
  const quietModeSilent = prefs.quietModeSilent !== false

  const updateDnd = (patch: Partial<DndSettings>, toast?: string) => {
    const next = { ...dnd, ...patch }
    setDnd(next)
    try {
      localStorage.setItem(DND_STORAGE_KEY, JSON.stringify(next))
    } catch {}
    onUpdateProfile?.({
      telegramPrefs: {
        ...prefs,
        quietHoursEnabled: next.enabled,
        quietHoursFrom: next.from,
        quietHoursTo: next.to,
      },
    })
    if (toast) onNotify(toast)
  }

  const toggleQuietModeSilent = () => {
    playClick(soundEnabled)
    const nextSilent = !quietModeSilent
    onUpdateProfile?.({
      telegramPrefs: {
        ...prefs,
        quietModeSilent: nextSilent,
      },
    })
    onNotify(
      nextSilent
        ? 'В тихие часы уведомления Telegram будут приходить без звука'
        : 'Уведомления Telegram всегда со звуком',
    )
  }

  const showTelegram = activeTab === 'all' || activeTab === 'telegram'
  const showSite = activeTab === 'all' || activeTab === 'site'

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-5 bg-[#060608] text-[#f4f4f6]">
      {/* Переключатель подсекций */}
      <div
        role="tablist"
        aria-label="Разделы уведомлений"
        className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-2xl border border-white/[0.1] bg-[#0a0a0d] self-start max-w-full"
      >
        {[
          { id: 'all' as const, label: 'Все настройки' },
          { id: 'telegram' as const, label: 'Telegram-бот' },
          { id: 'site' as const, label: 'Сайт и тихие часы' },
        ].map((tab) => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                playClick(soundEnabled)
                setActiveTab(tab.id)
              }}
              className={`min-h-8 px-3.5 rounded-xl text-[12px] font-bold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#d76737] text-black'
                  : 'text-white/70 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* ── Блок 1: Telegram-бот (@winlog_life_bot) ───────────────────────── */}
      {showTelegram && (
        <section aria-label="Telegram-бот (@winlog_life_bot)" className="flex flex-col gap-3">
          <div className="flex items-center gap-2 px-0.5">
            <Send size={14} className="text-[#d76737] shrink-0" />
            <h3 className="text-[13px] font-bold uppercase tracking-wide text-white/80">
              Telegram-бот (@winlog_life_bot)
            </h3>
          </div>
          <TelegramReminderPanel
            profile={profile}
            onUpdateProfile={onUpdateProfile}
            onNotify={onNotify}
            soundEnabled={soundEnabled}
          />
        </section>
      )}

      {/* ── Блок 2: Уведомления на сайте, звуки и тихие часы ─────────────── */}
      {showSite && (
        <section
          aria-label="Уведомления на сайте, звуки и тихие часы"
          data-testid="site-notifications-block"
          className="flex flex-col gap-3"
        >
          <div className="flex items-center gap-2 px-0.5">
            <Bell size={14} className="text-[#d76737] shrink-0" />
            <h3 className="text-[13px] font-bold uppercase tracking-wide text-white/80">
              Уведомления на сайте, звуки и тихие часы
            </h3>
          </div>

          {/* Звуки и громкость */}
          <div className="rounded-2xl border border-white/[0.1] bg-[#0a0a0d] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[#f4f4f6] flex items-center gap-2">
                  {soundEnabled ? (
                    <Volume2 size={15} className="text-[#d76737] shrink-0" />
                  ) : (
                    <VolumeX size={15} className="text-white/60 shrink-0" />
                  )}
                  <span>Звуки на сайте</span>
                </div>
                <p className="text-[12px] text-white/70 mt-0.5 leading-snug">
                  Звуковые эффекты для сообщений, заявок в друзья и закрытия дня
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                aria-label="Звуки на сайте"
                onClick={() => {
                  const next = !soundEnabled
                  onSetSoundEnabled(next)
                  if (next) playSuccess(true)
                  onNotify(next ? 'Звуки уведомлений включены' : 'Звуки уведомлений отключены')
                }}
                className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
                  soundEnabled ? 'bg-[#d76737]' : 'bg-white/[0.08] border border-white/[0.12]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full transition-transform ${
                    soundEnabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                  }`}
                />
              </button>
            </div>

            {onSetSoundVolume && (
              <div className="flex items-center gap-3 pt-2.5 border-t border-white/[0.08]">
                <span className="text-[12px] text-white/70 shrink-0">Громкость</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={soundVolume}
                  disabled={!soundEnabled}
                  aria-label="Громкость уведомлений"
                  onChange={(e) => onSetSoundVolume(parseFloat(e.target.value))}
                  className="flex-1 accent-[#d76737] cursor-pointer"
                />
                <span className="text-[12px] font-bold text-[#f4f4f6] tabular-nums w-9 text-right">
                  {Math.round(soundVolume * 100)}%
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 flex-wrap pt-1">
              <button
                type="button"
                onClick={() => playChatMessageSound(soundVolume, true)}
                className="h-9 px-3.5 rounded-full border border-white/[0.1] bg-[#060608] hover:bg-white/[0.06] text-[12px] font-semibold text-[#f4f4f6] cursor-pointer transition-colors"
              >
                Тест: сообщение
              </button>
              <button
                type="button"
                onClick={() => playFriendRequestSound(soundVolume, true)}
                className="h-9 px-3.5 rounded-full border border-white/[0.1] bg-[#060608] hover:bg-white/[0.06] text-[12px] font-semibold text-[#f4f4f6] cursor-pointer transition-colors"
              >
                Тест: заявка в друзья
              </button>
            </div>
          </div>

          {/* Тихие часы (DND) */}
          <div className="rounded-2xl border border-white/[0.1] bg-[#0a0a0d] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[#f4f4f6] flex items-center gap-2">
                  <Moon size={15} className="text-[#d76737] shrink-0" />
                  <span>Тихие часы</span>
                </div>
                <p className="text-[12px] text-white/70 mt-0.5 leading-snug">
                  На сайте отключаются звуки, а уведомления в Telegram приходят без звука
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={dnd.enabled}
                aria-label="Тихие часы"
                onClick={() => {
                  playClick(soundEnabled)
                  const next = !dnd.enabled
                  updateDnd({ enabled: next }, next ? 'Тихие часы включены' : 'Тихие часы выключены')
                }}
                className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
                  dnd.enabled ? 'bg-[#d76737]' : 'bg-white/[0.08] border border-white/[0.12]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full transition-transform ${
                    dnd.enabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                  }`}
                />
              </button>
            </div>

            {dnd.enabled && (
              <div className="flex flex-col gap-3 pt-2.5 border-t border-white/[0.08]">
                <div className="flex items-center gap-2 flex-wrap text-[12px]">
                  <Bell size={13} className="text-white/70 shrink-0" />
                  <span className="text-white/70">С</span>
                  <input
                    type="time"
                    aria-label="Начало тихих часов"
                    value={dnd.from}
                    onChange={(e) => updateDnd({ from: e.target.value })}
                    className="h-9 rounded-lg bg-[#060608] border border-white/[0.1] px-2.5 text-[#f4f4f6] outline-none focus:border-[#d76737]"
                  />
                  <span className="text-white/70">до</span>
                  <input
                    type="time"
                    aria-label="Конец тихих часов"
                    value={dnd.to}
                    onChange={(e) => updateDnd({ to: e.target.value })}
                    className="h-9 rounded-lg bg-[#060608] border border-white/[0.1] px-2.5 text-[#f4f4f6] outline-none focus:border-[#d76737]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
                  <span className="text-[12px] text-white/75">
                    В тихие часы отправлять сообщения в Telegram без звука
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={quietModeSilent}
                    aria-label="Бесшумный Telegram в тихие часы"
                    onClick={toggleQuietModeSilent}
                    className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
                      quietModeSilent
                        ? 'bg-[#d76737]'
                        : 'bg-white/[0.08] border border-white/[0.12]'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full transition-transform ${
                        quietModeSilent ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
