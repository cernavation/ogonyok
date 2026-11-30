import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  addDaysToDateKey,
  dateKeyToMiddayISO,
  extractCalendarDateKey,
  formatShortDateRuFromKey,
  getLocalTodayDateKey,
  getLocalYesterdayDateKey,
  isNightHoursLocal,
} from '../lib/ogonek/calendar-date.ts'
import {
  findDayByDateKey,
  getNextRecommendedDayDateKey,
  getNightYesterdayHint,
  guardNewDayCreation,
  resolveComposerDateConflict,
} from '../lib/ogonek/day-guards.ts'
import { calculateStreak } from '../lib/ogonek/diary-engine.ts'
import { syncProfileStreakInDb, upsertDayInDb } from '../lib/supabase/api.ts'
import type { Day } from '../lib/ogonek/types.ts'

/**
 * Создаёт минимальный in-memory mock Supabase для проверки upsertDayInDb,
 * защиты от перезаписи и синхронного обновления streak / streak_count в profiles.
 */
function createMockSupabase(initialProfile = { id: 'user-leamontan', streak: 1, streak_count: 0 }) {
  const tables: Record<string, any[]> = {
    profiles: [{ ...initialProfile }],
    days: [],
    prides: [],
    gratitudes: [],
  }

  function makeBuilder(table: string) {
    const filters: Array<{ col: string; val: any }> = []
    let op: 'select' | 'upsert' | 'update' | 'delete' = 'select'
    let payload: any = null
    let onConflictCols: string[] = []

    const exec = async (): Promise<{ data: any; error: any }> => {
      const rows = tables[table] ?? []
      const matches = (r: any) => filters.every((f) => r[f.col] === f.val)

      if (op === 'select') {
        return { data: rows.filter(matches).map((r) => ({ ...r })), error: null }
      }

      if (op === 'delete') {
        tables[table] = rows.filter((r) => !matches(r))
        return { data: null, error: null }
      }

      if (op === 'update') {
        for (const r of rows) {
          if (matches(r)) {
            Object.assign(r, payload)
          }
        }
        return { data: null, error: null }
      }

      if (op === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload]
        for (const item of list) {
          const existingIdx = rows.findIndex((r) =>
            onConflictCols.length > 0 && onConflictCols.every((c) => r[c] === item[c])
          )
          if (existingIdx >= 0) {
            rows[existingIdx] = { ...rows[existingIdx], ...item }
          } else {
            rows.push({ ...item })
          }
        }
        tables[table] = rows
        return { data: null, error: null }
      }

      return { data: null, error: null }
    }

    const builder: any = {
      select() {
        if (op === 'select') op = 'select'
        return builder
      },
      eq(col: string, val: any) {
        filters.push({ col, val })
        return builder
      },
      upsert(data: any, opts?: { onConflict?: string }) {
        op = 'upsert'
        payload = data
        onConflictCols = opts?.onConflict ? opts.onConflict.split(',').map((s) => s.trim()) : []
        return exec()
      },
      update(data: any) {
        op = 'update'
        payload = data
        return builder
      },
      delete() {
        op = 'delete'
        return builder
      },
      then(resolve: any, reject: any) {
        return exec().then(resolve, reject)
      },
    }

    return builder
  }

  return {
    tables,
    from(table: string) {
      return makeBuilder(table)
    },
  }
}

describe('Защита от перезаписи дня (@leamontan 0 -> 1 -> 2), ночная подсказка и синхронизация стрика', () => {
  it('1. Сценарий @leamontan на нулевом аккаунте (0 -> 1 -> 2 дня) без потери Дня #1', async () => {
    const userId = 'user-leamontan'
    const mockDb = createMockSupabase({ id: userId, streak: 1, streak_count: 0 })
    const localDays: Day[] = []

    // Шаг A: 29 нояб. 2026 в 00:48 по локальному времени (0 дней на аккаунте)
    const at0048 = new Date(2026, 10, 29, 0, 48, 0)
    const todayAt0048 = getLocalTodayDateKey(at0048)
    assert.equal(todayAt0048, '2026-11-29')
    assert.equal(getLocalYesterdayDateKey(at0048), '2026-11-28')

    // В 00:48 показывается умная ночная подсказка про вчера (28 нояб.)
    const nightHintAt0048 = getNightYesterdayHint({
      days: localDays,
      selectedDateKey: todayAt0048,
      now: at0048,
    })
    assert.equal(nightHintAt0048.show, true)
    assert.equal(nightHintAt0048.yesterdayKey, '2026-11-28')
    assert.equal(nightHintAt0048.yesterdayLabel, formatShortDateRuFromKey('2026-11-28', at0048))

    // Пользователь записывает День #1 на 29 нояб. (как @leamontan)
    const day1: Day = {
      id: 1,
      title: 'Пошёл в зал и хорошо потренировался',
      tags: ['Для тебя'],
      dateISO: dateKeyToMiddayISO('2026-11-29'),
      status: 'normal',
      visibility: 'private',
      prides: [
        { num: '01', text: 'Пошёл в зал и хорошо потренировался', scale: 9, overcome: 1, visibility: 'private' },
        { num: '02', text: 'Сдержал режим питания', scale: 8, overcome: 1, visibility: 'private' },
        { num: '03', text: 'Сделал растяжку после тренировки', scale: 8, overcome: 0, visibility: 'private' },
      ],
      gratitudes: [
        { num: '01', text: 'Благодарен за энергию', rating: 10 },
        { num: '02', text: 'Благодарен другу за поддержку', rating: 10 },
        { num: '03', text: 'Благодарен за спокойный вечер', rating: 10 },
      ],
    }

    const guard1 = guardNewDayCreation(localDays, { id: day1.id, dateISO: day1.dateISO }, false)
    assert.equal(guard1.allowed, true)

    const dbSave1 = await upsertDayInDb({
      supabase: mockDb,
      userId,
      dayRow: {
        user_id: userId,
        client_id: '1',
        day_number: 1,
        title: day1.title,
        date_iso: day1.dateISO,
        status: 'normal',
        visibility: 'private',
      },
      prideRows: day1.prides.map((p, idx) => ({
        user_id: userId,
        day_client_id: '1',
        client_id: `1_p_${idx + 1}`,
        position: idx,
        num: p.num,
        text: p.text,
        scale: p.scale,
        overcome: p.overcome,
      })),
      gratitudeRows: day1.gratitudes.map((g, idx) => ({
        user_id: userId,
        day_client_id: '1',
        client_id: `1_g_${idx + 1}`,
        position: idx,
        text: typeof g === 'string' ? g : g.text,
      })),
      streakCount: calculateStreak([day1]),
      isEditing: false,
    })

    assert.equal(dbSave1.ok, true)
    localDays.unshift(day1)
    assert.equal(mockDb.tables.days.length, 1)
    assert.equal(mockDb.tables.profiles[0].streak, 1, 'profiles.streak синхронизирован = 1')
    assert.equal(mockDb.tables.profiles[0].streak_count, 1, 'profiles.streak_count синхронизирован = 1')

    // Шаг B: 29 нояб. 2026 в 22:37 того же дня пользователь снова открывает «Записать»
    const at2237 = new Date(2026, 10, 29, 22, 37, 0)
    const nightHintAt2237 = getNightYesterdayHint({
      days: localDays,
      selectedDateKey: '2026-11-29',
      now: at2237,
    })
    assert.equal(nightHintAt2237.show, false, 'В 22:37 ночная подсказка не показывается')

    // Рекомендуемая дата упирается в 29 нояб. (clamp <= today)
    const nextDateKey = getNextRecommendedDayDateKey(localDays, at2237)
    assert.equal(nextDateKey, '2026-11-29')

    // Композер обнаруживает существующую запись за 29 нояб. -> НЕ открывает пустые поля, предлагает редактирование или вчера (28 нояб.)
    const conflict = resolveComposerDateConflict({
      days: localDays,
      selectedDateKey: nextDateKey,
      now: at2237,
    })
    assert.equal(conflict.hasConflict, true)
    assert.equal(conflict.existingDay?.id, 1)
    assert.equal(conflict.existingDay?.prides[0].text, 'Пошёл в зал и хорошо потренировался')
    assert.equal(conflict.yesterdayKey, '2026-11-28')
    assert.equal(conflict.isYesterdayFree, true, '28 нояб. свободна для быстрой кнопки «Записать за 28 нояб.»')

    // Железная защита на уровне стора и БД: попытка создать новый день на 29 нояб. НЕ перезатирает День #1!
    const blockedStore = guardNewDayCreation(
      localDays,
      { id: 2, dateISO: dateKeyToMiddayISO('2026-11-29') },
      false
    )
    assert.equal(blockedStore.allowed, false)
    if (!blockedStore.allowed) {
      assert.equal(blockedStore.reason, 'duplicate_date')
      assert.equal(blockedStore.existingDay.id, 1)
    }

    const blockedDb = await upsertDayInDb({
      supabase: mockDb,
      userId,
      dayRow: {
        user_id: userId,
        client_id: '2',
        day_number: 2,
        title: 'Попытка затереть 29 нояб.',
        date_iso: dateKeyToMiddayISO('2026-11-29'),
        status: 'normal',
        visibility: 'private',
      },
      prideRows: [],
      gratitudeRows: [],
      streakCount: 2,
      isEditing: false,
    })
    assert.equal(blockedDb.ok, false)
    assert.equal(blockedDb.conflict, 'duplicate_date')
    assert.equal(mockDb.tables.days.length, 1, 'День #1 не перезаписан и не продублирован')
    assert.equal(mockDb.tables.prides[0].text, 'Пошёл в зал и хорошо потренировался', 'Старые гордости Дня #1 сохранены')

    // Шаг C: Пользователь нажимает «Записать за 28 нояб.» и записывает второй день
    const conflictOnYesterday = resolveComposerDateConflict({
      days: localDays,
      selectedDateKey: '2026-11-28',
      now: at2237,
    })
    assert.equal(conflictOnYesterday.hasConflict, false, '28 нояб. свободна для создания нового дня')

    const day2: Day = {
      id: 2,
      title: 'Закрыл все задачи по работе',
      tags: ['Для тебя'],
      dateISO: dateKeyToMiddayISO('2026-11-28'),
      status: 'normal',
      visibility: 'private',
      prides: [
        { num: '01', text: 'Закрыл все задачи по работе', scale: 9, overcome: 1, visibility: 'private' },
        { num: '02', text: 'Прочитал 30 страниц', scale: 8, overcome: 0, visibility: 'private' },
        { num: '03', text: 'Прогулялся перед сном', scale: 7, overcome: 0, visibility: 'private' },
      ],
      gratitudes: [
        { num: '01', text: 'Благодарен за ясную голову', rating: 10 },
        { num: '02', text: 'Благодарен команде', rating: 10 },
        { num: '03', text: 'Благодарен за уютный дом', rating: 10 },
      ],
    }

    const nextDays = [day2, ...localDays]
    const newStreak = calculateStreak(nextDays)
    assert.equal(newStreak, 2)

    const dbSave2 = await upsertDayInDb({
      supabase: mockDb,
      userId,
      dayRow: {
        user_id: userId,
        client_id: '2',
        day_number: 2,
        title: day2.title,
        date_iso: day2.dateISO,
        status: 'normal',
        visibility: 'private',
      },
      prideRows: day2.prides.map((p, idx) => ({
        user_id: userId,
        day_client_id: '2',
        client_id: `2_p_${idx + 1}`,
        position: idx,
        num: p.num,
        text: p.text,
        scale: p.scale,
        overcome: p.overcome,
      })),
      gratitudeRows: day2.gratitudes.map((g, idx) => ({
        user_id: userId,
        day_client_id: '2',
        client_id: `2_g_${idx + 1}`,
        position: idx,
        text: typeof g === 'string' ? g : g.text,
      })),
      streakCount: newStreak,
      isEditing: false,
    })

    assert.equal(dbSave2.ok, true)
    assert.equal(mockDb.tables.days.length, 2, 'Сохранены оба дня: День #1 (29 нояб.) и День #2 (28 нояб.)')
    assert.equal(mockDb.tables.prides.length, 6)
    assert.equal(mockDb.tables.gratitudes.length, 6)
    assert.equal(mockDb.tables.profiles[0].streak, 2, 'profiles.streak стал 2')
    assert.equal(mockDb.tables.profiles[0].streak_count, 2, 'profiles.streak_count стал 2')

    // На следующий день (30 нояб.) рекомендуемая дата идёт в 30 нояб., не задевая 29 нояб.
    const atNov30 = new Date(2026, 10, 30, 20, 0, 0)
    assert.equal(getNextRecommendedDayDateKey(nextDays, atNov30), '2026-11-30')
  })

  it('2. Режим редактирования (isEditing: true) разрешает сохранение изменений Дня #1 на ту же дату', async () => {
    const userId = 'user-edit'
    const mockDb = createMockSupabase({ id: userId, streak: 1, streak_count: 1 })

    const day1Date = dateKeyToMiddayISO('2026-11-29')
    await upsertDayInDb({
      supabase: mockDb,
      userId,
      dayRow: { user_id: userId, client_id: '1', day_number: 1, title: 'Первая гордость', date_iso: day1Date },
      prideRows: [{ user_id: userId, day_client_id: '1', client_id: '1_p_1', position: 0, text: 'Первая гордость' }],
      gratitudeRows: [],
      streakCount: 1,
      isEditing: false,
    })

    const editRes = await upsertDayInDb({
      supabase: mockDb,
      userId,
      dayRow: { user_id: userId, client_id: '1', day_number: 1, title: 'Дополненная гордость', date_iso: day1Date },
      prideRows: [{ user_id: userId, day_client_id: '1', client_id: '1_p_1', position: 0, text: 'Дополненная гордость' }],
      gratitudeRows: [],
      streakCount: 1,
      isEditing: true,
    })

    assert.equal(editRes.ok, true)
    assert.equal(mockDb.tables.days.length, 1)
    assert.equal(mockDb.tables.days[0].title, 'Дополненная гордость')
    assert.equal(mockDb.tables.profiles[0].streak, 1)
    assert.equal(mockDb.tables.profiles[0].streak_count, 1)
  })

  it('3. Умная «ночная» подсказка (00:00–03:59) учитывает время и статус вчерашнего дня', () => {
    const t0000 = new Date(2026, 10, 29, 0, 0, 0)
    const t0359 = new Date(2026, 10, 29, 3, 59, 59)
    const t0400 = new Date(2026, 10, 29, 4, 0, 0)

    assert.equal(isNightHoursLocal(t0000), true)
    assert.equal(isNightHoursLocal(t0359), true)
    assert.equal(isNightHoursLocal(t0400), false)

    // 03:59, вчера свободно, выбрано сегодня -> показываем
    const h1 = getNightYesterdayHint({ days: [], selectedDateKey: '2026-11-29', now: t0359 })
    assert.equal(h1.show, true)
    assert.equal(h1.yesterdayKey, '2026-11-28')

    // 04:00 -> скрыто
    const h2 = getNightYesterdayHint({ days: [], selectedDateKey: '2026-11-29', now: t0400 })
    assert.equal(h2.show, false)

    // Уже переключено на вчера -> скрыто
    const h3 = getNightYesterdayHint({ days: [], selectedDateKey: '2026-11-28', now: t0359 })
    assert.equal(h3.show, false)

    // Вчерашний день уже записан -> скрыто
    const yesterdayDay: Day = {
      id: 1,
      title: 'Вчера',
      tags: [],
      prides: [{ num: '01', text: 'Сделано', scale: 8, overcome: 1 }],
      gratitudes: ['Спасибо'],
      dateISO: dateKeyToMiddayISO('2026-11-28'),
      status: 'normal',
    }
    const h4 = getNightYesterdayHint({ days: [yesterdayDay], selectedDateKey: '2026-11-29', now: t0000 })
    assert.equal(h4.show, false)
  })

  it('4. Локальная арифметика дат YYYY-MM-DD не смещается через UTC', () => {
    const localLateNight = new Date(2026, 10, 29, 0, 15, 0)
    assert.equal(getLocalTodayDateKey(localLateNight), '2026-11-29')
    assert.equal(getLocalYesterdayDateKey(localLateNight), '2026-11-28')
    assert.equal(addDaysToDateKey('2026-11-29', 1), '2026-11-30')
    assert.equal(addDaysToDateKey('2026-12-01', -1), '2026-11-30')
    assert.equal(extractCalendarDateKey(dateKeyToMiddayISO('2026-11-29')), '2026-11-29')

    const missedStub: Day = {
      id: 99,
      title: 'Пропуск',
      tags: [],
      prides: [],
      gratitudes: [],
      dateISO: dateKeyToMiddayISO('2026-11-29'),
      status: 'missed',
    }
    assert.equal(findDayByDateKey([missedStub], '2026-11-29'), null, 'Заглушки status=missed не блокируют дату')
  })

  it('5. syncProfileStreakInDb синхронно обновляет оба поля streak и streak_count', async () => {
    const mockDb = createMockSupabase({ id: 'u1', streak: 1, streak_count: 0 })
    const res = await syncProfileStreakInDb('u1', 5, mockDb)
    assert.equal(res.ok, true)
    assert.equal(mockDb.tables.profiles[0].streak, 5)
    assert.equal(mockDb.tables.profiles[0].streak_count, 5)
  })

  it('6. Проверка UI композера, стора и api.ts на отсутствие дыр перезаписи и UTC-даты', () => {
    const composerSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/ogonek/composer.tsx'), 'utf8')
    const storeSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/ogonek/use-ogonek-store.ts'), 'utf8')
    const appShellSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/ogonek/app-shell.tsx'), 'utf8')
    const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/supabase/api.ts'), 'utf8')

    assert.ok(composerSrc.includes('composer-existing-day-banner'))
    assert.ok(composerSrc.includes('уже есть запись (День #'))
    assert.ok(composerSrc.includes('Сохранить изменения'))
    assert.ok(composerSrc.includes('Записать за {dateConflictInfo.yesterdayLabel}'))
    assert.ok(composerSrc.includes('composer-night-hint-banner'))
    assert.ok(composerSrc.includes('Поздно закрываешь день?'))
    assert.ok(composerSrc.includes('Переключить на вчера ({nightHint.yesterdayLabel})'))
    assert.ok(!composerSrc.includes('new Date().toISOString().slice(0, 10)'))

    assert.ok(storeSrc.includes('guardNewDayCreation'))
    assert.ok(storeSrc.includes('upsertDayInDb'))
    assert.ok(!appShellSrc.includes('isSameDateOverwrite'))
    assert.ok(appShellSrc.includes('guardNewDayCreation'))
    assert.ok(apiSrc.includes('streak: closedDaysCount') && apiSrc.includes('streak_count: closedDaysCount'))
    assert.ok(apiSrc.includes('streak: streakVal') && apiSrc.includes('streak_count: streakVal'))
  })
})
