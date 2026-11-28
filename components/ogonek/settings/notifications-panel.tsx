'use client'

import React, { useState } from 'react'
import { Bell, Moon, Volume2, VolumeX } from 'lucide-react'
import {
  playChatMessageSound,
  playClick,
  playFriendRequestSound,
  playSuccess,
} from '@/lib/ogonek/sound'
import type { OgonekProfile } from '@/lib/ogonek/types'
import { TelegramReminderPanel } from './telegram-reminder-panel'

type Props = {
  profile: OgonekProfile
  soundEnabled: boolean
  soundVolume?: number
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

export function NotificationsPanel({
  profile,
  soundEnabled,
  soundVolume = 0.8,
  onSetSoundEnabled,
  onSetSoundVolume,
  onUpdateProfile,
  onNotify,
}: Props) {
  const [dnd, setDnd] = useState<DndSettings>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(DND_STORAGE_KEY)
        if (stored) return JSON.parse(stored)
      } catch {}
    }
    return { enabled: false, from: '23:00', to: '08:00' }
  })

  const updateDnd = (patch: Partial<DndSettings>, toast?: string) => {
    setDnd((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(DND_STORAGE_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
    if (toast) onNotify(toast)
  }

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-4">
      {/* Telegram Напоминания */}
      <TelegramReminderPanel
        profile={profile}
        onUpdateProfile={onUpdateProfile}
        onNotify={onNotify}
        soundEnabled={soundEnabled}
      />

      {/* Звуки и громкость */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
              {soundEnabled ? (
                <Volume2 size={15} className="text-[#d76737]" />
              ) : (
                <VolumeX size={15} className="text-[var(--text-secondary)]" />
              )}
              <span>Звуки уведомлений</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Сообщения, заявки в друзья и завершение дня
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={soundEnabled}
            aria-label="Звуки уведомлений"
            onClick={() => {
              const next = !soundEnabled
              onSetSoundEnabled(next)
              if (next) playSuccess(true)
              onNotify(next ? 'Звуки уведомлений включены' : 'Звуки уведомлений отключены')
            }}
            className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
              soundEnabled ? 'bg-[#d76737]' : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full transition-transform ${
                soundEnabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[var(--text-secondary)]'
              }`}
            />
          </button>
        </div>

        {onSetSoundVolume && (
          <div className="flex items-center gap-3 pt-2 border-t border-[var(--border-subtle)]">
            <span className="text-[12px] text-[var(--text-secondary)] shrink-0">Громкость</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={soundVolume}
              disabled={!soundEnabled}
              onChange={(e) => onSetSoundVolume(parseFloat(e.target.value))}
              className="flex-1 accent-[#d76737] cursor-pointer"
            />
            <span className="text-[12px] font-bold text-[var(--text-primary)] tabular-nums w-9 text-right">
              {Math.round(soundVolume * 100)}%
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap pt-1">
          <button
            type="button"
            onClick={() => {
              playChatMessageSound(soundVolume, true)
            }}
            className="h-8 px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            Тест: сообщение
          </button>
          <button
            type="button"
            onClick={() => {
              playFriendRequestSound(soundVolume, true)
            }}
            className="h-8 px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            Тест: заявка в друзья
          </button>
        </div>
      </div>

      {/* Тихие часы (DND) */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Moon size={15} className="text-[#d76737]" />
              <span>Тихие часы</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Не проигрывать звуки уведомлений ночью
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
              dnd.enabled ? 'bg-[#d76737]' : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full transition-transform ${
                dnd.enabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[var(--text-secondary)]'
              }`}
            />
          </button>
        </div>

        {dnd.enabled && (
          <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)] text-[12px]">
            <Bell size={13} className="text-[var(--text-secondary)] shrink-0" />
            <span className="text-[var(--text-secondary)]">С</span>
            <input
              type="time"
              value={dnd.from}
              onChange={(e) => updateDnd({ from: e.target.value })}
              className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2.5 py-1 text-[var(--text-primary)] outline-none"
            />
            <span className="text-[var(--text-secondary)]">до</span>
            <input
              type="time"
              value={dnd.to}
              onChange={(e) => updateDnd({ to: e.target.value })}
              className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2.5 py-1 text-[var(--text-primary)] outline-none"
            />
          </div>
        )}
      </div>
    </div>
  )
}
