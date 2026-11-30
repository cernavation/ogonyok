import { extractCalendarDateKey, formatLocalDateKey } from './calendar-date.ts'
import { computeDayScore } from './scores.ts'
import { getNextStreakMilestone } from './streak.ts'
import type { Day, PrideEntry } from './types'

export type StatsPeriod = '7d' | '30d' | '90d' | 'all'

export const STATS_PERIOD_OPTIONS: Array<{ id: StatsPeriod; label: string }> = [
  { id: '7d', label: '7 дней' },
  { id: '30d', label: '30 дней' },
  { id: '90d', label: '90 дней' },
  { id: 'all', label: 'Всё время' },
]

const WEEKDAY_NAMES_FULL = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
] as const

const WEEKDAY_NAMES_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const

const MONTH_NAMES_SHORT = [
  'Янв',
  'Фев',
  'Мар',
  'Апр',
  'Май',
  'Июн',
  'Июл',
  'Авг',
  'Сен',
  'Окт',
  'Ноя',
  'Дек',
] as const

const DAY_MS = 86_400_000

/** Parse day timestamp safely */
export function resolveDayTimestamp(day: Day): number {
  if (day.dateISO) {
    const parsed = new Date(day.dateISO).getTime()
    if (Number.isFinite(parsed)) return parsed
  }
  return day.id * DAY_MS
}

/** Resolve local YYYY-MM-DD key from a Day record */
export function resolveDayDateKey(day: Day): string | null {
  return extractCalendarDateKey(day.dateISO)
}

/** Check whether a day counts as closed (not missed and has at least one entry) */
export function isClosedDay(day: Day | null | undefined): boolean {
  if (!day || day.status === 'missed') return false
  const hasPride = Array.isArray(day.prides) && day.prides.some((p) => p?.text && p.text.trim() !== '' && p.text.trim() !== '—')
  const hasGratitude =
    Array.isArray(day.gratitudes) &&
    day.gratitudes.some((g) => {
      const text = typeof g === 'string' ? g : g?.text
      return Boolean(text && text.trim() !== '' && text.trim() !== '—')
    })
  return hasPride || hasGratitude
}

/** Compute reliable numeric score (1..10) for a day, prioritizing rated prides when direct score is absent */
export function resolveDayScore(day: Day): number | null {
  const validPrides = (day.prides || []).filter(
    (p): p is PrideEntry =>
      Boolean(p) &&
      typeof p.text === 'string' &&
      p.text.trim().length > 0 &&
      p.text.trim() !== '—' &&
      typeof (p.score ?? p.scale) === 'number' &&
      Number.isFinite(p.score ?? p.scale) &&
      (p.score ?? p.scale) > 0
  )
  if (typeof day.score === 'number' && Number.isFinite(day.score) && day.score > 0) {
    return Math.round(day.score * 10) / 10
  }
  if (typeof day.aiScore === 'number' && Number.isFinite(day.aiScore) && day.aiScore > 0) {
    return Math.round(day.aiScore * 10) / 10
  }
  if (validPrides.length > 0) {
    const sum = validPrides.reduce((acc, p) => acc + (p.score ?? p.scale), 0)
    return Math.round((sum / validPrides.length) * 10) / 10
  }
  return computeDayScore(day)
}

/** Return the single highest-rated pride inside a day */
export function resolveTopPrideOfDay(day: Day): { text: string; scale: number | null } | null {
  const valid = (day.prides || []).filter(
    (p) => p && typeof p.text === 'string' && p.text.trim().length > 0 && p.text.trim() !== '—'
  )
  if (valid.length === 0) {
    return day.title?.trim() ? { text: day.title.trim(), scale: resolveDayScore(day) } : null
  }
  let best = valid[0]
  let bestVal = typeof (best.score ?? best.scale) === 'number' ? (best.score ?? best.scale) : 0
  for (let i = 1; i < valid.length; i += 1) {
    const cur = valid[i]
    const curVal = typeof (cur.score ?? cur.scale) === 'number' ? (cur.score ?? cur.scale) : 0
    if (curVal > bestVal) {
      best = cur
      bestVal = curVal
    }
  }
  return {
    text: best.text.trim(),
    scale: bestVal > 0 ? Math.round(bestVal * 10) / 10 : null,
  }
}

export function formatDateRu(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function formatDateFromKeyRu(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return new Date(y, m - 1, d, 12, 0, 0).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function countDayPrides(day: Day): number {
  return (day.prides || []).filter((p) => p?.text && p.text.trim() !== '' && p.text.trim() !== '—').length
}

function countDayGratitudes(day: Day): number {
  return (day.gratitudes || []).filter((g) => {
    const t = typeof g === 'string' ? g : g?.text
    return Boolean(t && t.trim() !== '' && t.trim() !== '—')
  }).length
}

function parseDateKeyLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d, 12, 0, 0)
}

function addDaysToKey(dateKey: string, delta: number): string {
  const dt = parseDateKeyLocalNoon(dateKey)
  dt.setDate(dt.getDate() + delta)
  return formatLocalDateKey(dt)
}

function mondayFirstWeekdayFromKey(dateKey: string): number {
  const jsDay = parseDateKeyLocalNoon(dateKey).getDay() // 0=Sun..6=Sat
  return (jsDay + 6) % 7 // 0=Mon..6=Sun
}

function filterDaysInKeyRange(days: Day[], startKey: string | null, endKey: string): Day[] {
  return days.filter((day) => {
    if (!isClosedDay(day)) return false
    const key = resolveDayDateKey(day)
    if (!key) return startKey === null
    if (key > endKey) return false
    if (startKey !== null && key < startKey) return false
    return true
  })
}

function computeAvgForDays(days: Day[]): number | null {
  const scores = days
    .map((d) => resolveDayScore(d))
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0)
  if (scores.length === 0) return null
  const sum = scores.reduce((acc, v) => acc + v, 0)
  return Math.round((sum / scores.length) * 10) / 10
}

export type WeekdayStat = {
  weekdayIndex: number
  label: string
  shortLabel: string
  avgScore: number | null
  count: number
  isStrongest: boolean
}

export type ScoreTrendPoint = {
  key: string
  label: string
  tooltipLabel: string
  avgScore: number | null
  daysCount: number
  pridesCount: number
}

export type PeriodStatsResult = {
  period: StatsPeriod
  rangeLabel: string
  streak: number
  nextMilestone: { target: number; label: string; percent: number }
  avgScore: number | null
  prevAvgScore: number | null
  scoreDelta: number | null
  closedDaysCount: number
  pridesCount: number
  gratitudesCount: number
  totalEntries: number
  bestWeekday: WeekdayStat | null
  weekdayStats: WeekdayStat[]
  trendPoints: ScoreTrendPoint[]
  topPride: { text: string; scale: number | null; dayId: number; dateLabel: string } | null
  insights: Array<{ id: string; title: string; description: string }>
}

export function computePeriodStats(
  allDays: Day[],
  period: StatsPeriod,
  unifiedStreak: number,
  now: Date = new Date()
): PeriodStatsResult {
  const todayKey = formatLocalDateKey(now)
  const closedAll = (allDays || []).filter(isClosedDay)
  const nextMilestone = getNextStreakMilestone(unifiedStreak)

  const windowLength =
    period === '7d' ? 7 : period === '30d' ? 30 : period === '90d' ? 90 : null

  const startKey = windowLength !== null ? addDaysToKey(todayKey, -(windowLength - 1)) : null
  const prevEndKey = startKey !== null ? addDaysToKey(startKey, -1) : null
  const prevStartKey =
    windowLength !== null && prevEndKey !== null
      ? addDaysToKey(prevEndKey, -(windowLength - 1))
      : null

  const periodDays = filterDaysInKeyRange(closedAll, startKey, todayKey)
  const prevDays =
    prevStartKey !== null && prevEndKey !== null
      ? filterDaysInKeyRange(closedAll, prevStartKey, prevEndKey)
      : []

  const avgScore = computeAvgForDays(periodDays)
  const prevAvgScore = windowLength !== null ? computeAvgForDays(prevDays) : null
  const scoreDelta =
    avgScore !== null && prevAvgScore !== null
      ? Math.round((avgScore - prevAvgScore) * 10) / 10
      : null

  let pridesCount = 0
  let gratitudesCount = 0
  for (const day of periodDays) {
    pridesCount += countDayPrides(day)
    gratitudesCount += countDayGratitudes(day)
  }
  const totalEntries = pridesCount + gratitudesCount

  // Weekday distribution (Mon=0..Sun=6)
  const wdSums = new Array(7).fill(0)
  const wdScoreCounts = new Array(7).fill(0)
  const wdDaysCounts = new Array(7).fill(0)

  for (const day of periodDays) {
    const key = resolveDayDateKey(day)
    const wd = key
      ? mondayFirstWeekdayFromKey(key)
      : (new Date(resolveDayTimestamp(day)).getDay() + 6) % 7
    wdDaysCounts[wd] += 1
    const sc = resolveDayScore(day)
    if (sc !== null) {
      wdSums[wd] += sc
      wdScoreCounts[wd] += 1
    }
  }

  let bestWdIdx = -1
  let bestWdScore = -1
  let bestWdCount = -1
  for (let i = 0; i < 7; i += 1) {
    if (wdScoreCounts[i] > 0) {
      const avg = wdSums[i] / wdScoreCounts[i]
      if (avg > bestWdScore || (Math.abs(avg - bestWdScore) < 0.05 && wdDaysCounts[i] > bestWdCount)) {
        bestWdScore = avg
        bestWdCount = wdDaysCounts[i]
        bestWdIdx = i
      }
    }
  }

  const weekdayStats: WeekdayStat[] = WEEKDAY_NAMES_SHORT.map((shortLabel, idx) => {
    const avgVal = wdScoreCounts[idx] > 0 ? Math.round((wdSums[idx] / wdScoreCounts[idx]) * 10) / 10 : null
    return {
      weekdayIndex: idx,
      label: WEEKDAY_NAMES_FULL[idx],
      shortLabel,
      avgScore: avgVal,
      count: wdDaysCounts[idx],
      isStrongest: idx === bestWdIdx && avgVal !== null,
    }
  })

  const bestWeekday = bestWdIdx >= 0 ? weekdayStats[bestWdIdx] : null

  // Build trend points adapted to period
  const trendPoints = buildTrendPoints(periodDays, period, todayKey)

  // Top pride in period
  let topPride: PeriodStatsResult['topPride'] = null
  const sortedPeriodDays = [...periodDays].sort(
    (a, b) => resolveDayTimestamp(b) - resolveDayTimestamp(a) || b.id - a.id
  )
  for (const day of sortedPeriodDays) {
    const cand = resolveTopPrideOfDay(day)
    if (!cand) continue
    const candScore = cand.scale ?? 0
    const curScore = topPride?.scale ?? -1
    if (!topPride || candScore > curScore) {
      topPride = {
        text: cand.text,
        scale: cand.scale,
        dayId: day.id,
        dateLabel: day.dateISO ? formatDateRu(day.dateISO) : `День #${day.id}`,
      }
    }
  }

  const rangeLabel =
    period === '7d'
      ? 'Последние 7 дней'
      : period === '30d'
      ? 'Последние 30 дней'
      : period === '90d'
      ? 'Последние 90 дней'
      : 'За всё время летописи'

  // Build concise real-data insights
  const insights: Array<{ id: string; title: string; description: string }> = []
  if (periodDays.length === 0) {
    insights.push({
      id: 'ins-start',
      title: 'Точка отсчёта',
      description: 'Закрой первый день в этом периоде, чтобы увидеть живую динамику оценок и ритма.',
    })
  } else {
    insights.push({
      id: 'ins-streak',
      title: `${unifiedStreak} дн. в летописи`,
      description: `До следующей вехи (${nextMilestone.target} дн.) осталось ${Math.max(0, nextMilestone.target - unifiedStreak)} дн. Winlog не сгорает при пропусках.`,
    })
    if (bestWeekday && bestWeekday.avgScore !== null) {
      insights.push({
        id: 'ins-weekday',
        title: `${bestWeekday.label} — пик твоей энергии`,
        description: `Средний балл в этот день недели достигает ★ ${bestWeekday.avgScore.toFixed(1)} (${bestWeekday.count} закр. дн.).`,
      })
    }
    if (scoreDelta !== null) {
      insights.push({
        id: 'ins-delta',
        title:
          scoreDelta > 0
            ? `Качество дней выросло на +${scoreDelta.toFixed(1)}`
            : scoreDelta < 0
            ? `Небольшой спад на ${scoreDelta.toFixed(1)}`
            : 'Стабильная планка качества',
        description:
          scoreDelta >= 0
            ? `За выбранный период средний балл ★ ${avgScore?.toFixed(1) ?? '—'} против ★ ${prevAvgScore?.toFixed(1) ?? '—'} ранее.`
            : `За выбранный период ★ ${avgScore?.toFixed(1) ?? '—'} против ★ ${prevAvgScore?.toFixed(1) ?? '—'} ранее — сфокусируйся на 1 крупном преодолении.`,
      })
    } else if (topPride) {
      insights.push({
        id: 'ins-top',
        title: `Главная победа периода${topPride.scale ? ` · ★ ${topPride.scale.toFixed(1)}` : ''}`,
        description: topPride.text.length > 110 ? `${topPride.text.slice(0, 107)}…` : topPride.text,
      })
    }
  }

  return {
    period,
    rangeLabel,
    streak: unifiedStreak,
    nextMilestone,
    avgScore,
    prevAvgScore,
    scoreDelta,
    closedDaysCount: periodDays.length,
    pridesCount,
    gratitudesCount,
    totalEntries,
    bestWeekday,
    weekdayStats,
    trendPoints,
    topPride,
    insights: insights.slice(0, 3),
  }
}

function buildTrendPoints(
  periodDays: Day[],
  period: StatsPeriod,
  todayKey: string
): ScoreTrendPoint[] {
  const byKey = new Map<string, Day[]>()
  for (const day of periodDays) {
    const key = resolveDayDateKey(day)
    if (!key) continue
    const list = byKey.get(key) ?? []
    list.push(day)
    byKey.set(key, list)
  }

  if (period === '7d') {
    const pts: ScoreTrendPoint[] = []
    for (let i = 6; i >= 0; i -= 1) {
      const key = addDaysToKey(todayKey, -i)
      const dayList = byKey.get(key) ?? []
      const dt = parseDateKeyLocalNoon(key)
      const wd = WEEKDAY_NAMES_SHORT[(dt.getDay() + 6) % 7]
      const pridesCount = dayList.reduce((acc, d) => acc + countDayPrides(d), 0)
      pts.push({
        key,
        label: wd,
        tooltipLabel: dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
        avgScore: computeAvgForDays(dayList),
        daysCount: dayList.length,
        pridesCount,
      })
    }
    return pts
  }

  if (period === '30d') {
    const pts: ScoreTrendPoint[] = []
    for (let i = 29; i >= 0; i -= 1) {
      const key = addDaysToKey(todayKey, -i)
      const dayList = byKey.get(key) ?? []
      const dt = parseDateKeyLocalNoon(key)
      const pridesCount = dayList.reduce((acc, d) => acc + countDayPrides(d), 0)
      pts.push({
        key,
        label: String(dt.getDate()),
        tooltipLabel: dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
        avgScore: computeAvgForDays(dayList),
        daysCount: dayList.length,
        pridesCount,
      })
    }
    return pts
  }

  if (period === '90d') {
    // 13 weekly buckets covering the last 90 days
    const pts: ScoreTrendPoint[] = []
    const bucketCount = 13
    const bucketSpan = 7
    const startKey = addDaysToKey(todayKey, -89)
    for (let b = 0; b < bucketCount; b += 1) {
      const bStart = addDaysToKey(startKey, b * bucketSpan)
      const bEnd = b === bucketCount - 1 ? todayKey : addDaysToKey(bStart, bucketSpan - 1)
      const bucketDays = periodDays.filter((d) => {
        const k = resolveDayDateKey(d)
        return Boolean(k && k >= bStart && k <= bEnd)
      })
      const dtStart = parseDateKeyLocalNoon(bStart)
      const dtEnd = parseDateKeyLocalNoon(bEnd)
      pts.push({
        key: `${bStart}_${bEnd}`,
        label: `${dtStart.getDate()}.${String(dtStart.getMonth() + 1).padStart(2, '0')}`,
        tooltipLabel: `${dtStart.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} – ${dtEnd.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`,
        avgScore: computeAvgForDays(bucketDays),
        daysCount: bucketDays.length,
        pridesCount: bucketDays.reduce((acc, d) => acc + countDayPrides(d), 0),
      })
    }
    return pts
  }

  // 'all' — group dynamically by month across user's real history (or daily if <= 14 days span)
  const datedEntries = periodDays
    .map((d) => ({ day: d, key: resolveDayDateKey(d) }))
    .filter((x): x is { day: Day; key: string } => Boolean(x.key))
    .sort((a, b) => a.key.localeCompare(b.key))

  if (datedEntries.length === 0) return []

  const monthMap = new Map<string, Day[]>()
  for (const item of datedEntries) {
    const ym = item.key.slice(0, 7)
    const list = monthMap.get(ym) ?? []
    list.push(item.day)
    monthMap.set(ym, list)
  }

  // If user only has 1 month of history, show individual closed days so the chart shows a real curve
  if (monthMap.size <= 1) {
    return datedEntries.map((item) => {
      const dt = parseDateKeyLocalNoon(item.key)
      return {
        key: item.key,
        label: dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
        tooltipLabel: `День #${item.day.id} · ${dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`,
        avgScore: resolveDayScore(item.day),
        daysCount: 1,
        pridesCount: countDayPrides(item.day),
      }
    })
  }

  const ymKeys = Array.from(monthMap.keys()).sort()
  // Cap at last 18 months if extremely long, or show all months cleanly
  const visibleMonths = ymKeys.length > 18 ? ymKeys.slice(-18) : ymKeys
  return visibleMonths.map((ym) => {
    const [y, m] = ym.split('-').map(Number)
    const mDays = monthMap.get(ym) ?? []
    const mName = MONTH_NAMES_SHORT[(m - 1 + 12) % 12] ?? ym
    const shortYear = String(y).slice(-2)
    return {
      key: ym,
      label: ymKeys.length > 12 ? `${mName} '${shortYear}` : mName,
      tooltipLabel: new Date(y, m - 1, 1, 12, 0, 0).toLocaleDateString('ru-RU', {
        month: 'long',
        year: 'numeric',
      }),
      avgScore: computeAvgForDays(mDays),
      daysCount: mDays.length,
      pridesCount: mDays.reduce((acc, d) => acc + countDayPrides(d), 0),
    }
  })
}

/* ────────────────────────────────────────────────────────────────────────
   HEATMAP 365 ДНЕЙ (GitHub × Winlog)
   ──────────────────────────────────────────────────────────────────────── */

export type HeatmapCell = {
  dateKey: string
  dateLabel: string
  dayId: number | null
  score: number | null
  level: 0 | 1 | 2 | 3 | 4
  mainPride: string | null
  isClosed: boolean
  isToday: boolean
  isFuture: boolean
}

export type YearHeatmapData = {
  weeks: HeatmapCell[][]
  monthLabels: Array<{ weekIndex: number; label: string }>
  totalActiveDaysInYear: number
  bestScoreInYear: number | null
}

export function buildYearHeatmap(days: Day[], now: Date = new Date()): YearHeatmapData {
  const todayKey = formatLocalDateKey(now)
  const oneYearStartKey = addDaysToKey(todayKey, -364)
  // Align grid start to Monday so rows are cleanly Пн..Вс
  const startOffset = mondayFirstWeekdayFromKey(oneYearStartKey)
  const gridStartKey = addDaysToKey(oneYearStartKey, -startOffset)
  // Align grid end to Sunday of today's week
  const todayWd = mondayFirstWeekdayFromKey(todayKey)
  const gridEndKey = addDaysToKey(todayKey, 6 - todayWd)

  // Map closed days by local YYYY-MM-DD key
  const dayByKey = new Map<string, Day>()
  for (const day of days || []) {
    if (!isClosedDay(day)) continue
    const key = resolveDayDateKey(day)
    if (!key) continue
    const existing = dayByKey.get(key)
    if (!existing) {
      dayByKey.set(key, day)
    } else {
      const existingScore = resolveDayScore(existing) ?? 0
      const curScore = resolveDayScore(day) ?? 0
      if (curScore >= existingScore) {
        dayByKey.set(key, day)
      }
    }
  }

  const weeks: HeatmapCell[][] = []
  const monthLabels: Array<{ weekIndex: number; label: string }> = []
  let lastLabeledMonth = -1
  let totalActiveDaysInYear = 0
  let bestScoreInYear: number | null = null

  let cursor = gridStartKey
  let weekIdx = 0
  while (cursor <= gridEndKey && weekIdx < 60) {
    const col: HeatmapCell[] = []
    for (let row = 0; row < 7; row += 1) {
      const dt = parseDateKeyLocalNoon(cursor)
      const isFuture = cursor > todayKey
      const inYearWindow = cursor >= oneYearStartKey && cursor <= todayKey
      const matchedDay = !isFuture ? dayByKey.get(cursor) : undefined

      if (row === 0) {
        const month = dt.getMonth()
        if (month !== lastLabeledMonth && !isFuture) {
          const twoWeeksAhead = parseDateKeyLocalNoon(addDaysToKey(cursor, 14))
          const prevLabelWeek = monthLabels.length > 0 ? monthLabels[monthLabels.length - 1].weekIndex : -99
          const hasSpace = weekIdx - prevLabelWeek >= 3
          if (hasSpace && (weekIdx > 0 || twoWeeksAhead.getMonth() === month)) {
            monthLabels.push({ weekIndex: weekIdx, label: MONTH_NAMES_SHORT[month] })
            lastLabeledMonth = month
          }
        }
      }

      if (matchedDay) {
        const score = resolveDayScore(matchedDay)
        const level: 1 | 2 | 3 | 4 =
          score === null || !Number.isFinite(score) || score < 7
            ? 1
            : score < 8
            ? 2
            : score < 9
            ? 3
            : 4
        const topPride = resolveTopPrideOfDay(matchedDay)
        if (inYearWindow) {
          totalActiveDaysInYear += 1
          if (score !== null && (bestScoreInYear === null || score > bestScoreInYear)) {
            bestScoreInYear = score
          }
        }
        col.push({
          dateKey: cursor,
          dateLabel: formatDateFromKeyRu(cursor),
          dayId: matchedDay.id,
          score,
          level,
          mainPride: topPride?.text ?? null,
          isClosed: true,
          isToday: cursor === todayKey,
          isFuture,
        })
      } else {
        col.push({
          dateKey: cursor,
          dateLabel: formatDateFromKeyRu(cursor),
          dayId: null,
          score: null,
          level: 0,
          mainPride: null,
          isClosed: false,
          isToday: cursor === todayKey,
          isFuture,
        })
      }
      cursor = addDaysToKey(cursor, 1)
    }
    weeks.push(col)
    weekIdx += 1
  }

  return {
    weeks,
    monthLabels,
    totalActiveDaysInYear,
    bestScoreInYear,
  }
}

/* ────────────────────────────────────────────────────────────────────────
   WINLOG RECAP (ИТОГИ НЕДЕЛИ / МЕСЯЦА / ВСЁ ВРЕМЯ)
   ──────────────────────────────────────────────────────────────────────── */

export type RecapPeriodId = 'week' | 'month' | 'all'

export type RecapSummaryData = {
  period: RecapPeriodId
  kicker: string
  rangeLabel: string
  closedDaysLabel: string
  closedDaysCaption: string
  streak: number
  avgScore: number | null
  pridesCount: number
  gratitudesCount: number
  weeklyDots: Array<{ label: string; closed: boolean; isToday: boolean }>
  topPride: { text: string; scale: number | null; dayId: number | null } | null
}

export function buildRecapSummary(
  allDays: Day[],
  unifiedStreak: number,
  period: RecapPeriodId,
  now: Date = new Date()
): RecapSummaryData {
  const todayKey = formatLocalDateKey(now)
  const closedAll = (allDays || []).filter(isClosedDay)
  const closedKeySet = new Set<string>()
  for (const d of closedAll) {
    const k = resolveDayDateKey(d)
    if (k) closedKeySet.add(k)
  }

  // Current week Mon..Sun
  const todayWd = mondayFirstWeekdayFromKey(todayKey)
  const mondayKey = addDaysToKey(todayKey, -todayWd)
  const sundayKey = addDaysToKey(mondayKey, 6)

  const weeklyDots = WEEKDAY_NAMES_SHORT.map((label, idx) => {
    const key = addDaysToKey(mondayKey, idx)
    return {
      label,
      closed: key <= todayKey && closedKeySet.has(key),
      isToday: key === todayKey,
    }
  })

  let targetDays: Day[] = []
  let kicker = 'ИТОГИ НЕДЕЛИ'
  let rangeLabel = ''
  let closedDaysLabel = ''
  let closedDaysCaption = ''

  if (period === 'week') {
    targetDays = filterDaysInKeyRange(closedAll, mondayKey, todayKey)
    const mDt = parseDateKeyLocalNoon(mondayKey)
    const sDt = parseDateKeyLocalNoon(sundayKey)
    rangeLabel = `${mDt.getDate()}–${sDt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })}`
    const weekClosedCount = weeklyDots.filter((d) => d.closed).length
    closedDaysLabel = `${weekClosedCount} / 7`
    closedDaysCaption = 'закрыто за неделю'
  } else if (period === 'month') {
    kicker = 'ИТОГИ МЕСЯЦА'
    const monthStartKey = `${todayKey.slice(0, 7)}-01`
    targetDays = filterDaysInKeyRange(closedAll, monthStartKey, todayKey)
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const rawMonth = now.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
    rangeLabel = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1)
    closedDaysLabel = `${targetDays.length} / ${daysInMonth}`
    closedDaysCaption = 'дней в этом месяце'
  } else {
    kicker = 'ИТОГИ ЛЕТОПИСИ'
    targetDays = closedAll
    rangeLabel = 'Весь путь в Winlog'
    closedDaysLabel = `${unifiedStreak}`
    closedDaysCaption = 'дней закрыто всего'
  }

  const avgScore = computeAvgForDays(targetDays)
  let pridesCount = 0
  let gratitudesCount = 0
  for (const d of targetDays) {
    pridesCount += countDayPrides(d)
    gratitudesCount += countDayGratitudes(d)
  }

  // Highest-rated pride in period (tie-break by newest)
  let topPride: RecapSummaryData['topPride'] = null
  const ordered = [...targetDays].sort(
    (a, b) => resolveDayTimestamp(b) - resolveDayTimestamp(a) || b.id - a.id
  )
  for (const day of ordered) {
    const candidate = resolveTopPrideOfDay(day)
    if (!candidate) continue
    const candScore = candidate.scale ?? 0
    const curScore = topPride?.scale ?? -1
    if (!topPride || candScore > curScore) {
      topPride = {
        text: candidate.text,
        scale: candidate.scale,
        dayId: day.id,
      }
    }
  }

  return {
    period,
    kicker,
    rangeLabel,
    closedDaysLabel,
    closedDaysCaption,
    streak: unifiedStreak,
    avgScore,
    pridesCount,
    gratitudesCount,
    weeklyDots,
    topPride,
  }
}
