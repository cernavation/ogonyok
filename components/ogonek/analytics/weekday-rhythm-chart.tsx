'use client'

import { BarChart3 } from 'lucide-react'
import { useState } from 'react'
import type { WeekdayStat } from '@/lib/ogonek/stats-2'

type Props = {
  weekdayStats: WeekdayStat[]
}

export function WeekdayRhythmChart({ weekdayStats }: Props) {
  const defaultStrongest = weekdayStats.find((w) => w.isStrongest) ?? null
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null)

  const activeStat =
    selectedIdx !== null
      ? weekdayStats[selectedIdx] ?? defaultStrongest
      : defaultStrongest

  return (
    <section
      data-testid="weekday-rhythm-card"
      className="rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex flex-col justify-between gap-2.5 min-w-0"
      aria-labelledby="weekday-rhythm-title"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="weekday-rhythm-title" className="text-[15px] font-bold text-white flex items-center gap-2">
            <BarChart3 size={16} className="text-[#d76737] shrink-0" />
            <span>Ритм по дням</span>
          </h2>
          <p className="text-[13px] text-white/60 mt-0.5">Пн–Вс · средний балл</p>
        </div>
      </div>

      {/* 7-column bar chart */}
      <div className="h-[156px] flex items-end justify-between gap-1.5 pt-5 pb-1">
        {weekdayStats.map((w) => {
          const hasData = w.avgScore !== null && w.avgScore > 0
          const heightPct = hasData ? Math.max(18, Math.min(100, Math.round(((w.avgScore ?? 0) / 10) * 100))) : 10
          const isSelected = activeStat?.weekdayIndex === w.weekdayIndex

          return (
            <div
              key={w.weekdayIndex}
              role="button"
              tabIndex={0}
              onMouseEnter={() => setSelectedIdx(w.weekdayIndex)}
              onClick={() => setSelectedIdx(w.weekdayIndex)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setSelectedIdx(w.weekdayIndex)
                }
              }}
              aria-label={`${w.label}: ${hasData ? `★ ${w.avgScore?.toFixed(1)}, ${w.count} дн.` : 'нет записей'}`}
              className="flex-1 h-full flex flex-col items-center justify-end gap-1.5 cursor-pointer group focus:outline-none"
            >
              <span
                className={`text-[13px] font-bold tabular-nums leading-none ${
                  w.isStrongest ? 'text-[#d76737]' : hasData ? 'text-white/75' : 'text-transparent'
                }`}
                style={{ fontSize: '11px' }}
              >
                {hasData ? w.avgScore?.toFixed(1) : '—'}
              </span>

              <div className="w-full flex-1 flex items-end justify-center px-0.5">
                <div
                  className={`w-full max-w-[26px] rounded-t-lg transition-all duration-300 ${
                    w.isStrongest
                      ? 'bg-[#d76737] shadow-[0_0_16px_rgba(215,103,55,0.32)]'
                      : hasData
                      ? isSelected
                        ? 'bg-white/35'
                        : 'bg-white/[0.16] group-hover:bg-white/[0.28]'
                      : 'bg-white/[0.05]'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>

              <span
                className={`text-[13px] font-semibold leading-none ${
                  w.isStrongest || isSelected ? 'text-white' : 'text-white/60'
                }`}
              >
                {w.shortLabel}
              </span>
            </div>
          )
        })}
      </div>

      {/* Selected weekday detail strip */}
      <div className="flex items-center justify-between text-[13px] text-white/60 pt-1.5 border-t border-white/[0.08] tabular-nums">
        {activeStat && activeStat.avgScore !== null ? (
          <>
            <span className="font-medium text-white truncate">{activeStat.label}</span>
            <span>
              ★ {activeStat.avgScore.toFixed(1)} · {activeStat.count} дн.
            </span>
          </>
        ) : (
          <span>Нет закрытых дней за период</span>
        )}
      </div>
    </section>
  )
}
