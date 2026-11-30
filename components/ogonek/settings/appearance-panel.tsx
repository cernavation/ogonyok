'use client'

import React from 'react'
import {
  Check,
  Palette,
  RotateCcw,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  ACCENT_PRESETS,
  FONT_SCALE_PRESETS,
  THEME_PRESETS,
} from '@/lib/ogonek/appearance'
import { normalizeTier } from '@/lib/ogonek/permissions'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type {
  AccentId,
  FeedDensityId,
  FontScaleId,
  ThemeMode,
} from '@/lib/ogonek/types'

type Props = {
  theme: ThemeMode
  accent: AccentId
  fontScale: FontScaleId
  feedDensity?: FeedDensityId
  soundEnabled: boolean
  subscriptionTier?: string | null
  subscriptionExpiresAt?: string | null
  subscriptionUsername?: string | null
  onSetTheme: (theme: ThemeMode) => void
  onSetAccent: (accent: AccentId) => void
  onSetFontScale: (scale: FontScaleId) => void
  onSetFeedDensity?: (density: FeedDensityId) => void
  onSetSoundEnabled: (enabled: boolean) => void
  onResetAppearance: () => void
  onNotify: (msg: string) => void
}

export function AppearancePanel({
  theme,
  accent,
  fontScale,
  soundEnabled,
  subscriptionTier,
  subscriptionExpiresAt,
  subscriptionUsername,
  onSetTheme,
  onSetAccent,
  onSetFontScale,
  onSetSoundEnabled,
  onResetAppearance,
  onNotify,
}: Props) {
  const effectiveTier = normalizeTier(
    subscriptionTier,
    subscriptionExpiresAt,
    subscriptionUsername
  )
  const isUltra = effectiveTier === 'ultra'

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-5">
      {/* 1. Тема оформления */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3">
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Palette size={15} className="text-[#d76737]" />
            <span>Тема интерфейса</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Тёмная (AMOLED), Сумеречная (графит) или чистая Светлая.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {THEME_PRESETS.map((t) => {
            const active = theme === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  onSetTheme(t.id)
                  onNotify(`Тема: ${t.label}`)
                }}
                className={`flex flex-col gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#d76737] bg-[#d76737]/10'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div
                  className="w-full h-11 rounded-lg border flex items-center justify-between px-2.5"
                  style={{
                    backgroundColor: t.preview.bg,
                    borderColor: t.preview.line,
                    color: t.preview.text,
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: '#d76737' }}
                    />
                    <span className="text-[11px] font-bold">Aa</span>
                  </div>
                  <div
                    className="h-3 w-10 rounded-full"
                    style={{ backgroundColor: t.preview.surface }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-[var(--text-primary)] truncate">
                      {t.label}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {t.hint}
                    </div>
                  </div>
                  {active && (
                    <span className="w-5 h-5 rounded-full bg-[#d76737] text-black flex items-center justify-center shrink-0">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* 2. Размер текста записей, комментариев и чатов */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3">
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Type size={15} className="text-[#d76737]" />
            <span>Размер шрифта</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Масштабирует текст записей, комментариев и сообщений без искажения бокового меню.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {FONT_SCALE_PRESETS.map((f) => {
            const active = fontScale === f.id
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  onSetFontScale(f.id)
                  onNotify(`Размер текста: ${f.label}`)
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#d76737] border-[#d76737] text-black'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13px] font-bold">{f.label}</span>
                  {active && <Check size={13} className="text-black shrink-0" strokeWidth={2.8} />}
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    active ? 'text-black/80 font-medium' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {Math.round(f.scale * 100)}% текста
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* 3. Акцентный цвет — строго ТОЛЬКО при tier === 'ultra' */}
      {isUltra && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="mb-3">
            <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles size={15} className="text-[#d76737]" />
              <span>Акцентный цвет</span>
            </h3>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Доступно для владельцев Winlog Ultra.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ACCENT_PRESETS.map((a) => {
              const active = accent === a.id
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    onSetAccent(a.id)
                    onNotify(`Акцент: ${a.label}`)
                  }}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                      style={{ backgroundColor: a.color }}
                    />
                    <span className="text-[12px] font-semibold text-[var(--text-primary)] truncate">
                      {a.label}
                    </span>
                  </span>
                  {active && <Check size={13} className="text-[var(--accent)] shrink-0" />}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* 4. Тактильный отклик (звуки) */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[var(--bg-elevated)] text-[var(--text-primary)] flex items-center justify-center shrink-0">
            {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-[var(--text-primary)]">
              Тактильный отклик (звуки)
            </div>
            <div className="text-[12px] text-[var(--text-secondary)] truncate">
              Мягкие звуковые сигналы при действиях в интерфейсе
            </div>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={soundEnabled}
          aria-label="Тактильный отклик (звуки)"
          onClick={() => {
            const next = !soundEnabled
            onSetSoundEnabled(next)
            if (next) playSuccess(true)
            onNotify(next ? 'Звуковой отклик включён' : 'Звуковой отклик отключён')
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

      {/* Сброс оформления */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            onResetAppearance()
            onNotify('Внешний вид сброшен к стандартному')
          }}
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors px-3 py-1.5 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <RotateCcw size={13} />
          <span>Сбросить к стандартному</span>
        </button>
      </div>
    </div>
  )
}
