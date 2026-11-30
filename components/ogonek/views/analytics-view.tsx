'use client'

import { ArrowLeft, BarChart2, Share2, Sparkles } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useEffect, useMemo, useState } from 'react'
import { normalizeTier } from '@/lib/ogonek/permissions'
import { playClick } from '@/lib/ogonek/sound'
import {
  STATS_PERIOD_OPTIONS,
  computePeriodStats,
  type StatsPeriod,
} from '@/lib/ogonek/stats-2'
import { calculateStreak } from '@/lib/ogonek/streak'
import type { Day, ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import {
  DayDetailModal,
  ScoreDynamicsChart,
  StatsKpiRow,
  WeekdayRhythmChart,
  WinlogActivityCity,
} from '../analytics'
import { Lightbox } from '../lightbox'

const RecapModal = dynamic(() => import('../analytics/recap-modal').then((m) => m.RecapModal), {
  ssr: false,
})

type Props = {
  days?: Day[]
  /** Единый источник правды стрика (закрытые дни), синхронизированный с RightRail */
  streak?: number
  onNavigate: (view: ViewId) => void
  onSelectDay?: (dayId: number) => void
  onNotify?: (message: string) => void
  soundEnabled?: boolean
}

export function AnalyticsView({
  days,
  streak: streakProp,
  onNavigate,
  onSelectDay,
  onNotify,
  soundEnabled = true,
}: Props) {
  const { state } = useOgonekStore()
  const [period, setPeriod] = useState<StatsPeriod>('30d')
  const [recapOpen, setRecapOpen] = useState(false)
  const [openedDay, setOpenedDay] = useState<Day | null>(null)
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)

  const effectiveDays = useMemo(() => days ?? state.days ?? [], [days, state.days])

  const username = state.profile?.username
  const isCerna = (username || '').toLowerCase() === 'cernavation'
  const effectiveTier = normalizeTier(
    state.profile?.subscription_tier,
    state.profile?.subscription_expires_at || (state.profile as any)?.subscription_valid_until,
    username
  )
  const isUltra = effectiveTier === 'ultra' || isCerna
  const isFree = !isUltra && effectiveTier === 'free'

  // Single source of truth matching AppShell -> RightRail
  const unifiedStreak = useMemo(() => {
    if (typeof streakProp === 'number' && Number.isFinite(streakProp)) {
      return streakProp
    }
    return effectiveDays.length || calculateStreak(effectiveDays)
  }, [streakProp, effectiveDays])

  const periodStats = useMemo(
    () => computePeriodStats(effectiveDays, period, unifiedStreak),
    [effectiveDays, period, unifiedStreak]
  )

  const [vaultMilestoneNumbers, setVaultMilestoneNumbers] = useState<number[]>([])
  const activeAccountId = state.auth?.activeAccountId

  useEffect(() => {
    if (!activeAccountId || activeAccountId.startsWith('anon-') || activeAccountId.startsWith('acct-guest')) {
      setVaultMilestoneNumbers([])
      return
    }
    let active = true
    fetch(`/api/milestones/vault?userId=${encodeURIComponent(activeAccountId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.success || !Array.isArray(json.milestones)) return
        const nums = json.milestones
          .filter((m: any) => Boolean(m?.saved_to_vault))
          .map((m: any) => Number(m?.day_number || m?.milestone_number))
          .filter((n: number) => Number.isFinite(n) && n > 0)
        setVaultMilestoneNumbers(nums)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [activeAccountId])

  const handleOpenDayById = (dayId: number) => {
    const match = effectiveDays.find((d) => d.id === dayId)
    if (match) {
      playClick(soundEnabled)
      setOpenedDay(match)
    } else {
      onSelectDay?.(dayId)
    }
  }

  return (
    <div className="min-h-screen bg-black pb-24">
      {/* Sticky Pure Black Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-3 bg-black/90 backdrop-blur-md border-b border-white/[0.11]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            className="w-9 h-9 min-w-[36px] min-h-[36px] -ml-1 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
            onClick={() => {
              playClick(soundEnabled)
              onNavigate('home')
            }}
            aria-label="Назад"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[18px] sm:text-[20px] font-bold tracking-tight text-white truncate leading-tight">
              Статистика
            </h1>
            <p className="text-[13px] text-white/60 truncate">Динамика побед</p>
          </div>
        </div>

        <button
          type="button"
          data-testid="share-recap-btn"
          onClick={() => {
            playClick(soundEnabled)
            setRecapOpen(true)
          }}
          className="min-h-[36px] px-3.5 sm:px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
        >
          <Share2 size={14} className="shrink-0" />
          <span>Поделиться итогами</span>
        </button>
      </header>

      <div className="p-4 sm:p-5 flex flex-col gap-4 max-w-full">
        {/* 1. Period Switcher Capsule */}
        <div
          className="w-full rounded-full bg-[#0a0a0c] border border-white/[0.12] p-1 flex items-center gap-1"
          role="tablist"
          aria-label="Период статистики"
        >
          {STATS_PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                data-testid={`stats-period-${opt.id}`}
                aria-selected={active}
                onClick={() => {
                  playClick(soundEnabled)
                  setPeriod(opt.id)
                }}
                className={`flex-auto min-h-[36px] px-2.5 sm:px-3.5 rounded-full text-[13px] font-semibold transition-colors whitespace-nowrap text-center ${
                  active ? 'bg-[#d76737] text-black' : 'text-white/65 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        {/* 2. Top KPI Row (2x2 mobile, 4-col desktop) */}
        <StatsKpiRow stats={periodStats} />

        {/* 3. Interactive 2D/3D Isometric City & Year Activity Heatmap */}
        <WinlogActivityCity
          days={effectiveDays}
          evidenceItems={state.evidenceItems ?? []}
          verifiedAchievements={state.verifiedAchievements ?? []}
          vaultMilestoneNumbers={vaultMilestoneNumbers}
          defaultView="3d"
          onOpenDay={handleOpenDayById}
          soundEnabled={soundEnabled}
        />

        {/* 4. Smooth SVG Trend Chart + Weekday Rhythm Bar Chart */}
        <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr] gap-3">
          <ScoreDynamicsChart
            points={periodStats.trendPoints}
            period={period}
            rangeLabel={periodStats.rangeLabel}
          />
          <WeekdayRhythmChart weekdayStats={periodStats.weekdayStats} />
        </div>

        {/* 5. Clean Real-Data Insights */}
        <section
          className="rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex flex-col gap-1"
          aria-label="Выводы по периоду"
        >
          <div className="flex items-center gap-2 mb-1">
            <Sparkles size={15} className="text-[#d76737]" />
            <h2 className="text-[15px] font-bold text-white">Выводы за период</h2>
          </div>

          <div className="divide-y divide-white/[0.08]">
            {periodStats.insights.map((item) => (
              <div key={item.id} className="py-2.5 flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#d76737] mt-2 shrink-0" />
                <div className="text-[14px] leading-relaxed min-w-0">
                  <strong className="font-semibold text-white">{item.title}:</strong>{' '}
                  <span className="text-white/65">{item.description}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Soft Upgrade Banner for Free users (preserves Step 12 E2E contract) */}
        {isFree && (
          <div
            id="analytics-upgrade-banner"
            className="p-4 rounded-2xl bg-[#060608] border border-white/[0.11] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#d76737]/15 text-[#d76737] flex items-center justify-center shrink-0">
                <BarChart2 size={16} />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-[14px] text-white truncate">
                  Глубокая аналитика и ИИ-инсайты
                </h4>
                <p className="text-[13px] text-white/60 mt-0.5 truncate">
                  Доступны на тарифах Премиум и Ultra
                </p>
              </div>
            </div>
            <button
              type="button"
              id="analytics-upgrade-btn"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('ogonek:open-upgrade', {
                    detail: { feature: 'analytics', force: true },
                  })
                )
              }}
              className="min-h-[36px] px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black font-semibold text-[13px] transition-colors shrink-0"
            >
              Подробнее
            </button>
          </div>
        )}
      </div>

      {/* Recap Card Modal */}
      {recapOpen && (
        <RecapModal
          days={effectiveDays}
          streak={unifiedStreak}
          onClose={() => setRecapOpen(false)}
          onNotify={onNotify}
          soundEnabled={soundEnabled}
        />
      )}

      {/* Day Detail Modal from Heatmap */}
      {openedDay && (
        <DayDetailModal
          day={openedDay}
          onClose={() => setOpenedDay(null)}
          onOpenPhoto={(src) => setLightboxSrc(src)}
          onOpenInFeed={onSelectDay}
        />
      )}

      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
    </div>
  )
}
