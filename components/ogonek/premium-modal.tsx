'use client'

import React, { useState, useEffect } from 'react'
import {
  X,
  BadgeCheck,
  Check,
  Crown,
  Sparkles,
  ExternalLink,
  ChevronDown,
  HelpCircle,
} from 'lucide-react'
import { playClick } from '@/lib/ogonek/sound'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import {
  type SubscriptionTier,
  TIER_NAMES,
  getBillingCheckoutUrl,
  getPaymentButtonLabel,
  checkSubscriptionStatus,
} from '@/lib/ogonek/permissions'

type BillingPeriod = 'monthly' | 'yearly'

const MODAL_FEATURES: Record<SubscriptionTier, string[]> = {
  free: [
    'Без ограничения длины записей',
    'Несгораемый стрик и ритм недели',
    'Личные чаты и группы для близких',
    'Полный контроль приватности',
    'Без рекламы',
  ],
  pro: [
    'Расширенная ИИ-аналитика и вердикты дня',
    'Приоритетный экспорт карточек и Сторис',
    'Расширенное хранилище фото и групп',
    'Статистика и тренды за любой период',
  ],
  ultra: [
    'Глубокий персональный ИИ-разбор и инсайты',
    'Галочка и статус основателя в профиле',
    'Максимальные лимиты фото и групп',
    'Ранний доступ ко всем новым функциям',
  ],
}

export interface PremiumModalProps {
  isOpen: boolean
  onClose: () => void
  onNotify?: (msg: string) => void
}

export function PremiumModal({ isOpen, onClose, onNotify }: PremiumModalProps) {
  const { state, currentUser } = useOgonekStore()
  const soundEnabled = state.soundEnabled

  const [period, setPeriod] = useState<BillingPeriod>('monthly')
  const [showFaq, setShowFaq] = useState(false)

  useBodyScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const username = currentUser?.username || state.profile.username || 'user'
  const isCerna = username.toLowerCase().replace(/^@/, '') === 'cernavation'
  const rawTier = state.profile.subscription_tier || (isCerna ? 'ultra' : 'free')
  const validUntil = state.profile.subscription_expires_at || (state.profile as any).subscription_valid_until
  const status = checkSubscriptionStatus(rawTier, validUntil, username)
  const effectiveTier = isCerna ? 'ultra' : status.effectiveTier

  const handleCheckout = (tier: 'pro' | 'ultra') => {
    playClick(soundEnabled)
    const url = getBillingCheckoutUrl(tier, username, period === 'yearly' ? 'year' : 'month')
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const tiers: SubscriptionTier[] = ['free', 'pro', 'ultra']
  const isYearly = period === 'yearly'

  return (
    <div
      id="premium-modal-backdrop"
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="premium-modal-title"
    >
      <div
        id="premium-modal-container"
        className="w-full max-w-[920px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl p-5 sm:p-6 flex flex-col gap-4 relative max-h-[92vh] overflow-y-auto text-[var(--text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          id="premium-modal-close-btn"
          onClick={() => {
            playClick(soundEnabled)
            onClose()
          }}
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          aria-label="Закрыть"
        >
          <X size={18} />
        </button>

        {/* Header & Switcher Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-8">
          <div>
            <h2
              id="premium-modal-title"
              className="text-[19px] font-bold tracking-tight flex items-center gap-1.5"
            >
              <span>Тарифы Winlog</span>
              <BadgeCheck size={18} className="text-[#d76737]" />
            </h2>
            <p className="text-[12px] sm:text-[13px] text-[var(--text-secondary)] mt-0.5">
              Безлимитная летопись на базовом плане и ИИ-аналитика в подписке
            </p>
          </div>

          <div
            className="inline-flex items-center p-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] gap-1 shrink-0 self-start sm:self-auto"
            role="radiogroup"
            aria-label="Период оплаты"
          >
            <button
              type="button"
              id="billing-switch-monthly"
              role="radio"
              aria-checked={!isYearly}
              onClick={() => {
                playClick(soundEnabled)
                setPeriod('monthly')
              }}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold transition-all cursor-pointer ${
                !isYearly
                  ? 'bg-[#d76737] text-black'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Месяц
            </button>
            <button
              type="button"
              id="billing-switch-yearly"
              role="radio"
              aria-checked={isYearly}
              onClick={() => {
                playClick(soundEnabled)
                setPeriod('yearly')
              }}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                isYearly
                  ? 'bg-[#d76737] text-black'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>Год</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#d76737] text-black border border-black/10">
                -20%
              </span>
            </button>
          </div>
        </div>

        {status.isPaid && status.expiresAtFormatted && (
          <div
            id="premium-active-expiration-banner"
            className="px-3.5 py-2 rounded-xl bg-[#d76737]/10 border border-[#d76737]/35 text-[12px] flex items-center justify-between"
          >
            <span>
              Активный тариф: <b>{TIER_NAMES[effectiveTier]}</b>
            </span>
            <span className="font-bold text-[#d76737]">До {status.expiresAtFormatted}</span>
          </div>
        )}

        {/* 3 Equal-Height Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {tiers.map((tier) => {
            const isCurrent = effectiveTier === tier
            const isPro = tier === 'pro'
            const isUltra = tier === 'ultra'
            const monthlyValue = tier === 'free' ? 0 : tier === 'pro' ? (isYearly ? 20 : 25) : isYearly ? 40 : 50
            const oldMonthlyValue = isYearly && tier !== 'free' ? (tier === 'pro' ? 25 : 50) : null

            return (
              <div
                key={tier}
                id={`tier-card-${tier}`}
                className={`rounded-2xl p-4 bg-[var(--bg-primary)] border flex flex-col h-full relative ${
                  isPro
                    ? 'border-[#d76737]/60'
                    : isCurrent
                    ? 'border-[#d76737]/45'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-[16px] font-bold flex items-center gap-1.5">
                    {isUltra && <Crown size={15} className="text-[#d76737]" />}
                    {isPro && <Sparkles size={15} className="text-[#d76737]" />}
                    <span>{tier === 'free' ? 'Базовый' : tier === 'pro' ? 'Премиум' : 'Winlog Ultra'}</span>
                  </h3>
                  {isPro ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#d76737] text-black">
                      Популярный
                    </span>
                  ) : isCurrent ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                      Активный
                    </span>
                  ) : null}
                </div>

                <div className="mb-3">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-[24px] font-extrabold tabular-nums">
                      {monthlyValue} MDL
                    </span>
                    {oldMonthlyValue !== null && (
                      <span className="text-[13px] text-[var(--text-secondary)] line-through opacity-55 tabular-nums">
                        {oldMonthlyValue} MDL
                      </span>
                    )}
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      {tier === 'free' ? '/ навсегда' : '/ мес'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 min-h-[16px]">
                    {tier === 'free'
                      ? 'Все основные функции бесплатно'
                      : isYearly
                      ? `${monthlyValue * 12} MDL в год · скидка 20%`
                      : `Со скидкой за год — ${tier === 'pro' ? 20 : 40} MDL / мес`}
                  </p>
                </div>

                <ul className="space-y-2 border-t border-[var(--border-subtle)] pt-3 mb-4">
                  {MODAL_FEATURES[tier].map((text) => (
                    <li key={text} className="flex items-start gap-2 text-[12px] leading-snug">
                      <Check size={14} className="text-[#d76737] shrink-0 mt-0.5" strokeWidth={2.4} />
                      <span>{text}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto">
                  {tier === 'free' ? (
                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => {
                        playClick(soundEnabled)
                        onNotify?.('Вы на базовом тарифе')
                      }}
                      className="w-full h-10 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-60 text-[12px] font-bold transition-colors cursor-pointer"
                    >
                      {isCurrent ? 'Текущий план' : 'Базовый доступ'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      id={`checkout-btn-${tier}`}
                      onClick={() => handleCheckout(tier)}
                      className="w-full h-10 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>{getPaymentButtonLabel(effectiveTier, tier, validUntil)}</span>
                      <ExternalLink size={13} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Collapsible FAQ */}
        <div className="border-t border-[var(--border-subtle)] pt-2.5">
          <button
            type="button"
            id="premium-faq-toggle"
            onClick={() => {
              playClick(soundEnabled)
              setShowFaq((prev) => !prev)
            }}
            className="w-full flex items-center justify-between text-left text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors py-1 cursor-pointer"
            aria-expanded={showFaq}
          >
            <span className="flex items-center gap-1.5">
              <HelpCircle size={14} />
              <span>Что будет, когда подписка закончится?</span>
            </span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-200 ${showFaq ? 'rotate-180' : ''}`}
            />
          </button>

          {showFaq && (
            <div
              id="premium-faq-content"
              className="mt-2 p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] leading-relaxed"
            >
              Все твои записи, фото, группы и стрик сохраняются навсегда. После завершения подписки аккаунт переходит на Базовый план без потери данных.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
