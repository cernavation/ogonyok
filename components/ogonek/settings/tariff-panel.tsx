'use client'

import React from 'react'
import { ArrowRight, Check, Crown, Sparkles, Flame } from 'lucide-react'
import { normalizeTier, TIER_NAMES } from '@/lib/ogonek/permissions'
import { playClick } from '@/lib/ogonek/sound'
import type { OgonekProfile } from '@/lib/ogonek/types'

type Props = {
  profile: OgonekProfile
  soundEnabled?: boolean
  onNotify?: (msg: string) => void
  onOpenPremium?: () => void
}

const TIER_SUMMARY: Record<'free' | 'premium' | 'ultra', { priceLabel: string; perks: string[] }> = {
  free: {
    priceLabel: '0 MDL / навсегда',
    perks: [
      'Без ограничения длины записей',
      'Несгораемый стрик и ритм недели',
      'Личные чаты и группы для близких',
      'Полный контроль приватности',
    ],
  },
  premium: {
    priceLabel: '25 MDL / мес',
    perks: [
      'Расширенная ИИ-аналитика и вердикты дня',
      'Приоритетный экспорт карточек и Сторис',
      'Расширенное хранилище фото и групп',
      'Статистика и тренды за любой период',
    ],
  },
  ultra: {
    priceLabel: '50 MDL / мес',
    perks: [
      'Глубокий персональный ИИ-разбор и инсайты',
      'Галочка и статус основателя в профиле',
      'Максимальные лимиты фото и групп',
      'Ранний доступ ко всем новым функциям',
    ],
  },
}

export function TariffPanel({ profile, soundEnabled = true, onOpenPremium }: Props) {
  const effectiveTier = normalizeTier(
    profile.subscription_tier,
    profile.subscription_expires_at || (profile as any)?.subscription_valid_until,
    profile.username
  )

  const mappedKey: 'free' | 'premium' | 'ultra' =
    effectiveTier === 'ultra' ? 'ultra' : effectiveTier === 'free' ? 'free' : 'premium'
  const meta = TIER_SUMMARY[mappedKey]
  const validUntil = profile.subscription_expires_at || (profile as any)?.subscription_valid_until
  const formattedUntil =
    validUntil && !Number.isNaN(new Date(validUntil).getTime())
      ? new Date(validUntil).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
      : null

  const Icon = mappedKey === 'ultra' ? Crown : mappedKey === 'premium' ? Sparkles : Flame

  const handleOpen = () => {
    playClick(soundEnabled)
    if (onOpenPremium) {
      onOpenPremium()
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ogonek:navigate-view', { detail: { view: 'premium' } }))
    }
  }

  return (
    <div className="p-4 sm:p-5">
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#d76737] text-black flex items-center justify-center shrink-0">
              <Icon size={18} />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Текущий тариф
              </div>
              <div className="text-[18px] font-bold text-[var(--text-primary)] leading-tight">
                {TIER_NAMES[effectiveTier]}
              </div>
            </div>
          </div>

          <div className="text-right">
            <div className="text-[14px] font-bold text-[var(--text-primary)]">{meta.priceLabel}</div>
            {formattedUntil && (
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Активен до {formattedUntil}
              </div>
            )}
          </div>
        </div>

        <ul className="space-y-2 border-t border-[var(--border-subtle)] pt-3.5">
          {meta.perks.map((perk) => (
            <li key={perk} className="flex items-start gap-2.5 text-[13px] text-[var(--text-primary)]">
              <Check size={15} className="text-[#d76737] shrink-0 mt-0.5" />
              <span>{perk}</span>
            </li>
          ))}
        </ul>

        <div className="pt-1">
          <button
            type="button"
            onClick={handleOpen}
            className="w-full sm:w-auto h-10 px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Открыть тарифы</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
