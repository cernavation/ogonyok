import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  extractMentionUsernames,
  extractTagSlugs,
  extractTagSlugsFromTexts,
  parseInlineSegments,
  parseMentionSegments,
} from '../lib/ogonek/mentions.ts'
import {
  applyTagReplacement,
  findActiveTagQuery,
  isLikelyHexColor,
  isValidTagSlug,
  mapDbRowToWinlogTag,
  normalizeTagSlug,
  sanitizeTagLinks,
} from '../lib/ogonek/tags.ts'
import {
  FOUNDER_USERNAME,
  PRIDAY_AUTO_REPLY_COOLDOWN_MS,
  PRIDAY_CHAT_ID,
  PRIDAY_SUPPORT_CUSTOM_REPLY,
  isFounderUser,
  mapPridayRecordToChatMessage,
  shouldSendSupportAutoReply,
} from '../lib/ogonek/priday-system-chat.ts'

const ROOT = process.cwd()

function readProjectFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
}

test('Unified parser: parses @mentions and #tags (Latin + Cyrillic) without conflicts', () => {
  const input =
    'Сегодня работали с @cernavation над #memernity и отметили #победа! Также глянули (#gold_gym-2) в «#test_кириллица».'
  const segments = parseInlineSegments(input)

  const mentions = segments.filter((s) => s.type === 'mention').map((s) => s.key)
  const tags = segments.filter((s) => s.type === 'tag').map((s) => s.key)

  assert.deepEqual(mentions, ['cernavation'])
  assert.deepEqual(tags, ['memernity', 'победа', 'gold_gym-2', 'test_кириллица'])

  assert.deepEqual(extractMentionUsernames(input), ['cernavation'])
  assert.deepEqual(extractTagSlugs(input), [
    'memernity',
    'победа',
    'gold_gym-2',
    'test_кириллица',
  ])

  // Backward compat: parseMentionSegments treats #tags as text and keeps @mentions intact
  const mentionOnlySegments = parseMentionSegments(input)
  assert.equal(
    mentionOnlySegments.filter((s) => s.type === 'mention').length,
    1,
  )
  assert.equal(
    mentionOnlySegments.some((s) => s.type === 'text' && s.value.includes('#memernity')),
    true,
  )
})

test('Unified parser: ignores hex colors, URL #anchors, pure numbers, emails, and >32-char slugs', () => {
  const longSlug = `#${'a'.repeat(35)}`
  const input =
    `Цвета #060608, #0d0d11, #d76737, #fff, #FFF, #ffffff, #FFFFFF, #ff00aa; День #10; URL https://winlog.app/docs#install и /local.html#top и word#anchor; почта team@memernity.com; длинный ${longSlug}; валидный #memernity.`

  assert.equal(isLikelyHexColor('060608'), true)
  assert.equal(isLikelyHexColor('#d76737'), true)
  assert.equal(isLikelyHexColor('#fff'), true)
  assert.equal(isLikelyHexColor('#FFFFFF'), true)
  assert.equal(isLikelyHexColor('memernity'), false)

  const tags = extractTagSlugs(input)
  assert.deepEqual(tags, ['memernity'])
  assert.deepEqual(extractMentionUsernames(input), [])

  assert.deepEqual(
    extractTagSlugsFromTexts(['Первый #winlog', 'Второй #memernity и #winlog']),
    ['winlog', 'memernity'],
  )
})

test('Tag slug validation, autocomplete trigger, and safe link sanitization (http/https only)', () => {
  assert.equal(normalizeTagSlug('  #Memernity  '), 'memernity')
  assert.equal(isValidTagSlug('memernity'), true)
  assert.equal(isValidTagSlug('победа'), true)
  assert.equal(isValidTagSlug('gold_gym-2026'), true)
  assert.equal(isValidTagSlug('a'), false)
  assert.equal(isValidTagSlug('12345'), false)
  assert.equal(isValidTagSlug('d76737'), false)
  assert.equal(isValidTagSlug('bad/slug'), false)

  const typed = 'Сегодня тестировал #mem'
  const active = findActiveTagQuery(typed, typed.length)
  assert.ok(active)
  assert.equal(active?.query, 'mem')
  const replaced = applyTagReplacement(typed, active!, 'memernity')
  assert.equal(replaced.nextText, 'Сегодня тестировал #memernity ')

  // Do not trigger inside URL fragments
  assert.equal(findActiveTagQuery('https://example.com/docs#sec', 28), null)

  // Strictly block javascript:, data:, vbscript:, mailto:, protocol-relative URLs
  const sanitized = sanitizeTagLinks([
    { label: 'XSS 1', url: 'javascript:alert(1)' },
    { label: 'XSS 2', url: 'JaVaScRiPt%3Aalert(1)' },
    { label: 'Data', url: 'data:text/html,<script>alert(1)</script>' },
    { label: 'ProtoRel', url: '//evil.com/phish' },
    { label: 'Mail', url: 'mailto:founder@winlog.app' },
    { label: 'Сайт', url: 'https://memernity.com' },
    { label: 'Docs', url: 'http://docs.winlog.app/guide' },
  ])
  assert.deepEqual(sanitized, [
    { label: 'Сайт', url: 'https://memernity.com' },
    { label: 'Docs', url: 'http://docs.winlog.app/guide' },
  ])

  const mapped = mapDbRowToWinlogTag({
    id: 'tag-1',
    owner_id: 'user-1',
    slug: 'memernity',
    slug_normalized: 'memernity',
    display_name: 'Memernity',
    avatar_url: 'javascript:alert(1)',
    links: [{ label: 'Site', url: 'https://memernity.com' }],
    is_public: true,
    usage_scope: 'owner_only',
  })
  assert.equal(mapped.avatarUrl, null)
  assert.equal(mapped.links.length, 1)
})

test('Support auto-reply enforces 10-minute cooldown and uses exact polite message', () => {
  assert.equal(
    PRIDAY_SUPPORT_CUSTOM_REPLY,
    'Спасибо за сообщение! Передали его команде Winlog — скоро посмотрим и обязательно вернёмся с ответом ✊',
  )

  const baseNow = new Date('2026-12-01T12:00:00.000Z').getTime()

  // Empty history -> send auto-reply
  assert.equal(shouldSendSupportAutoReply([], baseNow), true)

  // Prior canned/welcome or user messages -> still send auto-reply
  assert.equal(
    shouldSendSupportAutoReply(
      [
        { sender: 'priday', kind: 'welcome', created_at: '2026-12-01T11:59:00.000Z' },
        { sender: 'user', kind: 'support_user', created_at: '2026-12-01T11:59:30.000Z' },
      ],
      baseNow,
    ),
    true,
  )

  // Support reply 30 seconds ago -> suppress duplicate auto-reply
  assert.equal(
    shouldSendSupportAutoReply(
      [
        {
          sender: 'priday',
          kind: 'support_reply',
          created_at: new Date(baseNow - 30_000).toISOString(),
        },
      ],
      baseNow,
    ),
    false,
  )

  // Support reply 9 min 59 sec ago -> still suppress
  assert.equal(
    shouldSendSupportAutoReply(
      [
        {
          sender: 'priday',
          kind: 'support_reply',
          created_at: new Date(baseNow - (PRIDAY_AUTO_REPLY_COOLDOWN_MS - 1000)).toISOString(),
        },
      ],
      baseNow,
    ),
    false,
  )

  // Support reply 10 min+ ago -> allow polite auto-reply again
  assert.equal(
    shouldSendSupportAutoReply(
      [
        {
          sender: 'priday',
          kind: 'support_reply',
          created_at: new Date(baseNow - PRIDAY_AUTO_REPLY_COOLDOWN_MS).toISOString(),
        },
      ],
      baseNow,
    ),
    true,
  )

  // Metadata compatibility across meta & metadata columns
  const msg = mapPridayRecordToChatMessage({
    id: 'm1',
    sender: 'user',
    kind: 'support_user',
    body: 'Привет поддержка!',
    metadata: { media_url: 'https://cdn.example.com/a.webp' },
    created_at: '2026-12-01T12:00:00.000Z',
  })
  assert.ok(msg)
  assert.equal(msg?.mediaUrl, 'https://cdn.example.com/a.webp')
  assert.equal(msg?.authorId, 'me')
  assert.equal(PRIDAY_CHAT_ID, 'priday-official')
  assert.equal(isFounderUser('cernavation'), true)
  assert.equal(isFounderUser('@cernavation'), true)
  assert.equal(isFounderUser('other_user'), false)
  assert.equal(FOUNDER_USERNAME, 'cernavation')
})

test('Schema & API contracts: unique public #slug index, owner_only enforcement, founder 403/401 guard', () => {
  const migrationSql = readProjectFile('supabase/migrations/142_winlog_tags_and_support_inbox.sql')
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.winlog_tags/i)
  assert.match(
    migrationSql,
    /CREATE UNIQUE INDEX IF NOT EXISTS winlog_tags_public_slug_uniq\s+ON public\.winlog_tags\s*\(\s*slug_normalized\s*\)\s+WHERE is_public = true/i,
  )
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.winlog_tag_usages/i)
  assert.match(migrationSql, /'tag-avatars'/i)
  assert.match(migrationSql, /founder_read/i)

  const founderSrc = readProjectFile('lib/server/founder.ts')
  assert.match(founderSrc, /FOUNDER_USERNAME = 'cernavation'/)
  assert.match(founderSrc, /status:\s*403/)
  assert.match(founderSrc, /status:\s*401/)

  const inboxApi = readProjectFile('app/api/admin/support-inbox/route.ts')
  assert.match(inboxApi, /authorizeFounder/)
  assert.match(inboxApi, /founder_read/)
  assert.match(inboxApi, /from\('profiles'\)/)

  const inboxReplyApi = readProjectFile('app/api/admin/support-inbox/reply/route.ts')
  assert.match(inboxReplyApi, /authorizeFounder/)
  assert.match(inboxReplyApi, /priday_support_reply/)

  const pridayChatApi = readProjectFile('app/api/priday/chat/route.ts')
  assert.match(pridayChatApi, /shouldSendSupportAutoReply/)
  assert.match(pridayChatApi, /support_inbox/)
  assert.match(pridayChatApi, /sendTelegramPush/)

  const exploreSearchSrc = readProjectFile('lib/server/explore-search.ts')
  assert.match(exploreSearchSrc, /usageScope === 'owner_only'/)
  assert.match(exploreSearchSrc, /matchedTag/)
})
