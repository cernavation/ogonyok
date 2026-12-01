import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import {
  canViewerUseTagRow,
  hydrateTagRows,
  parseTagBodyForSave,
  TAG_SELECT_COLUMNS,
} from '@/lib/server/tags'
import { normalizeTagSlug, type WinlogTag } from '@/lib/ogonek/tags'

export const dynamic = 'force-dynamic'

function matchesQuery(tag: WinlogTag, cleanQuery: string): boolean {
  if (!cleanQuery) return true
  return (
    tag.slugNormalized.includes(cleanQuery) ||
    tag.displayName.toLowerCase().includes(cleanQuery) ||
    tag.description.toLowerCase().includes(cleanQuery) ||
    tag.location.toLowerCase().includes(cleanQuery)
  )
}

export async function GET(request: Request) {
  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ myTags: [], recentTags: [], publicTags: [] })
  }

  const url = new URL(request.url)
  const rawQ = url.searchParams.get('q') || ''
  const cleanQ = normalizeTagSlug(rawQ).toLowerCase()
  const authUser = await getAuthenticatedUser(request)
  const viewerId = authUser?.userId ?? null

  try {
    const [myRes, publicRes, usageRes] = await Promise.all([
      viewerId
        ? supabase
            .from('winlog_tags')
            .select(TAG_SELECT_COLUMNS)
            .eq('owner_id', viewerId)
            .order('last_used_at', { ascending: false, nullsFirst: false })
            .order('updated_at', { ascending: false })
            .limit(80)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      supabase
        .from('winlog_tags')
        .select(TAG_SELECT_COLUMNS)
        .eq('is_public', true)
        .eq('usage_scope', 'everyone')
        .order('usage_count', { ascending: false })
        .order('last_used_at', { ascending: false, nullsFirst: false })
        .limit(80),
      viewerId
        ? supabase
            .from('winlog_tag_usages')
            .select('tag_id, used_count, last_used_at')
            .eq('user_id', viewerId)
            .order('last_used_at', { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ])

    const recentTagIds = (usageRes.data || [])
      .map((u) => String(u.tag_id || ''))
      .filter(Boolean)

    const knownRowById = new Map<string, Record<string, unknown>>()
    for (const r of myRes.data || []) knownRowById.set(String(r.id), r)
    for (const r of publicRes.data || []) knownRowById.set(String(r.id), r)

    const missingRecentIds = recentTagIds.filter((id) => !knownRowById.has(id))
    if (missingRecentIds.length > 0) {
      const { data: extraRecentRows } = await supabase
        .from('winlog_tags')
        .select(TAG_SELECT_COLUMNS)
        .in('id', missingRecentIds)
      for (const r of extraRecentRows || []) {
        if (canViewerUseTagRow(r, viewerId)) {
          knownRowById.set(String(r.id), r)
        }
      }
    }

    const recentRows = recentTagIds
      .map((id) => knownRowById.get(id))
      .filter((r): r is Record<string, unknown> => Boolean(r && canViewerUseTagRow(r, viewerId)))

    const myRows = (myRes.data || []) as Array<Record<string, unknown>>
    const publicRows = (publicRes.data || []) as Array<Record<string, unknown>>

    const uniqueAllRows = Array.from(
      new Map([...myRows, ...recentRows, ...publicRows].map((r) => [String(r.id), r])).values(),
    )
    const hydratedAll = await hydrateTagRows(supabase, uniqueAllRows, viewerId)
    const hydratedById = new Map<string, WinlogTag>(hydratedAll.map((t) => [t.id, t]))

    const myTags = myRows
      .map((r) => hydratedById.get(String(r.id)))
      .filter((t): t is WinlogTag => Boolean(t && matchesQuery(t, cleanQ)))
      .sort((a, b) => {
        const aTime = a.userLastUsedAt || a.lastUsedAt || a.updatedAt || ''
        const bTime = b.userLastUsedAt || b.lastUsedAt || b.updatedAt || ''
        if (bTime !== aTime) return bTime.localeCompare(aTime)
        return (b.userUsedCount || b.usageCount) - (a.userUsedCount || a.usageCount)
      })

    const recentTags = recentRows
      .map((r) => hydratedById.get(String(r.id)))
      .filter((t): t is WinlogTag => Boolean(t && matchesQuery(t, cleanQ)))

    const publicTags = publicRows
      .map((r) => hydratedById.get(String(r.id)))
      .filter((t): t is WinlogTag => Boolean(t && matchesQuery(t, cleanQ)))

    return NextResponse.json({
      myTags,
      recentTags,
      publicTags,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Ошибка загрузки тегов' },
      { status: 500 },
    )
  }
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request)
  if (!user) {
    return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ error: 'Сервис недоступен' }, { status: 503 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Некорректное тело запроса' }, { status: 400 })
  }

  const parsed = parseTagBodyForSave(body, { partial: false })
  if (!parsed.ok || !parsed.data || !parsed.data.slug_normalized) {
    return NextResponse.json({ error: parsed.error || 'Некорректные данные тега' }, { status: 400 })
  }

  const payload = parsed.data

  try {
    const [ownExistingRes, publicExistingRes] = await Promise.all([
      supabase
        .from('winlog_tags')
        .select('id')
        .eq('owner_id', user.userId)
        .eq('slug_normalized', payload.slug_normalized)
        .maybeSingle(),
      payload.is_public !== false
        ? supabase
            .from('winlog_tags')
            .select('id, owner_id')
            .eq('slug_normalized', payload.slug_normalized)
            .eq('is_public', true)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ])

    if (ownExistingRes.data) {
      return NextResponse.json(
        { error: `У тебя уже создан тег #${payload.slug_normalized}` },
        { status: 409 },
      )
    }

    if (publicExistingRes.data && String(publicExistingRes.data.owner_id) !== user.userId) {
      return NextResponse.json(
        { error: `Публичный #${payload.slug_normalized} уже занят другим проектом` },
        { status: 409 },
      )
    }

    const nowIso = new Date().toISOString()
    const { data: inserted, error: insertErr } = await supabase
      .from('winlog_tags')
      .insert({
        owner_id: user.userId,
        slug: payload.slug,
        slug_normalized: payload.slug_normalized,
        display_name: payload.display_name,
        avatar_url: payload.avatar_url ?? null,
        description: payload.description ?? '',
        location: payload.location ?? '',
        links: payload.links ?? [],
        is_public: payload.is_public ?? true,
        usage_scope: payload.usage_scope ?? 'owner_only',
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select(TAG_SELECT_COLUMNS)
      .single()

    if (insertErr) {
      if (insertErr.code === '23505') {
        return NextResponse.json(
          { error: `Тег #${payload.slug_normalized} уже занят` },
          { status: 409 },
        )
      }
      return NextResponse.json({ error: insertErr.message }, { status: 400 })
    }

    const [tag] = await hydrateTagRows(
      supabase,
      [inserted as Record<string, unknown>],
      user.userId,
    )
    return NextResponse.json({ tag }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Не удалось создать тег' },
      { status: 500 },
    )
  }
}
