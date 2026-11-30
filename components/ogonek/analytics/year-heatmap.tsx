'use client'

import { Calendar, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { HeatmapCell, YearHeatmapData } from '@/lib/ogonek/stats-2'

type Props = {
  heatmap: YearHeatmapData
  onOpenDay?: (dayId: number) => void
}

const CELL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'rgba(255, 255, 255, 0.04)',
  1: 'rgba(215, 103, 55, 0.28)',
  2: 'rgba(215, 103, 55, 0.50)',
  3: 'rgba(215, 103, 55, 0.75)',
  4: '#d76737',
}

const WEEKDAY_AXIS = [
  { row: 0, label: 'Пн' },
  { row: 2, label: 'Ср' },
  { row: 4, label: 'Пт' },
]

export function YearHeatmap({ heatmap, onOpenDay }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null)
  const [pinnedCell, setPinnedCell] = useState<HeatmapCell | null>(null)

  const latestClosedCell = useMemo(() => {
    for (let w = heatmap.weeks.length - 1; w >= 0; w -= 1) {
      const col = heatmap.weeks[w]
      for (let r = col.length - 1; r >= 0; r -= 1) {
        if (col[r].isClosed && !col[r].isFuture) {
          return col[r]
        }
      }
    }
    return null
  }, [heatmap.weeks])

  // Auto-scroll horizontally to the rightmost/current month on mount (critical for 390px mobile)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const scrollToEnd = () => {
      el.scrollLeft = el.scrollWidth
    }
    scrollToEnd()
    const raf = requestAnimationFrame(scrollToEnd)
    return () => cancelAnimationFrame(raf)
  }, [heatmap.weeks.length])

  const activeCell = hoveredCell ?? pinnedCell ?? latestClosedCell
  const monthLabelMap = useMemo(() => {
    const m = new Map<number, string>()
    heatmap.monthLabels.forEach((lbl) => m.set(lbl.weekIndex, lbl.label))
    return m
  }, [heatmap.monthLabels])

  return (
    <section
      data-testid="year-heatmap-card"
      className="rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex flex-col gap-3 min-w-0"
      aria-labelledby="year-heatmap-title"
    >
      {/* Header + Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="year-heatmap-title" className="text-[15px] font-bold text-white flex items-center gap-2">
            <Calendar size={16} className="text-[#d76737] shrink-0" />
            <span>Активность за год</span>
          </h2>
          <p className="text-[13px] text-white/60 mt-0.5 tabular-nums">
            {heatmap.totalActiveDaysInYear} закр. дн. за последние 12 месяцев
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-[13px] text-white/60 select-none" aria-hidden="true">
          <span>Меньше</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className="w-2.5 h-2.5 rounded-[2px] border border-white/[0.06]"
              style={{ backgroundColor: CELL_COLORS[lvl] }}
            />
          ))}
          <span>Больше</span>
        </div>
      </div>

      {/* Scrollable Heatmap Grid (strictly internal scroll so page has 0px overflow) */}
      <div className="relative min-w-0 max-w-full">
        <div
          ref={scrollRef}
          data-testid="year-heatmap-scroll"
          className="overflow-x-auto no-scrollbar pb-1"
          onMouseLeave={() => setHoveredCell(null)}
        >
          <div className="inline-flex gap-2 w-max pr-1">
            {/* Weekday labels column (with solid top corner mask so scrolled month labels don't bleed) */}
            <div className="sticky left-0 z-20 bg-[#060608] pr-2 flex flex-col">
              <div className="h-[20px] bg-[#060608]" aria-hidden="true" />
              <div className="grid grid-rows-7 gap-[3px]">
                {Array.from({ length: 7 }).map((_, rowIdx) => {
                  const label = WEEKDAY_AXIS.find((a) => a.row === rowIdx)?.label
                  return (
                    <span
                      key={rowIdx}
                      className="h-[11px] sm:h-[12px] flex items-center justify-end text-white/55 select-none leading-none"
                      aria-hidden="true"
                      style={{ fontSize: '10px', width: '16px' }}
                    >
                      {label || ''}
                    </span>
                  )
                })}
              </div>
            </div>

            {/* Weeks columns */}
            <div className="flex flex-col gap-1">
              {/* Month Labels row */}
              <div className="flex gap-[3px] h-[16px] items-center" aria-hidden="true">
                {heatmap.weeks.map((_, weekIdx) => {
                  const label = monthLabelMap.get(weekIdx)
                  return (
                    <div key={weekIdx} className="w-[11px] sm:w-[12px] relative shrink-0">
                      {label && (
                        <span
                          className="absolute left-0 top-0 whitespace-nowrap text-white/60 font-medium leading-none"
                          style={{ fontSize: '10px' }}
                        >
                          {label}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* 53 x 7 Matrix */}
              <div className="flex gap-[3px]" role="grid" aria-label="Тепловая карта активности за 365 дней">
                {heatmap.weeks.map((week, weekIdx) => (
                  <div key={weekIdx} className="grid grid-rows-7 gap-[3px]" role="row">
                    {week.map((cell) => {
                      const isActive = activeCell?.dateKey === cell.dateKey
                      if (cell.isFuture) {
                        return (
                          <span
                            key={cell.dateKey}
                            className="w-[11px] h-[11px] sm:w-[12px] sm:h-[12px] rounded-[2.5px] opacity-0 pointer-events-none"
                            aria-hidden="true"
                          />
                        )
                      }

                      return (
                        <span
                          key={cell.dateKey}
                          role="gridcell"
                          tabIndex={0}
                          aria-label={`${cell.dateLabel}: ${
                            cell.isClosed
                              ? `День #${cell.dayId}${cell.score ? `, балл ${cell.score}` : ''}`
                              : 'нет записи'
                          }`}
                          onMouseEnter={() => setHoveredCell(cell)}
                          onFocus={() => setHoveredCell(cell)}
                          onClick={() => {
                            setPinnedCell(cell)
                            setHoveredCell(cell)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setPinnedCell(cell)
                              setHoveredCell(cell)
                            }
                          }}
                          className={`w-[11px] h-[11px] sm:w-[12px] sm:h-[12px] rounded-[2.5px] cursor-pointer transition-transform duration-100 ${
                            isActive
                              ? 'ring-2 ring-white scale-110 z-10'
                              : cell.isToday
                              ? 'ring-1 ring-white/40'
                              : 'hover:ring-1 hover:ring-white/50'
                          }`}
                          style={{
                            backgroundColor: CELL_COLORS[cell.level],
                            boxShadow:
                              cell.level === 4 ? '0 0 8px rgba(215, 103, 55, 0.35)' : undefined,
                          }}
                        />
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Selected / Hovered Day Detail Strip */}
      <div
        data-testid="year-heatmap-tooltip"
        className="rounded-xl border border-white/[0.09] bg-black px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-h-[54px]"
      >
        {activeCell ? (
          activeCell.isClosed && activeCell.dayId !== null ? (
            <>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-white">{activeCell.dateLabel}</span>
                  <span className="text-[13px] font-bold text-[#d76737]">День #{activeCell.dayId}</span>
                  {activeCell.score !== null && (
                    <span className="text-[13px] font-bold text-white/90 tabular-nums">
                      ★ {activeCell.score.toFixed(1)}
                    </span>
                  )}
                </div>
                {activeCell.mainPride && (
                  <p className="text-[13px] text-white/65 truncate mt-0.5">{activeCell.mainPride}</p>
                )}
              </div>
              {onOpenDay && (
                <button
                  type="button"
                  data-testid="heatmap-open-day-btn"
                  onClick={() => onOpenDay(activeCell.dayId!)}
                  className="min-h-[34px] px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-[13px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0"
                >
                  <span>Открыть день</span>
                  <ChevronRight size={14} />
                </button>
              )}
            </>
          ) : (
            <div className="flex items-center justify-between w-full gap-2">
              <span className="text-[13px] font-medium text-white">{activeCell.dateLabel}</span>
              <span className="text-[13px] text-white/55">Записи за этот день нет</span>
            </div>
          )
        ) : (
          <p className="text-[13px] text-white/60">
            Наведи на клетку или нажми на день, чтобы увидеть детали
          </p>
        )}
      </div>

      {/* Motivational starter caption for new users */}
      {heatmap.totalActiveDaysInYear <= 7 && (
        <p className="text-[13px] text-white/60 leading-relaxed">
          Твоя карта года только начинается — каждый закрытый день зажигает клетку
        </p>
      )}
    </section>
  )
}
