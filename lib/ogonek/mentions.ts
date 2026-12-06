import type { VisibilityLevel } from './types.ts'
import { isRichTextEmpty, isRichTextHtml, richTextToPlainText } from './rich-text.ts'
import {
  isLikelyHexColor,
  MAX_TAGS_PER_BATCH,
  normalizeTagSlug,
  TAG_SLUG_MAX_LENGTH,
  TAG_SLUG_MIN_LENGTH,
} from './tags.ts'

export const MENTION_PATTERN = /(^|[\s([{"«—–-])@([a-zA-Z0-9_.-]{2,32})/g
export const MENTION_AUTOCOMPLETE_PATTERN = /(^|[\s([{"«—–-])@([\p{L}\p{N}_.-]{0,32})$/u
export const MAX_MENTIONS_PER_BATCH = 20

export type InlineSegment =
  | { type: 'text'; value: string }
  | { type: 'mention'; username: string; key: string; raw: string }
  | { type: 'tag'; slug: string; key: string; raw: string }

export type MentionSegment =
  | { type: 'text'; value: string }
  | { type: 'mention'; username: string; key: string; raw: string }

export type LatestVisiblePride = {
  text: string
  dayNumber: number | null
  dateISO: string | null
  isToday: boolean
}

export type MentionProfile = {
  id: string
  username: string
  name: string
  avatar: string | null
  avatarColor?: string | null
  verified: boolean
  streak: number
  bio: string
  latestVisiblePride: LatestVisiblePride | null
  isMutualFriend?: boolean
  isBlocked?: boolean
  canMessage?: boolean
  /** True once enriched by /api/profiles/mentions (distinguishes store seed from full lookup) */
  hydrated?: boolean
}

export type ActiveMentionQuery = {
  query: string
  startIndex: number
  endIndex: number
}

export type MentionCandidate = {
  id: string
  username: string
  name: string
  avatar: string | null
  avatarColor?: string | null
  verified: boolean
  streak: number
  isFriend: boolean
}

/**
 * Дедуплицирует, фильтрует по @запросу и сортирует кандидатов для автокомплита:
 * 1) взаимные друзья всегда сверху;
 * 2) совпадения с префикса username / имени раньше подстрочных;
 * 3) больший стрик выше.
 */
export function filterAndRankMentionCandidates(
  candidates: MentionCandidate[],
  query: string,
  limit = 16
): MentionCandidate[] {
  const byKey = new Map<string, MentionCandidate>()
  for (const c of candidates) {
    const key = normalizeMentionUsername(c.username)
    if (!key) continue
    const prev = byKey.get(key)
    if (!prev) {
      byKey.set(key, c)
    } else {
      byKey.set(key, {
        ...prev,
        ...c,
        isFriend: prev.isFriend || c.isFriend,
        avatar: c.avatar || prev.avatar,
        name: c.name && !c.name.startsWith('@') ? c.name : prev.name,
        streak: Math.max(prev.streak || 0, c.streak || 0),
        verified: prev.verified || c.verified,
      })
    }
  }

  const q = query.trim().replace(/^@+/, '').toLowerCase()
  const spacelessQ = q.replace(/\s+/g, '')

  const filtered = Array.from(byKey.values()).filter((c) => {
    if (!q) return true
    const u = c.username.toLowerCase()
    const n = (c.name || '').toLowerCase()
    return (
      u.includes(q) ||
      n.includes(q) ||
      (spacelessQ.length > 0 && (u.includes(spacelessQ) || n.replace(/\s+/g, '').includes(spacelessQ)))
    )
  })

  filtered.sort((a, b) => {
    if (a.isFriend !== b.isFriend) return a.isFriend ? -1 : 1
    if (q) {
      const aStarts =
        a.username.toLowerCase().startsWith(q) ||
        (a.name || '').toLowerCase().startsWith(q)
      const bStarts =
        b.username.toLowerCase().startsWith(q) ||
        (b.name || '').toLowerCase().startsWith(q)
      if (aStarts !== bStarts) return aStarts ? -1 : 1
    }
    const streakDiff = (b.streak || 0) - (a.streak || 0)
    if (streakDiff !== 0) return streakDiff
    return (a.name || a.username).localeCompare(b.name || b.username, 'ru')
  })

  return filtered.slice(0, limit)
}

export type MentionPrideDayRow = {
  id?: string | number | null
  client_id?: string | null
  day_number?: number | null
  day_date?: string | null
  date_iso?: string | null
  created_at?: string | null
  status?: string | null
  visibility?: string | null
}

export type MentionPrideRow = {
  id?: string | number | null
  day_id?: string | number | null
  day_client_id?: string | null
  position?: number | null
  num?: string | number | null
  text?: string | null
  visibility?: string | null
}

export function normalizeMentionUsername(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[.-]+$/, '')
    .toLowerCase()
}

export function isValidMentionUsername(raw: string): boolean {
  const clean = normalizeMentionUsername(raw)
  return /^[a-z0-9_.-]{2,32}$/i.test(clean) && /[a-z0-9_]/i.test(clean)
}

const INLINE_TOKEN_REGEX =
  /https?:\/\/[^\s<>"{}|\\^`\[\]]+|(^|[\s([{"«—–-])(?:@([a-zA-Z0-9_.-]{2,32})|#([\p{L}\p{N}_-]{2,32}))/gu

/**
 * Единый парсер inline-токенов: одновременно без конфликтов разбирает
 * @username-упоминания и #slug-теги, игнорируя email-адреса, CSS hex-цвета
 * (#060608, #d76737, #fff, #ffffff) и URL с #anchor.
 */
export function parseInlineSegments(text: string): InlineSegment[] {
  if (!text) return []
  if (!text.includes('@') && !text.includes('#')) {
    return [{ type: 'text', value: text }]
  }

  const segments: InlineSegment[] = []
  const regex = new RegExp(INLINE_TOKEN_REGEX.source, 'gu')
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(text)) !== null) {
    const delimiter = match[1] ?? ''
    const rawMention = match[2]
    const rawTag = match[3]

    // Ветка 1: URL (http:// или https://) — целиком сохраняем как обычный текст (включая #anchor и @user в URL)
    if (rawMention === undefined && rawTag === undefined) {
      const urlEnd = match.index + match[0].length
      regex.lastIndex = urlEnd > match.index ? urlEnd : match.index + 1
      continue
    }

    const tokenStart = match.index + delimiter.length

    if (rawMention !== undefined) {
      const trimmedHandle = rawMention.replace(/[.-]+$/, '')
      if (trimmedHandle.length < 2 || !/[a-zA-Z0-9_]/.test(trimmedHandle)) {
        const nextSkip = tokenStart + 1
        regex.lastIndex = nextSkip > match.index ? nextSkip : match.index + 1
        continue
      }

      if (tokenStart > lastIndex) {
        segments.push({ type: 'text', value: text.slice(lastIndex, tokenStart) })
      }

      const raw = `@${trimmedHandle}`
      segments.push({
        type: 'mention',
        username: trimmedHandle,
        key: trimmedHandle.toLowerCase(),
        raw,
      })

      const nextIndex = tokenStart + raw.length
      lastIndex = nextIndex
      regex.lastIndex = nextIndex > match.index ? nextIndex : match.index + 1
      continue
    }

    if (rawTag !== undefined) {
      const rawEnd = tokenStart + 1 + rawTag.length
      const nextChar = text[rawEnd] ?? ''
      const continuesSlugOrPath =
        nextChar !== '' && (/[\p{L}\p{N}_-]/u.test(nextChar) || nextChar === '/' || nextChar === '@')

      if (
        continuesSlugOrPath ||
        rawTag.length < TAG_SLUG_MIN_LENGTH ||
        rawTag.length > TAG_SLUG_MAX_LENGTH ||
        !/\p{L}/u.test(rawTag) ||
        isLikelyHexColor(rawTag)
      ) {
        const nextSkip = tokenStart + 1
        regex.lastIndex = nextSkip > match.index ? nextSkip : match.index + 1
        continue
      }

      if (tokenStart > lastIndex) {
        segments.push({ type: 'text', value: text.slice(lastIndex, tokenStart) })
      }

      const raw = `#${rawTag}`
      segments.push({
        type: 'tag',
        slug: rawTag,
        key: normalizeTagSlug(rawTag),
        raw,
      })

      const nextIndex = tokenStart + raw.length
      lastIndex = nextIndex
      regex.lastIndex = nextIndex > match.index ? nextIndex : match.index + 1
    }
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) })
  }

  if (segments.length === 0) {
    return [{ type: 'text', value: text }]
  }

  const merged: InlineSegment[] = []
  for (const seg of segments) {
    const prev = merged[merged.length - 1]
    if (seg.type === 'text' && prev?.type === 'text') {
      prev.value += seg.value
    } else {
      merged.push(seg)
    }
  }
  return merged
}

/**
 * Разбирает текст на обычные фрагменты и валидные @username упоминания.
 * Делегирует в единый parseInlineSegments, чтобы не дублировать парсер.
 */
export function parseMentionSegments(text: string): MentionSegment[] {
  if (!text) return []
  if (!text.includes('@')) {
    return [{ type: 'text', value: text }]
  }

  const inline = parseInlineSegments(text)
  const merged: MentionSegment[] = []
  for (const seg of inline) {
    if (seg.type === 'mention') {
      merged.push(seg)
    } else {
      const value = seg.type === 'tag' ? seg.raw : seg.value
      const prev = merged[merged.length - 1]
      if (prev?.type === 'text') {
        prev.value += value
      } else {
        merged.push({ type: 'text', value })
      }
    }
  }
  return merged
}

/**
 * Извлекает уникальный список #tag слагoв (в нижнем регистре) из одной строки.
 */
export function extractTagSlugs(text: string, limit = MAX_TAGS_PER_BATCH): string[] {
  if (!text || !text.includes('#')) return []
  const source = isRichTextHtml(text) ? richTextToPlainText(text) : text
  if (!source || !source.includes('#')) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const seg of parseInlineSegments(source)) {
    if (seg.type !== 'tag') continue
    if (seen.has(seg.key)) continue
    seen.add(seg.key)
    out.push(seg.key)
    if (out.length >= limit) break
  }
  return out
}

/**
 * Извлекает уникальный список #tag слагoв (в нижнем регистре) из массива строк.
 */
export function extractTagSlugsFromTexts(
  texts: Array<string | null | undefined>,
  limit = MAX_TAGS_PER_BATCH
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of texts) {
    if (!t || !t.includes('#')) continue
    for (const slug of extractTagSlugs(t, limit)) {
      if (seen.has(slug)) continue
      seen.add(slug)
      out.push(slug)
      if (out.length >= limit) return out
    }
  }
  return out
}

/**
 * Извлекает уникальный список упомянутых username (в нижнем регистре) из одной строки.
 */
export function extractMentionUsernames(text: string, limit = MAX_MENTIONS_PER_BATCH): string[] {
  if (!text || !text.includes('@')) return []
  const source = isRichTextHtml(text) ? richTextToPlainText(text) : text
  if (!source || !source.includes('@')) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const seg of parseMentionSegments(source)) {
    if (seg.type !== 'mention') continue
    if (seen.has(seg.key)) continue
    seen.add(seg.key)
    out.push(seg.key)
    if (out.length >= limit) break
  }
  return out
}

/**
 * Извлекает уникальный список упомянутых username из массива строк.
 */
export function extractMentionsFromTexts(texts: string[], limit = MAX_MENTIONS_PER_BATCH): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of texts) {
    if (!t || !t.includes('@')) continue
    for (const uname of extractMentionUsernames(t, limit)) {
      if (seen.has(uname)) continue
      seen.add(uname)
      out.push(uname)
      if (out.length >= limit) return out
    }
  }
  return out
}

/**
 * Ищет активный триггер @query непосредственно перед позицией курсора для автокомплита.
 */
export function findActiveMentionQuery(text: string, cursorPos: number): ActiveMentionQuery | null {
  if (typeof text !== 'string' || cursorPos < 0) return null
  const safeCursor = Math.min(cursorPos, text.length)
  const before = text.slice(0, safeCursor)
  const match = MENTION_AUTOCOMPLETE_PATTERN.exec(before)
  if (!match) return null

  const delimiter = match[1] ?? ''
  const query = match[2] ?? ''
  const startIndex = match.index + delimiter.length
  return {
    query,
    startIndex,
    endIndex: safeCursor,
  }
}

/**
 * Вставляет @username + пробел вместо активного @query и возвращает новый текст + позицию каретки.
 */
export function applyMentionReplacement(
  text: string,
  startIndex: number,
  endIndex: number,
  username: string
): { nextText: string; nextCaretPos: number } {
  const cleanHandle = username.replace(/^@+/, '')
  const insertion = `@${cleanHandle} `
  const before = text.slice(0, startIndex)
  const after = text.slice(endIndex)
  const trimmedAfter = after.startsWith(' ') ? after.slice(1) : after
  const nextText = `${before}${insertion}${trimmedAfter}`
  return {
    nextText,
    nextCaretPos: before.length + insertion.length,
  }
}

function safeVisibility(value: unknown, fallback: VisibilityLevel = 'private'): VisibilityLevel {
  if (value === 'public' || value === 'friends' || value === 'private' || value === 'group') {
    return value
  }
  return fallback
}

function isMoreRestrictive(a: VisibilityLevel, b: VisibilityLevel): VisibilityLevel {
  const rank: Record<VisibilityLevel, number> = {
    public: 0,
    friends: 1,
    group: 2,
    private: 3,
  }
  return rank[a] >= rank[b] ? a : b
}

function parseDayTimestamp(day: MentionPrideDayRow): number {
  const candidates = [day.date_iso, day.day_date, day.created_at]
  for (const raw of candidates) {
    if (!raw) continue
    const t = Date.parse(String(raw))
    if (Number.isFinite(t)) return t
  }
  return 0
}

function extractDayDateKey(day: MentionPrideDayRow): string | null {
  const raw = day.date_iso || day.day_date || day.created_at
  if (!raw) return null
  const str = String(raw)
  const m = str.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : null
}

/**
 * Выбирает самую свежую видимую зрителю гордость пользователя с жёсткой проверкой приватности и ЧС.
 * Чужие `private` и `group` дни/пункты НИКОГДА не возвращаются.
 */
export function selectLatestVisiblePride(params: {
  viewerId: string | null
  targetUserId: string
  isMutualFriend: boolean
  isBlocked: boolean
  days: MentionPrideDayRow[]
  prides: MentionPrideRow[]
  now?: Date
}): LatestVisiblePride | null {
  const { viewerId, targetUserId, isMutualFriend, isBlocked, days, prides, now = new Date() } = params
  if (isBlocked) return null
  if (!Array.isArray(days) || days.length === 0 || !Array.isArray(prides) || prides.length === 0) {
    return null
  }

  const isSelf = Boolean(viewerId && viewerId === targetUserId)
  const todayKey = now.toISOString().slice(0, 10)

  const eligibleDays = days
    .filter((d) => {
      if (!d || d.status === 'missed') return false
      const dVis = safeVisibility(d.visibility, 'private')
      if (dVis === 'private' || dVis === 'group') return false
      if (dVis === 'friends' && !isMutualFriend && !isSelf) return false
      return true
    })
    .sort((a, b) => {
      const tb = parseDayTimestamp(b)
      const ta = parseDayTimestamp(a)
      if (tb !== ta) return tb - ta
      return Number(b.day_number ?? 0) - Number(a.day_number ?? 0)
    })

  for (const day of eligibleDays) {
    const dVis = safeVisibility(day.visibility, 'private')
    const dayIdStr = day.id != null ? String(day.id) : null
    const dayClientStr = day.client_id != null ? String(day.client_id) : null
    const dayNumStr = day.day_number != null ? String(day.day_number) : null

    const matchingPrides = prides
      .filter((p) => {
        if (!p || !p.text) return false
        const cleanText = String(p.text).trim()
        if (!cleanText || cleanText === '—' || isRichTextEmpty(cleanText)) return false

        const matchesDay =
          (dayIdStr && p.day_id != null && String(p.day_id) === dayIdStr) ||
          (dayClientStr && p.day_client_id != null && String(p.day_client_id) === dayClientStr) ||
          (dayNumStr && p.day_client_id != null && String(p.day_client_id) === dayNumStr)
        if (!matchesDay) return false

        const pVis = p.visibility ? safeVisibility(p.visibility, dVis) : dVis
        const effectiveVis = isMoreRestrictive(dVis, pVis)
        if (effectiveVis === 'private' || effectiveVis === 'group') return false
        if (effectiveVis === 'friends' && !isMutualFriend && !isSelf) return false
        return true
      })
      .sort((a, b) => {
        const posA = typeof a.position === 'number' ? a.position : Number.MAX_SAFE_INTEGER
        const posB = typeof b.position === 'number' ? b.position : Number.MAX_SAFE_INTEGER
        if (posA !== posB) return posA - posB
        return String(a.num ?? '').localeCompare(String(b.num ?? ''), 'en', { numeric: true })
      })

    if (matchingPrides.length > 0) {
      const top = matchingPrides[0]
      const dateKey = extractDayDateKey(day)
      const rawDate = day.date_iso || day.day_date || day.created_at || null
      return {
        text: richTextToPlainText(String(top.text)).trim() || 'Фото дня',
        dayNumber: typeof day.day_number === 'number' ? day.day_number : null,
        dateISO: rawDate ? String(rawDate) : null,
        isToday: dateKey === todayKey,
      }
    }
  }

  return null
}
