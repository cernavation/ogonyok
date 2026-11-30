'use client'

import { TrendingUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ScoreTrendPoint, StatsPeriod } from '@/lib/ogonek/stats-2'

type Props = {
  points: ScoreTrendPoint[]
  period: StatsPeriod
  rangeLabel: string
}

const W = 420
const H = 200
const PAD = { top: 18, right: 16, bottom: 28, left: 32 }
const PLOT_W = W - PAD.left - PAD.right
const PLOT_H = H - PAD.top - PAD.bottom

type Coord = { x: number; y: number; index: number; point: ScoreTrendPoint }

function buildSmoothPath(segments: Coord[][]): { line: string; areas: string[] } {
  const baselineY = PAD.top + PLOT_H
  const lineParts: string[] = []
  const areas: string[] = []

  for (const seg of segments) {
    if (seg.length === 0) continue
    if (seg.length === 1) {
      const p = seg[0]
      // Single point: subtle horizontal short tick so SVG stays valid without NaN
      lineParts.push(`M${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      continue
    }

    let d = `M${seg[0].x.toFixed(1)},${seg[0].y.toFixed(1)}`
    for (let i = 0; i < seg.length - 1; i += 1) {
      const p0 = seg[Math.max(0, i - 1)]
      const p1 = seg[i]
      const p2 = seg[i + 1]
      const p3 = seg[Math.min(seg.length - 1, i + 2)]

      const cp1x = p1.x + (p2.x - p0.x) / 6
      const cp1y = Math.max(PAD.top, Math.min(baselineY, p1.y + (p2.y - p0.y) / 6))
      const cp2x = p2.x - (p3.x - p1.x) / 6
      const cp2y = Math.max(PAD.top, Math.min(baselineY, p2.y - (p3.y - p1.y) / 6))

      d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
    }
    lineParts.push(d)
    const first = seg[0]
    const last = seg[seg.length - 1]
    areas.push(`${d} L${last.x.toFixed(1)},${baselineY.toFixed(1)} L${first.x.toFixed(1)},${baselineY.toFixed(1)} Z`)
  }

  return { line: lineParts.join(' '), areas }
}

export function ScoreDynamicsChart({ points, period, rangeLabel }: Props) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null)

  const ratedCoords = useMemo(() => {
    const n = points.length
    if (n === 0) return { allCoords: [] as Coord[], segments: [] as Coord[][] }

    const xOf = (i: number) => (n === 1 ? PAD.left + PLOT_W / 2 : PAD.left + (PLOT_W * i) / (n - 1))
    const yOf = (score: number) => PAD.top + PLOT_H * (1 - Math.max(0, Math.min(10, score)) / 10)

    const segments: Coord[][] = []
    let currentSeg: Coord[] = []
    const allCoords: Coord[] = []

    points.forEach((pt, idx) => {
      if (pt.avgScore !== null && Number.isFinite(pt.avgScore)) {
        const coord: Coord = { x: xOf(idx), y: yOf(pt.avgScore), index: idx, point: pt }
        allCoords.push(coord)
        currentSeg.push(coord)
      } else if (currentSeg.length > 0) {
        segments.push(currentSeg)
        currentSeg = []
      }
    })
    if (currentSeg.length > 0) segments.push(currentSeg)

    return { allCoords, segments }
  }, [points])

  const { line, areas } = useMemo(() => buildSmoothPath(ratedCoords.segments), [ratedCoords.segments])

  const activePoint =
    activeIdx !== null && points[activeIdx]
      ? points[activeIdx]
      : ratedCoords.allCoords.length > 0
      ? ratedCoords.allCoords[ratedCoords.allCoords.length - 1].point
      : null

  const activeCoord =
    activeIdx !== null
      ? ratedCoords.allCoords.find((c) => c.index === activeIdx) ?? null
      : ratedCoords.allCoords.length > 0
      ? ratedCoords.allCoords[ratedCoords.allCoords.length - 1]
      : null

  const xLabelStep =
    points.length <= 7
      ? 1
      : points.length <= 14
      ? 2
      : points.length <= 31
      ? 7
      : Math.max(2, Math.ceil(points.length / 6))

  return (
    <section
      data-testid="score-dynamics-card"
      className="rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex flex-col justify-between gap-2.5 min-w-0"
      aria-labelledby="score-dynamics-title"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="score-dynamics-title" className="text-[15px] font-bold text-white flex items-center gap-2">
            <TrendingUp size={16} className="text-[#d76737] shrink-0" />
            <span>Динамика балла</span>
          </h2>
          <p className="text-[13px] text-white/60 mt-0.5 truncate">{rangeLabel}</p>
        </div>

        {activePoint && activePoint.avgScore !== null && (
          <div className="text-right shrink-0">
            <span className="block text-[14px] font-bold text-[#d76737] tabular-nums">
              ★ {activePoint.avgScore.toFixed(1)}
            </span>
            <span className="block text-[13px] text-white/60 truncate max-w-[130px]">
              {activePoint.tooltipLabel}
            </span>
          </div>
        )}
      </div>

      {ratedCoords.allCoords.length === 0 ? (
        <div className="h-[180px] flex flex-col items-center justify-center text-center px-3 rounded-xl bg-black/60 border border-white/[0.06]">
          <p className="text-[13px] font-medium text-white/75">За этот период пока нет оценок</p>
          <p className="text-[13px] text-white/55 mt-1">
            Оценивай гордости от 1 до 10★, чтобы видеть кривую прогресса
          </p>
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`График динамики среднего балла за ${rangeLabel}`}
            onMouseLeave={() => setActiveIdx(null)}
          >
            <defs>
              <linearGradient id="winlogScoreArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#d76737" stopOpacity="0.30" />
                <stop offset="100%" stopColor="#d76737" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines 0, 5, 10 */}
            {[2, 5, 8, 10].map((val) => {
              const y = PAD.top + PLOT_H * (1 - val / 10)
              return (
                <g key={val}>
                  <line
                    x1={PAD.left}
                    x2={PAD.left + PLOT_W}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.07)"
                    strokeDasharray={val === 5 ? '3 3' : undefined}
                  />
                  <text
                    x={PAD.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="rgba(255,255,255,0.45)"
                    fontSize="11"
                    fontWeight="600"
                  >
                    {val}
                  </text>
                </g>
              )
            })}

            {/* Vertical guide for active point */}
            {activeCoord && (
              <line
                x1={activeCoord.x}
                x2={activeCoord.x}
                y1={PAD.top}
                y2={PAD.top + PLOT_H}
                stroke="rgba(215, 103, 55, 0.38)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {/* Area fill under smooth curve */}
            {areas.map((areaD, idx) => (
              <path key={idx} d={areaD} fill="url(#winlogScoreArea)" />
            ))}

            {/* Single-point reference line */}
            {ratedCoords.allCoords.length === 1 && (
              <line
                x1={PAD.left}
                x2={PAD.left + PLOT_W}
                y1={ratedCoords.allCoords[0].y}
                y2={ratedCoords.allCoords[0].y}
                stroke="rgba(215, 103, 55, 0.35)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
            )}

            {/* Smooth curve */}
            {line && (
              <path
                d={line}
                fill="none"
                stroke="#d76737"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Interactive dots & wide hit targets */}
            {ratedCoords.allCoords.map((c) => {
              const isSelected = activeCoord?.index === c.index
              return (
                <g key={c.point.key}>
                  {isSelected && (
                    <circle cx={c.x} cy={c.y} r={8} fill="rgba(215, 103, 55, 0.22)" />
                  )}
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isSelected ? 4.5 : points.length > 20 ? 2.2 : 3.2}
                    fill={isSelected ? '#ffffff' : '#d76737'}
                    stroke="#d76737"
                    strokeWidth={isSelected ? 2 : 0}
                  />
                  <rect
                    x={c.x - Math.max(8, PLOT_W / Math.max(1, points.length) / 2)}
                    y={PAD.top}
                    width={Math.max(16, PLOT_W / Math.max(1, points.length))}
                    height={PLOT_H}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setActiveIdx(c.index)}
                    onClick={() => setActiveIdx(c.index)}
                  />
                </g>
              )
            })}

            {/* X-axis labels */}
            {points.map((pt, i) => {
              const isLast = i === points.length - 1
              const show = i % xLabelStep === 0 || (isLast && points.length <= 14)
              if (!show) return null
              const x = points.length === 1 ? PAD.left + PLOT_W / 2 : PAD.left + (PLOT_W * i) / (points.length - 1)
              return (
                <text
                  key={`${pt.key}-${i}`}
                  x={x}
                  y={H - 6}
                  textAnchor={i === 0 ? 'start' : isLast ? 'end' : 'middle'}
                  fill="rgba(255,255,255,0.48)"
                  fontSize="11"
                  fontWeight="600"
                >
                  {pt.label}
                </text>
              )
            })}
          </svg>
        </div>
      )}

      {activePoint && activePoint.avgScore !== null && (
        <div className="flex items-center justify-between text-[13px] text-white/60 pt-1.5 border-t border-white/[0.08] tabular-nums">
          <span className="truncate">{activePoint.tooltipLabel}</span>
          <span>
            {activePoint.daysCount} дн. · {activePoint.pridesCount} горд.
          </span>
        </div>
      )}
    </section>
  )
}
