import type { SupabaseClient } from '@supabase/supabase-js'
import { isProfilePrivateForViewer } from '@/lib/ogonek/privacy'
import { extractTagSlugs } from '@/lib/ogonek/mentions'
import { isSafeUrl } from '@/lib/ogonek/safe-url'
import { canViewerSeeExploreChildItem, canViewerSeeExploreDay } from '@/lib/ogonek/smart-search'
import {
  isLikelyHexColor,
  isValidTagSlug,
  mapDbRowToWinlogTag,
  MAX_TAGS_PER_BATCH,
  normalizeTagSlug,
  sanitizeTagDescription,
  sanitizeTagDisplayName,
  sanitizeTagLinks,
  sanitizeTagLocation,
  TAG_MAX_LINKS,
  TAG_SLUG_MAX_LENGTH,
  TAG_SLUG_MIN_LENGTH,
  type TagUsageScope,
  type WinlogTag,
} from '@/lib/ogonek/tags'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const TAG_SELECT_COLUMNS =
  'id, owner_id, slug, slug_normalized, display_name, avatar_url, description, location, links, is_public, usage_scope, usage_count, last_used_at, created_at, updated_at'

export function isValidUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_REGEX.test(value))
}

export function canViewerReadTagRow(row: Record<string, unknown>, viewerId: string | null): boolean {
  if (row.is_public === true) return true
  return Boolean(viewerId && String(row.owner_id || '') === viewerId)
}

export function canViewerUseTagRow(row: Record<string, unknown>, viewerId: string | null): boolean {
  if (!canViewerReadTagRow(row, viewerId)) return false
  if (viewerId && String(row.owner_id || '') === viewerId) return true
  return row.is_public === true && row.usage_scope === 'everyone'
}

export async function hydrateTagRows(
  supabase: SupabaseClient,
  rows: Array<Record<string, unknown>>,
  viewerId: string | null,
  postsCountMap?: Map<string, number>,
): Promise<WinlogTag[]> {
  if (rows.length === 0) return []

  const ownerIds = Array.from(
    new Set(rows.map((r) => String(r.owner_id || '')).filter((id) => UUID_REGEX.test(id))),
  )
  const tagIds = Array.from(
    new Set(rows.map((r) => String(r.id || '')).filter((id) => UUID_REGEX.test(id))),
  )

  const [profilesRes, usagesRes] = await Promise.all([
    ownerIds.length > 0
      ? supabase.from('profiles').select('id, username, display_name').in('id', ownerIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    viewerId && tagIds.length > 0
      ? supabase
          .from('winlog_tag_usages')
          .select('tag_id, used_count, last_used_at')
          .eq('user_id', viewerId)
          .in('tag_id', tagIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ])

  const ownerMap = new Map<string, { username: string | null; displayName: string | null }>()
  for (const p of profilesRes.data || []) {
    ownerMap.set(String(p.id), {
      username: typeof p.username === 'string' ? p.username : null,
      displayName: typeof p.display_name === 'string' ? p.display_name : null,
    })
  }

  const usageMap = new Map<string, { usedCount: number; lastUsedAt: string | null }>()
  for (const u of usagesRes.data || []) {
    usageMap.set(String(u.tag_id), {
      usedCount: Number(u.used_count) || 0,
      lastUsedAt: typeof u.last_used_at === 'string' ? u.last_used_at : null,
    })
  }

  return rows.map((row) => {
    const owner = ownerMap.get(String(row.owner_id || ''))
    const usage = usageMap.get(String(row.id || ''))
    const slugNormalized = normalizeTagSlug(String(row.slug_normalized || row.slug || ''))
    return mapDbRowToWinlogTag(row, {
      ownerUsername: owner?.username ?? null,
      ownerDisplayName: owner?.displayName ?? null,
      postsCount: postsCountMap?.get(slugNormalized),
      userUsedCount: usage?.usedCount,
      userLastUsedAt: usage?.lastUsedAt,
    })
  })
}

export function validateSlugForApi(rawSlug: string): {
  ok: boolean
  slug: string
  slugNormalized: string
  error?: string
} {
  const slug = String(rawSlug || '').trim().replace(/^#+/, '')
  const slugNormalized = normalizeTagSlug(slug)

  if (slugNormalized.length < TAG_SLUG_MIN_LENGTH || slugNormalized.length > TAG_SLUG_MAX_LENGTH) {
    return {
      ok: false,
      slug,
      slugNormalized,
      error: `Длина #тега должна быть от ${TAG_SLUG_MIN_LENGTH} до ${TAG_SLUG_MAX_LENGTH} символов`,
    }
  }

  if (!/^[\p{L}\p{N}_-]+$/u.test(slug)) {
    return {
      ok: false,
      slug,
      slugNormalized,
      error: 'Разрешены только буквы (латиница/кириллица), цифры, _ и -',
    }
  }

  if (!/\p{L}/u.test(slug)) {
    return {
      ok: false,
      slug,
      slugNormalized,
      error: 'Тег должен содержать хотя бы одну букву',
    }
  }

  if (isLikelyHexColor(slug) || !isValidTagSlug(slug)) {
    return {
      ok: false,
      slug,
      slugNormalized,
      error: 'Этот #тег зарезервирован или совпадает с hex-цветом',
    }
  }

  return { ok: true, slug, slugNormalized }
}

export function parseTagBodyForSave(
  body: Record<string, unknown>,
  options: { partial?: boolean },
): {
  ok: boolean
  data?: {
    slug?: string
    slug_normalized?: string
    display_name?: string
    avatar_url?: string | null
    description?: string
    location?: string
    links?: Array<{ label: string; url: string }>
    is_public?: boolean
    usage_scope?: TagUsageScope
  }
  error?: string
} {
  const partial = options.partial === true
  const out: {
    slug?: string
    slug_normalized?: string
    display_name?: string
    avatar_url?: string | null
    description?: string
    location?: string
    links?: Array<{ label: string; url: string }>
    is_public?: boolean
    usage_scope?: TagUsageScope
  } = {}

  if (!partial || 'slug' in body) {
    const slugCheck = validateSlugForApi(typeof body.slug === 'string' ? body.slug : '')
    if (!slugCheck.ok) {
      return { ok: false, error: slugCheck.error }
    }
    out.slug = slugCheck.slug
    out.slug_normalized = slugCheck.slugNormalized
  }

  if (!partial || 'displayName' in body || 'display_name' in body) {
    const rawDisplay =
      typeof body.displayName === 'string'
        ? body.displayName
        : typeof body.display_name === 'string'
          ? body.display_name
          : ''
    out.display_name = sanitizeTagDisplayName(rawDisplay, out.slug || '')
  }

  if ('avatarUrl' in body || 'avatar_url' in body) {
    const rawAvatar =
      body.avatarUrl !== undefined ? body.avatarUrl : body.avatar_url
    if (rawAvatar === null || rawAvatar === '') {
      out.avatar_url = null
    } else if (typeof rawAvatar === 'string' && isSafeUrl(rawAvatar)) {
      out.avatar_url = rawAvatar.trim()
    } else {
      return { ok: false, error: 'Аватар тега должен быть безопасным http(s)-URL' }
    }
  } else if (!partial) {
    out.avatar_url = null
  }

  if (!partial || 'description' in body) {
    out.description = sanitizeTagDescription(body.description)
  }

  if (!partial || 'location' in body) {
    out.location = sanitizeTagLocation(body.location)
  }

  if (!partial || 'links' in body) {
    const rawLinks = body.links
    if (rawLinks !== undefined && !Array.isArray(rawLinks)) {
      return { ok: false, error: 'Ссылки должны быть массивом' }
    }
    const rawArray = Array.isArray(rawLinks) ? rawLinks : []
    if (rawArray.length > TAG_MAX_LINKS) {
      return { ok: false, error: `Можно добавить не более ${TAG_MAX_LINKS} ссылок` }
    }
    for (const item of rawArray) {
      if (item && typeof item === 'object') {
        const url = typeof (item as Record<string, unknown>).url === 'string'
          ? ((item as Record<string, unknown>).url as string).trim()
          : ''
        if (url && !isSafeUrl(url)) {
          return {
            ok: false,
            error: 'Небезопасная или некорректная ссылка: разрешены только http:// и https://',
          }
        }
      }
    }
    out.links = sanitizeTagLinks(rawArray, false)
  }

  if (!partial || 'isPublic' in body || 'is_public' in body) {
    const rawPublic = body.isPublic !== undefined ? body.isPublic : body.is_public
    out.is_public = rawPublic === undefined ? true : Boolean(rawPublic)
  }

  if (!partial || 'usageScope' in body || 'usage_scope' in body) {
    const rawScope = body.usageScope !== undefined ? body.usageScope : body.usage_scope
    const scope: TagUsageScope = rawScope === 'everyone' ? 'everyone' : 'owner_only'
    out.usage_scope = scope
  }

  if (out.is_public === false) {
    out.usage_scope = 'owner_only'
  }

  return { ok: true, data: out }
}

function escapePostgrestIlike(value: string): string {
  return value.replace(/[%_,()]/g, (ch) => `\\${ch}`)
}

/**
 * Counts how many visible non-missed days match each resolved tag slug for the viewer,
 * strictly enforcing blocks, profile privacy, day/item visibility, and owner_only tag scope.
 */
async function countVisiblePostsForTags(
  supabase: SupabaseClient,
  tagBySlug: Map<string, Record<string, unknown>>,
  viewerId: string | null,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  const slugs = Array.from(tagBySlug.keys()).slice(0, MAX_TAGS_PER_BATCH)
  if (slugs.length === 0) return counts

  for (const s of slugs) counts.set(s, 0)

  try {
    const [blocksOut, blocksIn, friendshipsRes] = await Promise.all([
      viewerId
        ? supabase.from('blocks').select('blocked_id').eq('blocker_id', viewerId)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      viewerId
        ? supabase.from('blocks').select('blocker_id').eq('blocked_id', viewerId)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      viewerId
        ? supabase
            .from('friendships')
            .select('user_id, friend_id')
            .eq('status', 'accepted')
            .or(`user_id.eq.${viewerId},friend_id.eq.${viewerId}`)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ])

    const blockedSet = new Set<string>()
    for (const r of blocksOut.data || []) blockedSet.add(String(r.blocked_id))
    for (const r of blocksIn.data || []) blockedSet.add(String(r.blocker_id))

    const mutualFriendSet = new Set<string>()
    for (const r of friendshipsRes.data || []) {
      const uid = String(r.user_id)
      const fid = String(r.friend_id)
      const other = uid === viewerId ? fid : uid
      if (other && !blockedSet.has(other)) mutualFriendSet.add(other)
    }

    const patternClauses = slugs.map((s) => `text.ilike.%#${escapePostgrestIlike(s)}%`).join(',')
    const titleClauses = slugs.map((s) => `title.ilike.%#${escapePostgrestIlike(s)}%`).join(',')

    const [pridesRes, gratsRes, titleDaysRes] = await Promise.all([
      supabase
        .from('prides')
        .select('user_id, day_client_id, text, visibility')
        .or(patternClauses)
        .limit(400),
      supabase
        .from('gratitudes')
        .select('user_id, day_client_id, text, visibility')
        .or(patternClauses)
        .limit(400),
      supabase
        .from('days')
        .select('id, user_id, client_id, day_number, title, visibility, status')
        .or(titleClauses)
        .neq('status', 'missed')
        .limit(200),
    ])

    const candidateUserClientPairs = new Set<string>()
    const candidateUsers = new Set<string>()
    const dayMap = new Map<string, Record<string, unknown>>()

    const collectDayKey = (uid: string, clientId: string) => {
      if (!uid || !clientId || blockedSet.has(uid)) return
      candidateUsers.add(uid)
      candidateUserClientPairs.add(`${uid}:${clientId}`)
    }

    for (const p of pridesRes.data || []) {
      collectDayKey(String(p.user_id), String(p.day_client_id || ''))
    }
    for (const g of gratsRes.data || []) {
      collectDayKey(String(g.user_id), String(g.day_client_id || ''))
    }
    for (const d of titleDaysRes.data || []) {
      const uid = String(d.user_id)
      if (!uid || blockedSet.has(uid)) continue
      candidateUsers.add(uid)
      const clientId = String(d.client_id || d.day_number || '')
      if (clientId) {
        dayMap.set(`${uid}:${clientId}`, d)
      }
      if (d.day_number != null) {
        dayMap.set(`${uid}:${String(d.day_number)}`, d)
      }
    }

    const missingUsersForDays = new Set<string>()
    const missingClientIds = new Set<string>()
    for (const key of candidateUserClientPairs) {
      if (!dayMap.has(key)) {
        const [uid, cid] = key.split(':')
        if (uid && cid) {
          missingUsersForDays.add(uid)
          missingClientIds.add(cid)
        }
      }
    }

    const userIdsAll = Array.from(candidateUsers)
    const [profilesRes, extraDaysRes] = await Promise.all([
      userIdsAll.length > 0
        ? supabase
            .from('profiles')
            .select('id, is_anonymous, privacy, default_visibility, default_day_visibility')
            .in('id', userIdsAll)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      missingUsersForDays.size > 0 && missingClientIds.size > 0
        ? supabase
            .from('days')
            .select('id, user_id, client_id, day_number, title, visibility, status')
            .in('user_id', Array.from(missingUsersForDays))
            .in('client_id', Array.from(missingClientIds))
            .neq('status', 'missed')
            .limit(400)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ])

    const profileMap = new Map<string, Record<string, unknown>>()
    for (const prof of profilesRes.data || []) {
      profileMap.set(String(prof.id), prof)
    }
    for (const d of extraDaysRes.data || []) {
      const uid = String(d.user_id)
      const clientId = String(d.client_id || d.day_number || '')
      if (clientId) dayMap.set(`${uid}:${clientId}`, d)
      if (d.day_number != null) dayMap.set(`${uid}:${String(d.day_number)}`, d)
    }

    const slugDaySet = new Map<string, Set<string>>()
    for (const s of slugs) slugDaySet.set(s, new Set())

    const recordMatch = (
      authorId: string,
      dayKeySuffix: string,
      itemVisibility: string | null | undefined,
      text: string,
    ) => {
      if (!authorId || !dayKeySuffix || blockedSet.has(authorId)) return
      const dayRow = dayMap.get(`${authorId}:${dayKeySuffix}`)
      if (!dayRow || dayRow.status === 'missed') return
      const isOwner = Boolean(viewerId && authorId === viewerId)
      const isMutual = mutualFriendSet.has(authorId)
      const authorProf = profileMap.get(authorId)

      if (
        !isOwner &&
        authorProf &&
        isProfilePrivateForViewer({
          viewerId,
          targetProfile: authorProf,
          isMutualFriend: isMutual,
        }) &&
        dayRow.visibility !== 'public'
      ) {
        return
      }

      if (
        !canViewerSeeExploreDay({
          dayUserId: authorId,
          dayVisibility: String(dayRow.visibility || 'private'),
          viewerId,
          scope: 'all',
          mutualFriendIds: mutualFriendSet,
          blockedIds: blockedSet,
        })
      ) {
        return
      }

      if (
        !canViewerSeeExploreChildItem({
          dayUserId: authorId,
          itemVisibility: String(itemVisibility || dayRow.visibility || 'private'),
          viewerId,
          mutualFriendIds: mutualFriendSet,
        })
      ) {
        return
      }

      const foundSlugs = extractTagSlugs(text, MAX_TAGS_PER_BATCH)
      const uniqueDayId = `${authorId}:${String(dayRow.client_id || dayRow.id || dayKeySuffix)}`
      for (const s of foundSlugs) {
        const tagRow = tagBySlug.get(s)
        if (!tagRow) continue
        if (tagRow.usage_scope === 'owner_only' && String(tagRow.owner_id) !== authorId) {
          continue
        }
        slugDaySet.get(s)?.add(uniqueDayId)
      }
    }

    for (const p of pridesRes.data || []) {
      recordMatch(
        String(p.user_id),
        String(p.day_client_id || ''),
        p.visibility as string | null,
        String(p.text || ''),
      )
    }
    for (const g of gratsRes.data || []) {
      recordMatch(
        String(g.user_id),
        String(g.day_client_id || ''),
        g.visibility as string | null,
        String(g.text || ''),
      )
    }
    for (const d of titleDaysRes.data || []) {
      recordMatch(
        String(d.user_id),
        String(d.client_id || d.day_number || ''),
        d.visibility as string | null,
        String(d.title || ''),
      )
    }

    for (const [slug, dayIds] of slugDaySet.entries()) {
      counts.set(slug, dayIds.size)
    }
  } catch {
    // Non-fatal fallback: return zero counts rather than failing tag resolution
  }

  return counts
}

export async function resolveTagsBatch(
  supabase: SupabaseClient,
  slugs: string[],
  viewerId: string | null,
  options: { withCounts?: boolean } = {},
): Promise<Record<string, WinlogTag | null>> {
  const normalized = Array.from(
    new Set(slugs.map((s) => normalizeTagSlug(s)).filter(Boolean)),
  ).slice(0, MAX_TAGS_PER_BATCH)

  const out: Record<string, WinlogTag | null> = {}
  for (const s of normalized) out[s] = null
  if (normalized.length === 0) return out

  const filterClause = viewerId
    ? `is_public.eq.true,owner_id.eq.${viewerId}`
    : 'is_public.eq.true'

  const { data: rows, error } = await supabase
    .from('winlog_tags')
    .select(TAG_SELECT_COLUMNS)
    .in('slug_normalized', normalized)
    .or(filterClause)

  if (error || !rows || rows.length === 0) return out

  // Choose public tag, or owner's own private/public tag if matching viewerId
  const chosenBySlug = new Map<string, Record<string, unknown>>()
  for (const row of rows as Array<Record<string, unknown>>) {
    if (!canViewerReadTagRow(row, viewerId)) continue
    const key = normalizeTagSlug(String(row.slug_normalized || row.slug || ''))
    if (!key) continue
    const existing = chosenBySlug.get(key)
    const isMine = Boolean(viewerId && String(row.owner_id) === viewerId)
    if (!existing) {
      chosenBySlug.set(key, row)
    } else if (row.is_public === true && existing.is_public !== true && !isMine) {
      chosenBySlug.set(key, row)
    } else if (isMine && row.is_public === true) {
      chosenBySlug.set(key, row)
    }
  }

  const chosenList = Array.from(chosenBySlug.values())
  const countsMap =
    options.withCounts && chosenList.length > 0
      ? await countVisiblePostsForTags(supabase, chosenBySlug, viewerId)
      : undefined

  const hydrated = await hydrateTagRows(supabase, chosenList, viewerId, countsMap)
  for (const tag of hydrated) {
    out[tag.slugNormalized] = tag
  }
  return out
}
