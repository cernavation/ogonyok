import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { canViewerUseTagRow, TAG_SELECT_COLUMNS } from '@/lib/server/tags'
import { isValidTagSlug, MAX_TAGS_PER_BATCH, normalizeTagSlug } from '@/lib/ogonek/tags'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request)
  if (!user) {
    return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: true, touchedCount: 0 })
  }

  let body: { slugs?: unknown } = {}
  try {
    body = (await request.json()) as { slugs?: unknown }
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

  return NextResponse.json({ ok: true, touchedCount: usableTags.length })
}
