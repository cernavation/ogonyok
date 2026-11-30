import type { Day } from './types.ts'
import {
  addDaysToDateKey,
  clampDateKeyToToday,
  extractCalendarDateKey,
  formatShortDateRuFromKey,
  getLocalTodayDateKey,
  getLocalYesterdayDateKey,
  isNightHoursLocal,
} from './calendar-date.ts'

export type DayCreationGuardResult =
  | { allowed: true; targetDateKey: string | null }
  | {
      allowed: false
      reason: 'duplicate_date' | 'duplicate_id'
      targetDateKey: string | null
      existingDay: Day
      error: string
    }

export type ComposerDateConflictInfo = {
  hasConflict: boolean
  existingDay: Day | null
  selectedDateKey: string
  selectedDateLabel: string
  yesterdayKey: string
  yesterdayLabel: string
  isYesterdayFree: boolean
}

export type NightYesterdayHintInfo = {
  show: boolean
  yesterdayKey: string
  yesterdayLabel: string
}

/**
 * Находит уже сохранённый день пользователя по локальной календарной дате (YYYY-MM-DD).
 * Пропускает заглушки со статусом 'missed', у которых нет записей.
 */
export function findDayByDateKey(
  days: ReadonlyArray<Day>,
  dateInput?: string | Date | null
): Day | null {
  const targetKey = extractCalendarDateKey(dateInput)
  if (!targetKey || !Array.isArray(days) || days.length === 0) return null

  for (const day of days) {
    if (!day || day.status === 'missed') continue
    const dayKey = extractCalendarDateKey(day.dateISO)
    if (dayKey && dayKey === targetKey) {
      return day
    }
  }
  return null
}

/**
 * Строит множество всех занятых локальных дат (YYYY-MM-DD) не позже todayKey.
 */
export function buildClosedDayDateKeySet(
  days: ReadonlyArray<Day>,
  todayKey: string = getLocalTodayDateKey()
): Set<string> {
  const set = new Set<string>()
  for (const entry of days || []) {
    if (!entry || entry.status === 'missed') continue
    const k = extractCalendarDateKey(entry.dateISO)
    if (k && k <= todayKey) {
      set.add(k)
    }
  }
  return set
}

/**
 * Железная страховка от молчаливой перезаписи существующего дня на уровне стора/БД:
 * при создании нового дня (isEditing === false) запрещает перезаписывать
 * существующий day_id или уже занятую календарную дату.
 */
export function guardNewDayCreation(
  existingDays: ReadonlyArray<Day>,
  candidate: { id?: number | null; dateISO?: string | null },
  isEditing: boolean = false
): DayCreationGuardResult {
  const targetDateKey = extractCalendarDateKey(candidate.dateISO)
  if (isEditing) {
    return { allowed: true, targetDateKey }
  }

  if (candidate.id != null) {
    const sameIdDay = (existingDays || []).find((d) => d.id === candidate.id)
    if (sameIdDay) {
      return {
        allowed: false,
        reason: 'duplicate_id',
        targetDateKey,
        existingDay: sameIdDay,
        error: `День #${sameIdDay.id} уже существует. Открой его редактирование вместо перезаписи.`,
      }
    }
  }

  if (targetDateKey) {
    const sameDateDay = findDayByDateKey(existingDays, targetDateKey)
    if (sameDateDay) {
      const label = formatShortDateRuFromKey(targetDateKey)
      return {
        allowed: false,
        reason: 'duplicate_date',
        targetDateKey,
        existingDay: sameDateDay,
        error: `За ${label} уже есть запись (День #${sameDateDay.id}). Открой редактирование или выбери другую дату.`,
      }
    }
  }

  return { allowed: true, targetDateKey }
}

/**
 * Вычисляет рекомендуемую дату для нового дня:
 * следующая дата после самой поздней записанной даты (строго <= локального today).
 * Если дней ещё нет — локальное сегодня.
 */
export function getNextRecommendedDayDateKey(
  days: ReadonlyArray<Day>,
  now: Date = new Date()
): string {
  const todayKey = getLocalTodayDateKey(now)
  let latestDateKey: string | null = null

  for (const d of days || []) {
    if (!d || d.status === 'missed') continue
    const k = extractCalendarDateKey(d.dateISO)
    if (!k) continue
    if (!latestDateKey || k > latestDateKey) {
      latestDateKey = k
    }
  }

  if (!latestDateKey) {
    return todayKey
  }

  const nextKey = addDaysToDateKey(latestDateKey, 1)
  return clampDateKeyToToday(nextKey, now)
}

/**
 * Проверяет, занята ли выбранная в композере дата, и свободна ли вчерашняя дата
 * для быстрого переключения в 1 клик.
 */
export function resolveComposerDateConflict(params: {
  days: ReadonlyArray<Day>
  selectedDateKey: string
  isExplicitEdit?: boolean
  now?: Date
}): ComposerDateConflictInfo {
  const now = params.now ?? new Date()
  const todayKey = getLocalTodayDateKey(now)
  const yesterdayKey = getLocalYesterdayDateKey(now)
  const selectedKey = params.selectedDateKey || todayKey
  const existingDay = params.isExplicitEdit
    ? null
    : findDayByDateKey(params.days, selectedKey)
  const closedKeys = buildClosedDayDateKeySet(params.days, todayKey)

  return {
    hasConflict: Boolean(existingDay),
    existingDay,
    selectedDateKey: selectedKey,
    selectedDateLabel: formatShortDateRuFromKey(selectedKey, now),
    yesterdayKey,
    yesterdayLabel: formatShortDateRuFromKey(yesterdayKey, now),
    isYesterdayFree: !closedKeys.has(yesterdayKey),
  }
}

/**
 * Умная «ночная» подсказка (00:00–03:59 по локальному времени):
 * если сейчас ночь, вчерашний день ещё не записан и пользователь ещё не переключился на вчера,
 * предлагаем переключиться на вчера в 1 клик.
 */
export function getNightYesterdayHint(params: {
  days: ReadonlyArray<Day>
  selectedDateKey: string
  isExplicitEdit?: boolean
  now?: Date
}): NightYesterdayHintInfo {
  const now = params.now ?? new Date()
  const todayKey = getLocalTodayDateKey(now)
  const yesterdayKey = getLocalYesterdayDateKey(now)
  const yesterdayLabel = formatShortDateRuFromKey(yesterdayKey, now)

  if (params.isExplicitEdit || !isNightHoursLocal(now)) {
    return { show: false, yesterdayKey, yesterdayLabel }
  }

  const closedKeys = buildClosedDayDateKeySet(params.days, todayKey)
  const isYesterdayFree = !closedKeys.has(yesterdayKey)
  const show = isYesterdayFree && params.selectedDateKey !== yesterdayKey

  return { show, yesterdayKey, yesterdayLabel }
}
