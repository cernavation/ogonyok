import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { runAfterResponse } from '@/lib/server/after-response'
import { escapeTelegramHtml } from '@/lib/server/telegram'
import { notifyUsersBatchInTelegram } from '@/lib/server/telegram-notify'
import { canViewerUseTagRow, TAG_SELECT_COLUMNS } from '@/lib/server/tags'
import { isValidTagSlug, MAX_TAGS_PER_BATCH, normalizeTagSlug } from '@/lib/ogonek/tags'
import { normalizeVisibility } from '@/lib/ogonek/visibility'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request)
  if (!user) {
    return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: true, touchedCount: 0 })
  }

  let body: {
    slugs?: unknown
    notifiableSlugs?: unknown
    visibility?: string
    groupId?: string | null
  } = {}
  try {
    body = (await request.json()) as {
      slugs?: unknown
      notifiableSlugs?: unknown
      visibility?: string
      groupId?: string | null
    }
  } catch {
    return NextResponse.json({ error: 'Некорректное тело запроса' }, { status: 400 })
  }

  const slugs = Array.isArray(body.slugs)
    ? Array.from(
        new Set(
          body.slugs
            .filter((s): s is string => typeof s === 'string')
            .map((s) => normalizeTagSlug(s))
            .filter((s) => isValidTagSlug(s)),
        ),
      ).slice(0, MAX_TAGS_PER_BATCH)
    : []

  if (slugs.length === 0) {
    return NextResponse.json({ ok: true, touchedCount: 0 })
  }

  const filterClause = `is_public.eq.true,owner_id.eq.${user.userId}`
  const { data: tagRows } = await supabase
    .from('winlog_tags')
    .select(TAG_SELECT_COLUMNS)
    .in('slug_normalized', slugs)
    .or(filterClause)

  const usableTags = ((tagRows || []) as Array<Record<string, unknown>>).filter((r) =>
    canViewerUseTagRow(r, user.userId),
  )

  if (usableTags.length === 0) {
    return NextResponse.json({ ok: true, touchedCount: 0 })
  }

  const nowIso = new Date().toISOString()
  const usableIds = usableTags.map((t) => String(t.id))
  const { data: existingUsages } = await supabase
    .from('winlog_tag_usages')
    .select('tag_id, used_count')
    .eq('user_id', user.userId)
    .in('tag_id', usableIds)

  const countByTagId = new Map<string, number>()
  for (const row of existingUsages || []) {
    countByTagId.set(String(row.tag_id), Number(row.used_count) || 0)
  }

  const upsertRows = usableTags.map((tag) => {
    const tagId = String(tag.id)
    return {
      user_id: user.userId,
      tag_id: tagId,
      used_count: (countByTagId.get(tagId) || 0) + 1,
      last_used_at: nowIso,
    }
  })

  await supabase
    .from('winlog_tag_usages')
    .upsert(upsertRows, { onConflict: 'user_id,tag_id' })

  await Promise.all(
    usableTags.map((tag) =>
      supabase
        .from('winlog_tags')
        .update({
          usage_count: (Number(tag.usage_count) || 0) + 1,
          last_used_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', String(tag.id)),
    ),
  )

  const visibility = body.visibility ? normalizeVisibility(body.visibility) : 'private'
  const groupId = typeof body.groupId === 'string' && UUID_REGEX.test(body.groupId) ? body.groupId : null
  const notifiableSet = new Set(
    Array.isArray(body.notifiableSlugs)
      ? body.notifiableSlugs
          .filter((s): s is string => typeof s === 'string')
          .map((s) => normalizeTagSlug(s))
          .filter((s) => isValidTagSlug(s))
      : [],
  )

  const foreignUsedTags = usableTags.filter((tag) => {
    const ownerId = String(tag.owner_id || '')
    const slug = normalizeTagSlug(String(tag.slug_normalized || tag.slug || ''))
    return (
      ownerId &&
      ownerId !== user.userId &&
      UUID_REGEX.test(ownerId) &&
      slug &&
      notifiableSet.has(slug)
    )
  })

  if (visibility !== 'private' && foreignUsedTags.length > 0) {
    runAfterResponse(async () => {
      const ownerIds = Array.from(new Set(foreignUsedTags.map((t) => String(t.owner_id))))
      const [{ data: actorProf }, followingRes, followerRes, legacyRes, groupMembersRes] =
        await Promise.all([
          supabase
            .from('profiles')
            .select('id, username, display_name')
            .eq('id', user.userId)
            .maybeSingle(),
          visibility === 'friends'
            ? supabase
                .from('follows')
                .select('following_id')
                .eq('follower_id', user.userId)
                .in('following_id', ownerIds)
            : Promise.resolve({ data: [] as any[] }),
          visibility === 'friends'
            ? supabase
                .from('follows')
                .select('follower_id')
                .eq('following_id', user.userId)
                .in('follower_id', ownerIds)
            : Promise.resolve({ data: [] as any[] }),
          visibility === 'friends'
            ? supabase
                .from('friendships')
                .select('user_id, friend_id')
                .eq('status', 'accepted')
                .or(`user_id.eq.${user.userId},friend_id.eq.${user.userId}`)
            : Promise.resolve({ data: [] as any[] }),
          visibility === 'group' && groupId
            ? supabase
                .from('chat_group_members')
                .select('user_id')
                .eq('group_id', groupId)
                .in('user_id', ownerIds)
            : Promise.resolve({ data: [] as any[] }),
        ])

      const allowedOwners = new Set<string>()
      if (visibility === 'public') {
        for (const oid of ownerIds) allowedOwners.add(oid)
      } else if (visibility === 'friends') {
        const followingSet = new Set((followingRes.data || []).map((r: any) => String(r.following_id)))
        const followerSet = new Set((followerRes.data || []).map((r: any) => String(r.follower_id)))
        for (const oid of ownerIds) {
          if (followingSet.has(oid) && followerSet.has(oid)) allowedOwners.add(oid)
        }
        for (const f of legacyRes.data || []) {
          const peer = String(f.user_id === user.userId ? f.friend_id : f.user_id)
          if (ownerIds.includes(peer)) allowedOwners.add(peer)
        }
      } else if (visibility === 'group' && groupId) {
        for (const m of groupMembersRes.data || []) {
          allowedOwners.add(String(m.user_id))
        }
      }

      if (allowedOwners.size === 0) return

      const actorName =
        String(actorProf?.display_name || '').trim() ||
        (actorProf?.username ? `@${actorProf.username}` : 'Участник Winlog')
      const safeActor = escapeTelegramHtml(actorName)

      const seenPairs = new Set<string>()
      const notifications: Array<{
        targetUserId: string
        eventType: 'tagUsage'
        payload: { actorUserId: string; text: string; url: string; buttonLabel: string }
      }> = []

      for (const tag of foreignUsedTags) {
        const ownerId = String(tag.owner_id)
        if (!allowedOwners.has(ownerId)) continue
        const slug = normalizeTagSlug(String(tag.slug_normalized || tag.slug || ''))
        const pairKey = `${ownerId}:${slug}`
        if (seenPairs.has(pairKey)) continue
        seenPairs.add(pairKey)
        notifications.push({
          targetUserId: ownerId,
          eventType: 'tagUsage',
          payload: {
            actorUserId: user.userId,
            text: `<b>${safeActor}</b> упомянул(а) твой тег #${escapeTelegramHtml(slug)}`,
            url: `/explore?q=${encodeURIComponent(`#${slug}`)}`,
            buttonLabel: 'Посмотреть ↗',
          },
        })
      }

      if (notifications.length > 0) {
        await notifyUsersBatchInTelegram(notifications, { supabase })
      }
    })
  }

  return NextResponse.json({ ok: true, touchedCount: usableTags.length })
}
