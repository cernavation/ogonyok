import { extractCalendarDateKey } from './calendar-date.ts'
import {
  extractRichTextImageUrls,
  isRichTextEmpty,
  richTextToPlainText,
} from './rich-text.ts'
import { resolveDayDateKey, resolveDayScore, resolveDayTimestamp } from './stats-2.ts'
import type { Day, EvidenceItem } from './types'

export type VaultFilterId = 'all' | 'top' | 'photos' | 'milestones'
export type VaultSortId = 'newest' | 'strongest' | 'oldest'

export const VAULT_FILTERS: Array<{ id: VaultFilterId; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'top', label: 'Топ 9–10★' },
  { id: 'photos', label: 'С фото' },
  { id: 'milestones', label: 'Вехи' },
]

export const VAULT_SORT_OPTIONS: Array<{ id: VaultSortId; label: string }> = [
  { id: 'newest', label: 'Сначала новые' },
  { id: 'strongest', label: 'Самые сильные' },
  { id: 'oldest', label: 'Сначала старые' },
]

export type VaultEntry = {
  id: string
  source: 'day' | 'manual'
  dayId: number | null
  prideIndex: number | null
  text: string
  description: string | null
  score: number | null
  dateISO: string | null
  dateLabel: string
  timestamp: number
  photos: string[]
  gratitudes: string[]
  isMilestone: boolean
  category: string | null
  tags: string[]
  pinned: boolean
}

function formatDayDateLabel(day: Day): string {
  if (day.dateISO) {
    const key = extractCalendarDateKey(day.dateISO)
    if (key) {
      const [y, m, d] = key.split('-').map(Number)
      return new Date(y, m - 1, d, 12, 0, 0).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    }
    const dt = new Date(day.dateISO)
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
    }
  }
  return `День #${day.id}`
}

function collectDayPhotos(day: Day): string[] {
  const set = new Set<string>()
  if (Array.isArray(day.photos)) {
    for (const p of day.photos) {
      if (typeof p === 'string' && p.trim().length > 0) set.add(p.trim())
    }
  }
  if (typeof day.media_url === 'string' && day.media_url.trim().length > 0) {
    set.add(day.media_url.trim())
  }
  return Array.from(set)
}

function collectDayGratitudes(day: Day): string[] {
  if (!Array.isArray(day.gratitudes)) return []
  return day.gratitudes
    .map((g) => (typeof g === 'string' ? g : g?.text || ''))
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t !== '—')
}

function resolvePhotosForPride(day: Day, prideIdx: number, allDayPhotos: string[]): string[] {
  if (allDayPhotos.length === 0) return []
  const targets = day.attached_targets || day.attachedTargets
  if (Array.isArray(targets) && targets.length > 0) {
    const prideTargets = targets
      .filter((t) => t && t.type === 'pride')
      .map((t) => (typeof t.index === 'number' && t.index >= 1 ? t.index - 1 : typeof t.index === 'number' ? t.index : 0))
    if (prideTargets.length > 0) {
      return prideTargets.includes(prideIdx) ? allDayPhotos : []
    }
  }
  // When no specific pride target was attached, associate day photos with the first pride
  return prideIdx === 0 ? allDayPhotos : []
}

/**
 * Builds unified Evidence Vault entries from real user days (prides + gratitudes + photos + milestones)
 * plus any manually added EvidenceItems.
 */
export function buildVaultEntries(days: Day[], manualItems: EvidenceItem[] = []): VaultEntry[] {
  const entries: VaultEntry[] = []
  const seenPrideTexts = new Set<string>()

  for (const day of days || []) {
    if (!day || day.status === 'missed') continue
    const timestamp = resolveDayTimestamp(day)
    const dateLabel = formatDayDateLabel(day)
    const dayPhotos = collectDayPhotos(day)
    const gratitudes = collectDayGratitudes(day)
    const isMilestone = typeof day.id === 'number' && day.id > 0 && day.id % 50 === 0
    const fallbackDayScore = resolveDayScore(day)

    const validPrides = (day.prides || [])
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p && typeof p.text === 'string' && !isRichTextEmpty(p.text) && p.text.trim() !== '—')

    if (validPrides.length > 0) {
      validPrides.forEach(({ p, idx }, orderIdx) => {
        const rawScore = typeof p.score === 'number' && p.score > 0 ? p.score : p.scale
        const score =
          typeof rawScore === 'number' && Number.isFinite(rawScore) && rawScore > 0
            ? Math.round(rawScore * 10) / 10
            : fallbackDayScore
        const inlineImages = extractRichTextImageUrls(p.text)
        const photos = resolvePhotosForPride(day, idx, dayPhotos)
        // Ensure day photos are attached to at least the first rendered pride if target index pointed to an empty slot
        const attachedPhotos =
          photos.length > 0
            ? photos
            : orderIdx === 0 && dayPhotos.length > 0 && !validPrides.some(({ idx: i }) => resolvePhotosForPride(day, i, dayPhotos).length > 0)
            ? dayPhotos
            : []
        const effectivePhotos = Array.from(new Set([...attachedPhotos, ...inlineImages]))

        seenPrideTexts.add(`${day.id}:${p.text.trim().toLowerCase()}`)
        entries.push({
          id: `day-${day.id}-pride-${idx}`,
          source: 'day',
          dayId: day.id,
          prideIndex: idx,
          text: p.text.trim(),
          description: null,
          score,
          dateISO: day.dateISO || resolveDayDateKey(day),
          dateLabel,
          timestamp,
          photos: effectivePhotos,
          gratitudes,
          isMilestone,
          category: null,
          tags: [],
          pinned: false,
        })
      })
    } else if (day.title && day.title.trim().length > 0 && day.title.trim() !== '—') {
      entries.push({
        id: `day-${day.id}-title`,
        source: 'day',
        dayId: day.id,
        prideIndex: 0,
        text: day.title.trim(),
        description: null,
        score: fallbackDayScore,
        dateISO: day.dateISO || resolveDayDateKey(day),
        dateLabel,
        timestamp,
        photos: dayPhotos,
        gratitudes,
        isMilestone,
        category: null,
        tags: [],
        pinned: false,
      })
    }
  }

  for (const item of manualItems || []) {
    if (!item || !item.title?.trim()) continue
    const normalizedTags = Array.from(
      new Set(
        [item.category, ...(Array.isArray(item.tags) ? item.tags : [])]
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().replace(/^#+/, ''))
          .filter(Boolean)
      )
    )
    entries.push({
      id: item.id,
      source: 'manual',
      dayId: null,
      prideIndex: null,
      text: item.title.trim(),
      description: item.description?.trim() || null,
      score: null,
      dateISO: null,
      dateLabel: item.date || 'Факт силы',
      timestamp: 0,
      photos: [],
      gratitudes: [],
      isMilestone: false,
      category: item.category || normalizedTags[0] || 'Сомнения',
      tags: normalizedTags,
      pinned: Boolean(item.pinned),
    })
  }

  return entries
}

/**
 * Selects up to 3 top victories for "Зал славы" (Hall of Fame):
 * highest score first, tie-broken by most recent timestamp & dayId.
 * Prefers distinct days when at least 3 distinct days exist.
 */
export function selectHallOfFame(entries: VaultEntry[], limit = 3): VaultEntry[] {
  const dayPrides = entries.filter((e) => e.source === 'day' && e.text.trim().length > 0)
  if (dayPrides.length === 0) return []

  const ranked = [...dayPrides].sort((a, b) => {
    const scA = a.score ?? 0
    const scB = b.score ?? 0
    if (scB !== scA) return scB - scA
    if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp
    return (b.dayId ?? 0) - (a.dayId ?? 0)
  })

  const chosen: VaultEntry[] = []
  const usedDays = new Set<number>()

  for (const item of ranked) {
    if (item.dayId !== null && usedDays.has(item.dayId)) continue
    chosen.push(item)
    if (item.dayId !== null) usedDays.add(item.dayId)
    if (chosen.length >= limit) break
  }

  if (chosen.length < limit) {
    for (const item of ranked) {
      if (chosen.some((c) => c.id === item.id)) continue
      chosen.push(item)
      if (chosen.length >= limit) break
    }
  }

  return chosen
}

export function findMatchedGratitude(entry: VaultEntry, query: string): string | null {
  const q = query.trim().toLowerCase()
  if (!q || entry.gratitudes.length === 0) return null
  if (richTextToPlainText(entry.text).toLowerCase().includes(q)) return null
  const matched = entry.gratitudes.find((g) => richTextToPlainText(g).toLowerCase().includes(q))
  return matched ? richTextToPlainText(matched) : null
}

export function filterAndSortVaultEntries(
  entries: VaultEntry[],
  options: {
    query: string
    filter: VaultFilterId
    sort: VaultSortId
  }
): VaultEntry[] {
  const q = options.query.trim().replace(/^#+/, '').toLowerCase()

  const filtered = entries.filter((entry) => {
    if (options.filter === 'top') {
      if (entry.score === null || entry.score < 9) return false
    } else if (options.filter === 'photos') {
      if (entry.photos.length === 0) return false
    } else if (options.filter === 'milestones') {
      if (!entry.isMilestone) return false
    }

    if (!q) return true

    if (richTextToPlainText(entry.text).toLowerCase().includes(q)) return true
    if (entry.description && richTextToPlainText(entry.description).toLowerCase().includes(q)) return true
    if (entry.dateLabel.toLowerCase().includes(q)) return true
    if (entry.category && entry.category.toLowerCase().includes(q)) return true
    if (entry.tags.some((t) => t.toLowerCase().includes(q))) return true
    if (entry.dayId !== null && (`день #${entry.dayId}`.includes(q) || `#${entry.dayId}`.includes(q))) {
      return true
    }
    if (entry.gratitudes.some((g) => richTextToPlainText(g).toLowerCase().includes(q))) return true

    return false
  })

  return [...filtered].sort((a, b) => {
    if (options.sort === 'strongest') {
      const scA = a.score ?? (a.pinned ? 8.5 : 0)
      const scB = b.score ?? (b.pinned ? 8.5 : 0)
      if (scB !== scA) return scB - scA
      if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp
      return (b.dayId ?? 0) - (a.dayId ?? 0)
    }

    if (options.sort === 'oldest') {
      if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp
      return (a.dayId ?? 0) - (b.dayId ?? 0)
    }

    // 'newest' default: pinned manual items on top if no day timestamp, otherwise newest day first
    if (b.pinned !== a.pinned) return b.pinned ? 1 : -1
    if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp
    if ((b.dayId ?? 0) !== (a.dayId ?? 0)) return (b.dayId ?? 0) - (a.dayId ?? 0)
    return (a.prideIndex ?? 0) - (b.prideIndex ?? 0)
  })
}

/**
 * Picks a random strong pride (8..10★, falling back to any pride if needed)
 * while avoiding the currently shown ID when multiple candidates exist.
 */
export function pickRandomStrongProof(
  entries: VaultEntry[],
  excludeId?: string | null,
  rng: () => number = Math.random
): VaultEntry | null {
  const strong = entries.filter((e) => e.source === 'day' && e.score !== null && e.score >= 8)
  const fallback = entries.filter((e) => e.source === 'day' || e.text.trim().length > 0)
  const pool = strong.length > 0 ? strong : fallback
  if (pool.length === 0) return null

  const filtered = pool.length > 1 && excludeId ? pool.filter((e) => e.id !== excludeId) : pool
  const idx = Math.floor(rng() * filtered.length) % filtered.length
  return filtered[idx] ?? pool[0]
}
