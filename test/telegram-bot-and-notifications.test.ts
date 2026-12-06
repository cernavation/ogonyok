import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  getTelegramCronSecret,
  getTelegramWebhookSecret,
  isAuthorizedCronRequest,
} from '../lib/server/telegram.ts'
import { handleTelegramWebhookUpdate } from '../lib/server/telegram-webhook.ts'
import { runTelegramRemindersCron } from '../lib/server/telegram-cron.ts'
import { notifyUserInTelegram } from '../lib/server/telegram-notify.ts'
import { buildFeedUrl, parseAppRoute } from '../lib/ogonek/routes.ts'

type DbTables = {
  profiles: any[]
  telegram_links: any[]
  days: any[]
  blocks: any[]
}

function createMockSupabase(initial: Partial<DbTables> = {}) {
  const tables: DbTables = {
    profiles: (initial.profiles || []).map((r) => ({ ...r })),
    telegram_links: (initial.telegram_links || []).map((r) => ({ ...r })),
    days: (initial.days || []).map((r) => ({ ...r })),
    blocks: (initial.blocks || []).map((r) => ({ ...r })),
  }

  function matchSingleClause(row: any, clause: string): boolean {
    const trimmed = clause.trim()
    if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
      const inner = trimmed.slice(4, -1)
      return inner.split(',').every((part) => matchSingleClause(row, part))
    }
    const eqIdx = trimmed.indexOf('.eq.')
    if (eqIdx > 0) {
      const col = trimmed.slice(0, eqIdx)
      const val = trimmed.slice(eqIdx + 4)
      return String(row?.[col] ?? '') === val
    }
    return false
  }

  function splitTopLevelCommas(expr: string): string[] {
    const parts: string[] = []
    let depth = 0
    let start = 0
    for (let i = 0; i < expr.length; i++) {
      if (expr[i] === '(') depth += 1
      else if (expr[i] === ')') depth -= 1
      else if (expr[i] === ',' && depth === 0) {
        parts.push(expr.slice(start, i))
        start = i + 1
      }
    }
    parts.push(expr.slice(start))
    return parts
  }

  function from(tableName: keyof DbTables | string) {
    const rows = (tables as Record<string, any[]>)[tableName] || []
    let filters: Array<(row: any) => boolean> = []
    let mode: 'select' | 'update' = 'select'
    let updatePatch: Record<string, unknown> | null = null
    let orderCol: string | null = null
    let orderAsc = true
    let limitN: number | null = null

    const runRows = () => {
      let out = rows.filter((r) => filters.every((f) => f(r)))
      if (orderCol) {
        out = [...out].sort((a, b) => {
          const av = a?.[orderCol!]
          const bv = b?.[orderCol!]
          if (av === bv) return 0
          return orderAsc ? (av < bv ? -1 : 1) : av > bv ? -1 : 1
        })
      }
      if (limitN !== null) {
        out = out.slice(0, limitN)
      }
      return out
    }

    const execute = async () => {
      if (mode === 'update' && updatePatch) {
        const matched = rows.filter((r) => filters.every((f) => f(r)))
        for (const r of matched) {
          Object.assign(r, updatePatch)
        }
        return { data: matched, error: null }
      }
      return { data: runRows(), error: null }
    }

    const builder: any = {
      select() {
        return builder
      },
      update(patch: Record<string, unknown>) {
        mode = 'update'
        updatePatch = patch
        return builder
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r?.[col] === val)
        return builder
      },
      is(col: string, val: unknown) {
        filters.push((r) => (val === null ? r?.[col] == null : r?.[col] === val))
        return builder
      },
      not(col: string, op: string, val: unknown) {
        if (op === 'is' && val === null) {
          filters.push((r) => r?.[col] != null)
        }
        return builder
      },
      gt(col: string, val: string) {
        filters.push((r) => String(r?.[col] ?? '') > val)
        return builder
      },
      or(expr: string) {
        const clauses = splitTopLevelCommas(expr)
        filters.push((r) => clauses.some((c) => matchSingleClause(r, c)))
        return builder
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col
        orderAsc = opts?.ascending !== false
        return builder
      },
      limit(n: number) {
        limitN = n
        return builder
      },
      async maybeSingle() {
        const res = await execute()
        return { data: res.data[0] ?? null, error: null }
      },
      async single() {
        const res = await execute()
        return { data: res.data[0] ?? null, error: null }
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject)
      },
    }

    return builder
  }

  return { tables, client: { from } }
}

function createFetchSpy() {
  const calls: Array<{ method: string; body: Record<string, any> }> = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(url)
    const method = urlStr.split('/').pop() || 'unknown'
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    calls.push({ method, body })
    return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  return { calls, fetchImpl }
}

describe('Telegram-бот, cron-планировщик и диспетчер уведомлений', () => {
  it('1. Детерминированные секреты webhook и cron работают даже без env-переменных', () => {
    const prevWebhook = process.env.TELEGRAM_WEBHOOK_SECRET
    const prevCron = process.env.CRON_SECRET
    delete process.env.TELEGRAM_WEBHOOK_SECRET
    delete process.env.CRON_SECRET

    try {
      const w1 = getTelegramWebhookSecret('123:test-token')
      const w2 = getTelegramWebhookSecret('123:test-token')
      const c1 = getTelegramCronSecret('123:test-token')
      assert.ok(w1 && w1.length === 48)
      assert.equal(w1, w2)
      assert.ok(c1 && c1.length === 48)
      assert.notEqual(w1, c1)

      const okBearer = new Request('https://winlog.life/api/cron/telegram-reminders', {
        headers: { Authorization: `Bearer ${c1}` },
      })
      const okQuery = new Request(`https://winlog.life/api/cron/telegram-reminders?secret=${c1}`)
      const badReq = new Request('https://winlog.life/api/cron/telegram-reminders?secret=wrong')

      assert.equal(isAuthorizedCronRequest(okBearer, '123:test-token'), true)
      assert.equal(isAuthorizedCronRequest(okQuery, '123:test-token'), true)
      assert.equal(isAuthorizedCronRequest(badReq, '123:test-token'), false)
    } finally {
      if (prevWebhook !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET = prevWebhook
      if (prevCron !== undefined) process.env.CRON_SECRET = prevCron
    }
  })

  it('2. /start wlg_<token> привязывает профиль, а /start, /id, /status и /settings корректно отвечают', async () => {
    const mockDb = createMockSupabase({
      profiles: [
        {
          id: 'u-1',
          username: 'alex_ivanov',
          display_name: 'Алексей',
          telegram_chat_id: null,
          telegram_username: null,
          telegram_reminder_enabled: false,
          telegram_reminder_time: '22:00',
          timezone: 'Europe/Chisinau',
          streak_count: 14,
          streak: 14,
        },
      ],
      telegram_links: [
        {
          id: 'link-1',
          user_id: 'u-1',
          code: 'wlg_deadbeef',
          used_at: null,
          expires_at: '2099-01-01T00:00:00.000Z',
        },
      ],
      days: [
        {
          id: 'd-1',
          user_id: 'u-1',
          day_number: 14,
          date_iso: '2026-12-06T12:00:00.000Z',
          status: 'normal',
        },
      ],
    })
    const spy = createFetchSpy()
    const now = new Date('2026-12-06T18:00:00.000Z') // 20:00 Europe/Chisinau

    // 2a. Непривязанный /id
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 999888 }, text: '/id', from: { username: 'alex_tg' } } },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[0].body.text.includes('<code>999888</code>'))

    // 2b. Автопривязка /start wlg_deadbeef
    const linkRes = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 999888 }, text: '/start wlg_deadbeef', from: { username: 'alex_tg' } } },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(linkRes.linked, true)
    assert.equal(mockDb.tables.profiles[0].telegram_chat_id, '999888')
    assert.equal(mockDb.tables.profiles[0].telegram_username, 'alex_tg')
    assert.equal(mockDb.tables.profiles[0].telegram_reminder_enabled, true)
    assert.ok(mockDb.tables.telegram_links[0].used_at)
    assert.ok(spy.calls[1].body.text.includes('@alex_ivanov'))
    assert.ok(spy.calls[1].body.text.includes('<code>999888</code>'))
    assert.equal(
      spy.calls[1].body.reply_markup.inline_keyboard[0][0].url,
      'https://winlog.life/feed',
    )

    // 2c. /start уже привязанного аккаунта показывает стрик и Chat ID
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 999888 }, text: '/start', from: { username: 'alex_tg' } } },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[2].body.text.includes('Привязан аккаунт @alex_ivanov'))
    assert.ok(spy.calls[2].body.text.includes('14 дн.'))
    assert.ok(spy.calls[2].body.text.includes('<code>999888</code>'))

    // 2d. /status и /settings
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 999888 }, text: '/status' } },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[3].body.text.includes('14 дн.'))
    assert.ok(spy.calls[3].body.text.includes('уже записан'))
    assert.equal(
      spy.calls[3].body.reply_markup.inline_keyboard[0][0].url,
      'https://winlog.life/feed?compose=1',
    )

    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 999888 }, text: '/settings' } },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(
      spy.calls[4].body.reply_markup.inline_keyboard[0][0].url,
      'https://winlog.life/settings?section=telegram',
    )
  })

  it('3. callback_query (cb:done, cb:snooze:10, cb:snooze:30) обновляют БД и редактируют сообщение', async () => {
    const mockDb = createMockSupabase({
      profiles: [
        {
          id: 'u-1',
          username: 'alex_ivanov',
          telegram_chat_id: '777001',
          timezone: 'Europe/Chisinau', // UTC+2 in December
          telegram_last_reminded_date: null,
          telegram_snooze_until: null,
        },
      ],
    })
    const spy = createFetchSpy()
    const now = new Date('2026-12-06T20:00:00.000Z') // 22:00 Europe/Chisinau

    // 3a. cb:snooze:10 -> 22:10
    await handleTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cbq-1',
          data: 'cb:snooze:10',
          message: { message_id: 101, chat: { id: 777001 } },
        },
      },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(spy.calls[0].method, 'answerCallbackQuery')
    assert.equal(spy.calls[1].method, 'editMessageText')
    assert.ok(spy.calls[1].body.text.includes('10 мин (в 22:10)'))
    assert.equal(mockDb.tables.profiles[0].telegram_snooze_until, '2026-12-06T20:10:00.000Z')

    // 3b. cb:snooze:30 -> 22:30
    await handleTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cbq-2',
          data: 'cb:snooze:30',
          message: { message_id: 101, chat: { id: 777001 } },
        },
      },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[3].body.text.includes('30 мин (в 22:30)'))
    assert.equal(mockDb.tables.profiles[0].telegram_snooze_until, '2026-12-06T20:30:00.000Z')

    // 3c. cb:done
    await handleTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cbq-3',
          data: 'cb:done',
          message: { message_id: 101, chat: { id: 777001 } },
        },
      },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(mockDb.tables.profiles[0].telegram_last_reminded_date, '2026-12-06')
    assert.equal(mockDb.tables.profiles[0].telegram_snooze_until, null)
    assert.ok(spy.calls[5].body.text.includes('Красавчик! Напоминание на сегодня отключено'))
  })

  it('4. Кроновый планировщик: точное расписание, защита от дублей, пропуск закрывших день, snooze и streakGuard', async () => {
    const mockDb = createMockSupabase({
      profiles: [
        // u1: 22:00 Europe/Chisinau, день НЕ закрыт -> должен получить основное напоминание
        {
          id: 'u1',
          username: 'user1',
          display_name: 'Анна',
          telegram_chat_id: '100001',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '22:00',
          timezone: 'Europe/Chisinau',
          streak_count: 7,
          telegram_last_reminded_date: null,
          telegram_snooze_until: null,
          telegram_prefs: { dailyReminder: true, streakGuard: true },
        },
        // u2: 22:00 Europe/Chisinau, но уже закрыла день сегодня -> пропуск
        {
          id: 'u2',
          username: 'user2',
          display_name: 'Борис',
          telegram_chat_id: '100002',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '22:00',
          timezone: 'Europe/Chisinau',
          streak_count: 12,
          telegram_last_reminded_date: null,
          telegram_snooze_until: null,
          telegram_prefs: { dailyReminder: true, streakGuard: true },
        },
        // u3: есть просроченный snooze -> должен получить sentSnoozed и сбросить snooze
        {
          id: 'u3',
          username: 'user3',
          display_name: 'Виктор',
          telegram_chat_id: '100003',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '21:00',
          timezone: 'Europe/Chisinau',
          streak_count: 5,
          telegram_last_reminded_date: '2026-12-06',
          telegram_snooze_until: '2026-12-06T19:58:00.000Z',
          telegram_prefs: { dailyReminder: true, streakGuard: false },
        },
      ],
      days: [
        {
          id: 'd-u2',
          user_id: 'u2',
          day_number: 12,
          date_iso: '2026-12-06T12:00:00.000Z',
          status: 'normal',
        },
      ],
    })
    const spy = createFetchSpy()

    // Тик 1: 22:02 Europe/Chisinau (20:02 UTC)
    const tick1 = await runTelegramRemindersCron({
      supabase: mockDb.client,
      token: 'bot-tok',
      fetchImpl: spy.fetchImpl,
      now: new Date('2026-12-06T20:02:00.000Z'),
    })
    assert.equal(tick1.checked, 3)
    assert.equal(tick1.sentReminders, 1)
    assert.equal(tick1.sentSnoozed, 1)
    assert.equal(tick1.sentStreakGuards, 0)
    assert.equal(tick1.skippedAlreadyLogged, 1)
    assert.equal(mockDb.tables.profiles[0].telegram_last_reminded_date, '2026-12-06')
    assert.equal(mockDb.tables.profiles[2].telegram_snooze_until, null)
    // Проверка кнопок под напоминанием
    const reminderMarkup = spy.calls[0].body.reply_markup.inline_keyboard
    assert.equal(reminderMarkup[0][0].url, 'https://winlog.life/feed?compose=1')
    assert.equal(reminderMarkup[1][0].callback_data, 'cb:done')
    assert.equal(reminderMarkup[1][1].callback_data, 'cb:snooze:10')
    assert.equal(reminderMarkup[1][2].callback_data, 'cb:snooze:30')

    // Тик 2: 22:04 Europe/Chisinau (20:04 UTC) — дублей быть НЕ должно
    const tick2 = await runTelegramRemindersCron({
      supabase: mockDb.client,
      token: 'bot-tok',
      fetchImpl: spy.fetchImpl,
      now: new Date('2026-12-06T20:04:00.000Z'),
    })
    assert.equal(tick2.sentReminders, 0)
    assert.equal(tick2.sentSnoozed, 0)
    assert.equal(tick2.sentStreakGuards, 0)

    // Тик 3: 23:02 Europe/Chisinau (21:02 UTC) — срабатывает streakGuard только для u1
    const tick3 = await runTelegramRemindersCron({
      supabase: mockDb.client,
      token: 'bot-tok',
      fetchImpl: spy.fetchImpl,
      now: new Date('2026-12-06T21:02:00.000Z'),
    })
    assert.equal(tick3.sentStreakGuards, 1)
    assert.equal(mockDb.tables.profiles[0].telegram_last_streak_guard_date, '2026-12-06')
    const guardCall = spy.calls[spy.calls.length - 1]
    assert.ok(guardCall.body.text.includes('До полуночи остался час'))
    assert.ok(guardCall.body.text.includes('7 дн.'))

    // Тик 4: 23:04 Europe/Chisinau — streakGuard не дублируется
    const tick4 = await runTelegramRemindersCron({
      supabase: mockDb.client,
      token: 'bot-tok',
      fetchImpl: spy.fetchImpl,
      now: new Date('2026-12-06T21:04:00.000Z'),
    })
    assert.equal(tick4.sentStreakGuards, 0)
  })

  it('5. Диспетчер событий уважает telegram_prefs, blocks, онлайн-статус и тихие часы', async () => {
    const now = new Date('2026-12-06T21:30:00.000Z') // 23:30 Europe/Chisinau (ночное тихое окно 23:00-08:00)
    const mockDb = createMockSupabase({
      profiles: [
        {
          id: 'recipient-quiet',
          username: 'quiet_user',
          telegram_chat_id: '555001',
          timezone: 'Europe/Chisinau',
          last_seen_at: '2026-12-06T20:00:00.000Z', // 90 мин назад -> офлайн
          telegram_prefs: {
            comments: true,
            reactions: false,
            directMessages: true,
            quietModeSilent: true,
            quietHoursEnabled: true,
            quietHoursFrom: '23:00',
            quietHoursTo: '08:00',
          },
        },
        {
          id: 'recipient-online',
          username: 'online_user',
          telegram_chat_id: '555002',
          timezone: 'Europe/Chisinau',
          last_seen_at: '2026-12-06T21:29:15.000Z', // 45 сек назад -> онлайн!
          telegram_prefs: { directMessages: true },
        },
        {
          id: 'recipient-blocked',
          username: 'blocked_user',
          telegram_chat_id: '555003',
          timezone: 'Europe/Chisinau',
          telegram_prefs: { comments: true },
        },
      ],
      blocks: [
        { id: 'b-1', blocker_id: 'recipient-blocked', blocked_id: 'actor-1' },
      ],
    })
    const spy = createFetchSpy()

    // 5a. Отключённый флаг (reactions: false)
    const rDisabled = await notifyUserInTelegram(
      'recipient-quiet',
      'reactions',
      { actorUserId: 'actor-1', text: 'Огонёк!', url: '/feed/friends' },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(rDisabled.sent, false)
    assert.equal(rDisabled.reason, 'pref_disabled')

    // 5b. Взаимная блокировка в blocks
    const rBlocked = await notifyUserInTelegram(
      'recipient-blocked',
      'comments',
      { actorUserId: 'actor-1', text: 'Привет', url: '/feed/friends' },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(rBlocked.sent, false)
    assert.equal(rBlocked.reason, 'blocked')

    // 5c. Онлайн < 90 сек для directMessages
    const rOnline = await notifyUserInTelegram(
      'recipient-online',
      'directMessages',
      { actorUserId: 'actor-1', text: 'Ты тут?', url: '/messages/actor-1' },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(rOnline.sent, false)
    assert.equal(rOnline.reason, 'recipient_online')

    // 5d. Тихие часы: приходит с disable_notification: true и без длинных тире
    const rQuiet = await notifyUserInTelegram(
      'recipient-quiet',
      'comments',
      {
        actorUserId: 'actor-1',
        text: 'Мария прокомментировала твой день — круто!',
        url: '/feed/friends?highlightDay=5',
        buttonLabel: 'Открыть ↗',
      },
      { supabase: mockDb.client, token: 'bot-tok', fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(rQuiet.sent, true)
    assert.equal(rQuiet.disableNotification, true)
    assert.equal(spy.calls[0].body.disable_notification, true)
    assert.ok(!spy.calls[0].body.text.includes('\u2014'))
    assert.equal(
      spy.calls[0].body.reply_markup.inline_keyboard[0][0].url,
      'https://winlog.life/feed/friends?highlightDay=5',
    )
  })

  it('6. Чистые роуты поддерживают /feed?compose=1 и /settings?section=telegram', () => {
    const composeRoute = parseAppRoute('/feed', '?compose=1')
    assert.equal(composeRoute.view, 'home')
    assert.equal(composeRoute.compose, true)
    assert.equal(composeRoute.canonicalUrl, '/feed?compose=1')
    assert.equal(buildFeedUrl({ compose: true }), '/feed?compose=1')

    const settingsRoute = parseAppRoute('/settings', '?section=telegram')
    assert.equal(settingsRoute.view, 'settings')
    assert.equal(settingsRoute.settingsSection, 'telegram')
  })
})
