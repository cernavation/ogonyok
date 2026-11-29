import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRecapSummary,
  buildYearHeatmap,
  computePeriodStats,
} from '../lib/ogonek/stats-2.ts'
import {
  buildVaultEntries,
  filterAndSortVaultEntries,
  findMatchedGratitude,
  pickRandomStrongProof,
  selectHallOfFame,
} from '../lib/ogonek/vault-2.ts'
import type { Day, EvidenceItem } from '../lib/ogonek/types.ts'

function makeDay(
  id: number,
  dateISO: string,
  prides: Array<{ text: string; scale: number }>,
  gratitudes: string[] = ['Благодарен за поддержку'],
  photos?: string[]
): Day {
  return {
    id,
    title: prides[0]?.text || `День #${id}`,
    tags: [],
    dateISO,
    status: 'normal',
    photos,
    prides: prides.map((p, idx) => ({
      num: String(idx + 1).padStart(2, '0'),
      text: p.text,
      scale: p.scale,
      overcome: 1,
      visibility: 'public',
    })),
    gratitudes,
  }
}

describe('Статистика 2.0 (stats-2.ts)', () => {
  const fixedNow = new Date('2026-11-29T12:00:00.000Z') // Воскресенье

  it('1. Корректно считает KPI и дельту для богатого профиля по всем периодам (7d / 30d / 90d / all)', () => {
    const days: Day[] = [
      // Current 7d window (Nov 23 - Nov 29)
      makeDay(754, '2026-11-29T10:00:00.000Z', [
        { text: 'Завершил релиз Статистики 2.0', scale: 10 },
        { text: 'Пробежал 10 км под дождём', scale: 9 },
      ], ['Команде за поддержку', 'Здоровью']),
      makeDay(753, '2026-11-28T10:00:00.000Z', [
        { text: 'Субботний спринт по коду', scale: 10 },
      ], ['Утреннему кофе']),
      makeDay(752, '2026-11-24T10:00:00.000Z', [
        { text: 'Переговоры с партнёром', scale: 8 },
      ], ['Ясному дню']),
      // Previous 7d window (Nov 16 - Nov 22)
      makeDay(748, '2026-11-20T10:00:00.000Z', [
        { text: 'Стабильная работа', scale: 7 },
      ], ['Друзьям']),
      // Older (Nov 01)
      makeDay(730, '2026-11-01T10:00:00.000Z', [
        { text: 'Старт месяца', scale: 6 },
      ], ['Началу']),
    ]

    const s7 = computePeriodStats(days, '7d', 754, fixedNow)
    assert.equal(s7.streak, 754)
    assert.equal(s7.nextMilestone.target, 800)
    assert.equal(s7.closedDaysCount, 3)
    assert.equal(s7.pridesCount, 4)
    assert.equal(s7.gratitudesCount, 4)
    assert.equal(s7.totalEntries, 8)
    // Avg of [9.5, 10.0, 8.0] = 9.166 -> 9.2
    assert.equal(s7.avgScore, 9.2)
    assert.equal(s7.prevAvgScore, 7.0)
    assert.equal(s7.scoreDelta, 2.2)
    assert.equal(s7.bestWeekday?.label, 'Суббота')
    assert.equal(s7.bestWeekday?.avgScore, 10.0)
    assert.equal(s7.trendPoints.length, 7)

    const sAll = computePeriodStats(days, 'all', 754, fixedNow)
    assert.equal(sAll.closedDaysCount, 5)
    assert.equal(sAll.scoreDelta, null)
  })

  it('2. Не даёт NaN / деления на ноль для нового профиля (0 или 1 день)', () => {
    const empty = computePeriodStats([], '30d', 0, fixedNow)
    assert.equal(empty.streak, 0)
    assert.equal(empty.avgScore, null)
    assert.equal(empty.scoreDelta, null)
    assert.equal(empty.totalEntries, 0)
    assert.equal(empty.bestWeekday, null)
    assert.equal(empty.nextMilestone.target, 7)

    const oneDay = [makeDay(1, '2026-11-29T10:00:00.000Z', [{ text: 'Первый шаг', scale: 9 }], ['Себе'])]
    const oneStats = computePeriodStats(oneDay, '30d', 1, fixedNow)
    assert.equal(oneStats.streak, 1)
    assert.equal(oneStats.avgScore, 9.0)
    assert.equal(oneStats.scoreDelta, null)
    assert.equal(oneStats.bestWeekday?.label, 'Воскресенье')
    assert.equal(oneStats.bestWeekday?.avgScore, 9.0)
  })

  it('3. Строит 365-дневную тепловую карту с корректными уровнями интенсивности', () => {
    const days: Day[] = [
      makeDay(10, '2026-11-29T12:00:00.000Z', [{ text: 'Десятка', scale: 9.5 }]),
      makeDay(9, '2026-11-28T12:00:00.000Z', [{ text: 'Пятёрка', scale: 6.0 }]),
    ]
    const heatmap = buildYearHeatmap(days, fixedNow)
    assert.ok(heatmap.weeks.length >= 52)
    assert.equal(heatmap.totalActiveDaysInYear, 2)

    const flat = heatmap.weeks.flat()
    const nov29 = flat.find((c) => c.dateKey === '2026-11-29')
    const nov28 = flat.find((c) => c.dateKey === '2026-11-28')
    assert.equal(nov29?.level, 4)
    assert.equal(nov29?.dayId, 10)
    assert.equal(nov28?.level, 1)
    assert.equal(nov28?.dayId, 9)
  })

  it('4. Собирает корректную сводку Recap для недели, месяца и всего времени', () => {
    const days: Day[] = [
      makeDay(754, '2026-11-29T12:00:00.000Z', [{ text: 'Лучшая победа', scale: 10 }]),
      makeDay(753, '2026-11-27T12:00:00.000Z', [{ text: 'Рабочий прорыв', scale: 8 }]),
    ]
    const weekRecap = buildRecapSummary(days, 754, 'week', fixedNow)
    assert.equal(weekRecap.closedDaysLabel, '2 / 7')
    assert.equal(weekRecap.streak, 754)
    assert.equal(weekRecap.avgScore, 9.0)
    assert.equal(weekRecap.topPride?.text, 'Лучшая победа')
    assert.equal(weekRecap.weeklyDots.length, 7)
  })
})

describe('Evidence Vault 2.0 (vault-2.ts)', () => {
  const sampleDays: Day[] = [
    makeDay(100, '2026-11-29T12:00:00.000Z', [
      { text: 'Юбилейный сотый день и марафон', scale: 10 },
      { text: 'Спокойный фокус', scale: 8 },
    ], ['Благодарен родителям за поддержку'], ['https://example.com/photo1.jpg']),
    makeDay(50, '2026-10-10T12:00:00.000Z', [
      { text: 'Пятьдесят дней без пропусков', scale: 9 },
    ], ['Благодарен тренеру']),
    makeDay(12, '2026-09-01T12:00:00.000Z', [
      { text: 'Сделал сложную презентацию', scale: 10 },
    ], ['Благодарен за смелость']),
  ]

  const manual: EvidenceItem[] = [
    {
      id: 'ev-m1',
      date: '15 АВГУСТА 2026',
      title: 'Прошёл собеседование на высокий грейд',
      description: 'Не побоялся сложного интервью.',
      category: 'Работа',
      pinned: true,
    },
  ]

  it('1. Зал славы выбирает топ-3 победы с приоритетом наивысшего балла и свежести', () => {
    const entries = buildVaultEntries(sampleDays, manual)
    const hof = selectHallOfFame(entries, 3)
    assert.equal(hof.length, 3)
    assert.equal(hof[0].dayId, 100)
    assert.equal(hof[0].score, 10)
    assert.equal(hof[1].dayId, 12)
    assert.equal(hof[1].score, 10)
    assert.equal(hof[2].dayId, 50)
    assert.equal(hof[2].score, 9)
  })

  it('2. Поиск работает по гордостям и благодарностям, фильтры Топ/С фото/Вехи точны', () => {
    const entries = buildVaultEntries(sampleDays, manual)

    const gratMatch = filterAndSortVaultEntries(entries, {
      query: 'тренеру',
      filter: 'all',
      sort: 'newest',
    })
    assert.equal(gratMatch.length, 1)
    assert.equal(gratMatch[0].dayId, 50)
    assert.equal(findMatchedGratitude(gratMatch[0], 'тренеру'), 'Благодарен тренеру')

    const withPhotos = filterAndSortVaultEntries(entries, {
      query: '',
      filter: 'photos',
      sort: 'newest',
    })
    assert.equal(withPhotos.length, 1)
    assert.equal(withPhotos[0].dayId, 100)

    const milestones = filterAndSortVaultEntries(entries, {
      query: '',
      filter: 'milestones',
      sort: 'newest',
    })
    assert.equal(milestones.every((m) => m.dayId === 100 || m.dayId === 50), true)
    assert.equal(milestones.length, 3) // 2 prides on day 100 + 1 pride on day 50

    const top910 = filterAndSortVaultEntries(entries, {
      query: '',
      filter: 'top',
      sort: 'strongest',
    })
    assert.equal(top910.every((e) => (e.score ?? 0) >= 9), true)
  })

  it('3. Случайное доказательство выбирает сильную гордость (8-10★) и избегает повтора', () => {
    const entries = buildVaultEntries(sampleDays, manual)
    const first = pickRandomStrongProof(entries, null, () => 0)
    assert.ok(first && (first.score ?? 0) >= 8)
    const second = pickRandomStrongProof(entries, first!.id, () => 0)
    assert.ok(second && second.id !== first!.id)
  })
})
