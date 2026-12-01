import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import {
  hydrateTagRows,
  isValidUuid,
  parseTagBodyForSave,
  TAG_SELECT_COLUMNS,
} from '@/lib/server/tags'

export const dynamic = 'force-dynamic'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getAuthenticatedUser(request)
  if (!user) {
    return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 })
  }

  const { id } = await context.params
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: 'Некорректный ID тега' }, { status: 400 })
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

  const { data: existing, error: fetchErr } = await supabase
    .from('winlog_tags')
    .select(TAG_SELECT_COLUMNS)
    .eq('id', id)
    .maybeSingle()

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 400 })
  }
  if (!existing) {
    return NextResponse.json({ error: 'Тег не найден' }, { status: 404 })
  }
  if (String(existing.owner_id) !== user.userId) {
    return NextResponse.json({ error: 'Можно редактировать только свои теги' }, { status: 403 })
  }

  const parsed = parseTagBodyForSave(body, { partial: true })
  if (!parsed.ok || !parsed.data) {
    return NextResponse.json({ error: parsed.error || 'Некорректные данные тега' }, { status: 400 })
  }

  const nextData = parsed.data
  const nextSlugNormalized =
    nextData.slug_normalized ?? String(existing.slug_normalized)
  const nextIsPublic =
    nextData.is_public !== undefined ? nextData.is_public : Boolean(existing.is_public)

  if (!nextIsPublic) {
    nextData.usage_scope = 'owner_only'
  }

  if (nextSlugNormalized !== String(existing.slug_normalized)) {
    const { data: ownDup } = await supabase
      .from('winlog_tags')
      .select('id')
      .eq('owner_id', user.userId)
      .eq('slug_normalized', nextSlugNormalized)
      .neq('id', id)
      .maybeSingle()
    if (ownDup) {
      return NextResponse.json(
        { error: `У тебя уже есть тег #${nextSlugNormalized}` },
        { status: 409 },
      )
    }
  }

  if (nextIsPublic) {
    const { data: pubDup } = await supabase
      .from('winlog_tags')
      .select('id, owner_id')
      .eq('slug_normalized', nextSlugNormalized)
      .eq('is_public', true)
      .neq('id', id)
      .maybeSingle()
    if (pubDup && String(pubDup.owner_id) !== user.userId) {
      return NextResponse.json(
        { error: `Публичный #${nextSlugNormalized} уже занят другим проектом` },
        { status: 409 },
      )
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from('winlog_tags')
    .update({
      ...nextData,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('owner_id', user.userId)
    .select(TAG_SELECT_COLUMNS)
    .single()

  if (updateErr) {
    if (updateErr.code === '23505') {
      return NextResponse.json(
        { error: `Тег #${nextSlugNormalized} уже занят` },
        { status: 409 },
      )
    }
    return NextResponse.json({ error: updateErr.message }, { status: 400 })
  }

  const [tag] = await hydrateTagRows(
    supabase,
    [updated as Record<string, unknown>],
    user.userId,
  )
  return NextResponse.json({ tag })
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getAuthenticatedUser(request)
  if (!user) {
    return NextResponse.json({ error: 'Требуется авторизация' }, { status: 401 })
  }

  const { id } = await context.params
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: 'Некорректный ID тега' }, { status: 400 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ error: 'Сервис недоступен' }, { status: 503 })
  }

  const { data: existing } = await supabase
    .from('winlog_tags')
    .select('id, owner_id')
    .eq('id', id)
    .maybeSingle()

  if (!existing) {
    return NextResponse.json({ error: 'Тег не найден' }, { status: 404 })
  }
  if (String(existing.owner_id) !== user.userId) {
    return NextResponse.json({ error: 'Можно удалить только свой тег' }, { status: 403 })
  }

  const { error: deleteErr } = await supabase
    .from('winlog_tags')
    .delete()
    .eq('id', id)
    .eq('owner_id', user.userId)

  if (deleteErr) {
    return NextResponse.json({ error: deleteErr.message }, { status: 400 })
  }

  return NextResponse.json({ ok: true })
}
