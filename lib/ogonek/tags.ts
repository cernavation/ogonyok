import { isSafeUrl, safeHref } from './safe-url.ts'

export const TAG_SLUG_MIN_LENGTH = 2
export const TAG_SLUG_MAX_LENGTH = 32
export const TAG_DISPLAY_NAME_MAX_LENGTH = 48
export const TAG_DESCRIPTION_MAX_LENGTH = 300
export const TAG_LOCATION_MAX_LENGTH = 80
export const TAG_MAX_LINKS = 5
export const TAG_LINK_LABEL_MAX_LENGTH = 32
export const MAX_TAGS_PER_BATCH = 24

// Autocomplete triggers after `#` at the start of text or after whitespace/opening punctuation.
export const TAG_AUTOCOMPLETE_PATTERN = /(^|[\s([{"«—–-])#([\p{L}\p{N}_-]{0,32})$/u

export type TagUsageScope = 'owner_only' | 'everyone'

export type WinlogTagLink = {
  label: string
  url: string
}

export type WinlogTag = {
  id: string
  ownerId: string
  ownerUsername: string | null
  ownerDisplayName: string | null
  slug: string
  slugNormalized: string
  displayName: string
  avatarUrl: string | null
  description: string
  location: string
  links: WinlogTagLink[]
  isPublic: boolean
  usageScope: TagUsageScope
  usageCount: number
  postsCount?: number
  lastUsedAt: string | null
  userUsedCount?: number
  userLastUsedAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export type TagAutocompleteResult = {
  myTags: WinlogTag[]
  recentTags: WinlogTag[]
  publicTags: WinlogTag[]
}

export type ActiveTagQuery = {
  query: string
  startIndex: number
  endIndex: number
}

export function normalizeTagSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
}

export function cleanTagSlugInput(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '')
    .slice(0, TAG_SLUG_MAX_LENGTH)
}

/**
 * Distinguishes CSS hex colors (#060608, #d76737, #fff, #FFFFFF, #aabbcc, #ffeedd)
 * from real project tags (#memernity, #goldgym, #победа, #cafe).
 */
export function isLikelyHexColor(rawSlug: string): boolean {
  const original = String(rawSlug || '').trim().replace(/^#+/, '')
  const clean = original.toLowerCase()
  if (!clean || !/^(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(clean)) {
    return false
  }
  if (/\d/.test(clean)) {
    return true
  }
  if (/^[0-9A-F]{3,8}$/.test(original) && /[A-F]/.test(original)) {
    return true
  }
  if (new Set(clean).size === 1) {
    return true
  }
  if (clean.length === 6 || clean.length === 8) {
    if (/^([0-9a-f]{2})\1+$/.test(clean)) return true
    if (/^([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3(?:([0-9a-f])\4)?$/.test(clean)) return true
    if (clean === 'deadbeef') return true
  }
  return false
}

export function isValidTagSlug(raw: string): boolean {
  const original = String(raw || '').trim().replace(/^#+/, '')
  const clean = original.toLowerCase()
  if (clean.length < TAG_SLUG_MIN_LENGTH || clean.length > TAG_SLUG_MAX_LENGTH) {
    return false
  }
  if (!/^[\p{L}\p{N}_-]+$/u.test(clean)) {
    return false
  }
  if (!/\p{L}/u.test(clean)) {
    return false
  }
  if (isLikelyHexColor(original)) {
    return false
  }
  return true
}

export function normalizeUrlForTagInput(raw: string): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed
  }
  if (/^[\w.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
    return `https://${trimmed}`
  }
  return trimmed
}

/**
 * Validates up to 5 external links using safe-url.ts (strictly http:// and https:// only).
 */
export function sanitizeTagLinks(raw: unknown, allowAutoHttps = false): WinlogTagLink[] {
  if (!Array.isArray(raw)) return []
  const result: WinlogTagLink[] = []
  const seenUrls = new Set<string>()

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const rawUrl = typeof rec.url === 'string' ? rec.url.trim() : ''
    if (!rawUrl) continue

    const candidate = allowAutoHttps ? normalizeUrlForTagInput(rawUrl) : rawUrl
    if (!isSafeUrl(candidate)) continue

    const validatedUrl = safeHref(candidate)
    if (!validatedUrl) continue

    let hostname = 'Ссылка'
    try {
      const parsed = new URL(validatedUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
      hostname = parsed.hostname.replace(/^www\./i, '') || 'Ссылка'
    } catch {
      continue
    }

    const dedupeKey = validatedUrl.toLowerCase()
    if (seenUrls.has(dedupeKey)) continue
    seenUrls.add(dedupeKey)

    const rawLabel = typeof rec.label === 'string' ? rec.label.trim() : ''
    const label = (rawLabel || hostname).slice(0, TAG_LINK_LABEL_MAX_LENGTH)

    result.push({ label, url: validatedUrl })
    if (result.length >= TAG_MAX_LINKS) break
  }

  return result
}

export function sanitizeTagDescription(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\r\n/g, '\n').trim().slice(0, TAG_DESCRIPTION_MAX_LENGTH)
}

export function sanitizeTagLocation(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().slice(0, TAG_LOCATION_MAX_LENGTH)
}

export function sanitizeTagDisplayName(raw: unknown, fallbackSlug = ''): string {
  const clean = typeof raw === 'string' ? raw.trim().slice(0, TAG_DISPLAY_NAME_MAX_LENGTH) : ''
  if (clean) return clean
  const normalizedFallback = normalizeTagSlug(fallbackSlug)
  if (!normalizedFallback) return 'Тег'
  return normalizedFallback.charAt(0).toUpperCase() + normalizedFallback.slice(1)
}

export function findActiveTagQuery(text: string, caretPosition: number): ActiveTagQuery | null {
  if (typeof text !== 'string') return null
  const safeCaret = Math.max(0, Math.min(caretPosition, text.length))
  const beforeCaret = text.slice(0, safeCaret)
  const match = TAG_AUTOCOMPLETE_PATTERN.exec(beforeCaret)
  if (!match) return null

  const delimiter = match[1] ?? ''
  const query = match[2] ?? ''
  const hashIndex = match.index + delimiter.length

  if (text[hashIndex] !== '#') return null

  // Do not trigger tag autocomplete inside `#anchor` fragments or URLs.
  if (hashIndex > 0) {
    const sliceBefore = beforeCaret.slice(Math.max(0, hashIndex - 80), hashIndex)
    if (/https?:\/\/\S+$/i.test(sliceBefore)) return null
  }

  return {
    query: query.toLowerCase(),
    startIndex: hashIndex,
    endIndex: safeCaret,
  }
}

export function applyTagReplacement(
  text: string,
  activeQuery: ActiveTagQuery,
  slug: string,
): { nextText: string; nextCursor: number } {
  const cleanSlug = String(slug || '').trim().replace(/^#+/, '')
  const before = text.slice(0, activeQuery.startIndex)
  const after = text.slice(activeQuery.endIndex)
  const needsTrailingSpace = after.length === 0 || !/^[\s.,!?:;)]/.test(after)
  const inserted = `#${cleanSlug}${needsTrailingSpace ? ' ' : ''}`
  const nextText = `${before}${inserted}${after}`
  return {
    nextText,
    nextCursor: before.length + inserted.length,
  }
}

export function buildExploreTagHref(slug: string): string {
  const clean = normalizeTagSlug(slug)
  if (!clean) return '/explore?tab=posts'
  return `/explore?q=${encodeURIComponent(`#${clean}`)}&tab=posts`
}

export function getTagInitial(displayName: string, slug: string): string {
  const source = (displayName || slug || '#').trim().replace(/^#+/, '')
  return (source.charAt(0) || '#').toUpperCase()
}

export function mapDbRowToWinlogTag(
  row: Record<string, unknown>,
  extra?: {
    ownerUsername?: string | null
    ownerDisplayName?: string | null
    postsCount?: number
    userUsedCount?: number
    userLastUsedAt?: string | null
  },
): WinlogTag {
  const slug = typeof row.slug === 'string' ? row.slug : String(row.slug_normalized || '')
  const slugNormalized =
    typeof row.slug_normalized === 'string' && row.slug_normalized
      ? row.slug_normalized.toLowerCase()
      : normalizeTagSlug(slug)
  const rawAvatar = typeof row.avatar_url === 'string' ? row.avatar_url : null
  const scope: TagUsageScope = row.usage_scope === 'everyone' ? 'everyone' : 'owner_only'

  return {
    id: String(row.id || ''),
    ownerId: String(row.owner_id || ''),
    ownerUsername: extra?.ownerUsername ?? null,
    ownerDisplayName: extra?.ownerDisplayName ?? null,
    slug,
    slugNormalized,
    displayName: sanitizeTagDisplayName(row.display_name, slug),
    avatarUrl: rawAvatar && isSafeUrl(rawAvatar) ? safeHref(rawAvatar) : null,
    description: sanitizeTagDescription(row.description),
    location: sanitizeTagLocation(row.location),
    links: sanitizeTagLinks(row.links),
    isPublic: row.is_public !== false,
    usageScope: scope,
    usageCount: Number.isFinite(Number(row.usage_count)) ? Number(row.usage_count) : 0,
    postsCount: typeof extra?.postsCount === 'number' ? extra.postsCount : undefined,
    lastUsedAt: typeof row.last_used_at === 'string' ? row.last_used_at : null,
    userUsedCount: typeof extra?.userUsedCount === 'number' ? extra.userUsedCount : undefined,
    userLastUsedAt:
      typeof extra?.userLastUsedAt === 'string' ? extra.userLastUsedAt : undefined,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }
}
