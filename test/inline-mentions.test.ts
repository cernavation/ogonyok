import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyMentionReplacement,
  extractMentionUsernames,
  extractMentionsFromTexts,
  filterAndRankMentionCandidates,
  findActiveMentionQuery,
  parseMentionSegments,
  selectLatestVisiblePride,
  type MentionCandidate,
} from '../lib/ogonek/mentions.ts'

describe('Inline Mentions Parser (@username)', () => {
  it('1. parses mentions at start, middle, in parentheses, quotes, and after dashes', () => {
    const input = '@egor помог на пробежке, а (@anna_k) и «@iosif.dev» и —@mike-1 поддержали'
    const segments = parseMentionSegments(input)
    const mentions = segments.filter((s) => s.type === 'mention').map((s) => s.username)
    assert.deepEqual(mentions, ['egor', 'anna_k', 'iosif.dev', 'mike-1'])
  })

  it('2. does not capture trailing punctuation (comma, period, parens, exclamation, dash)', () => {
    const input = 'Спасибо @egor, @alex.smith. И ещё (@vlad)! Также @maria—супер.'
    const segments = parseMentionSegments(input)
    const mentions = segments.filter((s) => s.type === 'mention').map((s) => s.username)
    assert.deepEqual(mentions, ['egor', 'alex.smith', 'vlad', 'maria'])

    // Восстановление исходной строки без потерь
    const reconstructed = segments
      .map((s) => (s.type === 'text' ? s.value : s.raw))
      .join('')
    assert.equal(reconstructed, input)
  })

  it('3. ignores email addresses and short 1-char handles', () => {
    const input = 'Пиши на user@mail.com или support@winlog.life, а также @x и @a. — но не @egor'
    const mentions = extractMentionUsernames(input)
    assert.deepEqual(mentions, ['egor'])
  })

  it('4. extracts unique lowercase usernames across multiple texts', () => {
    const list = extractMentionsFromTexts([
      'Утром бегал с @Egor и @anna.',
      'Вечером снова с @egor и @Boris!',
    ])
    assert.deepEqual(list, ['egor', 'anna', 'boris'])
  })

  it('5. detects autocomplete trigger (including Cyrillic queries) and replaces cleanly', () => {
    const text = 'Отличная тренировка с @саш сегодня'
    const caret = 'Отличная тренировка с @саш'.length
    const active = findActiveMentionQuery(text, caret)
    assert.ok(active)
    assert.equal(active.query, 'саш')
    assert.equal(text.slice(active.startIndex, active.endIndex), '@саш')

    const replaced = applyMentionReplacement(text, active.startIndex, active.endIndex, 'sasha_pro')
    assert.equal(replaced.nextText, 'Отличная тренировка с @sasha_pro сегодня')
    assert.equal(replaced.nextCaretPos, 'Отличная тренировка с @sasha_pro '.length)

    // Email не триггерит автокомплит
    assert.equal(findActiveMentionQuery('user@gm', 7), null)
  })

  it('6. ranks mutual friends first in autocomplete candidates', () => {
    const candidates: MentionCandidate[] = [
      { id: 'u1', username: 'alex_stranger', name: 'Алекс', avatar: null, verified: false, streak: 90, isFriend: false },
      { id: 'u2', username: 'alex_friend', name: 'Алексей', avatar: null, verified: true, streak: 12, isFriend: true },
      { id: 'u3', username: 'boris', name: 'Борис', avatar: null, verified: false, streak: 50, isFriend: true },
    ]
    const rankedAll = filterAndRankMentionCandidates(candidates, '')
    assert.deepEqual(
      rankedAll.map((c) => c.username),
      ['boris', 'alex_friend', 'alex_stranger']
    )

    const rankedAlex = filterAndRankMentionCandidates(candidates, 'алекс')
    assert.deepEqual(
      rankedAlex.map((c) => c.username),
      ['alex_friend', 'alex_stranger']
    )
  })
})

describe('Inline Mentions Privacy Enforcement (latestVisiblePride)', () => {
  const now = new Date('2026-11-30T15:00:00.000Z')

  it('7. never leaks a private day to other users or mutual friends', () => {
    const res = selectLatestVisiblePride({
      viewerId: 'viewer-1',
      targetUserId: 'target-1',
      isMutualFriend: true,
      isBlocked: false,
      now,
      days: [
        { id: 'd1', client_id: '10', day_number: 10, date_iso: '2026-11-30T12:00:00Z', visibility: 'private' },
      ],
      prides: [
        { id: 'p1', day_id: 'd1', day_client_id: '10', position: 0, text: 'Секретная победа', visibility: 'public' },
      ],
    })
    assert.equal(res, null)
  })

  it('8. skips private pride items inside a public day and picks first visible pride', () => {
    const res = selectLatestVisiblePride({
      viewerId: 'viewer-1',
      targetUserId: 'target-1',
      isMutualFriend: false,
      isBlocked: false,
      now,
      days: [
        { id: 'd1', client_id: '10', day_number: 10, date_iso: '2026-11-30T12:00:00Z', visibility: 'public' },
      ],
      prides: [
        { id: 'p1', day_id: 'd1', day_client_id: '10', position: 0, text: 'Личная гордость', visibility: 'private' },
        { id: 'p2', day_id: 'd1', day_client_id: '10', position: 1, text: 'Публичная пробежка 10 км', visibility: 'public' },
      ],
    })
    assert.ok(res)
    assert.equal(res.text, 'Публичная пробежка 10 км')
    assert.equal(res.isToday, true)
    assert.equal(res.dayNumber, 10)
  })

  it('9. allows friends-only pride strictly for mutual friends, hides from strangers', () => {
    const days = [
      { id: 'd1', client_id: '5', day_number: 5, date_iso: '2026-11-28T12:00:00Z', visibility: 'friends' },
    ]
    const prides = [
      { id: 'p1', day_id: 'd1', day_client_id: '5', position: 0, text: 'Подарил маме цветы', visibility: 'friends' },
    ]

    const strangerView = selectLatestVisiblePride({
      viewerId: 'stranger',
      targetUserId: 'target-1',
      isMutualFriend: false,
      isBlocked: false,
      days,
      prides,
      now,
    })
    assert.equal(strangerView, null)

    const anonView = selectLatestVisiblePride({
      viewerId: null,
      targetUserId: 'target-1',
      isMutualFriend: false,
      isBlocked: false,
      days,
      prides,
      now,
    })
    assert.equal(anonView, null)

    const friendView = selectLatestVisiblePride({
      viewerId: 'friend-1',
      targetUserId: 'target-1',
      isMutualFriend: true,
      isBlocked: false,
      days,
      prides,
      now,
    })
    assert.ok(friendView)
    assert.equal(friendView.text, 'Подарил маме цветы')
    assert.equal(friendView.isToday, false)
  })

  it('10. blocks all visible prides when viewer/target are blocked, and hides group days', () => {
    const blockedRes = selectLatestVisiblePride({
      viewerId: 'viewer-1',
      targetUserId: 'target-1',
      isMutualFriend: true,
      isBlocked: true,
      now,
      days: [
        { id: 'd1', client_id: '10', day_number: 10, date_iso: '2026-11-30T12:00:00Z', visibility: 'public' },
      ],
      prides: [
        { id: 'p1', day_id: 'd1', day_client_id: '10', position: 0, text: 'Публичная победа', visibility: 'public' },
      ],
    })
    assert.equal(blockedRes, null)

    const groupRes = selectLatestVisiblePride({
      viewerId: 'viewer-1',
      targetUserId: 'target-1',
      isMutualFriend: true,
      isBlocked: false,
      now,
      days: [
        { id: 'd2', client_id: '11', day_number: 11, date_iso: '2026-11-30T12:00:00Z', visibility: 'group' },
      ],
      prides: [
        { id: 'p2', day_id: 'd2', day_client_id: '11', position: 0, text: 'Только группе', visibility: 'group' },
      ],
    })
    assert.equal(groupRes, null)
  })
})
