import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {
  buildAbsoluteWinlogUrl,
  buildDailyReminderMarkup,
  buildDailyReminderText,
  callTelegramBotApi,
  DEFAULT_TELEGRAM_BOT_USERNAME,
  DEFAULT_TELEGRAM_TIMEZONE,
  escapeTelegramHtml,
  extractDayRowDateKey,
  formatTimeAfterMinutesInTimezone,
  getAppBaseUrl,
  getLocalClockInTimezone,
  getTelegramBotToken,
  getTelegramBotUsername,
  getTelegramCronSecret,
  getTelegramWebhookSecret,
  isAuthorizedCronRequest,
  resolveReminderTimeHHMM,
  resolveSafeTimezone,
  sanitizeTelegramSnippet,
  sendTelegramPush,
  TELEGRAM_CHAT_ID_REGEX,
  WINLOG_CANONICAL_ORIGIN,
} from '../lib/server/telegram.ts'
import {
  DEFAULT_TELEGRAM_PREFS,
  isTimeWithinQuietWindow,
  isValidHHMM,
  normalizeHHMM,
  normalizeTelegramPrefs,
  TELEGRAM_EVENT_PREF_OPTIONS,
  type TelegramNotificationPrefKey,
} from '../lib/ogonek/telegram-prefs.ts'
import { handleTelegramWebhookUpdate } from '../lib/server/telegram-webhook.ts'
import { runTelegramRemindersCron } from '../lib/server/telegram-cron.ts'
import {
  isRecipientCurrentlyOnline,
  notifyUserInTelegram,
  notifyUsersBatchInTelegram,
  shouldSilenceForQuietHours,
} from '../lib/server/telegram-notify.ts'
import {
  buildAppPath,
  buildFeedUrl,
  buildSettingsUrl,
  getSafeAuthRedirect,
  parseAppRoute,
} from '../lib/ogonek/routes.ts'
import {
  exportStoreAsJson,
  loadStore,
  sanitizeProfile,
  saveStoreImmediate,
  validateAndImportJson,
} from '../lib/ogonek/storage.ts'
import { extractMentionUsernames, extractTagSlugs } from '../lib/ogonek/mentions.ts'
import { extractDayNumberFromTarget, parsePostAuthorIdFromTarget } from '../lib/ogonek/comments.ts'

const REPO_ROOT = process.cwd()

const TRACKED_ENV_KEYS = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_WEBHOOK_SECRET',
  'CRON_SECRET',
  'NEXT_PUBLIC_SITE_URL',
  'SITE_URL',
  'TELEGRAM_BOT_USERNAME',
  'NEXT_PUBLIC_TELEGRAM_BOT_USERNAME',
] as const

const ORIGINAL_ENV: Record<string, string | undefined> = Object.fromEntries(
  TRACKED_ENV_KEYS.map((k) => [k, process.env[k]]),
)

afterEach(() => {
  for (const key of TRACKED_ENV_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key]
    else process.env[key] = ORIGINAL_ENV[key]
  }
})

type MockDbConfig = {
  profiles?: any[]
  telegram_links?: any[]
  days?: any[]
  diary_days?: any[]
  blocks?: any[]
  failDaysWithError?: string | null
  missingProfileColumns?: string[]
}

function createFullMockSupabase(config: MockDbConfig = {}) {
  const db: Record<string, any[]> = {
    profiles: (config.profiles || []).map((r) => ({ ...r })),
    telegram_links: (config.telegram_links || []).map((r) => ({ ...r })),
    days: (config.days || []).map((r) => ({ ...r })),
    diary_days: (config.diary_days || []).map((r) => ({ ...r })),
    blocks: (config.blocks || []).map((r) => ({ ...r })),
  }
  const updates: Array<{ table: string; patch: Record<string, unknown> }> = []
  const missingCols = new Set(config.missingProfileColumns || [])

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

  function matchClause(row: any, clause: string): boolean {
    const trimmed = clause.trim()
    if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
      return trimmed
        .slice(4, -1)
        .split(',')
        .every((part) => matchClause(row, part))
    }
    const eqIdx = trimmed.indexOf('.eq.')
    if (eqIdx > 0) {
      const col = trimmed.slice(0, eqIdx)
      const val = trimmed.slice(eqIdx + 4)
      return String(row?.[col] ?? '') === val
    }
    return false
  }

  function from(tableName: string) {
    const rows = db[tableName] || []
    let filters: Array<(row: any) => boolean> = []
    let mode: 'select' | 'update' = 'select'
    let updatePatch: Record<string, unknown> | null = null
    let orderCol: string | null = null
    let orderAsc = true
    let limitN: number | null = null
    let selectedCols = '*'

    const applyFilters = () => {
      let out = rows.filter((r) => filters.every((f) => f(r)))
      if (orderCol) {
        out = [...out].sort((a, b) => {
          const av = a?.[orderCol!]
          const bv = b?.[orderCol!]
          if (av === bv) return 0
          return orderAsc ? (av < bv ? -1 : 1) : av > bv ? -1 : 1
        })
      }
      if (limitN !== null) out = out.slice(0, limitN)
      return out
    }

    const execute = async () => {
      if (tableName === 'days' && config.failDaysWithError && mode === 'select') {
        return { data: null, error: { message: config.failDaysWithError } }
      }
      if (mode === 'select' && tableName === 'profiles' && selectedCols !== '*') {
        for (const col of missingCols) {
          if (selectedCols.includes(col)) {
            return { data: null, error: { message: `column profiles.${col} does not exist` } }
          }
        }
      }
      if (mode === 'update' && updatePatch) {
        if (tableName === 'profiles') {
          for (const col of missingCols) {
            if (col in updatePatch) {
              return { data: null, error: { message: `column "${col}" of relation "profiles" does not exist` } }
            }
          }
        }
        const matched = rows.filter((r) => filters.every((f) => f(r)))
        for (const row of matched) Object.assign(row, updatePatch)
        updates.push({ table: tableName, patch: { ...updatePatch } })
        return { data: matched, error: null }
      }
      return { data: applyFilters(), error: null }
    }

    const builder: any = {
      select(cols = '*') {
        selectedCols = cols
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
        filters.push((r) => clauses.some((c) => matchClause(r, c)))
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
        if (res.error) return res
        return { data: (res.data || [])[0] ?? null, error: null }
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject)
      },
    }
    return builder
  }

  return { db, updates, from }
}

function createTelegramSpyFetch(options: { failChats?: Set<string>; ok?: boolean } = {}) {
  const calls: Array<{ method: string; url: string; payload: Record<string, any> }> = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const method = url.split('/').pop() || 'unknown'
    const payload = init?.body ? JSON.parse(String(init.body)) : {}
    calls.push({ method, url, payload })

    const chatId = String(payload.chat_id ?? '')
    const shouldFail = options.ok === false || (chatId && options.failChats?.has(chatId))
    if (shouldFail) {
      return new Response(
        JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  return { calls, fetchImpl }
}

function createMemoryStorageAdapter(initial: Record<string, string> = {}) {
  const store = { ...initial }
  return {
    store,
    adapter: {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = v
      },
      removeItem: (k: string) => {
        delete store[k]
      },
    },
  }
}

// ============================================================================
// 1. SECRETS, AUTH & TELEGRAM CORE CONFIGURATION (28 tests)
// ============================================================================
describe('Suite 1: Deterministic secrets, cron auth & Telegram URL config', () => {
  const sampleTokens = [
    '100001:AAH_token_alpha_001',
    '200002:AAH-token_beta_002',
    '9876543210:XYZ123_gamma_999',
    '55555:shortToken_Delta',
    '7777777:token_with:colon:inside',
  ]

  for (const [idx, token] of sampleTokens.entries()) {
    it(`1.${idx + 1} webhook secret deterministically hashes token #${idx + 1}`, () => {
      delete process.env.TELEGRAM_WEBHOOK_SECRET
      const expected = crypto.createHash('sha256').update(`${token}:winlog-webhook`).digest('hex').slice(0, 48)
      const actual = getTelegramWebhookSecret(token)
      assert.equal(actual, expected)
      assert.match(actual!, /^[0-9a-f]{48}$/)
    })
  }

  for (const [idx, token] of sampleTokens.entries()) {
    it(`1.${idx + 6} cron secret deterministically hashes token #${idx + 1} and differs from webhook`, () => {
      delete process.env.CRON_SECRET
      delete process.env.TELEGRAM_WEBHOOK_SECRET
      const cron = getTelegramCronSecret(token)
      const hook = getTelegramWebhookSecret(token)
      assert.match(cron!, /^[0-9a-f]{48}$/)
      assert.notEqual(cron, hook)
      assert.equal(cron, crypto.createHash('sha256').update(`${token}:winlog-cron`).digest('hex').slice(0, 48))
    })
  }

  it('1.11 explicit TELEGRAM_WEBHOOK_SECRET overrides token hash and trims whitespace', () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = '  custom-webhook-sec-123  '
    assert.equal(getTelegramWebhookSecret('123:abc'), 'custom-webhook-sec-123')
  })

  it('1.12 explicit CRON_SECRET overrides token hash and trims whitespace', () => {
    process.env.CRON_SECRET = '  prod-cron-secret-xyz  '
    assert.equal(getTelegramCronSecret('123:abc'), 'prod-cron-secret-xyz')
  })

  it('1.13 returns null secrets when both env secret and bot token are absent or blank', () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    delete process.env.TELEGRAM_WEBHOOK_SECRET
    delete process.env.CRON_SECRET
    assert.equal(getTelegramWebhookSecret('   '), null)
    assert.equal(getTelegramCronSecret(''), null)
  })

  const cronAuthVectors: Array<{
    name: string
    setup?: () => void
    url: string
    headers?: Record<string, string>
    expected: boolean
  }> = [
    {
      name: 'valid Bearer fallback secret',
      url: 'https://winlog.life/api/cron/telegram-reminders',
      headers: { Authorization: `Bearer ${getTelegramCronSecret('tok-sec-1')}` },
      expected: true,
    },
    {
      name: 'lowercase bearer scheme accepted',
      url: 'https://winlog.life/api/cron/telegram-reminders',
      headers: { authorization: `bearer ${getTelegramCronSecret('tok-sec-1')}` },
      expected: true,
    },
    {
      name: 'valid ?secret= query parameter accepted',
      url: `https://winlog.life/api/cron/telegram-reminders?secret=${getTelegramCronSecret('tok-sec-1')}`,
      expected: true,
    },
    {
      name: 'explicit CRON_SECRET overrides fallback Bearer',
      setup: () => {
        process.env.CRON_SECRET = 'explicit-super-secret'
      },
      url: 'https://winlog.life/api/cron/telegram-reminders',
      headers: { Authorization: 'Bearer explicit-super-secret' },
      expected: true,
    },
    {
      name: 'fallback secret rejected when explicit CRON_SECRET is set',
      setup: () => {
        process.env.CRON_SECRET = 'explicit-super-secret'
      },
      url: `https://winlog.life/api/cron/telegram-reminders?secret=${getTelegramCronSecret('tok-sec-1')}`,
      expected: false,
    },
    {
      name: 'rejects missing Authorization and query secret',
      url: 'https://winlog.life/api/cron/telegram-reminders',
      expected: false,
    },
    {
      name: 'rejects HTTP Basic auth header even with matching secret',
      url: 'https://winlog.life/api/cron/telegram-reminders',
      headers: { Authorization: `Basic ${getTelegramCronSecret('tok-sec-1')}` },
      expected: false,
    },
    {
      name: 'rejects empty Bearer token',
      url: 'https://winlog.life/api/cron/telegram-reminders',
      headers: { Authorization: 'Bearer   ' },
      expected: false,
    },
    {
      name: 'rejects off-by-1 character query secret (same length)',
      url: `https://winlog.life/api/cron/telegram-reminders?secret=${getTelegramCronSecret('tok-sec-1')!.slice(0, -1)}Z`,
      expected: false,
    },
    {
      name: 'rejects truncated prefix query secret (different length)',
      url: `https://winlog.life/api/cron/telegram-reminders?secret=${getTelegramCronSecret('tok-sec-1')!.slice(0, 12)}`,
      expected: false,
    },
    {
      name: 'rejects webhook secret sent in cron endpoint',
      url: `https://winlog.life/api/cron/telegram-reminders?secret=${getTelegramWebhookSecret('tok-sec-1')}`,
      expected: false,
    },
    {
      name: 'rejects request when token missing and CRON_SECRET unset',
      setup: () => {
        delete process.env.CRON_SECRET
        delete process.env.TELEGRAM_BOT_TOKEN
      },
      url: 'https://winlog.life/api/cron/telegram-reminders?secret=anything',
      expected: false,
    },
  ]

  for (const [idx, vec] of cronAuthVectors.entries()) {
    it(`1.${idx + 14} cron auth vector: ${vec.name}`, () => {
      delete process.env.CRON_SECRET
      vec.setup?.()
      const tokenArg = vec.name.includes('token missing') ? '' : 'tok-sec-1'
      const req = new Request(vec.url, { headers: vec.headers })
      assert.equal(isAuthorizedCronRequest(req, tokenArg), vec.expected)
    })
  }

  it('1.26 getAppBaseUrl falls back to https://winlog.life on localhost or missing env', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000/'
    delete process.env.SITE_URL
    assert.equal(getAppBaseUrl(), WINLOG_CANONICAL_ORIGIN)
    process.env.NEXT_PUBLIC_SITE_URL = 'http://127.0.0.1:3077'
    assert.equal(getAppBaseUrl(), WINLOG_CANONICAL_ORIGIN)
    process.env.NEXT_PUBLIC_SITE_URL = 'https://staging.winlog.life///'
    assert.equal(getAppBaseUrl(), 'https://staging.winlog.life')
  })

  it('1.27 buildAbsoluteWinlogUrl preserves external URLs and normalizes relative paths', () => {
    assert.equal(buildAbsoluteWinlogUrl('/feed?compose=1'), 'https://winlog.life/feed?compose=1')
    assert.equal(buildAbsoluteWinlogUrl('settings?section=telegram'), 'https://winlog.life/settings?section=telegram')
    assert.equal(buildAbsoluteWinlogUrl('https://t.me/winlog_life_bot'), 'https://t.me/winlog_life_bot')
    assert.equal(buildAbsoluteWinlogUrl(''), 'https://winlog.life')
  })

  it('1.28 getTelegramBotToken, getTelegramBotUsername & TELEGRAM_CHAT_ID_REGEX handle formatting', () => {
    process.env.TELEGRAM_BOT_USERNAME = '@@winlog_life_bot '
    assert.equal(getTelegramBotUsername(), DEFAULT_TELEGRAM_BOT_USERNAME)
    delete process.env.TELEGRAM_BOT_USERNAME
    delete process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME
    assert.equal(getTelegramBotUsername(), 'winlog_life_bot')
    assert.equal(getTelegramBotToken('  123:abc  '), '123:abc')
    assert.equal(TELEGRAM_CHAT_ID_REGEX.test('512345678'), true)
    assert.equal(TELEGRAM_CHAT_ID_REGEX.test('-1002233445566'), true)
    assert.equal(TELEGRAM_CHAT_ID_REGEX.test('1234'), false)
    assert.equal(TELEGRAM_CHAT_ID_REGEX.test('abc12345'), false)
  })
})

// ============================================================================
// 2. TIMEZONES, DATES, QUIET WINDOWS & HTML ESCAPING (60 tests)
// ============================================================================
describe('Suite 2: Timezones, HH:MM normalization, dates, quiet windows & escaping', () => {
  const hhmmCases: Array<[unknown, string, string]> = [
    ['00:00', '21:00', '00:00'],
    ['21:00', '22:00', '21:00'],
    ['23:59', '21:00', '23:59'],
    ['9:05', '21:00', '09:05'],
    ['0:00', '21:00', '00:00'],
    [' 08:30 ', '21:00', '08:30'],
    ['24:00', '21:00', '23:00'],
    ['99:75', '21:00', '23:59'],
    ['9:5', '21:00', '21:00'],
    ['-1:00', '22:00', '22:00'],
    ['22:60', '21:00', '22:59'],
    ['abc', '21:00', '21:00'],
    ['', '22:00', '22:00'],
    [null, '22:30', '22:30'],
    [undefined, '21:00', '21:00'],
    [1234, '21:00', '21:00'],
  ]

  for (const [idx, [input, fallback, expected]] of hhmmCases.entries()) {
    it(`2.${idx + 1} normalizeHHMM(${JSON.stringify(input)}, ${fallback}) -> ${expected}`, () => {
      assert.equal(normalizeHHMM(input, fallback), expected)
    })
  }

  const validHHMMCases: Array<[unknown, boolean]> = [
    ['00:00', true],
    ['23:59', true],
    ['9:05', false],
    ['24:00', false],
    ['12:60', false],
    [null, false],
  ]

  for (const [idx, [input, expected]] of validHHMMCases.entries()) {
    it(`2.${idx + 17} isValidHHMM(${JSON.stringify(input)}) -> ${expected}`, () => {
      assert.equal(isValidHHMM(input), expected)
    })
  }

  // Test across real IANA timezones at UTC midnight rollover 2026-12-06T22:30:00Z (Dec in UTC, 00:30 Dec 7 in Chisinau, 07:30 Dec 7 in Tokyo, 17:30 Dec 6 in NYC)
  const rolloverInstant = new Date('2026-12-06T22:30:00Z')
  const tzExpectations: Array<[string | null | undefined, string, string, string]> = [
    ['UTC', 'UTC', '2026-12-06', '22:30'],
    ['Europe/Chisinau', 'Europe/Chisinau', '2026-12-07', '00:30'],
    ['Europe/Moscow', 'Europe/Moscow', '2026-12-07', '01:30'],
    ['Europe/London', 'Europe/London', '2026-12-06', '22:30'],
    ['America/New_York', 'America/New_York', '2026-12-06', '17:30'],
    ['America/Los_Angeles', 'America/Los_Angeles', '2026-12-06', '14:30'],
    ['Asia/Tokyo', 'Asia/Tokyo', '2026-12-07', '07:30'],
    ['Asia/Kolkata', 'Asia/Kolkata', '2026-12-07', '04:00'],
    ['Australia/Sydney', 'Australia/Sydney', '2026-12-07', '09:30'],
    ['Pacific/Auckland', 'Pacific/Auckland', '2026-12-07', '11:30'],
    ['Pacific/Honolulu', 'Pacific/Honolulu', '2026-12-06', '12:30'],
    ['Mars/Olympus', DEFAULT_TELEGRAM_TIMEZONE, '2026-12-07', '00:30'],
    ['', DEFAULT_TELEGRAM_TIMEZONE, '2026-12-07', '00:30'],
    [null, DEFAULT_TELEGRAM_TIMEZONE, '2026-12-07', '00:30'],
  ]

  for (const [idx, [tz, expectedTz, expectedDate, expectedTime]] of tzExpectations.entries()) {
    it(`2.${idx + 23} getLocalClockInTimezone(${JSON.stringify(tz)}) resolves ${expectedTz} ${expectedDate} ${expectedTime}`, () => {
      assert.equal(resolveSafeTimezone(tz), expectedTz)
      const clock = getLocalClockInTimezone(tz, rolloverInstant)
      assert.equal(clock.timezone, expectedTz)
      assert.equal(clock.dateStr, expectedDate)
      assert.equal(clock.timeHHMM, expectedTime)
    })
  }

  const snoozeClockCases: Array<[string, number, string, string]> = [
    ['Europe/Chisinau', 10, '2026-12-06T21:55:00Z', '00:05'],
    ['Europe/Chisinau', 30, '2026-12-06T21:40:00Z', '00:10'],
    ['UTC', 10, '2026-12-06T23:55:00Z', '00:05'],
    ['America/New_York', 30, '2026-12-06T17:45:00Z', '13:15'],
    ['Asia/Kolkata', 10, '2026-12-06T18:20:00Z', '00:00'],
    ['Asia/Tokyo', 30, '2026-12-06T10:00:00Z', '19:30'],
  ]

  for (const [idx, [tz, mins, iso, expected]] of snoozeClockCases.entries()) {
    it(`2.${idx + 37} formatTimeAfterMinutesInTimezone(${tz}, +${mins}m) -> ${expected}`, () => {
      assert.equal(formatTimeAfterMinutesInTimezone(tz, mins, new Date(iso)), expected)
    })
  }

  const dayRowCases: Array<[string, any, string, string | null]> = [
    ['explicit day_date wins', { day_date: '2026-12-06', date_iso: '2026-12-05T12:00:00Z' }, 'UTC', '2026-12-06'],
    ['midday UTC date_iso stays invariant across US West TZ', { date_iso: '2026-12-06T12:00:00.000Z' }, 'America/Los_Angeles', '2026-12-06'],
    ['midday UTC date_iso stays invariant across Tokyo TZ', { date_iso: '2026-12-06T12:00:00Z' }, 'Asia/Tokyo', '2026-12-06'],
    ['closed_at timestamp converts to local TZ date', { closed_at: '2026-12-06T22:30:00Z' }, 'Europe/Chisinau', '2026-12-07'],
    ['created_at fallback works when closed_at/date_iso null', { created_at: '2026-12-06T15:00:00Z' }, 'UTC', '2026-12-06'],
    ['missed status NEVER counts as logged day', { status: 'missed', day_date: '2026-12-06', date_iso: '2026-12-06T12:00:00Z' }, 'UTC', null],
    ['plain date string in date_iso supported', { date_iso: '2026-12-06' }, 'UTC', '2026-12-06'],
    ['malformed empty row returns null safely', { status: 'normal' }, 'UTC', null],
  ]

  for (const [idx, [label, row, tz, expected]] of dayRowCases.entries()) {
    it(`2.${idx + 43} extractDayRowDateKey: ${label}`, () => {
      assert.equal(extractDayRowDateKey(row, tz), expected)
    })
  }

  const quietWindowCases: Array<[string, string, string, boolean]> = [
    ['22:59', '23:00', '08:00', false],
    ['23:00', '23:00', '08:00', true],
    ['00:00', '23:00', '08:00', true],
    ['07:59', '23:00', '08:00', true],
    ['08:00', '23:00', '08:00', false],
    ['12:59', '13:00', '15:00', false],
    ['13:00', '13:00', '15:00', true],
    ['14:59', '13:00', '15:00', true],
    ['15:00', '13:00', '15:00', false],
    ['23:00', '23:00', '23:00', false],
  ]

  for (const [idx, [cur, from, to, expected]] of quietWindowCases.entries()) {
    it(`2.${idx + 51} isTimeWithinQuietWindow(${cur}, ${from}->${to}) -> ${expected}`, () => {
      assert.equal(isTimeWithinQuietWindow(cur, from, to), expected)
    })
  }
})

// ============================================================================
// 3. TELEGRAM PREFS NORMALIZATION & CLIENT STORAGE ROUND-TRIP (30 tests)
// ============================================================================
describe('Suite 3: TelegramPrefs defaults, sanitization, escaping & storage roundtrip', () => {
  it('3.1 DEFAULT_TELEGRAM_PREFS matches exact expected defaults', () => {
    assert.deepEqual(DEFAULT_TELEGRAM_PREFS, {
      dailyReminder: true,
      streakGuard: true,
      friendPosts: true,
      mentions: true,
      tagUsage: true,
      comments: true,
      reactions: false,
      directMessages: true,
      followers: true,
      officialNews: true,
      quietModeSilent: true,
      quietHoursEnabled: false,
      quietHoursFrom: '23:00',
      quietHoursTo: '08:00',
    })
  })

  it('3.2 TELEGRAM_EVENT_PREF_OPTIONS exposes all 8 unique event toggles', () => {
    assert.equal(TELEGRAM_EVENT_PREF_OPTIONS.length, 8)
    const keys = TELEGRAM_EVENT_PREF_OPTIONS.map((o) => o.key)
    assert.equal(new Set(keys).size, 8)
    for (const opt of TELEGRAM_EVENT_PREF_OPTIONS) {
      assert.ok(opt.label.length > 3)
      assert.ok(opt.description.length > 10)
    }
  })

  const allPrefBoolKeys: Array<keyof typeof DEFAULT_TELEGRAM_PREFS> = [
    'dailyReminder',
    'streakGuard',
    'friendPosts',
    'mentions',
    'tagUsage',
    'comments',
    'reactions',
    'directMessages',
    'followers',
    'officialNews',
    'quietModeSilent',
  ]

  for (const [idx, key] of allPrefBoolKeys.entries()) {
    it(`3.${idx + 3} normalizeTelegramPrefs toggles boolean flag "${key}" without mutating siblings`, () => {
      const flipped = !DEFAULT_TELEGRAM_PREFS[key]
      const res = normalizeTelegramPrefs({ [key]: flipped })
      assert.equal(res[key], flipped)
      for (const other of allPrefBoolKeys) {
        if (other !== key) assert.equal(res[other], DEFAULT_TELEGRAM_PREFS[other])
      }
    })
  }

  it('3.14 normalizeTelegramPrefs falls back cleanly on null, arrays, numbers and non-boolean values', () => {
    assert.deepEqual(normalizeTelegramPrefs(null), DEFAULT_TELEGRAM_PREFS)
    assert.deepEqual(normalizeTelegramPrefs(['weird']), DEFAULT_TELEGRAM_PREFS)
    assert.deepEqual(normalizeTelegramPrefs(42), DEFAULT_TELEGRAM_PREFS)
    assert.deepEqual(normalizeTelegramPrefs({ reactions: 'true', comments: 0 }), DEFAULT_TELEGRAM_PREFS)
  })

  it('3.15 normalizeTelegramPrefs imports legacy privacy.dnd schedule when quietHours not set', () => {
    const res = normalizeTelegramPrefs({}, { dnd: { enabled: true, from: '22:30', to: '07:15' } })
    assert.equal(res.quietHoursEnabled, true)
    assert.equal(res.quietHoursFrom, '22:30')
    assert.equal(res.quietHoursTo, '07:15')
  })

  it('3.16 explicit telegramPrefs quietHours override legacy privacy.dnd values', () => {
    const res = normalizeTelegramPrefs(
      { quietHoursEnabled: false, quietHoursFrom: '00:00', quietHoursTo: '06:00' },
      { dnd: { enabled: true, from: '22:00', to: '08:00' } },
    )
    assert.equal(res.quietHoursEnabled, false)
    assert.equal(res.quietHoursFrom, '00:00')
    assert.equal(res.quietHoursTo, '06:00')
  })

  it('3.17 escapeTelegramHtml neutralizes &, <, > while keeping safe Cyrillic text intact', () => {
    assert.equal(escapeTelegramHtml('Привет <script>alert(1)</script> & друзья'), 'Привет &lt;script&gt;alert(1)&lt;/script&gt; &amp; друзья')
    assert.equal(escapeTelegramHtml(null), '')
  })

  it('3.18 sanitizeTelegramSnippet replaces em-dash, collapses whitespace, truncates cleanly & escapes HTML', () => {
    const raw = 'Привет \u2014 мир\n\n<b>тест</b> ' + 'x'.repeat(180)
    const out = sanitizeTelegramSnippet(raw, 40)
    assert.equal(out.includes('\u2014'), false)
    assert.ok(out.includes('Привет - мир &lt;b&gt;тест&lt;/b&gt;'))
    assert.ok(out.endsWith('…'))
  })

  it('3.19 buildDailyReminderText greets user with streak without em-dash', () => {
    const text = buildDailyReminderText({ displayName: 'Alex <Pro>', streak: 14 })
    assert.ok(text.includes('Alex &lt;Pro&gt;'))
    assert.ok(text.includes('<b>14 дн.</b>'))
    assert.equal(text.includes('\u2014'), false)
  })

  it('3.20 buildDailyReminderText handles zero streak & missing name gracefully', () => {
    const text = buildDailyReminderText({ streak: 0 })
    assert.ok(text.includes('1–5 гордостей'))
    assert.equal(text.includes('\u2014'), false)
  })

  it('3.21 buildDailyReminderMarkup contains exact 2 rows and 4 expected buttons', () => {
    const markup = buildDailyReminderMarkup('https://winlog.life')
    assert.equal(markup.inline_keyboard.length, 2)
    assert.equal(markup.inline_keyboard[0][0].url, 'https://winlog.life/feed?compose=1')
    assert.deepEqual(
      markup.inline_keyboard[1].map((b) => b.callback_data),
      ['cb:done', 'cb:snooze:10', 'cb:snooze:30'],
    )
  })

  it('3.22 sanitizeProfile normalizes telegramUsername, telegramPrefs & telegramReminderTime', () => {
    const prof = sanitizeProfile({
      username: 'cernavation',
      telegramChatId: '512345678',
      telegramUsername: '@@alexei_tg  ',
      telegramReminderTime: '22:30',
      telegramReminderEnabled: true,
      timezone: 'Europe/Chisinau',
      telegramPrefs: { reactions: true, streakGuard: false, quietHoursEnabled: true, quietHoursFrom: '23:15', quietHoursTo: '07:45' },
    })
    assert.equal(prof.telegramUsername, 'alexei_tg')
    assert.equal(prof.telegramChatId, '512345678')
    assert.equal(prof.telegramReminderTime, '22:30')
    assert.equal(prof.telegramReminderEnabled, true)
    assert.equal(prof.timezone, 'Europe/Chisinau')
    assert.equal(prof.telegramPrefs?.reactions, true)
    assert.equal(prof.telegramPrefs?.streakGuard, false)
    assert.equal(prof.telegramPrefs?.quietHoursEnabled, true)
    assert.equal(prof.telegramPrefs?.quietHoursFrom, '23:15')
    assert.equal(prof.telegramPrefs?.quietHoursTo, '07:45')
  })

  it('3.23 storage saveStoreImmediate + loadStore persists telegramPrefs & telegramUsername roundtrip', () => {
    const { adapter } = createMemoryStorageAdapter()
    const base = loadStore(adapter)
    base.profile = sanitizeProfile({
      ...base.profile,
      telegramChatId: '99887766',
      telegramUsername: 'winlog_tester',
      telegramReminderTime: '22:00',
      telegramReminderEnabled: true,
      telegramPrefs: { ...DEFAULT_TELEGRAM_PREFS, reactions: true, tagUsage: false },
    })
    saveStoreImmediate(base, adapter)
    const reloaded = loadStore(adapter)
    assert.equal(reloaded.profile.telegramChatId, '99887766')
    assert.equal(reloaded.profile.telegramUsername, 'winlog_tester')
    assert.equal(reloaded.profile.telegramReminderTime, '22:00')
    assert.equal(reloaded.profile.telegramPrefs?.reactions, true)
    assert.equal(reloaded.profile.telegramPrefs?.tagUsage, false)
  })

  it('3.24 exportStoreAsJson & validateAndImportJson preserve Telegram fields', () => {
    const { adapter } = createMemoryStorageAdapter()
    const state = loadStore(adapter)
    state.profile.telegramChatId = '11223344'
    state.profile.telegramPrefs = normalizeTelegramPrefs({ reactions: true, officialNews: false })
    const raw = exportStoreAsJson(state)
    const parsed = validateAndImportJson(raw)
    assert.equal(parsed.success, true)
    if (parsed.success) {
      const sanitized = sanitizeProfile(parsed.data.profile)
      assert.equal(sanitized.telegramChatId, '11223344')
      assert.equal(sanitized.telegramPrefs?.reactions, true)
      assert.equal(sanitized.telegramPrefs?.officialNews, false)
    }
  })

  it('3.25 callTelegramBotApi aborts gracefully on missing token and catches network failure', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    const noTok = await callTelegramBotApi('getMe', {})
    assert.equal(noTok.ok, false)

    const netFail = await callTelegramBotApi('sendMessage', { chat_id: '12345', text: 'hi' }, {
      token: '123:tok',
      fetchImpl: async () => {
        throw new Error('ECONNRESET')
      },
    })
    assert.equal(netFail.ok, false)
    assert.match(netFail.description || '', /ECONNRESET/)
  })

  it('3.26 sendTelegramPush returns {sent:false} on blank chatId or blank text without calling fetch', async () => {
    const spy = createTelegramSpyFetch()
    const r1 = await sendTelegramPush('', 'hello', { token: '123:t', fetchImpl: spy.fetchImpl })
    const r2 = await sendTelegramPush('12345', '   ', { token: '123:t', fetchImpl: spy.fetchImpl })
    assert.equal(r1.sent, false)
    assert.equal(r2.sent, false)
    assert.equal(spy.calls.length, 0)
  })

  it('3.27 sendTelegramPush enforces 3800-char Telegram message limit and disable_web_page_preview', async () => {
    const spy = createTelegramSpyFetch()
    const r = await sendTelegramPush('123456', 'A'.repeat(4500), {
      token: '123:t',
      parseMode: 'HTML',
      disableNotification: true,
      fetchImpl: spy.fetchImpl,
    })
    assert.equal(r.sent, true)
    assert.equal(spy.calls[0].payload.text.length, 3800)
    assert.equal(spy.calls[0].payload.disable_web_page_preview, true)
    assert.equal(spy.calls[0].payload.disable_notification, true)
  })

  for (const [idx, field] of (['friendPosts', 'officialNews', 'mentions'] as const).entries()) {
    it(`3.${28 + idx} normalizeTelegramPrefs defaults "${field}" to true even with empty partial`, () => {
      const p = normalizeTelegramPrefs({ reactions: true })
      assert.equal(p[field], true)
    })
  }
})

// ============================================================================
// 4. TELEGRAM WEBHOOK HANDLER: LINKING, COMMANDS & CALLBACKS (52 tests)
// ============================================================================
describe('Suite 4: Webhook commands (/start, /id, /status, /settings) & callback_query', () => {
  const token = '9999:bot_webhook_test_token'
  const futureIso = '2026-12-06T23:59:59Z'
  const pastIso = '2026-12-05T10:00:00Z'
  const now = new Date('2026-12-06T12:00:00Z')

  it('4.1 returns missing_token when bot token is empty', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 12345 }, text: '/start' } },
      { supabase: createFullMockSupabase(), token: '' },
    )
    assert.deepEqual(res, { ok: false, handled: 'missing_token' })
  })

  for (const prefix of ['wlg_', 'ogk_']) {
    it(`4.${prefix === 'wlg_' ? 2 : 3} /start ${prefix}<token> links profile, saves username, sets reminder_enabled & marks link used`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [{ id: 'u-1', username: 'alice', display_name: 'Алиса', telegram_chat_id: null }],
        telegram_links: [{ id: 'l-1', user_id: 'u-1', code: `${prefix}abc12345`, used_at: null, expires_at: futureIso }],
      })
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(
        { message: { chat: { id: 777001 }, text: `/start ${prefix}abc12345`, from: { username: '@alice_tg' } } },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.ok, true)
      assert.equal(res.handled, 'start_link')
      assert.equal(res.linked, true)
      assert.equal(res.userId, 'u-1')
      assert.equal(supabase.db.profiles[0].telegram_chat_id, '777001')
      assert.equal(supabase.db.profiles[0].telegram_username, 'alice_tg')
      assert.equal(supabase.db.profiles[0].telegram_reminder_enabled, true)
      assert.equal(supabase.db.telegram_links[0].used_at, now.toISOString())
      assert.ok(spy.calls[0].payload.text.includes('@alice'))
      assert.ok(spy.calls[0].payload.text.includes('<code>777001</code>'))
      assert.equal(spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url, 'https://winlog.life/feed')
    })
  }

  it('4.4 /start@winlog_life_bot wlg_<token> in group syntax still strips @botname and links cleanly', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-2', username: 'bob', telegram_chat_id: null }],
      telegram_links: [{ id: 'l-2', user_id: 'u-2', code: 'wlg_grp999', used_at: null, expires_at: futureIso }],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: -100777888999 }, text: '/start@winlog_life_bot wlg_grp999', from: { username: 'bob_tg' } } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.linked, true)
    assert.equal(supabase.db.profiles[0].telegram_chat_id, '-100777888999')
  })

  it('4.5 /start wlg_<token> falls back to display_name when Winlog username absent and escapes HTML', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-3', username: null, display_name: 'Max <Dev>' }],
      telegram_links: [{ id: 'l-3', user_id: 'u-3', code: 'wlg_nohandle', used_at: null, expires_at: futureIso }],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 888001 }, text: '/start wlg_nohandle' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.linked, true)
    assert.ok(spy.calls[0].payload.text.includes('Max &lt;Dev&gt;'))
  })

  it('4.6 /start wlg_<token> supports legacy telegram_links rows using token/used columns', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-4', username: 'legacy_u' }],
      telegram_links: [{ id: 'l-4', user_id: 'u-4', token: 'wlg_legacy1', used: false, expires_at: futureIso }],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 444555 }, text: '/start wlg_legacy1' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.linked, true)
    assert.equal(supabase.db.profiles[0].telegram_chat_id, '444555')
  })

  it('4.7 /start wlg_<token> still succeeds via column fallback if telegram_username column not yet migrated', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-5', username: 'no_mig' }],
      telegram_links: [{ id: 'l-5', user_id: 'u-5', code: 'wlg_fallback', used_at: null, expires_at: futureIso }],
      missingProfileColumns: ['telegram_username'],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 555111 }, text: '/start wlg_fallback', from: { username: 'nick' } } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.linked, true)
    assert.equal(supabase.db.profiles[0].telegram_chat_id, '555111')
  })

  const invalidLinkCases: Array<[string, any]> = [
    ['expired token', { id: 'l-exp', user_id: 'u-x', code: 'wlg_expired', used_at: null, expires_at: pastIso }],
    ['already used token', { id: 'l-used', user_id: 'u-x', code: 'wlg_used', used_at: '2026-12-06T09:00:00Z', expires_at: futureIso }],
    ['non-existent token', null],
  ]
  for (const [idx, [label, linkRow]] of invalidLinkCases.entries()) {
    it(`4.${idx + 8} /start rejects ${label} cleanly without linking profile`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [{ id: 'u-x', username: 'victim', telegram_chat_id: null }],
        telegram_links: linkRow ? [linkRow] : [],
      })
      const spy = createTelegramSpyFetch()
      const code = linkRow ? linkRow.code : 'wlg_missing'
      const res = await handleTelegramWebhookUpdate(
        { message: { chat: { id: 666777 }, text: `/start ${code}` } },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.handled, 'start_unlinked')
      assert.equal(supabase.db.profiles[0].telegram_chat_id, null)
      assert.ok(spy.calls[0].payload.text.includes('<code>666777</code>'))
    })
  }

  for (const [idx, cmdText] of ['/start', '/id', '/ID', '/id@winlog_life_bot', '/start   '].entries()) {
    it(`4.${idx + 11} unlinked "${cmdText}" sends Chat ID in copyable <code> tag + settings button`, async () => {
      const supabase = createFullMockSupabase()
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(
        { message: { chat: { id: 333222111 }, text: cmdText } },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.ok, true)
      assert.ok(res.handled === 'start_unlinked' || res.handled === 'id_unlinked')
      assert.ok(spy.calls[0].payload.text.includes('<code>333222111</code>'))
      assert.equal(
        spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url,
        'https://winlog.life/settings?section=telegram',
      )
    })
  }

  for (const [idx, cmdText] of ['/start', '/id'].entries()) {
    it(`4.${idx + 16} linked "${cmdText}" reports @username, streak, Chat ID and syncs updated tg username`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [
          {
            id: 'u-linked',
            username: 'cernavation',
            streak_count: 42,
            telegram_chat_id: '111999',
            telegram_username: 'old_tg',
          },
        ],
      })
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(
        { message: { chat: { id: 111999 }, text: cmdText, from: { username: 'new_tg' } } },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.handled, cmdText === '/id' ? 'id_linked' : 'start_linked')
      assert.equal(supabase.db.profiles[0].telegram_username, 'new_tg')
      assert.ok(spy.calls[0].payload.text.includes('@cernavation'))
      assert.ok(spy.calls[0].payload.text.includes('<b>42 дн.</b>'))
      assert.ok(spy.calls[0].payload.text.includes('<code>111999</code>'))
    })
  }

  it('4.18 custom unlinkedStartTextBuilder overrides default unlinked /start copy cleanly', async () => {
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 123456 }, text: '/start' } },
      {
        supabase: createFullMockSupabase(),
        token,
        fetchImpl: spy.fetchImpl,
        unlinkedStartTextBuilder: (id) => `Custom ID: <code>${id}</code>`,
      },
    )
    assert.equal(res.handled, 'start_unlinked')
    assert.equal(spy.calls[0].payload.text, 'Custom ID: <code>123456</code>')
  })

  it('4.19 /status on unlinked chat prompts user to connect via Settings', async () => {
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 901001 }, text: '/status' } },
      { supabase: createFullMockSupabase(), token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'status_unlinked')
    assert.ok(spy.calls[0].payload.text.includes('не привязан'))
    assert.equal(spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url, 'https://winlog.life/settings?section=telegram')
  })

  it('4.20 /status reports today logged when days row matches user timezone', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-st-1',
          username: 'mira',
          streak_count: 9,
          timezone: 'Europe/Chisinau',
          telegram_chat_id: '902002',
          telegram_reminder_time: '22:00',
          telegram_reminder_enabled: true,
        },
      ],
      days: [{ id: 'd-1', user_id: 'u-st-1', day_number: 9, day_date: '2026-12-06', status: 'normal' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 902002 }, text: '/status' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'status')
    assert.ok(spy.calls[0].payload.text.includes('уже записан'))
    assert.ok(spy.calls[0].payload.text.includes('<b>9 дн.</b>'))
    assert.ok(spy.calls[0].payload.text.includes('<b>22:00</b>'))
    assert.equal(spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url, 'https://winlog.life/feed?compose=1')
  })

  it('4.21 /status reports NOT logged when only a missed day exists for today', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-st-2',
          username: 'dan',
          streak: 3,
          timezone: 'UTC',
          telegram_chat_id: '903003',
          telegram_reminder_time: '21:30',
          telegram_reminder_enabled: false,
        },
      ],
      days: [{ id: 'd-missed', user_id: 'u-st-2', day_number: 4, day_date: '2026-12-06', status: 'missed' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 903003 }, text: '/status' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'status')
    assert.ok(spy.calls[0].payload.text.includes('ещё не записан'))
    assert.ok(spy.calls[0].payload.text.includes('выключены'))
  })

  it('4.22 /status falls back to diary_days view if days table query errors', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-st-3', username: 'vova', streak_count: 5, timezone: 'UTC', telegram_chat_id: '904004' }],
      diary_days: [{ id: 'dd-1', user_id: 'u-st-3', day_number: 5, day_date: '2026-12-06' }],
      failDaysWithError: 'permission denied',
    })
    const spy = createTelegramSpyFetch()
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 904004 }, text: '/status' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[0].payload.text.includes('уже записан'))
  })

  it('4.23 /status evaluates local date accurately across midnight timezone boundary', async () => {
    const midnightUtc = new Date('2026-12-06T22:30:00Z') // Dec 7 in Europe/Chisinau, Dec 6 in America/New_York
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-st-tz', username: 'ny_user', timezone: 'America/New_York', telegram_chat_id: '905005' }],
      days: [{ id: 'd-ny', user_id: 'u-st-tz', day_number: 1, date_iso: '2026-12-06T12:00:00Z', status: 'normal' }],
    })
    const spy = createTelegramSpyFetch()
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 905005 }, text: '/status' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now: midnightUtc },
    )
    assert.ok(spy.calls[0].payload.text.includes('уже записан'))
  })

  it('4.24 /settings responds with deep-link to /settings?section=telegram', async () => {
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { message: { chat: { id: 906006 }, text: '/settings' } },
      { supabase: createFullMockSupabase(), token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'settings')
    assert.equal(spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url, 'https://winlog.life/settings?section=telegram')
  })

  for (const [idx, update] of [
    {},
    { message: { chat: { id: 12345 } } },
    { message: { text: 'orphan' } },
    { message: { chat: { id: 12345 }, text: 'hello plain text' } },
    { message: { chat: { id: 12345 }, text: '/unknowncommand' } },
  ].entries()) {
    it(`4.${idx + 25} non-command or non-text update #${idx + 1} never crashes or emits spam`, async () => {
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(update as any, {
        supabase: createFullMockSupabase(),
        token,
        fetchImpl: spy.fetchImpl,
        now,
      })
      assert.equal(res.ok, true)
      assert.equal(spy.calls.length, 0)
    })
  }

  it('4.30 callback_query cb:done marks today reminded in user timezone, clears snooze & edits message', async () => {
    const tzNow = new Date('2026-12-06T22:30:00Z') // 2026-12-07 in Tokyo
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-cb-1',
          timezone: 'Asia/Tokyo',
          telegram_chat_id: '801001',
          telegram_snooze_until: '2026-12-06T22:00:00Z',
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cbq-1',
          data: 'cb:done',
          message: { message_id: 55, chat: { id: 801001 } },
        },
      },
      { supabase, token, fetchImpl: spy.fetchImpl, now: tzNow },
    )
    assert.equal(res.handled, 'cb:done')
    assert.equal(supabase.db.profiles[0].telegram_last_reminded_date, '2026-12-07')
    assert.equal(supabase.db.profiles[0].telegram_snooze_until, null)
    assert.equal(spy.calls[0].method, 'answerCallbackQuery')
    assert.equal(spy.calls[0].payload.callback_query_id, 'cbq-1')
    assert.equal(spy.calls[1].method, 'editMessageText')
    assert.equal(spy.calls[1].payload.message_id, 55)
    assert.ok(spy.calls[1].payload.text.includes('Напоминание на сегодня отключено'))
  })

  const snoozeCbCases: Array<[string, number, string, string, string]> = [
    ['cb:snooze:10', 10, '2026-12-06T20:00:00Z', 'Europe/Chisinau', '22:10'],
    ['cb:snooze:30', 30, '2026-12-06T21:45:00Z', 'Europe/Chisinau', '00:15'],
    ['cb:snooze:10', 10, '2026-12-06T12:00:00Z', 'America/New_York', '07:10'],
    ['cb:snooze:30', 30, '2026-12-06T23:40:00Z', 'UTC', '00:10'],
  ]
  for (const [idx, [cbData, mins, iso, tz, expectedHHMM]] of snoozeCbCases.entries()) {
    it(`4.${idx + 31} ${cbData} in ${tz} writes +${mins}m snooze until & displays (${expectedHHMM})`, async () => {
      const mockNow = new Date(iso)
      const supabase = createFullMockSupabase({
        profiles: [{ id: 'u-snz', timezone: tz, telegram_chat_id: '802002' }],
      })
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(
        {
          callback_query: {
            id: `cbq-snz-${idx}`,
            data: cbData,
            message: { message_id: 88, chat: { id: 802002 } },
          },
        },
        { supabase, token, fetchImpl: spy.fetchImpl, now: mockNow },
      )
      assert.equal(res.handled, cbData)
      assert.equal(
        supabase.db.profiles[0].telegram_snooze_until,
        new Date(mockNow.getTime() + mins * 60_000).toISOString(),
      )
      assert.equal(spy.calls[0].method, 'answerCallbackQuery')
      assert.equal(spy.calls[1].method, 'editMessageText')
      assert.ok(spy.calls[1].payload.text.includes(`через ${mins} мин (в ${expectedHHMM})`))
    })
  }

  it('4.35 callback_query with unknown data still calls answerCallbackQuery without DB mutation', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-cb-unk', telegram_chat_id: '803003' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { callback_query: { id: 'cbq-unk', data: 'cb:unexpected', message: { message_id: 9, chat: { id: 803003 } } } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'callback_unknown')
    assert.equal(spy.calls.length, 1)
    assert.equal(spy.calls[0].method, 'answerCallbackQuery')
    assert.equal(supabase.updates.length, 0)
  })

  it('4.36 callback_query on unlinked user still answers & edits cleanly without throwing', async () => {
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { callback_query: { id: 'cbq-unlinked', data: 'cb:done', message: { message_id: 12, chat: { id: 804004 } } } },
      { supabase: createFullMockSupabase(), token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'cb:done')
    assert.equal(res.userId, undefined)
    assert.equal(spy.calls.length, 2)
  })

  it('4.37 callback_query missing chat context returns callback_no_chat after answering', async () => {
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { callback_query: { id: 'cbq-nochat', data: 'cb:done' } },
      { supabase: createFullMockSupabase(), token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'callback_no_chat')
    assert.equal(spy.calls[0].method, 'answerCallbackQuery')
  })

  // Parameterized edge cases covering multiple Telegram IDs & usernames
  const startSamples = ['51234567', '9988776655', '1234567890123', '-1001987654321']
  for (const [idx, cid] of startSamples.entries()) {
    it(`4.${idx + 38} /id renders exact copyable monospace tag for chatId ${cid}`, async () => {
      const spy = createTelegramSpyFetch()
      await handleTelegramWebhookUpdate(
        { message: { chat: { id: Number(cid) }, text: '/id' } },
        { supabase: createFullMockSupabase(), token, fetchImpl: spy.fetchImpl, now },
      )
      assert.ok(spy.calls[0].payload.text.includes(`<code>${cid}</code>`))
    })
  }

  // Verify cb:done & cb:snooze work across null supabase gracefully
  for (const [idx, cb] of ['cb:done', 'cb:snooze:10', 'cb:snooze:30'].entries()) {
    it(`4.${idx + 42} ${cb} with null supabase gracefully completes Telegram ack`, async () => {
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(
        { callback_query: { id: `cb-nosb-${idx}`, data: cb, message: { message_id: 1, chat: { id: 99999 } } } },
        { supabase: null, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.ok, true)
      assert.equal(res.handled, cb)
      assert.equal(spy.calls.length, 2)
    })
  }

  for (const [idx, cmd] of ['/start', '/id', '/status', '/settings'].entries()) {
    it(`4.${idx + 45} "${cmd}" with null supabase returns ok without unhandled error`, async () => {
      const spy = createTelegramSpyFetch()
      const res = await handleTelegramWebhookUpdate(
        { message: { chat: { id: 778899 }, text: cmd } },
        { supabase: null, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.ok, true)
      assert.equal(spy.calls.length, 1)
    })
  }

  it('4.49 linked /status falls back to privacy.telegram_reminder_time if column null', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-priv-t',
          username: 'puser',
          telegram_chat_id: '654321',
          telegram_reminder_time: null,
          privacy: { telegram_reminder_time: '20:45' },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 654321 }, text: '/status' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[0].payload.text.includes('<b>20:45</b>'))
  })

  it('4.50 linked /status falls back to reminder_times[0] when both column & privacy empty', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-rt-arr',
          username: 'ruser',
          telegram_chat_id: '654322',
          reminder_times: ['19:15'],
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    await handleTelegramWebhookUpdate(
      { message: { chat: { id: 654322 }, text: '/status' } },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.ok(spy.calls[0].payload.text.includes('<b>19:15</b>'))
  })

  it('4.51 callback_query falls back to cb.from.id when cb.message omitted', async () => {
    const spy = createTelegramSpyFetch()
    const res = await handleTelegramWebhookUpdate(
      { callback_query: { id: 'cbq-from', data: 'cb:done', from: { id: 551122 } } },
      { supabase: createFullMockSupabase(), token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.handled, 'cb:done')
  })

  it('4.52 Webhook replies never contain raw U+2014 em-dash character', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'u-nodash', username: 'dash', streak_count: 5, telegram_chat_id: '551133' }],
    })
    const spy = createTelegramSpyFetch()
    for (const cmd of ['/start', '/id', '/status', '/settings']) {
      await handleTelegramWebhookUpdate(
        { message: { chat: { id: 551133 }, text: cmd } },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
    }
    for (const c of spy.calls) {
      assert.equal(String(c.payload.text || '').includes('\u2014'), false, `Found U+2014 in ${c.payload.text}`)
    }
  })
})

// ============================================================================
// 5. CRON SCHEDULER ENGINE (48 tests)
// ============================================================================
describe('Suite 5: Cron reminder scheduler, snooze, streakGuard & resilience', () => {
  const token = 'cron-test-token-123'

  it('5.1 missing token or supabase returns zeroed ok:false report safely', async () => {
    const r1 = await runTelegramRemindersCron({ supabase: createFullMockSupabase(), token: '' })
    const r2 = await runTelegramRemindersCron({ supabase: null, token })
    assert.equal(r1.ok, false)
    assert.equal(r2.ok, false)
    assert.equal(r1.sentReminders, 0)
  })

  const windowTests: Array<{ label: string; utcIso: string; tz: string; reminderTime: string; expectSent: number }> = [
    { label: 'exact minute match 22:00 UTC', utcIso: '2026-12-06T22:00:00Z', tz: 'UTC', reminderTime: '22:00', expectSent: 1 },
    { label: '1 minute before 21:59 skipped', utcIso: '2026-12-06T21:59:00Z', tz: 'UTC', reminderTime: '22:00', expectSent: 0 },
    { label: 'delayed tick 22:04 still sends', utcIso: '2026-12-06T22:04:00Z', tz: 'UTC', reminderTime: '22:00', expectSent: 1 },
    { label: '23:55 upper boundary sends', utcIso: '2026-12-06T23:55:00Z', tz: 'UTC', reminderTime: '22:00', expectSent: 1 },
    { label: '23:56 past upper window skipped when streakGuard false', utcIso: '2026-12-06T23:56:00Z', tz: 'UTC', reminderTime: '22:00', expectSent: 0 },
    { label: 'custom 23:59 reminder sends at 23:59', utcIso: '2026-12-06T23:59:00Z', tz: 'UTC', reminderTime: '23:59', expectSent: 1 },
    { label: 'Europe/Chisinau (+02:00) 20:00 UTC hits 22:00 local', utcIso: '2026-12-06T20:00:00Z', tz: 'Europe/Chisinau', reminderTime: '22:00', expectSent: 1 },
    { label: 'America/New_York (-05:00) 20:00 UTC is 15:00 local -> skipped', utcIso: '2026-12-06T20:00:00Z', tz: 'America/New_York', reminderTime: '22:00', expectSent: 0 },
  ]

  for (const [idx, tc] of windowTests.entries()) {
    it(`5.${idx + 2} schedule window: ${tc.label}`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [
          {
            id: 'u-win',
            username: 'wuser',
            timezone: tc.tz,
            telegram_chat_id: '701001',
            telegram_reminder_enabled: true,
            telegram_reminder_time: tc.reminderTime,
            telegram_prefs: { streakGuard: false },
          },
        ],
      })
      const spy = createTelegramSpyFetch()
      const res = await runTelegramRemindersCron({
        supabase,
        token,
        fetchImpl: spy.fetchImpl,
        now: new Date(tc.utcIso),
      })
      assert.equal(res.checked, 1)
      assert.equal(res.sentReminders, tc.expectSent)
    })
  }

  it('5.10 deduplicates same local date via telegram_last_reminded_date', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-dedupe',
          timezone: 'UTC',
          telegram_chat_id: '702001',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '22:00',
          telegram_last_reminded_date: null,
          telegram_prefs: { streakGuard: false },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const tick1 = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T22:00:00Z') })
    const tick2 = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T22:05:00Z') })
    assert.equal(tick1.sentReminders, 1)
    assert.equal(tick2.sentReminders, 0)
    assert.equal(spy.calls.length, 1)
  })

  it('5.11 skips users who already logged today in public.days and increments skippedAlreadyLogged', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-logged', timezone: 'UTC', telegram_chat_id: '703001', telegram_reminder_enabled: true, telegram_reminder_time: '21:00' },
      ],
      days: [{ id: 'd-1', user_id: 'u-logged', day_number: 1, day_date: '2026-12-06', status: 'normal' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T21:30:00Z') })
    assert.equal(res.sentReminders, 0)
    assert.equal(res.skippedAlreadyLogged, 1)
    assert.equal(spy.calls.length, 0)
  })

  it('5.12 still reminds user when today row in public.days has status === "missed"', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-missed', timezone: 'UTC', telegram_chat_id: '704001', telegram_reminder_enabled: true, telegram_reminder_time: '21:00' },
      ],
      days: [{ id: 'd-m', user_id: 'u-missed', day_number: 2, day_date: '2026-12-06', status: 'missed' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T21:10:00Z') })
    assert.equal(res.sentReminders, 1)
    assert.equal(res.skippedAlreadyLogged, 0)
  })

  it('5.13 falls back to diary_days view when public.days returns error', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-dd', timezone: 'UTC', telegram_chat_id: '705001', telegram_reminder_enabled: true, telegram_reminder_time: '21:00' },
      ],
      diary_days: [{ id: 'dd-1', user_id: 'u-dd', day_number: 1, day_date: '2026-12-06' }],
      failDaysWithError: 'relation denied',
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T21:10:00Z') })
    assert.equal(res.sentReminders, 0)
    assert.equal(res.skippedAlreadyLogged, 1)
  })

  it('5.14 respects telegram_prefs.dailyReminder === false even when telegram_reminder_enabled === true', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-pref-off',
          timezone: 'UTC',
          telegram_chat_id: '706001',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '21:00',
          telegram_prefs: { dailyReminder: false, streakGuard: false },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T21:10:00Z') })
    assert.equal(res.sentReminders, 0)
  })

  it('5.15 forceAll:true sends reminder outside scheduled hour but still skips already logged users', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-f1', timezone: 'UTC', telegram_chat_id: '707001', telegram_reminder_enabled: true, telegram_reminder_time: '22:00' },
        { id: 'u-f2', timezone: 'UTC', telegram_chat_id: '707002', telegram_reminder_enabled: true, telegram_reminder_time: '22:00' },
      ],
      days: [{ id: 'd-f2', user_id: 'u-f2', day_number: 1, day_date: '2026-12-06', status: 'normal' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({
      supabase,
      token,
      fetchImpl: spy.fetchImpl,
      now: new Date('2026-12-06T10:00:00Z'),
      forceAll: true,
    })
    assert.equal(res.sentReminders, 1)
    assert.equal(res.skippedAlreadyLogged, 1)
    assert.equal(spy.calls[0].payload.chat_id, '707001')
  })

  it('5.16 invalid chat_ids (short or non-numeric) are skipped cleanly and excluded from checked count', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-bad1', timezone: 'UTC', telegram_chat_id: '123', telegram_reminder_enabled: true, telegram_reminder_time: '20:00' },
        { id: 'u-bad2', timezone: 'UTC', telegram_chat_id: '@handle_not_id', telegram_reminder_enabled: true, telegram_reminder_time: '20:00' },
        { id: 'u-good', timezone: 'UTC', telegram_chat_id: '-100555666777', telegram_reminder_enabled: true, telegram_reminder_time: '20:00' },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T20:00:00Z') })
    assert.equal(res.checked, 1)
    assert.equal(res.sentReminders, 1)
  })

  it('5.17 due telegram_snooze_until triggers sentSnoozed++ and clears snooze + sets reminded_date', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-snz-1',
          timezone: 'UTC',
          telegram_chat_id: '708001',
          telegram_reminder_enabled: true,
          telegram_snooze_until: '2026-12-06T18:10:00Z',
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T18:10:00Z') })
    assert.equal(res.sentSnoozed, 1)
    assert.equal(res.sentReminders, 0)
    assert.equal(supabase.db.profiles[0].telegram_snooze_until, null)
    assert.equal(supabase.db.profiles[0].telegram_last_reminded_date, '2026-12-06')
    assert.ok(spy.calls[0].payload.reply_markup.inline_keyboard[1].length === 3)
  })

  it('5.18 due snooze clears telegram_snooze_until and skips send if user closed day meanwhile', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-snz-2', timezone: 'UTC', telegram_chat_id: '708002', telegram_snooze_until: '2026-12-06T18:10:00Z' },
      ],
      days: [{ id: 'd-s2', user_id: 'u-snz-2', day_number: 1, day_date: '2026-12-06', status: 'normal' }],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T18:11:00Z') })
    assert.equal(res.sentSnoozed, 0)
    assert.equal(res.skippedAlreadyLogged, 1)
    assert.equal(supabase.db.profiles[0].telegram_snooze_until, null)
  })

  it('5.19 future telegram_snooze_until does not fire early', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-snz-3',
          timezone: 'UTC',
          telegram_chat_id: '708003',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '21:00',
          telegram_snooze_until: '2026-12-06T18:30:00Z',
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T18:20:00Z') })
    assert.equal(res.sentSnoozed, 0)
    assert.equal(supabase.db.profiles[0].telegram_snooze_until, '2026-12-06T18:30:00Z')
  })

  it('5.20 streakGuard triggers >= 23:00 when user already received daily reminder earlier and day unlogged', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-sg-1',
          timezone: 'UTC',
          streak_count: 19,
          telegram_chat_id: '709001',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '21:00',
          telegram_last_reminded_date: '2026-12-06',
          telegram_prefs: { streakGuard: true },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:05:00Z') })
    assert.equal(res.sentReminders, 0)
    assert.equal(res.sentStreakGuards, 1)
    assert.equal(supabase.db.profiles[0].telegram_last_streak_guard_date, '2026-12-06')
    assert.ok(spy.calls[0].payload.text.includes('<b>19 дн.</b>'))
    assert.equal(spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url, 'https://winlog.life/feed?compose=1')
  })

  it('5.21 streakGuard uses encouraging zero-streak copy when streak === 0', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-sg-0',
          timezone: 'UTC',
          streak_count: 0,
          telegram_chat_id: '709002',
          telegram_last_reminded_date: '2026-12-06',
          telegram_prefs: { streakGuard: true },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:10:00Z') })
    assert.equal(res.sentStreakGuards, 1)
    assert.ok(spy.calls[0].payload.text.includes('успей записать сегодняшний день'))
  })

  it('5.22 streakGuard does NOT double-send in the same tick that sent daily reminder', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-sg-same',
          timezone: 'UTC',
          streak_count: 7,
          telegram_chat_id: '709003',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '22:00',
          telegram_prefs: { streakGuard: true },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:02:00Z') })
    assert.equal(res.sentReminders, 1)
    assert.equal(res.sentStreakGuards, 0)
    assert.equal(spy.calls.length, 1)
  })

  it('5.23 streakGuard deduplicates on second tick via telegram_last_streak_guard_date', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-sg-dedupe',
          timezone: 'UTC',
          streak_count: 10,
          telegram_chat_id: '709004',
          telegram_last_reminded_date: '2026-12-06',
          telegram_last_streak_guard_date: '2026-12-06',
          telegram_prefs: { streakGuard: true },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:20:00Z') })
    assert.equal(res.sentStreakGuards, 0)
    assert.equal(spy.calls.length, 0)
  })

  it('5.24 streakGuard skipped when prefs.streakGuard === false or before 23:00', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-sg-off', timezone: 'UTC', telegram_chat_id: '709005', telegram_last_reminded_date: '2026-12-06', telegram_prefs: { streakGuard: false } },
        { id: 'u-sg-early', timezone: 'UTC', telegram_chat_id: '709006', telegram_last_reminded_date: '2026-12-06', telegram_prefs: { streakGuard: true } },
      ],
    })
    const spy = createTelegramSpyFetch()
    const rEarly = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T22:59:00Z') })
    assert.equal(rEarly.sentStreakGuards, 0)
    const rLate = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:10:00Z') })
    assert.equal(rLate.sentStreakGuards, 1)
    assert.equal(spy.calls[0].payload.chat_id, '709006')
  })

  it('5.25 quietHoursEnabled + quietModeSilent sets disable_notification:true on cron messages', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-q',
          timezone: 'UTC',
          telegram_chat_id: '710001',
          telegram_reminder_enabled: true,
          telegram_reminder_time: '23:10',
          telegram_prefs: { quietHoursEnabled: true, quietHoursFrom: '23:00', quietHoursTo: '08:00', quietModeSilent: true },
        },
      ],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:15:00Z') })
    assert.equal(res.sentReminders, 1)
    assert.equal(spy.calls[0].payload.disable_notification, true)
  })

  it('5.26 Telegram 403 on user #1 does NOT stop delivery to user #2 and does not falsely mark reminded date', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        { id: 'u-err', timezone: 'UTC', telegram_chat_id: '711001', telegram_reminder_enabled: true, telegram_reminder_time: '21:00' },
        { id: 'u-ok', timezone: 'UTC', telegram_chat_id: '711002', telegram_reminder_enabled: true, telegram_reminder_time: '21:00' },
      ],
    })
    const spy = createTelegramSpyFetch({ failChats: new Set(['711001']) })
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T21:10:00Z') })
    assert.equal(res.checked, 2)
    assert.equal(res.sentReminders, 1)
    assert.equal(supabase.db.profiles[0].telegram_last_reminded_date, undefined)
    assert.equal(supabase.db.profiles[1].telegram_last_reminded_date, '2026-12-06')
  })

  it('5.27 safeUpdateProfileDates tolerates missing telegram_last_streak_guard_date column gracefully', async () => {
    const supabase = createFullMockSupabase({
      profiles: [
        {
          id: 'u-mig-gap',
          timezone: 'UTC',
          telegram_chat_id: '712001',
          telegram_last_reminded_date: '2026-12-06',
          telegram_prefs: { streakGuard: true },
        },
      ],
      missingProfileColumns: ['telegram_last_streak_guard_date'],
    })
    const spy = createTelegramSpyFetch()
    const res = await runTelegramRemindersCron({ supabase, token, fetchImpl: spy.fetchImpl, now: new Date('2026-12-06T23:05:00Z') })
    assert.equal(res.sentStreakGuards, 1)
  })

  // Parameterized multi-timezone sweep verifying cron works accurately across 21 global timezones at 20:00 UTC
  const tzSweep: Array<[string, string, boolean]> = [
    ['Europe/Chisinau', '22:00', true],
    ['Europe/Kiev', '22:00', true],
    ['Europe/Bucharest', '22:00', true],
    ['Europe/Athens', '22:00', true],
    ['Europe/Moscow', '23:00', true],
    ['Europe/Istanbul', '23:00', true],
    ['Asia/Dubai', '23:30', false], // 20:00 UTC = 00:00 next day in Dubai (+04:00)
    ['Asia/Tehran', '23:30', true], // 20:00 UTC = 23:30 in Tehran (+03:30)
    ['Europe/Berlin', '21:00', true],
    ['Europe/Paris', '21:00', true],
    ['Europe/London', '20:00', true],
    ['UTC', '20:00', true],
    ['America/New_York', '21:00', false], // 15:00 NYC
    ['America/Chicago', '21:00', false], // 14:00 Chicago
    ['America/Los_Angeles', '21:00', false], // 12:00 LA
    ['Asia/Tokyo', '21:00', false], // 05:00 next day Tokyo
    ['Australia/Sydney', '21:00', false], // 07:00 next day Sydney
    ['Pacific/Auckland', '21:00', false], // 09:00 next day Auckland
    ['Asia/Almaty', '21:00', false], // 01:00 next day
    ['Asia/Tashkent', '21:00', false], // 01:00 next day
    ['America/Sao_Paulo', '17:00', true], // 17:00 SP
    ['Invalid/Zone_Fallback', '22:00', true], // falls back to Chisinau 22:00
  ]

  for (const [idx, [tz, reminderTime, shouldFire]] of tzSweep.entries()) {
    it(`5.${idx + 28} global TZ tick @ 20:00 UTC for ${tz} (reminder=${reminderTime}) -> fire=${shouldFire}`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [
          {
            id: `u-tz-${idx}`,
            timezone: tz,
            telegram_chat_id: `${720000 + idx}`,
            telegram_reminder_enabled: true,
            telegram_reminder_time: reminderTime,
            telegram_prefs: { streakGuard: false },
          },
        ],
      })
      const spy = createTelegramSpyFetch()
      const res = await runTelegramRemindersCron({
        supabase,
        token,
        fetchImpl: spy.fetchImpl,
        now: new Date('2026-12-06T20:00:00Z'),
      })
      assert.equal(res.sentReminders, shouldFire ? 1 : 0)
    })
  }
})

// ============================================================================
// 6. EVENT NOTIFICATION DISPATCHER (44 tests)
// ============================================================================
describe('Suite 6: Event notification dispatcher, privacy/block/online/quiet guards & batching', () => {
  const token = 'notify-test-token'
  const now = new Date('2026-12-06T20:00:00Z')
  const eventTypes: TelegramNotificationPrefKey[] = [
    'friendPosts',
    'mentions',
    'tagUsage',
    'comments',
    'reactions',
    'directMessages',
    'followers',
    'officialNews',
  ]

  for (const [idx, ev] of eventTypes.entries()) {
    it(`6.${idx + 1} sends "${ev}" when explicitly enabled in telegram_prefs`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [
          {
            id: 'rcpt-1',
            telegram_chat_id: '601001',
            timezone: 'UTC',
            telegram_prefs: { [ev]: true },
          },
        ],
      })
      const spy = createTelegramSpyFetch()
      const res = await notifyUserInTelegram(
        'rcpt-1',
        ev,
        { actorUserId: 'actor-1', text: `Event ${ev} triggered`, url: '/feed', buttonLabel: 'Открыть ↗' },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.sent, true)
      assert.equal(spy.calls.length, 1)
      assert.equal(spy.calls[0].payload.reply_markup.inline_keyboard[0][0].url, 'https://winlog.life/feed')
    })

    it(`6.${idx + 9} suppresses "${ev}" with reason pref_disabled when disabled`, async () => {
      const supabase = createFullMockSupabase({
        profiles: [
          {
            id: 'rcpt-1',
            telegram_chat_id: '601001',
            timezone: 'UTC',
            telegram_prefs: { [ev]: false },
          },
        ],
      })
      const spy = createTelegramSpyFetch()
      const res = await notifyUserInTelegram(
        'rcpt-1',
        ev,
        { actorUserId: 'actor-1', text: `Event ${ev}` },
        { supabase, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.deepEqual(res, { sent: false, reason: 'pref_disabled' })
      assert.equal(spy.calls.length, 0)
    })
  }

  it('6.17 reactions defaults to false when telegram_prefs unset', async () => {
    const supabase = createFullMockSupabase({
      profiles: [{ id: 'rcpt-def', telegram_chat_id: '602001', telegram_prefs: {} }],
    })
    const spy = createTelegramSpyFetch()
    const res = await notifyUserInTelegram(
      'rcpt-def',
      'reactions',
      { actorUserId: 'actor-1', text: 'Огонёк!' },
      { supabase, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.deepEqual(res, { sent: false, reason: 'pref_disabled' })
  })

  it('6.18 rejects self-notifications (actorUserId === targetUserId) and invalid inputs', async () => {
    const supabase = createFullMockSupabase({ profiles: [{ id: 'u-self', telegram_chat_id: '603001' }] })
    const rSelf = await notifyUserInTelegram('u-self', 'comments', { actorUserId: 'u-self', text: 'Hi' }, { supabase, token })
    const rEmptyId = await notifyUserInTelegram('', 'comments', { text: 'Hi' }, { supabase, token })
    const rEmptyTxt = await notifyUserInTelegram('u-self', 'comments', { text: '   ' }, { supabase, token })
    assert.deepEqual(rSelf, { sent: false, reason: 'invalid_or_self' })
    assert.deepEqual(rEmptyId, { sent: false, reason: 'invalid_or_self' })
    assert.deepEqual(rEmptyTxt, { sent: false, reason: 'invalid_or_self' })
  })

  it('6.19 returns missing_supabase, no_profile & no_chat_id accurately', async () => {
    const rMissing = await notifyUserInTelegram('u-1', 'mentions', { text: 'Hi' }, { supabase: null, token })
    const rNoProf = await notifyUserInTelegram('u-missing', 'mentions', { text: 'Hi' }, { supabase: createFullMockSupabase(), token })
    const rNoChat = await notifyUserInTelegram(
      'u-noch',
      'mentions',
      { text: 'Hi' },
      { supabase: createFullMockSupabase({ profiles: [{ id: 'u-noch', telegram_chat_id: null }] }), token },
    )
    assert.deepEqual(rMissing, { sent: false, reason: 'missing_supabase' })
    assert.deepEqual(rNoProf, { sent: false, reason: 'no_profile' })
    assert.deepEqual(rNoChat, { sent: false, reason: 'no_chat_id' })
  })

  it('6.20 enforces mutual blocks in both directions (recipient blocked actor & actor blocked recipient)', async () => {
    const spy = createTelegramSpyFetch()
    const sb1 = createFullMockSupabase({
      profiles: [{ id: 'rcpt', telegram_chat_id: '604001' }],
      blocks: [{ id: 'b-1', blocker_id: 'rcpt', blocked_id: 'actor' }],
    })
    const sb2 = createFullMockSupabase({
      profiles: [{ id: 'rcpt', telegram_chat_id: '604001' }],
      blocks: [{ id: 'b-2', blocker_id: 'actor', blocked_id: 'rcpt' }],
    })
    const r1 = await notifyUserInTelegram('rcpt', 'mentions', { actorUserId: 'actor', text: 'Hi' }, { supabase: sb1, token, fetchImpl: spy.fetchImpl })
    const r2 = await notifyUserInTelegram('rcpt', 'directMessages', { actorUserId: 'actor', text: 'Hi' }, { supabase: sb2, token, fetchImpl: spy.fetchImpl })
    assert.deepEqual(r1, { sent: false, reason: 'blocked' })
    assert.deepEqual(r2, { sent: false, reason: 'blocked' })
    assert.equal(spy.calls.length, 0)
  })

  it('6.21 skipBlockCheck bypasses block lookup when explicitly requested for officialNews', async () => {
    const spy = createTelegramSpyFetch()
    const sb = createFullMockSupabase({
      profiles: [{ id: 'rcpt', telegram_chat_id: '604002' }],
      blocks: [{ id: 'b-1', blocker_id: 'rcpt', blocked_id: 'admin' }],
    })
    const res = await notifyUserInTelegram(
      'rcpt',
      'officialNews',
      { actorUserId: 'admin', text: 'Release', skipBlockCheck: true },
      { supabase: sb, token, fetchImpl: spy.fetchImpl },
    )
    assert.equal(res.sent, true)
  })

  const onlineVectors: Array<[string, string | null, 'directMessages' | 'comments', boolean]> = [
    ['DM suppressed at 10s ago', new Date(now.getTime() - 10_000).toISOString(), 'directMessages', false],
    ['DM suppressed at 89s ago', new Date(now.getTime() - 89_000).toISOString(), 'directMessages', false],
    ['DM sent at 91s ago', new Date(now.getTime() - 91_000).toISOString(), 'directMessages', true],
    ['DM sent when last_seen_at null', null, 'directMessages', true],
    ['DM sent when last_seen_at corrupt', 'not-a-date', 'directMessages', true],
    ['comment notification sent even when online 5s ago', new Date(now.getTime() - 5_000).toISOString(), 'comments', true],
  ]

  for (const [idx, [label, lastSeenAt, ev, expectSent]] of onlineVectors.entries()) {
    it(`6.${idx + 22} online guard: ${label}`, async () => {
      const spy = createTelegramSpyFetch()
      const sb = createFullMockSupabase({
        profiles: [{ id: 'rcpt-on', telegram_chat_id: '605001', last_seen_at: lastSeenAt }],
      })
      const res = await notifyUserInTelegram(
        'rcpt-on',
        ev,
        { actorUserId: 'actor-1', text: 'Ping' },
        { supabase: sb, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.sent, expectSent)
      if (!expectSent) assert.equal(res.reason, 'recipient_online')
    })
  }

  it('6.28 isRecipientCurrentlyOnline handles minor future clock skew (+10s) and rejects stale dates', () => {
    assert.equal(isRecipientCurrentlyOnline(new Date(now.getTime() + 10_000).toISOString(), now), true)
    assert.equal(isRecipientCurrentlyOnline(new Date(now.getTime() - 120_000).toISOString(), now), false)
  })

  const quietVectors: Array<[string, any, string, string, boolean]> = [
    ['silent during overnight quiet window (UTC 23:30)', { quietHoursEnabled: true, quietHoursFrom: '23:00', quietHoursTo: '08:00', quietModeSilent: true }, 'UTC', '2026-12-06T23:30:00Z', true],
    ['loud when quietModeSilent === false', { quietHoursEnabled: true, quietHoursFrom: '23:00', quietHoursTo: '08:00', quietModeSilent: false }, 'UTC', '2026-12-06T23:30:00Z', false],
    ['loud outside overnight quiet window (UTC 08:05)', { quietHoursEnabled: true, quietHoursFrom: '23:00', quietHoursTo: '08:00', quietModeSilent: true }, 'UTC', '2026-12-06T08:05:00Z', false],
    ['loud when quietHoursEnabled === false', { quietHoursEnabled: false, quietHoursFrom: '23:00', quietHoursTo: '08:00', quietModeSilent: true }, 'UTC', '2026-12-06T23:30:00Z', false],
    ['respects America/New_York timezone for quiet check', { quietHoursEnabled: true, quietHoursFrom: '23:00', quietHoursTo: '08:00', quietModeSilent: true }, 'America/New_York', '2026-12-07T04:30:00Z', true],
  ]

  for (const [idx, [label, tgPrefs, tz, utcIso, expectedSilent]] of quietVectors.entries()) {
    it(`6.${idx + 29} shouldSilenceForQuietHours: ${label}`, async () => {
      const spy = createTelegramSpyFetch()
      const profile = { id: 'rcpt-q', telegram_chat_id: '606001', timezone: tz, telegram_prefs: tgPrefs }
      assert.equal(shouldSilenceForQuietHours(profile, new Date(utcIso)), expectedSilent)
      const sb = createFullMockSupabase({ profiles: [profile] })
      const res = await notifyUserInTelegram(
        'rcpt-q',
        'mentions',
        { actorUserId: 'actor-1', text: 'Ping' },
        { supabase: sb, token, fetchImpl: spy.fetchImpl, now: new Date(utcIso) },
      )
      assert.equal(res.sent, true)
      assert.equal(res.disableNotification, expectedSilent)
      assert.equal(Boolean(spy.calls[0].payload.disable_notification), expectedSilent)
    })
  }

  it('6.34 replace em-dash \u2014 -> - in dispatched notification payload & supports pre-fetched recipientProfile', async () => {
    const spy = createTelegramSpyFetch()
    const res = await notifyUserInTelegram(
      'rcpt-pref',
      'officialNews',
      {
        text: 'Новость дня \u2014 обновление Winlog',
        recipientProfile: { id: 'rcpt-pref', telegram_chat_id: '607001', telegram_prefs: { officialNews: true } },
      },
      { supabase: null, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.sent, true)
    assert.equal(spy.calls[0].payload.text, 'Новость дня - обновление Winlog')
  })

  it('6.35 telegram API 403 returns {sent:false, reason:telegram_error}', async () => {
    const spy = createTelegramSpyFetch({ ok: false })
    const sb = createFullMockSupabase({ profiles: [{ id: 'rcpt-err', telegram_chat_id: '608001' }] })
    const res = await notifyUserInTelegram(
      'rcpt-err',
      'followers',
      { actorUserId: 'actor-1', text: 'Follow' },
      { supabase: sb, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.sent, false)
    assert.equal(res.reason, 'telegram_error')
  })

  it('6.36 notifyUsersBatchInTelegram chunks deliveries and counts partial successes accurately', async () => {
    const spy = createTelegramSpyFetch({ failChats: new Set(['609002']) })
    const sb = createFullMockSupabase({
      profiles: [
        { id: 'u-b1', telegram_chat_id: '609001', telegram_prefs: { officialNews: true } },
        { id: 'u-b2', telegram_chat_id: '609002', telegram_prefs: { officialNews: true } },
        { id: 'u-b3', telegram_chat_id: null, telegram_prefs: { officialNews: true } },
        { id: 'u-b4', telegram_chat_id: '609004', telegram_prefs: { officialNews: false } },
        { id: 'u-b5', telegram_chat_id: '609005', telegram_prefs: { officialNews: true } },
      ],
    })
    const res = await notifyUsersBatchInTelegram(
      ['u-b1', 'u-b2', 'u-b3', 'u-b4', 'u-b5'].map((id) => ({
        targetUserId: id,
        eventType: 'officialNews' as const,
        payload: { actorUserId: 'admin', text: 'Broadcast announcement' },
      })),
      { supabase: sb, token, fetchImpl: spy.fetchImpl, now },
      { batchSize: 2, delayMs: 0 },
    )
    assert.deepEqual(res, { sent: 2, skipped: 3 })
  })

  it('6.37 fetchRecipientProfile tolerates pre-144 DB missing telegram_prefs column', async () => {
    const spy = createTelegramSpyFetch()
    const sb = createFullMockSupabase({
      profiles: [{ id: 'u-legacy-p', telegram_chat_id: '610001', timezone: 'UTC' }],
      missingProfileColumns: ['telegram_prefs'],
    })
    const res = await notifyUserInTelegram(
      'u-legacy-p',
      'mentions',
      { actorUserId: 'actor-1', text: 'Hello' },
      { supabase: sb, token, fetchImpl: spy.fetchImpl, now },
    )
    assert.equal(res.sent, true)
  })

  // Explicitly test default true flags vs reaction false across all 7 remaining event types without explicit overrides
  for (const [idx, defaultOnEvent] of (['friendPosts', 'mentions', 'tagUsage', 'comments', 'directMessages', 'followers', 'officialNews'] as const).entries()) {
    it(`6.${idx + 38} empty telegram_prefs allows "${defaultOnEvent}" by default`, async () => {
      const spy = createTelegramSpyFetch()
      const sb = createFullMockSupabase({
        profiles: [{ id: `u-def-${idx}`, telegram_chat_id: `${611000 + idx}`, telegram_prefs: {} }],
      })
      const res = await notifyUserInTelegram(
        `u-def-${idx}`,
        defaultOnEvent,
        { actorUserId: 'actor-1', text: `Msg ${defaultOnEvent}` },
        { supabase: sb, token, fetchImpl: spy.fetchImpl, now },
      )
      assert.equal(res.sent, true)
    })
  }
})

// ============================================================================
// 7. CLEAN ROUTES, DEEP-LINKS, MENTIONS, TAGS & COMMENTS TARGETS (32 tests)
// ============================================================================
describe('Suite 7: Clean routes (/feed?compose=1, /settings?section=telegram), auth redirects & entity parsers', () => {
  const routeCases: Array<{ pathname: string; search: string; view: string; compose?: boolean; section?: string | null; canonical: string }> = [
    { pathname: '/feed', search: '', view: 'home', compose: false, canonical: '/feed' },
    { pathname: '/feed', search: '?compose=1', view: 'home', compose: true, canonical: '/feed?compose=1' },
    { pathname: '/feed/friends', search: '?compose=1', view: 'home', compose: true, canonical: '/feed/friends?compose=1' },
    { pathname: '/feed/following', search: '?compose=1', view: 'home', compose: true, canonical: '/feed/following?compose=1' },
    { pathname: '/feed', search: '?tab=friends&compose=1', view: 'home', compose: true, canonical: '/feed/friends?compose=1' },
    { pathname: '/feed', search: '?story=st-42', view: 'home', compose: false, canonical: '/feed?story=st-42' },
    { pathname: '/feed', search: '?wizard=1', view: 'home', compose: false, canonical: '/feed?wizard=1' },
    { pathname: '/settings', search: '', view: 'settings', section: null, canonical: '/settings' },
    { pathname: '/settings', search: '?section=telegram', view: 'settings', section: 'telegram', canonical: '/settings?section=telegram' },
    { pathname: '/settings', search: '?section=notifications', view: 'settings', section: 'notifications', canonical: '/settings?section=notifications' },
    { pathname: '/messages/@cernavation', search: '', view: 'messages', canonical: '/messages/%40cernavation' },
    { pathname: '/u/cernavation', search: '', view: 'profile', canonical: '/u/cernavation' },
  ]

  for (const [idx, rc] of routeCases.entries()) {
    it(`7.${idx + 1} parseAppRoute("${rc.pathname}${rc.search}") -> canonical "${rc.canonical}"`, () => {
      const parsed = parseAppRoute(rc.pathname, rc.search)
      assert.equal(parsed.isAppRoute, true)
      assert.equal(parsed.view, rc.view)
      assert.equal(parsed.canonicalUrl, rc.canonical)
      if (rc.compose !== undefined) assert.equal(Boolean(parsed.compose), rc.compose)
      if (rc.section !== undefined) assert.equal(parsed.settingsSection ?? null, rc.section)
    })
  }

  it('7.13 buildFeedUrl & buildSettingsUrl & buildAppPath construct canonical URLs deterministically', () => {
    assert.equal(buildFeedUrl({ tab: 'mine', compose: true }), '/feed?compose=1')
    assert.equal(buildFeedUrl({ tab: 'friends', highlightDay: 12, authorId: 'u-1' }), '/feed/friends?highlightDay=12&authorId=u-1')
    assert.equal(buildSettingsUrl({ section: 'telegram' }), '/settings?section=telegram')
    assert.equal(buildAppPath('settings', { settingsSection: 'telegram' }), '/settings?section=telegram')
  })

  const redirectCases: Array<[string | null | undefined, string]> = [
    ['/settings?section=telegram', '/settings?section=telegram'],
    ['/feed?compose=1', '/feed?compose=1'],
    ['/messages/@winlog', '/messages/@winlog'],
    ['/invite/ABC123', '/invite/ABC123'],
    ['https://evil.example.com/phish', '/feed'],
    ['//evil.example.com/phish', '/feed'],
    ['javascript:alert(1)', '/feed'],
    ['/nonexistent-route', '/feed'],
    [null, '/feed'],
  ]

  for (const [idx, [raw, expected]] of redirectCases.entries()) {
    it(`7.${idx + 14} getSafeAuthRedirect(${JSON.stringify(raw)}) -> "${expected}"`, () => {
      assert.equal(getSafeAuthRedirect(raw), expected)
    })
  }

  it('7.23 parsePostAuthorIdFromTarget extracts UUID from scoped target keys and ignores unscoped', () => {
    const uid = '550e8400-e29b-41d4-a716-446655440000'
    assert.equal(parsePostAuthorIdFromTarget(`u:${uid}:day:12`), uid)
    assert.equal(parsePostAuthorIdFromTarget(`u:${uid}:day:5:pride:1`), uid)
    assert.equal(parsePostAuthorIdFromTarget('day:5'), null)
  })

  it('7.24 extractDayNumberFromTarget parses day numbers accurately', () => {
    const uid = '550e8400-e29b-41d4-a716-446655440000'
    assert.equal(extractDayNumberFromTarget(`u:${uid}:day:47`), '47')
    assert.equal(extractDayNumberFromTarget('day:108'), '108')
    assert.equal(extractDayNumberFromTarget('story:abc'), null)
  })

  const entityCases: Array<[string, string[], string[]]> = [
    ['Привет @CernaVation! Пост про #WinLog_Life', ['cernavation'], ['winlog_life']],
    ['Команда @alex_01 и @maria.k на #бег и #утро', ['alex_01', 'maria.k'], ['бег', 'утро']],
    ['Игнорим mail test@example.com и цвет #ff5500', [], []],
    ['Не путаем ссылку https://winlog.life/feed#top с #тегом', [], ['тегом']],
    ['Дубли @ivan и @IVAN -> один', ['ivan'], []],
    ['Кириллический тег #продуктивность100 и упоминание (@oleg_99)', ['oleg_99'], ['продуктивность100']],
    ['Пусто без тегов и упоминаний', [], []],
    ['Финальный @winlog_life_bot сработал на #дисциплина!', ['winlog_life_bot'], ['дисциплина']],
  ]
  for (const [idx, [text, expectedMentions, expectedTags]] of entityCases.entries()) {
    it(`7.${idx + 25} mentions & tags extractor case #${idx + 1} preserves zero collision`, () => {
      assert.deepEqual(extractMentionUsernames(text), expectedMentions)
      assert.deepEqual(extractTagSlugs(text), expectedTags)
    })
  }
})

// ============================================================================
// 8. SQL MIGRATION 144, ROUTE WIRING & UI PURE BLACK CONTRACTS (22 tests)
// ============================================================================
describe('Suite 8: SQL migration 144, API route contracts, Next 16.4.0 lock & Winlog Pure Black UI', () => {
  const migration144 = fs.readFileSync(
    path.join(REPO_ROOT, 'supabase/migrations/144_telegram_bot_upgrade_and_cron.sql'),
    'utf8',
  )

  it('8.1 SQL migration 144 contains ZERO destructive statements (DELETE/TRUNCATE/DROP TABLE)', () => {
    const stripped = migration144.replace(/--.*$/gm, '')
    assert.equal(/\bDELETE\s+FROM\b/i.test(stripped), false)
    assert.equal(/\bTRUNCATE\b/i.test(stripped), false)
    assert.equal(/\bDROP\s+TABLE\b/i.test(stripped), false)
    assert.equal(/\bDROP\s+COLUMN\b/i.test(stripped), false)
  })

  it('8.2 SQL migration 144 adds all required columns idempotently with IF NOT EXISTS', () => {
    for (const col of [
      'telegram_chat_id',
      'telegram_username',
      'telegram_reminder_time',
      'telegram_reminder_enabled',
      'timezone',
      'telegram_last_reminded_date',
      'telegram_last_streak_guard_date',
      'telegram_snooze_until',
      'telegram_prefs',
    ]) {
      assert.match(migration144, new RegExp(`ADD COLUMN IF NOT EXISTS\\s+${col}\\b`))
    }
  })

  it('8.3 SQL migration 144 telegram_prefs JSONB default matches DEFAULT_TELEGRAM_PREFS boolean fields exactly', () => {
    const match = /DEFAULT\s+'(\{[^']+\})'::jsonb/i.exec(migration144)
    assert.ok(match, 'JSONB default literal not found in migration 144')
    const sqlJson = JSON.parse(match![1])
    assert.deepEqual(sqlJson, {
      dailyReminder: DEFAULT_TELEGRAM_PREFS.dailyReminder,
      streakGuard: DEFAULT_TELEGRAM_PREFS.streakGuard,
      friendPosts: DEFAULT_TELEGRAM_PREFS.friendPosts,
      mentions: DEFAULT_TELEGRAM_PREFS.mentions,
      tagUsage: DEFAULT_TELEGRAM_PREFS.tagUsage,
      comments: DEFAULT_TELEGRAM_PREFS.comments,
      reactions: DEFAULT_TELEGRAM_PREFS.reactions,
      directMessages: DEFAULT_TELEGRAM_PREFS.directMessages,
      followers: DEFAULT_TELEGRAM_PREFS.followers,
      officialNews: DEFAULT_TELEGRAM_PREFS.officialNews,
      quietModeSilent: DEFAULT_TELEGRAM_PREFS.quietModeSilent,
    })
  })

  it('8.4 SQL migration 144 sets up telegram_links indexes, safe pg_cron/pg_net & pgrst reload', () => {
    assert.match(migration144, /idx_profiles_telegram_chat_id/)
    assert.match(migration144, /idx_profiles_telegram_snooze/)
    assert.match(migration144, /idx_profiles_telegram_reminders/)
    assert.match(migration144, /idx_telegram_links_code_uniq/)
    assert.match(migration144, /CREATE EXTENSION IF NOT EXISTS pg_cron/)
    assert.match(migration144, /CREATE EXTENSION IF NOT EXISTS pg_net/)
    assert.match(migration144, /cron\.schedule/)
    assert.match(migration144, /NOTIFY pgrst, 'reload schema'/)
  })

  it('8.5 Next.js stays pinned strictly to 16.4.0 in package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
    assert.equal(pkg.dependencies.next, '16.4.0')
  })

  const routeFilesAndGuards: Array<[string, RegExp[]]> = [
    ['app/api/telegram/setup/route.ts', [/authorizeFounder/, /isAuthorizedCronRequest/, /setWebhook/, /setMyCommands/, /getWebhookInfo/]],
    ['app/api/telegram/webhook/route.ts', [/getTelegramWebhookSecret/, /x-telegram-bot-api-secret-token/, /handleTelegramWebhookUpdate/, /401/]],
    ['app/api/cron/telegram-reminders/route.ts', [/isAuthorizedCronRequest/, /runTelegramRemindersCron/, /401/]],
    ['app/api/telegram/notify-event/route.ts', [/getAuthenticatedUser/, /runAfterResponse/, /notifyUserInTelegram/, /notifyUsersBatchInTelegram/]],
    ['app/api/telegram/link/route.ts', [/UUID_REGEX/, /checkRateLimit/, /wlg_/]],
    ['app/api/friends/notify-day/route.ts', [/notifyUsersBatchInTelegram/, /'friendPosts'/]],
    ['app/api/mentions/notify/route.ts', [/notifyUsersBatchInTelegram/, /'mentions'/]],
    ['app/api/tags/touch/route.ts', [/notifyUsersBatchInTelegram/, /'tagUsage'/]],
    ['app/api/admin/broadcast/route.ts', [/authorizeFounder/, /'officialNews'/, /notifyUsersBatchInTelegram/]],
    ['app/api/messages/requests/route.ts', [/notifyUserInTelegram/, /'directMessages'/]],
    ['app/api/friends/requests/route.ts', [/notifyUserInTelegram/, /'followers'/]],
    ['app/api/invite/accept/route.ts', [/notifyUserInTelegram/, /'followers'/]],
  ]

  for (const [idx, [relPath, patterns]] of routeFilesAndGuards.entries()) {
    it(`8.${idx + 6} API route contract & wiring verified in ${relPath}`, () => {
      const content = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8')
      for (const re of patterns) {
        assert.match(content, re, `${relPath} missing ${re}`)
      }
    })
  }

  it('8.18 client Supabase API triggers fireTelegramEventNotification for comments, reactions, DMs, follows', () => {
    const apiSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib/supabase/api.ts'), 'utf8')
    assert.match(apiSrc, /function fireTelegramEventNotification/)
    assert.match(apiSrc, /\/api\/telegram\/notify-event/)
    assert.match(apiSrc, /eventType:\s*'comments'/)
    assert.match(apiSrc, /eventType:\s*'reactions'/)
    assert.match(apiSrc, /eventType:\s*'directMessages'/)
    assert.match(apiSrc, /eventType:\s*'followers'/)
  })

  it('8.19 telegram-reminder-panel enforces Pure Black (#060608/#0a0a0d/#d76737 + black icon/text)', () => {
    const src = fs.readFileSync(
      path.join(REPO_ROOT, 'components/ogonek/settings/telegram-reminder-panel.tsx'),
      'utf8',
    )
    assert.match(src, /#d76737/)
    assert.match(src, /text-black/)
    assert.match(src, /telegram-bot-block/)
    assert.match(src, /telegram-manual-toggle/)
    assert.match(src, /telegram-chat-id-info-btn/)
    assert.match(src, /telegram-founder-webhook-card/)
    assert.match(src, /cernavation/)
    assert.match(src, /telegram-pref-/)
  })

  it('8.20 notifications-panel & settings-view wire both tabs and ?section=telegram deep-link', () => {
    const npSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'components/ogonek/settings/notifications-panel.tsx'),
      'utf8',
    )
    const svSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'components/ogonek/views/settings-view.tsx'),
      'utf8',
    )
    assert.match(npSrc, /site-notifications-block/)
    assert.match(npSrc, /activeTab === 'telegram'/)
    assert.match(npSrc, /role="tab"/)
    assert.match(svSrc, /normalizeSettingsSection/)
    assert.match(svSrc, /raw === 'telegram'/)
  })

  it('8.21 app-shell handles ?compose=1 deep-link to open day composer modal safely', () => {
    const shellSrc = fs.readFileSync(path.join(REPO_ROOT, 'components/ogonek/app-shell.tsx'), 'utf8')
    const pageSrc = fs.readFileSync(path.join(REPO_ROOT, 'components/ogonek/app-route-page.tsx'), 'utf8')
    assert.match(pageSrc, /parsed\.compose/)
    assert.match(shellSrc, /initialRoute\?\.compose/)
    assert.match(shellSrc, /setComposer\(true\)/)
  })

  it('8.22 cron, notify-event & reminder copy contains zero raw U+2014 em-dash characters in template strings', () => {
    for (const rel of ['lib/server/telegram-cron.ts', 'app/api/telegram/notify-event/route.ts']) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')
      const literals = content.match(/(['"`])(?:\\[\s\S]|(?!\1)[^\\])*\1/g) || []
      for (const lit of literals) {
        assert.equal(lit.includes('\u2014'), false, `Em-dash in literal inside ${rel}: ${lit.slice(0, 60)}`)
      }
    }
    assert.equal(buildDailyReminderText({ displayName: 'Test', streak: 3 }).includes('\u2014'), false)
  })
})
