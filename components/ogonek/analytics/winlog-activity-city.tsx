'use client'

import {
  Box,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  RotateCcw,
  Zap,
} from 'lucide-react'
import * as React from 'react'
import { extractCalendarDateKey, formatLocalDateKey } from '@/lib/ogonek/calendar-date'
import { playClick } from '@/lib/ogonek/sound'
import {
  buildYearHeatmap,
  isClosedDay,
  resolveDayDateKey,
  resolveDayScore,
  resolveTopPrideOfDay,
  type HeatmapCell,
} from '@/lib/ogonek/stats-2'
import type { Day, EvidenceItem, VerifiedAchievement } from '@/lib/ogonek/types'

export type ActivityViewMode = '3d' | '2d'
export type ActivityRangeMode = '4w' | '12w' | 'year'

export interface WinlogActivityCityProps {
  days: Day[]
  evidenceItems?: EvidenceItem[]
  verifiedAchievements?: VerifiedAchievement[]
  vaultMilestoneNumbers?: number[]
  defaultView?: ActivityViewMode
  onOpenDay?: (dayId: number) => void
  soundEnabled?: boolean
}

type Point = [number, number]

export type ActivityBlock = {
  dateKey: string
  dateLabel: string
  shortLabel: string
  day: Day | null
  dayId: number | null
  score: number | null
  pridesCount: number
  level: 0 | 1 | 2 | 3 | 4
  heightZ: number
  mainPride: string | null
  isClosed: boolean
  inVault: boolean
  isToday: boolean
  isFuture: boolean
  column: number
  row: number
}

const DEFAULT_YAW = Math.PI / 6
const MIN_YAW = 0.24
const MAX_YAW = 0.81

const LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '#16161c',
  1: '#522717',
  2: '#823c22',
  3: '#b8532a',
  4: '#d76737',
}

const RU_MONTH_STEMS: Array<[string, string]> = [
  ['янв', '01'],
  ['фев', '02'],
  ['мар', '03'],
  ['апр', '04'],
  ['май', '05'],
  ['мая', '05'],
  ['июн', '06'],
  ['июл', '07'],
  ['авг', '08'],
  ['сен', '09'],
  ['окт', '10'],
  ['ноя', '11'],
  ['дек', '12'],
]

const WEEKDAY_AXIS = [
  { row: 0, label: 'Пн' },
  { row: 2, label: 'Ср' },
  { row: 4, label: 'Пт' },
] as const

function parseDateKeyLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0)
}

function addDaysToKey(dateKey: string, delta: number): string {
  const dt = parseDateKeyLocalNoon(dateKey)
  dt.setDate(dt.getDate() + delta)
  return formatLocalDateKey(dt)
}

function mondayFirstWeekdayFromKey(dateKey: string): number {
  const jsDay = parseDateKeyLocalNoon(dateKey).getDay()
  return (jsDay + 6) % 7
}

function formatLongDateRu(dateKey: string): string {
  return parseDateKeyLocalNoon(dateKey).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function formatShortDateRu(dateKey: string): string {
  return parseDateKeyLocalNoon(dateKey)
    .toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
    })
    .replace(/\s*г\.?$/, '')
}

function parseEvidenceDateKey(rawDate?: string | null): string | null {
  if (!rawDate || typeof rawDate !== 'string') return null
  const trimmed = rawDate.trim()
  if (!trimmed) return null

  // 1. ISO YYYY-MM-DD or timestamp
  const isoMatch = extractCalendarDateKey(trimmed)
  if (isoMatch) return isoMatch

  // 2. Numeric DD.MM.YYYY (e.g. toLocaleDateString('ru-RU'))
  const dotMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(trimmed)
  if (dotMatch) {
    const d = Number(dotMatch[1])
    const m = Number(dotMatch[2])
    const y = Number(dotMatch[3])
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1970) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }

  // 3. Russian textual date like "29 НОЯБРЯ 2026 Г." or "29 нояб. 2026"
  const textMatch = /(\d{1,2})\s+([а-яё]+)\.?\s+(\d{4})/i.exec(trimmed)
  if (textMatch) {
    const d = Number(textMatch[1])
    const monthWord = textMatch[2].toLowerCase()
    const y = Number(textMatch[3])
    const found = RU_MONTH_STEMS.find(([stem]) => monthWord.startsWith(stem))
    if (found && d >= 1 && d <= 31 && y >= 1970) {
      return `${y}-${found[1]}-${String(d).padStart(2, '0')}`
    }
  }

  return null
}

function normalizeMatchText(raw?: string | null): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function computeActivityLevel(score: number | null, isClosed: boolean): 0 | 1 | 2 | 3 | 4 {
  if (!isClosed) return 0
  if (score === null || !Number.isFinite(score) || score < 6.0) return 1
  if (score < 7.5) return 2
  if (score < 8.8) return 3
  return 4
}

function computeBuildingHeightZ(
  day: Day | null,
  score: number | null,
  isClosed: boolean,
  isFuture: boolean
): number {
  if (isFuture || !isClosed || !day) return 0
  const pridesCount = (day.prides || []).filter(
    (p) => p?.text && p.text.trim() !== '' && p.text.trim() !== '—'
  ).length
  const clampedScore =
    score !== null && Number.isFinite(score) ? Math.max(1, Math.min(10, score)) : 5.0
  const scoreNorm = Math.pow((clampedScore - 1) / 9, 1.3)
  const pridesBonus = Math.min(5, Math.max(1, pridesCount)) * 0.055
  return Number((0.18 + scoreNorm * 0.98 + pridesBonus).toFixed(3))
}

/**
 * Resolves exact set of YYYY-MM-DD calendar date keys that have entries saved/verified
 * in Evidence Vault:
 *  - saved EvidenceItems (matched by pride/title text, day # reference, or calendar date)
 *  - verified/active VerifiedAchievements
 *  - explicit inVault / savedToVault flags on Day or PrideEntry
 *  - saved milestone records from /api/milestones/vault
 */
export function resolveVaultDateKeys(params: {
  days: Day[]
  evidenceItems?: EvidenceItem[]
  verifiedAchievements?: VerifiedAchievement[]
  vaultMilestoneNumbers?: number[]
}): Set<string> {
  const vaultKeys = new Set<string>()
  const dayById = new Map<number, { day: Day; key: string }>()
  const prideTextToKeys = new Map<string, string[]>()

  for (const day of params.days || []) {
    if (!day) continue
    const key = resolveDayDateKey(day)
    if (!key) continue

    dayById.set(day.id, { day, key })

    // Direct Day or Pride vault flag checks
    const dayFlags = day as Record<string, unknown>
    if (dayFlags.inVault === true || dayFlags.savedToVault === true || dayFlags.saved_to_vault === true) {
      vaultKeys.add(key)
    }

    for (const pride of day.prides || []) {
      if (!pride) continue
      const pFlags = pride as Record<string, unknown>
      if (pFlags.inVault === true || pFlags.savedToVault === true || pFlags.in_vault === true) {
        vaultKeys.add(key)
      }
      const norm = normalizeMatchText(pride.text)
      if (norm && norm !== '—') {
        const list = prideTextToKeys.get(norm) ?? []
        list.push(key)
        prideTextToKeys.set(norm, list)
      }
    }

    const titleNorm = normalizeMatchText(day.title)
    if (titleNorm && titleNorm !== '—') {
      const list = prideTextToKeys.get(titleNorm) ?? []
      list.push(key)
      prideTextToKeys.set(titleNorm, list)
    }
  }

  for (const num of params.vaultMilestoneNumbers || []) {
    const matched = dayById.get(num)
    if (matched) vaultKeys.add(matched.key)
  }

  for (const ach of params.verifiedAchievements || []) {
    if (!ach || ach.status === 'rejected') continue
    const k1 = extractCalendarDateKey(ach.verifiedAtISO)
    const k2 = extractCalendarDateKey(ach.achievedAtISO)
    if (k1) vaultKeys.add(k1)
    else if (k2) vaultKeys.add(k2)
  }

  for (const item of params.evidenceItems || []) {
    if (!item) continue
    let matchedSpecificDay = false

    // Match explicit pride text saved via "В Сейф доказательств" or custom entry matching a day pride
    const titleNorm = normalizeMatchText(item.title)
    if (titleNorm) {
      const matchedKeys = prideTextToKeys.get(titleNorm)
      if (matchedKeys && matchedKeys.length > 0) {
        for (const k of matchedKeys) vaultKeys.add(k)
        matchedSpecificDay = true
      }
    }

    // Match explicit День #N / day-N references inside id, description, or tags
    const refSources = [item.id, item.description, ...(Array.isArray(item.tags) ? item.tags : [])]
      .filter(Boolean)
      .join(' ')
    const dayRefMatches = refSources.matchAll(/(?:день\s*#|day[-_#]?)\s*(\d+)/gi)
    for (const m of dayRefMatches) {
      const num = Number(m[1])
      if (Number.isFinite(num) && dayById.has(num)) {
        vaultKeys.add(dayById.get(num)!.key)
        matchedSpecificDay = true
      }
    }

    // Fallback to item's calendar date when it directly corresponds to a date
    if (!matchedSpecificDay) {
      const itemKey = parseEvidenceDateKey(item.date)
      if (itemKey) vaultKeys.add(itemKey)
    }
  }

  return vaultKeys
}

function buildDayByKeyMap(days: Day[]): Map<string, Day> {
  const map = new Map<string, Day>()
  for (const day of days || []) {
    if (!isClosedDay(day)) continue
    const key = resolveDayDateKey(day)
    if (!key) continue
    const existing = map.get(key)
    if (!existing) {
      map.set(key, day)
    } else {
      const existingScore = resolveDayScore(existing) ?? 0
      const curScore = resolveDayScore(day) ?? 0
      if (curScore >= existingScore) {
        map.set(key, day)
      }
    }
  }
  return map
}

function buildWindowBlocks(
  dayByKey: Map<string, Day>,
  vaultKeys: Set<string>,
  endKey: string,
  weeks: 4 | 12
): ActivityBlock[] {
  const endWd = mondayFirstWeekdayFromKey(endKey)
  const firstKey = addDaysToKey(endKey, -endWd - (weeks - 1) * 7)

  return Array.from({ length: weeks * 7 }, (_, index) => {
    const dateKey = addDaysToKey(firstKey, index)
    const isFuture = dateKey > endKey
    const day = !isFuture ? (dayByKey.get(dateKey) ?? null) : null
    const closed = Boolean(day && isClosedDay(day))
    const score = day && closed ? resolveDayScore(day) : null
    const pridesCount =
      day && closed
        ? (day.prides || []).filter((p) => p?.text && p.text.trim() !== '' && p.text.trim() !== '—')
            .length
        : 0
    const topPride = day && closed ? resolveTopPrideOfDay(day) : null
    const level = computeActivityLevel(score, closed)
    const heightZ = computeBuildingHeightZ(day, score, closed, isFuture)

    return {
      dateKey,
      dateLabel: formatLongDateRu(dateKey),
      shortLabel: formatShortDateRu(dateKey),
      day,
      dayId: day && closed ? day.id : null,
      score,
      pridesCount,
      level,
      heightZ,
      mainPride: topPride?.text ?? null,
      isClosed: closed,
      inVault: !isFuture && vaultKeys.has(dateKey),
      isToday: dateKey === endKey,
      isFuture,
      column: Math.floor(index / 7),
      row: index % 7,
    }
  })
}

const formatSvgPoints = (vertices: Point[]) =>
  vertices.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')

const lerpPoints = (flat: Point[], city: Point[], progress: number): Point[] =>
  flat.map(([x, y], idx) => [
    x + (city[idx][0] - x) * progress,
    y + (city[idx][1] - y) * progress,
  ])

function computeIsometricGeometry(
  blocks: ActivityBlock[],
  width: number,
  height: number,
  yaw: number
) {
  const columns = Math.max(1, blocks.length / 7)
  const project = (x: number, y: number, z = 0): Point => [
    x * Math.cos(yaw) - y * Math.sin(yaw),
    (x * Math.sin(yaw) + y * Math.cos(yaw)) * 0.46 - z,
  ]

  const raw = blocks.map((block) => {
    const x = block.column
    const y = block.row
    const size = 0.79
    const z = block.heightZ
    return {
      base: [
        project(x, y),
        project(x + size, y),
        project(x + size, y + size),
        project(x, y + size),
      ] as Point[],
      roof: [
        project(x, y, z),
        project(x + size, y, z),
        project(x + size, y + size, z),
        project(x, y + size, z),
      ] as Point[],
    }
  })

  const ground: Point[] = [
    project(-0.34, -0.34),
    project(columns - 0.04, -0.34),
    project(columns - 0.04, 6.98),
    project(-0.34, 6.98),
  ]

  const vertices = [...ground, ...raw.flatMap((item) => [...item.base, ...item.roof])]
  const minX = Math.min(...vertices.map((p) => p[0]))
  const maxX = Math.max(...vertices.map((p) => p[0]))
  const minY = Math.min(...vertices.map((p) => p[1]))
  const maxY = Math.max(...vertices.map((p) => p[1]))
  const scale = Math.min((width - 32) / (maxX - minX || 1), (height - 42) / (maxY - minY || 1))
  const offsetX = (width - (maxX - minX) * scale) / 2
  const offsetY = (height - (maxY - minY) * scale) / 2 - 2
  const fit = ([x, y]: Point): Point => [(x - minX) * scale + offsetX, (y - minY) * scale + offsetY]

  const cell = Math.min(28, (width - 56) / columns, (height - 54) / 7)
  const gap = Math.max(3, cell * 0.16)
  const flatX = (width - columns * cell) / 2 + 12
  const flatY = (height - 7 * cell) / 2 + 4

  return {
    ground: ground.map(fit),
    flatX,
    flatY,
    cell,
    blocks: raw
      .map((item, idx) => {
        const block = blocks[idx]
        const x = flatX + block.column * cell
        const y = flatY + block.row * cell
        const flat: Point[] = [
          [x, y],
          [x + cell - gap, y],
          [x + cell - gap, y + cell - gap],
          [x, y + cell - gap],
        ]
        return {
          ...block,
          flat,
          base: item.base.map(fit),
          roof: item.roof.map(fit),
          depth: block.column * Math.sin(yaw) + block.row * Math.cos(yaw),
        }
      })
      .sort((a, b) => a.depth - b.depth),
  }
}

function useMorph(targetView: ActivityViewMode, isSvgView: boolean) {
  const target = isSvgView && targetView === '3d' ? 1 : 0
  const [progress, setProgress] = React.useState(target)
  const currentRef = React.useRef(progress)

  React.useEffect(() => {
    if (!isSvgView) {
      currentRef.current = 0
      setProgress(0)
      return
    }
    const desired = targetView === '3d' ? 1 : 0
    if (currentRef.current === desired) return

    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      currentRef.current = desired
      setProgress(desired)
      return
    }

    const from = currentRef.current
    const start = performance.now()
    let raf = 0

    const step = (now: number) => {
      const elapsed = Math.min(1, (now - start) / 380)
      const eased = 1 - Math.pow(1 - elapsed, 3)
      currentRef.current = from + (desired - from) * eased
      setProgress(currentRef.current)
      if (elapsed < 1) {
        raf = requestAnimationFrame(step)
      }
    }

    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [targetView, isSvgView])

  return progress
}

export function WinlogActivityCity({
  days,
  evidenceItems = [],
  verifiedAchievements = [],
  vaultMilestoneNumbers = [],
  defaultView = '3d',
  onOpenDay,
  soundEnabled = true,
}: WinlogActivityCityProps) {
  const uid = React.useId()
  const todayKey = React.useMemo(() => formatLocalDateKey(new Date()), [])

  const [viewMode, setViewMode] = React.useState<ActivityViewMode>(defaultView)
  const [rangeMode, setRangeMode] = React.useState<ActivityRangeMode>('12w')
  const [manualRange, setManualRange] = React.useState(false)
  const [plotWidth, setPlotWidth] = React.useState(560)
  const [yaw, setYaw] = React.useState(DEFAULT_YAW)
  const [dragging, setDragging] = React.useState(false)

  // Strictly separated: hoveredInfo (ephemeral pointer tooltip) vs selectedDateKey (click/tap only)
  const [selectedDateKey, setSelectedDateKey] = React.useState<string>('')
  const hasUserSelectedRef = React.useRef(false)
  const [hoverInfo, setHoverInfo] = React.useState<{
    dateKey: string
    x: number
    y: number
  } | null>(null)

  const plotRef = React.useRef<HTMLDivElement>(null)
  const yearWrapRef = React.useRef<HTMLDivElement>(null)
  const yearScrollRef = React.useRef<HTMLDivElement>(null)
  const dragRef = React.useRef<{
    startX: number
    startYaw: number
    moved: boolean
    pointerId: number
  } | null>(null)
  const skipClickRef = React.useRef(false)

  // Responsive container measurement (mobile < 480px auto-selects 4 weeks in 3D unless overridden)
  React.useEffect(() => {
    const el = plotRef.current ?? yearWrapRef.current
    if (!el) return
    const measure = () => {
      const nextWidth = Math.max(240, el.getBoundingClientRect().width)
      setPlotWidth(nextWidth)
      if (!manualRange && viewMode === '3d') {
        setRangeMode(nextWidth < 480 ? '4w' : '12w')
      }
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure)
      ro.observe(el)
      return () => ro.disconnect()
    }
    return undefined
  }, [manualRange, viewMode, rangeMode])

  const dayByKey = React.useMemo(() => buildDayByKeyMap(days), [days])

  const vaultDateKeys = React.useMemo(
    () =>
      resolveVaultDateKeys({
        days,
        evidenceItems,
        verifiedAchievements,
        vaultMilestoneNumbers,
      }),
    [days, evidenceItems, verifiedAchievements, vaultMilestoneNumbers]
  )

  // Annual data for counts + 2D Year grid
  const yearHeatmap = React.useMemo(() => buildYearHeatmap(days), [days])

  const effectiveSvgWeeks: 4 | 12 = rangeMode === '4w' ? 4 : 12
  const svgBlocks = React.useMemo(
    () => buildWindowBlocks(dayByKey, vaultDateKeys, todayKey, effectiveSvgWeeks),
    [dayByKey, vaultDateKeys, todayKey, effectiveSvgWeeks]
  )

  // Normalized flat list of calendar blocks for the active mode (used for selection + ← / → stepping)
  const flatActiveCells = React.useMemo(() => {
    if (viewMode === '2d' && rangeMode === 'year') {
      const out: Array<{
        dateKey: string
        dateLabel: string
        shortLabel: string
        dayId: number | null
        score: number | null
        level: 0 | 1 | 2 | 3 | 4
        mainPride: string | null
        isClosed: boolean
        inVault: boolean
        isToday: boolean
        isFuture: boolean
      }> = []

      for (const week of yearHeatmap.weeks) {
        for (const cell of week) {
          if (cell.isFuture) continue
          const matchedDay = dayByKey.get(cell.dateKey) ?? null
          const score = matchedDay ? resolveDayScore(matchedDay) : cell.score
          const lvl = computeActivityLevel(score, cell.isClosed)
          out.push({
            dateKey: cell.dateKey,
            dateLabel: cell.dateLabel,
            shortLabel: formatShortDateRu(cell.dateKey),
            dayId: cell.dayId,
            score,
            level: lvl,
            mainPride: cell.mainPride,
            isClosed: cell.isClosed,
            inVault: vaultDateKeys.has(cell.dateKey),
            isToday: cell.isToday,
            isFuture: false,
          })
        }
      }
      return out
    }

    return svgBlocks
      .filter((b) => !b.isFuture)
      .map((b) => ({
        dateKey: b.dateKey,
        dateLabel: b.dateLabel,
        shortLabel: b.shortLabel,
        dayId: b.dayId,
        score: b.score,
        level: b.level,
        mainPride: b.mainPride,
        isClosed: b.isClosed,
        inVault: b.inVault,
        isToday: b.isToday,
        isFuture: false,
      }))
  }, [viewMode, rangeMode, yearHeatmap.weeks, dayByKey, vaultDateKeys, svgBlocks])

  // Auto-pick latest closed day initially or if user hasn't clicked a specific day yet
  const resolvedSelectedKey = React.useMemo(() => {
    if (selectedDateKey && flatActiveCells.some((c) => c.dateKey === selectedDateKey)) {
      return selectedDateKey
    }
    const latestClosed = [...flatActiveCells].reverse().find((c) => c.isClosed)
    return latestClosed?.dateKey ?? flatActiveCells.at(-1)?.dateKey ?? todayKey
  }, [selectedDateKey, flatActiveCells, todayKey])

  const selectedCell = React.useMemo(() => {
    return (
      flatActiveCells.find((c) => c.dateKey === resolvedSelectedKey) ??
      flatActiveCells.at(-1) ??
      null
    )
  }, [flatActiveCells, resolvedSelectedKey])

  const selectedIndex = React.useMemo(
    () =>
      selectedCell
        ? flatActiveCells.findIndex((c) => c.dateKey === selectedCell.dateKey)
        : -1,
    [flatActiveCells, selectedCell]
  )

  // Map for quick hover tooltip lookup
  const cellByKey = React.useMemo(() => {
    const m = new Map<string, (typeof flatActiveCells)[number]>()
    for (const c of flatActiveCells) m.set(c.dateKey, c)
    return m
  }, [flatActiveCells])

  const hoveredCell = hoverInfo ? (cellByKey.get(hoverInfo.dateKey) ?? null) : null

  // Auto-scroll rightmost current month in 2D Year grid
  React.useEffect(() => {
    if (viewMode !== '2d' || rangeMode !== 'year') return
    const el = yearScrollRef.current
    if (!el) return
    const snapRight = () => {
      el.scrollLeft = el.scrollWidth
    }
    snapRight()
    const raf = requestAnimationFrame(snapRight)
    return () => cancelAnimationFrame(raf)
  }, [viewMode, rangeMode, yearHeatmap.weeks.length])

  const isSvgView = viewMode === '3d' || rangeMode !== 'year'
  const morphProgress = useMorph(viewMode, isSvgView)
  const svgHeight = plotWidth < 480 ? 250 : 276

  const layout = React.useMemo(
    () => computeIsometricGeometry(svgBlocks, plotWidth, svgHeight, yaw),
    [svgBlocks, plotWidth, svgHeight, yaw]
  )

  const monthLabelMap = React.useMemo(() => {
    const m = new Map<number, string>()
    yearHeatmap.monthLabels.forEach((lbl) => m.set(lbl.weekIndex, lbl.label))
    return m
  }, [yearHeatmap.monthLabels])

  const cameraMoved = Math.abs(yaw - DEFAULT_YAW) > 0.005

  const handleSelectDateKey = (dateKey: string) => {
    playClick(soundEnabled)
    hasUserSelectedRef.current = true
    setSelectedDateKey(dateKey)
    setHoverInfo(null)
  }

  const handleStepDay = (delta: number) => {
    if (selectedIndex < 0) return
    const target = flatActiveCells[selectedIndex + delta]
    if (target) {
      handleSelectDateKey(target.dateKey)
    }
  }

  const switchToView = (nextView: ActivityViewMode) => {
    playClick(soundEnabled)
    setHoverInfo(null)
    if (nextView === '3d' && rangeMode === 'year') {
      setRangeMode(plotWidth < 480 ? '4w' : '12w')
    }
    setViewMode(nextView)
  }

  const computeRelativeTooltipPos = (
    container: HTMLElement | null,
    clientX: number,
    clientY: number,
    boxHeight: number
  ) => {
    if (!container) return { x: 12, y: 12 }
    const rect = container.getBoundingClientRect()
    const relY = clientY - rect.top
    const preferredY = relY < 68 ? relY + 18 : relY - 56
    return {
      x: Math.max(8, Math.min(Math.max(8, rect.width - 216), clientX - rect.left + 12)),
      y: Math.max(6, Math.min(Math.max(6, boxHeight - 62), preferredY)),
    }
  }

  const rangeStartLabel = flatActiveCells[0]?.shortLabel ?? ''
  const rangeEndLabel = flatActiveCells.at(-1)?.shortLabel ?? ''

  const handleRangeChange = (nextRange: ActivityRangeMode) => {
    playClick(soundEnabled)
    setHoverInfo(null)
    setManualRange(true)
    if (nextRange === 'year') {
      setViewMode('2d')
    }
    setRangeMode(nextRange)
    if (!hasUserSelectedRef.current) {
      setSelectedDateKey('')
    }
  }

  return (
    <section
      data-testid="year-heatmap-card"
      className="rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex flex-col gap-3 min-w-0"
      aria-labelledby={`${uid}-title`}
    >
      {/* Card Header + View Mode & Range Switchers */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="min-w-0">
          <h2 id={`${uid}-title`} className="text-[15px] font-bold text-white flex items-center gap-2">
            <Calendar size={16} className="text-[#d76737] shrink-0" />
            <span>Активность побед</span>
          </h2>
          <p className="text-[13px] text-white/60 mt-0.5 tabular-nums">
            {yearHeatmap.totalActiveDaysInYear} закр. дн. за последние 12 месяцев
            {vaultDateKeys.size > 0 && (
              <span className="text-[#34d399]"> · {vaultDateKeys.size} в Vault</span>
            )}
          </p>
        </div>

        {/* Scale Pills + 2D/3D Toggle */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Scale Pills */}
          <div
            className="rounded-full bg-[#0a0a0c] border border-white/[0.12] p-0.5 inline-flex items-center gap-0.5"
            role="group"
            aria-label="Масштаб периода карты"
          >
            {(
              [
                { id: '4w', label: '4 нед.' },
                { id: '12w', label: '12 нед.' },
                ...(viewMode === '2d' ? [{ id: 'year' as const, label: 'Год' }] : []),
              ] as Array<{ id: ActivityRangeMode; label: string }>
            ).map((opt) => {
              const active = rangeMode === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`activity-range-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => handleRangeChange(opt.id)}
                  className={`min-h-[32px] px-2.5 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-white text-black font-semibold' : 'text-white/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          {/* 2D | 3D Switch */}
          <div
            className="rounded-full bg-[#0a0a0c] border border-white/[0.12] p-0.5 inline-flex items-center gap-0.5"
            role="group"
            aria-label="Режим отображения карты"
          >
            <button
              type="button"
              data-testid="activity-view-2d"
              aria-pressed={viewMode === '2d'}
              onClick={() => switchToView('2d')}
              className={`min-h-[32px] px-2.5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                viewMode === '2d'
                  ? 'bg-[#d76737] text-black'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              <Grid2X2 size={13} aria-hidden="true" />
              <span>2D</span>
            </button>
            <button
              type="button"
              data-testid="activity-view-3d"
              aria-pressed={viewMode === '3d'}
              onClick={() => switchToView('3d')}
              className={`min-h-[32px] px-2.5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                viewMode === '3d'
                  ? 'bg-[#d76737] text-black'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              <Box size={13} aria-hidden="true" />
              <span>3D</span>
            </button>
          </div>
        </div>
      </div>

      {/* Subheader: date window + orbit hint/reset */}
      <div className="flex items-center justify-between gap-2 text-[13px] text-white/55 min-h-[28px]">
        <span className="truncate">
          {rangeStartLabel && rangeEndLabel ? `${rangeStartLabel} — ${rangeEndLabel}` : 'Последние 12 месяцев'}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span>{viewMode === '3d' ? 'Потяни, чтобы повернуть' : 'Клик фиксирует день'}</span>
          {viewMode === '3d' && cameraMoved && (
            <button
              type="button"
              data-testid="activity-reset-yaw-btn"
              onClick={() => setYaw(DEFAULT_YAW)}
              aria-label="Сбросить угол 3D-камеры"
              className="w-8 h-8 min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors"
            >
              <RotateCcw size={13} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>

      {/* Main Visualization: either 2D/3D Morphable SVG City OR Full 365-day Scrollable Annual Heatmap */}
      {isSvgView ? (
        <div
          ref={plotRef}
          data-testid="activity-svg-container"
          className={`relative w-full select-none ${
            viewMode === '3d'
              ? dragging
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : ''
          }`}
          style={{ touchAction: viewMode === '3d' ? 'pan-y' : 'auto' }}
        >
          <svg
            data-testid="activity-city-svg"
            viewBox={`0 0 ${plotWidth} ${svgHeight}`}
            width="100%"
            height={svgHeight}
            className="block overflow-visible select-none"
            role="img"
            aria-label={
              viewMode === '3d'
                ? '3D изометрический город побед Winlog'
                : '2D тепловая карта побед Winlog'
            }
            onPointerDown={(event) => {
              if (viewMode !== '3d' || event.button !== 0) return
              dragRef.current = {
                startX: event.clientX,
                startYaw: yaw,
                moved: false,
                pointerId: event.pointerId,
              }
              skipClickRef.current = false
            }}
            onPointerMove={(event) => {
              const d = dragRef.current
              if (!d) return
              const delta = event.clientX - d.startX
              if (Math.abs(delta) > 5 && !d.moved) {
                d.moved = true
                setDragging(true)
                setHoverInfo(null)
                try {
                  event.currentTarget.setPointerCapture(event.pointerId)
                } catch {}
              }
              if (d.moved) {
                setYaw(Math.max(MIN_YAW, Math.min(MAX_YAW, d.startYaw + delta / 540)))
              }
            }}
            onPointerUp={() => {
              skipClickRef.current = Boolean(dragRef.current?.moved)
              dragRef.current = null
              setDragging(false)
            }}
            onPointerCancel={() => {
              dragRef.current = null
              skipClickRef.current = true
              setDragging(false)
            }}
            onPointerLeave={() => {
              setHoverInfo(null)
              if (!dragRef.current?.moved) dragRef.current = null
            }}
            onDoubleClick={() => {
              if (viewMode === '3d') setYaw(DEFAULT_YAW)
            }}
          >
            {/* Dark 3D Base Ground Plate */}
            <polygon
              points={formatSvgPoints(layout.ground)}
              fill="#0c0c10"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth={1}
              opacity={morphProgress}
            />

            {layout.blocks.map((block) => {
              const roof = lerpPoints(block.flat, block.roof, morphProgress)
              const base = lerpPoints(block.flat, block.base, morphProgress)
              const isSelected = block.dateKey === selectedCell?.dateKey
              const isHovered = block.dateKey === hoverInfo?.dateKey
              const topColor = LEVEL_COLORS[block.level]
              const showWalls = morphProgress > 0.015

              const roofFilter = block.inVault
                ? 'drop-shadow(0 0 4px rgba(52, 211, 153, 0.45))'
                : isHovered
                ? 'brightness(1.12)'
                : undefined

              return (
                <g
                  key={block.dateKey}
                  data-testid="activity-block"
                  data-block-date={block.dateKey}
                  data-level={block.level}
                  data-in-vault={block.inVault ? 'true' : 'false'}
                  data-selected={isSelected ? 'true' : 'false'}
                  opacity={block.isFuture ? 0.16 : 1}
                  style={{ cursor: block.isFuture ? 'default' : 'pointer' }}
                  onClick={() => {
                    if (!block.isFuture && !skipClickRef.current) {
                      handleSelectDateKey(block.dateKey)
                    }
                    skipClickRef.current = false
                  }}
                  onPointerEnter={(event) => {
                    if (
                      !block.isFuture &&
                      !dragRef.current?.moved &&
                      event.pointerType !== 'touch'
                    ) {
                      const pos = computeRelativeTooltipPos(
                        plotRef.current,
                        event.clientX,
                        event.clientY,
                        svgHeight
                      )
                      setHoverInfo({ dateKey: block.dateKey, ...pos })
                    }
                  }}
                  onPointerMove={(event) => {
                    if (
                      !block.isFuture &&
                      !dragRef.current?.moved &&
                      event.pointerType !== 'touch'
                    ) {
                      const pos = computeRelativeTooltipPos(
                        plotRef.current,
                        event.clientX,
                        event.clientY,
                        svgHeight
                      )
                      setHoverInfo({ dateKey: block.dateKey, ...pos })
                    }
                  }}
                >
                  {showWalls && (
                    <>
                      <polygon
                        points={formatSvgPoints([roof[3], roof[2], base[2], base[3]])}
                        style={{
                          fill: `color-mix(in srgb, ${topColor} 76%, #000000 24%)`,
                          transition: 'fill 0.15s ease',
                        }}
                      />
                      <polygon
                        points={formatSvgPoints([roof[1], roof[2], base[2], base[1]])}
                        style={{
                          fill: `color-mix(in srgb, ${topColor} 52%, #000000 48%)`,
                          transition: 'fill 0.15s ease',
                        }}
                      />
                    </>
                  )}

                  <polygon
                    points={formatSvgPoints(roof)}
                    style={{
                      fill: topColor,
                      filter: isHovered && !block.inVault ? 'brightness(1.14)' : roofFilter,
                      transition: 'filter 0.15s ease',
                    }}
                  />

                  {/* Emerald Vault Highlight Outline on roof / 2D cell */}
                  {block.inVault && !block.isFuture && (
                    <polygon
                      points={formatSvgPoints(roof)}
                      fill="none"
                      stroke="#34d399"
                      strokeWidth={isSelected ? 2.4 : 1.5}
                      strokeLinejoin="round"
                      style={{
                        filter: 'drop-shadow(0 0 4px rgba(52, 211, 153, 0.45))',
                        pointerEvents: 'none',
                      }}
                    />
                  )}

                  {/* Click-only White Selection Frame */}
                  {isSelected && (
                    <polygon
                      points={formatSvgPoints(roof)}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={1.75}
                      strokeLinejoin="round"
                      style={{ pointerEvents: 'none' }}
                    />
                  )}
                </g>
              )
            })}

            {/* 2D Flat Matrix Axis Labels (fades in smoothly as morphProgress -> 0) */}
            <g opacity={Math.max(0, 1 - morphProgress)} aria-hidden="true" style={{ pointerEvents: 'none' }}>
              {WEEKDAY_AXIS.map(({ row, label }) => (
                <text
                  key={label}
                  x={layout.flatX - 10}
                  y={layout.flatY + row * layout.cell + layout.cell * 0.52}
                  textAnchor="end"
                  fill="rgba(255,255,255,0.55)"
                  fontSize="11"
                >
                  {label}
                </text>
              ))}
              {Array.from({ length: effectiveSvgWeeks }, (_, colIdx) => {
                const step = effectiveSvgWeeks === 12 ? 3 : 1
                if (colIdx % step !== 0) return null
                const cell = svgBlocks[colIdx * 7]
                if (!cell) return null
                return (
                  <text
                    key={colIdx}
                    x={layout.flatX + colIdx * layout.cell}
                    y={layout.flatY - 9}
                    fill="rgba(255,255,255,0.55)"
                    fontSize="10.5"
                  >
                    {cell.shortLabel}
                  </text>
                )
              })}
            </g>
          </svg>

          {/* Lightweight Hover Preview Tooltip (pointer-events: none; NEVER changes bottom selected panel) */}
          {hoverInfo && hoveredCell && (
            <div
              data-testid="activity-hover-tooltip"
              role="tooltip"
              style={{ left: hoverInfo.x, top: hoverInfo.y }}
              className="pointer-events-none absolute z-30 min-w-[180px] max-w-[240px] rounded-xl bg-[#0a0a0c]/95 border border-white/[0.16] px-3 py-2 shadow-xl backdrop-blur-sm flex flex-col gap-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-white/80">
                  {hoveredCell.shortLabel}
                </span>
                {hoveredCell.inVault && (
                  <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-[#34d399]">
                    <Zap size={12} className="fill-[#34d399]" />
                    Vault
                  </span>
                )}
              </div>
              {hoveredCell.isClosed && hoveredCell.dayId !== null ? (
                <span className="text-[13px] font-bold text-white tabular-nums">
                  <span className="text-[#d76737]">День #{hoveredCell.dayId}</span>
                  {hoveredCell.score !== null && ` · ★ ${hoveredCell.score.toFixed(1)}`}
                </span>
              ) : (
                <span className="text-[13px] text-white/55">Записи нет</span>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Full 365-Day Scrollable Year Heatmap (in 2D + Год mode) */
        <div
          ref={yearWrapRef}
          className="relative min-w-0 max-w-full"
          onMouseLeave={() => setHoverInfo(null)}
        >
          <div
            ref={yearScrollRef}
            data-testid="year-heatmap-scroll"
            className="overflow-x-auto no-scrollbar pb-1"
          >
            <div className="inline-flex gap-2 w-max pr-1">
              {/* Sticky Weekday Axis Column */}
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

              {/* Months + 53 x 7 Matrix */}
              <div className="flex flex-col gap-1">
                <div className="flex gap-[3px] h-[16px] items-center" aria-hidden="true">
                  {yearHeatmap.weeks.map((_, weekIdx) => {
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

                <div className="flex gap-[3px]" role="grid" aria-label="Тепловая карта активности за 365 дней">
                  {yearHeatmap.weeks.map((week, weekIdx) => (
                    <div key={weekIdx} className="grid grid-rows-7 gap-[3px]" role="row">
                      {week.map((cell: HeatmapCell) => {
                        if (cell.isFuture) {
                          return (
                            <span
                              key={cell.dateKey}
                              className="w-[11px] h-[11px] sm:w-[12px] sm:h-[12px] rounded-[2.5px] opacity-0 pointer-events-none"
                              aria-hidden="true"
                            />
                          )
                        }

                        const matchedDay = dayByKey.get(cell.dateKey)
                        const score = matchedDay ? resolveDayScore(matchedDay) : cell.score
                        const level = computeActivityLevel(score, cell.isClosed)
                        const inVault = vaultDateKeys.has(cell.dateKey)
                        const isSelected = selectedCell?.dateKey === cell.dateKey

                        return (
                          <span
                            key={cell.dateKey}
                            role="gridcell"
                            tabIndex={0}
                            data-testid="activity-block"
                            data-block-date={cell.dateKey}
                            data-level={level}
                            data-in-vault={inVault ? 'true' : 'false'}
                            data-selected={isSelected ? 'true' : 'false'}
                            aria-label={`${cell.dateLabel}: ${
                              cell.isClosed
                                ? `День #${cell.dayId}${score ? `, балл ${score}` : ''}${
                                    inVault ? ', В Evidence Vault' : ''
                                  }`
                                : 'нет записи'
                            }`}
                            onPointerEnter={(event) => {
                              if (event.pointerType === 'touch') return
                              const wrapHeight =
                                yearWrapRef.current?.getBoundingClientRect().height ?? 140
                              const pos = computeRelativeTooltipPos(
                                yearWrapRef.current,
                                event.clientX,
                                event.clientY,
                                wrapHeight
                              )
                              setHoverInfo({ dateKey: cell.dateKey, ...pos })
                            }}
                            onPointerMove={(event) => {
                              if (event.pointerType === 'touch') return
                              const wrapHeight =
                                yearWrapRef.current?.getBoundingClientRect().height ?? 140
                              const pos = computeRelativeTooltipPos(
                                yearWrapRef.current,
                                event.clientX,
                                event.clientY,
                                wrapHeight
                              )
                              setHoverInfo({ dateKey: cell.dateKey, ...pos })
                            }}
                            onClick={() => handleSelectDateKey(cell.dateKey)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                handleSelectDateKey(cell.dateKey)
                              }
                            }}
                            className={`w-[11px] h-[11px] sm:w-[12px] sm:h-[12px] rounded-[2.5px] cursor-pointer transition-transform duration-100 ${
                              isSelected
                                ? 'ring-2 ring-white scale-110 z-10'
                                : cell.isToday
                                ? 'ring-1 ring-white/40'
                                : 'hover:ring-1 hover:ring-white/50'
                            }`}
                            style={{
                              backgroundColor: LEVEL_COLORS[level],
                              outline: inVault ? '1.5px solid #34d399' : undefined,
                              outlineOffset: inVault ? (isSelected ? '1px' : '-0.5px') : undefined,
                              boxShadow: inVault
                                ? '0 0 6px rgba(52, 211, 153, 0.5)'
                                : level === 4
                                ? '0 0 8px rgba(215, 103, 55, 0.32)'
                                : undefined,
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

          {/* Lightweight Hover Preview Tooltip inside Year Grid */}
          {hoverInfo && hoveredCell && (
            <div
              data-testid="activity-hover-tooltip"
              role="tooltip"
              style={{ left: hoverInfo.x, top: hoverInfo.y }}
              className="pointer-events-none absolute z-30 min-w-[180px] max-w-[240px] rounded-xl bg-[#0a0a0c]/95 border border-white/[0.16] px-3 py-2 shadow-xl backdrop-blur-sm flex flex-col gap-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-white/80">
                  {hoveredCell.shortLabel}
                </span>
                {hoveredCell.inVault && (
                  <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-[#34d399]">
                    <Zap size={12} className="fill-[#34d399]" />
                    Vault
                  </span>
                )}
              </div>
              {hoveredCell.isClosed && hoveredCell.dayId !== null ? (
                <span className="text-[13px] font-bold text-white tabular-nums">
                  <span className="text-[#d76737]">День #{hoveredCell.dayId}</span>
                  {hoveredCell.score !== null && ` · ★ ${hoveredCell.score.toFixed(1)}`}
                </span>
              ) : (
                <span className="text-[13px] text-white/55">Записи нет</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Legend Bar (Terracotta Levels + Emerald Vault Marker) */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-white/60 select-none">
        <span>{viewMode === '3d' ? 'Один день — одно здание' : 'Один день — одна клетка'}</span>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span>Меньше</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                className="w-2.5 h-2.5 rounded-[2px] border border-white/[0.08]"
                style={{ backgroundColor: LEVEL_COLORS[lvl] }}
              />
            ))}
            <span>Больше</span>
          </div>

          <div className="flex items-center gap-1.5" data-testid="activity-vault-legend">
            <span
              className="w-2.5 h-2.5 rounded-[2px] bg-[#522717]"
              style={{
                border: '1.5px solid #34d399',
                boxShadow: '0 0 4px rgba(52, 211, 153, 0.45)',
              }}
              aria-hidden="true"
            />
            <span className="text-white/75">В Evidence Vault</span>
          </div>
        </div>
      </div>

      {/* Fixed Click-Only Selected Day Panel (with ← / → day navigation & Открыть день >) */}
      <div
        data-testid="year-heatmap-tooltip"
        className="rounded-xl border border-white/[0.1] bg-black px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-h-[58px]"
      >
        {selectedCell ? (
          <div
            data-testid="activity-selected-day"
            data-selected-date={selectedCell.dateKey}
            className="flex flex-wrap items-center justify-between gap-2.5 w-full"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-white">
                  {selectedCell.dateLabel}
                </span>
                {selectedCell.isClosed && selectedCell.dayId !== null && (
                  <span className="text-[13px] font-bold text-[#d76737]">
                    День #{selectedCell.dayId}
                  </span>
                )}
                {selectedCell.score !== null && (
                  <span className="text-[13px] font-bold text-white/90 tabular-nums">
                    ★ {selectedCell.score.toFixed(1)}
                  </span>
                )}
                {selectedCell.inVault && (
                  <span
                    data-testid="activity-vault-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#34d399]/12 border border-[#34d399]/40 text-[#34d399] text-[13px] font-semibold"
                  >
                    <Zap size={12} className="fill-[#34d399]" aria-hidden="true" />
                    <span>В Evidence Vault</span>
                  </span>
                )}
              </div>

              {selectedCell.isClosed && selectedCell.mainPride ? (
                <p className="text-[13px] text-white/65 truncate mt-0.5">
                  {selectedCell.mainPride}
                </p>
              ) : (
                <p className="text-[13px] text-white/50 mt-0.5">Записи за этот день нет</p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="activity-prev-day-btn"
                aria-label="Предыдущий день"
                disabled={selectedIndex <= 0}
                onClick={() => handleStepDay(-1)}
                className="w-[34px] h-[34px] min-w-[34px] min-h-[34px] rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-white/80 hover:text-white flex items-center justify-center transition-colors disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="activity-next-day-btn"
                aria-label="Следующий день"
                disabled={selectedIndex < 0 || selectedIndex >= flatActiveCells.length - 1}
                onClick={() => handleStepDay(1)}
                className="w-[34px] h-[34px] min-w-[34px] min-h-[34px] rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-white/80 hover:text-white flex items-center justify-center transition-colors disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>

              {selectedCell.isClosed && selectedCell.dayId !== null && onOpenDay && (
                <button
                  type="button"
                  data-testid="heatmap-open-day-btn"
                  onClick={() => onOpenDay(selectedCell.dayId!)}
                  className="min-h-[34px] px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-[13px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0"
                >
                  <span>Открыть день</span>
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-white/60">
            Нажми на день или башню на карте, чтобы зафиксировать и открыть детали
          </p>
        )}
      </div>

      {/* Motivational starter caption for new users */}
      {yearHeatmap.totalActiveDaysInYear <= 7 && (
        <p className="text-[13px] text-white/60 leading-relaxed">
          Твоя карта года только начинается — каждый закрытый день возводит новую башню побед
        </p>
      )}
    </section>
  )
}
