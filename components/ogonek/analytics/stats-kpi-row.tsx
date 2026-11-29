'use client'

import type { PeriodStatsResult } from '@/lib/ogonek/stats-2'
import { Flame, Layers, Star, Trophy } from 'lucide-react'

type Props = {
  stats: PeriodStatsResult
}

export function StatsKpiRow({ stats }: Props) {
  const { streak, nextMilestone, avgScore, scoreDelta, pridesCount, gratitudesCount, totalEntries, bestWeekday } =
    stats

  const deltaLabel =
    scoreDelta === null
      ? 'к прошл. пер.: —'
      : scoreDelta > 0
      ? `+${scoreDelta.toFixed(1)} к прошл.`
      : scoreDelta < 0
      ? `${scoreDelta.toFixed(1)} к прошл.`
      : '0.0 к прошл.'

  const deltaColorClass =
    scoreDelta === null
      ? 'text-white/60'
      : scoreDelta > 0
      ? 'text-[#00ba7c]'
      : scoreDelta < 0
      ? 'text-rose-400'
      : 'text-white/60'

  const milestonePercent = Math.max(0, Math.min(100, Math.round((streak / Math.max(1, nextMilestone.target)) * 100)))

  return (
    <section className="grid grid-cols-2 md:grid-cols-4 gap-2.5" aria-label="Ключевые показатели">
      {/* 1. Текущий стрик (единый источник правды с правой колонкой) */}
      <div
        data-testid="kpi-streak-card"
        className="rounded-2xl bg-[#060608] border border-white/[0.11] p-3.5 flex flex-col justify-between min-w-0"
      >
        <div className="flex items-center justify-between gap-1 text-white/60">
          <span className="text-[13px] font-medium truncate">Стрик</span>
          <Flame size={15} className="text-[#d76737] shrink-0" aria-hidden="true" />
        </div>

        <div className="mt-2 flex items-baseline gap-1 min-w-0">
          <span
            data-testid="stats-streak-value"
            className="text-[24px] sm:text-[26px] font-black text-white leading-none tracking-tight tabular-nums"
          >
            {streak}
          </span>
          <span className="text-[13px] font-semibold text-[#d76737]">дн.</span>
        </div>

        <div className="mt-2.5">
          <div className="flex items-center justify-between text-[13px] text-white/60 tabular-nums mb-1">
            <span className="truncate">
              {streak} / {nextMilestone.target} дн.
            </span>
          </div>
          <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#d76737] transition-all duration-300"
              style={{ width: `${streak > 0 ? Math.max(4, milestonePercent) : 0}%` }}
            />
          </div>
        </div>
      </div>

      {/* 2. Средний балл за период */}
      <div
        data-testid="kpi-avg-score-card"
        className="rounded-2xl bg-[#060608] border border-white/[0.11] p-3 sm:p-3.5 flex flex-col justify-between min-w-0"
      >
        <div className="flex items-center justify-between gap-1 text-white/60">
          <span className="text-[13px] font-medium whitespace-nowrap">Ср. балл</span>
          <Star size={14} className="text-[#d76737] shrink-0" aria-hidden="true" />
        </div>

        <div className="mt-2 flex items-baseline gap-1 min-w-0">
          <span className="text-[24px] sm:text-[26px] font-black text-white leading-none tracking-tight tabular-nums">
            {avgScore !== null ? `★ ${avgScore.toFixed(1)}` : '—'}
          </span>
        </div>

        <p className={`mt-2.5 text-[13px] font-medium tabular-nums ${deltaColorClass}`}>
          {deltaLabel}
        </p>
      </div>

      {/* 3. Записей за период */}
      <div
        data-testid="kpi-entries-card"
        className="rounded-2xl bg-[#060608] border border-white/[0.11] p-3 sm:p-3.5 flex flex-col justify-between min-w-0"
      >
        <div className="flex items-center justify-between gap-1 text-white/60">
          <span className="text-[13px] font-medium whitespace-nowrap">Записей</span>
          <Layers size={14} className="text-white/50 shrink-0" aria-hidden="true" />
        </div>

        <div className="mt-2 flex items-baseline gap-1 min-w-0">
          <span className="text-[24px] sm:text-[26px] font-black text-white leading-none tracking-tight tabular-nums">
            {totalEntries}
          </span>
        </div>

        <p className="mt-2.5 text-[13px] text-white/60 tabular-nums leading-tight">
          {pridesCount} горд. · {gratitudesCount} бл.
        </p>
      </div>

      {/* 4. Лучший день недели */}
      <div
        data-testid="kpi-best-weekday-card"
        className="rounded-2xl bg-[#060608] border border-white/[0.11] p-3 sm:p-3.5 flex flex-col justify-between min-w-0"
      >
        <div className="flex items-center justify-between gap-1 text-white/60">
          <span className="text-[13px] font-medium whitespace-nowrap">Лучший день</span>
          <Trophy size={14} className="text-[#d76737] shrink-0" aria-hidden="true" />
        </div>

        <div className="mt-2 min-w-0">
          <span className="block text-[14px] sm:text-[15px] font-bold text-white leading-tight break-words">
            {bestWeekday ? bestWeekday.label : '—'}
          </span>
        </div>

        <p className="mt-2.5 text-[13px] font-medium text-[#d76737] tabular-nums">
          {bestWeekday && bestWeekday.avgScore !== null
            ? `★ ${bestWeekday.avgScore.toFixed(1)}`
            : 'Мало данных'}
        </p>
      </div>
    </section>
  )
}
