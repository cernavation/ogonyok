'use client'

import React, { useState } from 'react'
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Crown,
  ExternalLink,
  Flame,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { getBillingCheckoutUrl } from '@/lib/ogonek/permissions'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import type { OgonekProfile, ViewId } from '@/lib/ogonek/types'

type Props = {
  onNavigate: (view: ViewId) => void
  onUpdateProfile?: (patch: Partial<OgonekProfile>) => void
  onNotify: (msg: string) => void
  soundEnabled?: boolean
  verified?: boolean
  subscriptionTier?: 'free' | 'pro' | 'premium' | 'ultra'
}

type BillingPeriod = 'monthly' | 'yearly'

export function PremiumView({
  onNavigate,
  onNotify,
  soundEnabled = true,
  verified = false,
  subscriptionTier,
}: Props) {
  const { state } = useOgonekStore()
  const [billing, setBilling] = useState<BillingPeriod>('monthly')
  const [modalTier, setModalTier] = useState<'premium' | 'ultra' | null>(null)
  useBodyScrollLock(Boolean(modalTier))

  const username = state.profile?.username || ''
  const isCerna = username.toLowerCase().replace(/^@/, '') === 'cernavation'

  const rawTier =
    subscriptionTier ||
    state.profile.subscription_tier ||
    (isCerna ? 'ultra' : verified ? 'premium' : 'free')

  const activeTier: 'free' | 'premium' | 'ultra' = isCerna
    ? 'ultra'
    : rawTier === 'ultra'
    ? 'ultra'
    : rawTier === 'pro' || rawTier === 'premium'
    ? 'premium'
    : 'free'

  const handleOpenCheckout = (tier: 'premium' | 'ultra') => {
    playClick(soundEnabled)
    setModalTier(tier)
  }

  const handleProceedTelegram = () => {
    if (!modalTier || typeof window === 'undefined') return
    playSuccess(soundEnabled)
    const mappedTier = modalTier === 'ultra' ? 'ultra' : 'pro'
    const url = getBillingCheckoutUrl(mappedTier, username || 'user', billing === 'yearly' ? 'year' : 'month')
    window.open(url, '_blank', 'noopener,noreferrer')
    onNotify('Открыт Telegram для оформления подписки')
    setModalTier(null)
  }

  const isYearly = billing === 'yearly'

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] pb-24">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[var(--bg-primary)]/90 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
            aria-label="Назад"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[18px] font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-1.5 leading-tight">
              <span>Тарифы Winlog</span>
              <BadgeCheck size={17} className="text-[#d76737] shrink-0" />
            </h1>
            <p className="text-[12px] text-[var(--text-secondary)] truncate">
              Инструменты для личного ритма и глубокого анализа дней
            </p>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 sm:pt-10">
        {/* Hero + Switcher */}
        <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-semibold text-[var(--text-secondary)] mb-4">
            <Flame size={13} className="text-[#d76737]" />
            <span>Поддержка осознанной привычки</span>
          </div>

          <h2 className="text-[28px] sm:text-[36px] font-extrabold tracking-tight text-[var(--text-primary)] leading-[1.15]">
            Простые тарифы без лишнего шума
          </h2>
          <p className="text-[14px] sm:text-[15px] text-[var(--text-secondary)] mt-3 leading-relaxed">
            Веди летопись бесплатно и без ограничений по длине текста. Переходи на Премиум или Ultra ради ИИ-разборов и расширенного пространства.
          </p>

          {/* Clean Billing Toggle: Месяц / Год -20% (zero overlap) */}
          <div className="mt-6 inline-flex items-center p-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] gap-1">
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setBilling('monthly')
              }}
              className={`h-9 px-5 rounded-full text-[13px] font-bold transition-all cursor-pointer ${
                !isYearly
                  ? 'bg-[#d76737] text-black shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Месяц
            </button>
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setBilling('yearly')
              }}
              className={`h-9 px-5 rounded-full text-[13px] font-bold transition-all inline-flex items-center gap-2 cursor-pointer ${
                isYearly
                  ? 'bg-[#d76737] text-black shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>Год</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold leading-none ${
                  isYearly
                    ? 'bg-black/15 text-black'
                    : 'bg-[#d76737] text-black'
                }`}
              >
                -20%
              </span>
            </button>
          </div>
        </div>

        {/* 3 Equal-Height Pricing Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {/* Card 1: Базовый */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 flex flex-col h-full">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-[18px] font-bold text-[var(--text-primary)]">Базовый</h3>
                {activeTier === 'free' && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    Активный
                  </span>
                )}
              </div>

              <div className="mb-1 flex items-baseline gap-2">
                <span className="text-[32px] font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                  0 MDL
                </span>
                <span className="text-[13px] text-[var(--text-secondary)]">/ навсегда</span>
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] min-h-[18px]">
                Полный базовый дневник и общение с близкими
              </p>

              <ul className="mt-6 pt-5 border-t border-[var(--border-subtle)] space-y-3">
                {[
                  'Без ограничения длины записей',
                  'Несгораемый стрик и ритм недели',
                  'Личные чаты и группы для близких',
                  'Полный контроль приватности',
                  'Без рекламы',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] leading-snug">
                    <Check size={16} className="text-[var(--text-secondary)] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-auto pt-6">
              <button
                type="button"
                disabled={activeTier === 'free'}
                onClick={() => {
                  playClick(soundEnabled)
                  onNotify('У вас активен тариф Базовый')
                }}
                className="w-full h-11 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60 disabled:cursor-default text-[13px] font-bold transition-colors cursor-pointer"
              >
                {activeTier === 'free' ? 'Текущий тариф' : 'Базовый доступ'}
              </button>
            </div>
          </div>

          {/* Card 2: Премиум */}
          <div className="relative rounded-2xl border border-[#d76737]/60 bg-[var(--bg-surface)] p-6 flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-[18px] font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles size={16} className="text-[#d76737]" />
                <span>Премиум</span>
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#d76737] text-black">
                Популярный
              </span>
            </div>

            <div className="mb-1 flex items-baseline gap-2.5 flex-wrap">
              <span className="text-[32px] font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                {isYearly ? '20 MDL' : '25 MDL'}
              </span>
              {isYearly && (
                <span className="text-[15px] font-semibold text-[var(--text-secondary)] line-through opacity-50 tabular-nums">
                  25 MDL
                </span>
              )}
              <span className="text-[13px] text-[var(--text-secondary)]">/ мес</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] min-h-[18px]">
              {isYearly ? '240 MDL в год · экономия 20%' : 'При оплате за год — 20 MDL / мес'}
            </p>

            <ul className="mt-6 pt-5 border-t border-[var(--border-subtle)] space-y-3">
              {[
                'Расширенная ИИ-аналитика и вердикты дня',
                'Приоритетный экспорт карточек и Сторис',
                'Расширенное хранилище фото и групп',
                'Статистика и тренды за любой период',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] leading-snug">
                  <Check size={16} className="text-[#d76737] shrink-0 mt-0.5" strokeWidth={2.5} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="mt-auto pt-6">
              <button
                type="button"
                onClick={() => handleOpenCheckout('premium')}
                className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {activeTier === 'premium' ? 'Продлить Премиум' : 'Выбрать Премиум'}
              </button>
            </div>
          </div>

          {/* Card 3: Winlog Ultra */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-[18px] font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Crown size={16} className="text-[#d76737]" />
                <span>Winlog Ultra</span>
              </h3>
              {activeTier === 'ultra' && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#d76737] text-black">
                  Активный
                </span>
              )}
            </div>

            <div className="mb-1 flex items-baseline gap-2.5 flex-wrap">
              <span className="text-[32px] font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                {isYearly ? '40 MDL' : '50 MDL'}
              </span>
              {isYearly && (
                <span className="text-[15px] font-semibold text-[var(--text-secondary)] line-through opacity-50 tabular-nums">
                  50 MDL
                </span>
              )}
              <span className="text-[13px] text-[var(--text-secondary)]">/ мес</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] min-h-[18px]">
              {isYearly ? '480 MDL в год · экономия 20%' : 'При оплате за год — 40 MDL / мес'}
            </p>

            <ul className="mt-6 pt-5 border-t border-[var(--border-subtle)] space-y-3">
              {[
                'Глубокий персональный ИИ-разбор и инсайты',
                'Галочка и статус основателя в профиле',
                'Максимальные лимиты фото и групп',
                'Ранний доступ ко всем новым функциям',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] leading-snug">
                  <Check size={16} className="text-[#d76737] shrink-0 mt-0.5" strokeWidth={2.5} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="mt-auto pt-6">
              <button
                type="button"
                onClick={() => handleOpenCheckout('ultra')}
                className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {activeTier === 'ultra' ? 'Продлить Ultra' : 'Выбрать Ultra'}
              </button>
            </div>
          </div>
        </div>

        {/* Footer guarantee note */}
        <div className="mt-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 flex items-center justify-center gap-2.5 text-[12px] text-[var(--text-secondary)] text-center">
          <ShieldCheck size={16} className="text-emerald-500 shrink-0" />
          <span>Твои записи, стрики и история дней всегда остаются с тобой независимо от выбранного тарифа.</span>
        </div>
      </div>

      {/* Checkout Modal */}
      {modalTier && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setModalTier(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl relative text-[var(--text-primary)]"
          >
            <button
              type="button"
              onClick={() => setModalTier(null)}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] absolute top-4 right-4 cursor-pointer"
              aria-label="Закрыть"
            >
              <X size={17} />
            </button>

            <div className="w-11 h-11 rounded-2xl bg-[#d76737] text-black flex items-center justify-center mb-4">
              {modalTier === 'ultra' ? <Crown size={22} /> : <Sparkles size={22} />}
            </div>

            <h3 className="text-[19px] font-bold">
              Подключение {modalTier === 'ultra' ? 'Winlog Ultra' : 'Премиум'}
            </h3>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              Оплата за {isYearly ? 'год (-20%)' : 'месяц'}:{' '}
              <span className="font-bold text-[var(--text-primary)]">
                {modalTier === 'ultra'
                  ? isYearly
                    ? '480 MDL / год (40 MDL/мес)'
                    : '50 MDL / мес'
                  : isYearly
                  ? '240 MDL / год (20 MDL/мес)'
                  : '25 MDL / мес'}
              </span>
              . Напишите нам в Telegram — подписка активируется в течение нескольких минут.
            </p>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleProceedTelegram}
                className="w-full h-11 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Оформить в Telegram</span>
                <ExternalLink size={15} />
              </button>
              <button
                type="button"
                onClick={() => setModalTier(null)}
                className="w-full h-10 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] text-[13px] font-semibold transition-colors cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
