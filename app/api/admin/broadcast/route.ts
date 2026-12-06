import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeFounder } from '@/lib/server/founder'
import { runAfterResponse } from '@/lib/server/after-response'
import { sanitizeTelegramSnippet } from '@/lib/server/telegram'
import { notifyUsersBatchInTelegram } from '@/lib/server/telegram-notify'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function countAllProfiles(supabase: SupabaseClient): Promise<number> {
  try {
    const { count } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
    return typeof count === 'number' ? count : 0
  } catch {
    return 0
  }
}

export async function GET(request: Request) {
  const auth = await authorizeFounder(request)
  if (!auth.ok) return auth.response

  const totalUsers = await countAllProfiles(auth.supabase)
  return NextResponse.json({
    ok: true,
    totalUsers,
  })
}

export async function POST(request: Request) {
  const auth = await authorizeFounder(request)
  if (!auth.ok) return auth.response

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Некорректный JSON' }, { status: 400 })
  }

  const rawText = typeof body?.text === 'string' ? body.text.trim() : ''
  const rawAttachments = Array.isArray(body?.attachments)
    ? body.attachments.filter(
        (item: any) =>
          item &&
          typeof item === 'object' &&
          typeof item.url === 'string' &&
          (/^https?:\/\//i.test(item.url.trim()) || item.url.trim().startsWith('/'))
      )
    : []
  const rawMediaUrl =
    typeof body?.mediaUrl === 'string'
      ? body.mediaUrl.trim()
      : typeof body?.media_url === 'string'
        ? body.media_url.trim()
        : rawAttachments[0]?.url?.trim() || ''

  if (rawMediaUrl && (/^data:/i.test(rawMediaUrl) || /^blob:/i.test(rawMediaUrl))) {
    return NextResponse.json(
      { ok: false, error: 'Изображение ещё загружается или имеет неподдерживаемый формат' },
      { status: 400 }
    )
  }

  const cleanText = rawText.slice(0, 32768)
  const cleanMediaUrl =
    rawMediaUrl && (/^https?:\/\//i.test(rawMediaUrl) || rawMediaUrl.startsWith('/'))
      ? rawMediaUrl.slice(0, 4096)
      : null
  const cleanAttachments =
    rawAttachments.length > 0
      ? rawAttachments.map((a: any) => ({
          type: a.type || 'image',
          url: String(a.url).trim().slice(0, 4096),
          ...(a.name ? { name: String(a.name).slice(0, 200) } : {}),
          ...(typeof a.sizeBytes === 'number' ? { sizeBytes: a.sizeBytes } : {}),
        }))
      : null

  if (!cleanText && !cleanMediaUrl) {
    return NextResponse.json(
      { ok: false, error: 'Введите текст объявления или прикрепите изображение' },
      { status: 400 }
    )
  }

  let { data: inserted, error: insertErr } = await auth.supabase
    .from('official_broadcasts')
    .insert({
      author_id: auth.userId,
      text: cleanText,
      media_url: cleanMediaUrl,
    })
    .select('id, author_id, text, media_url, created_at')
    .single()

  if (insertErr && auth.supabase !== auth.userClient) {
    const retryRes = await auth.userClient
      .from('official_broadcasts')
      .insert({
        author_id: auth.userId,
        text: cleanText,
        media_url: cleanMediaUrl,
      })
      .select('id, author_id, text, media_url, created_at')
      .single()
    if (!retryRes.error && retryRes.data) {
      inserted = retryRes.data
      insertErr = null
    }
  }

  if (insertErr || !inserted) {
    return NextResponse.json(
      { ok: false, error: insertErr?.message || 'Не удалось сохранить рассылку' },
      { status: 500 }
    )
  }

  try {
    await auth.supabase
      .from('profiles')
      .update({ last_read_official_at: inserted.created_at })
      .eq('id', auth.userId)
  } catch {}

  const totalUsers = await countAllProfiles(auth.supabase)

  runAfterResponse(async () => {
    try {
      const { data: recipients } = await auth.supabase
        .from('profiles')
        .select('id, username, display_name, telegram_chat_id, telegram_prefs, timezone, last_seen_at, privacy')
        .not('telegram_chat_id', 'is', null)

      if (!Array.isArray(recipients) || recipients.length === 0) return
      const newsSnippet = cleanText
        ? sanitizeTelegramSnippet(cleanText, 240)
        : 'Новое объявление от команды Winlog'

      await notifyUsersBatchInTelegram(
        recipients.map((rec: any) => ({
          targetUserId: String(rec.id),
          eventType: 'officialNews' as const,
          payload: {
            skipBlockCheck: true,
            recipientProfile: rec,
            text: `✦ <b>Новости Winlog</b>\n\n${newsSnippet}`,
            url: '/messages/winlog',
            buttonLabel: 'Открыть в Winlog ↗',
          },
        })),
        { supabase: auth.supabase },
        { batchSize: 20, delayMs: 350 },
      )
    } catch {}
  })

  return NextResponse.json({
    ok: true,
    broadcast: {
      ...inserted,
      ...(cleanAttachments ? { attachments: cleanAttachments } : {}),
    },
    totalUsers,
  })
}

export async function DELETE(request: Request) {
  const auth = await authorizeFounder(request)
  if (!auth.ok) return auth.response

  const { searchParams } = new URL(request.url)
  let broadcastId = (searchParams.get('id') || '').trim()
  if (!broadcastId) {
    try {
      const json = await request.json()
      broadcastId = String(json?.id || '').trim()
    } catch {}
  }

  if (!broadcastId || !UUID_REGEX.test(broadcastId)) {
    return NextResponse.json({ ok: false, error: 'Некорректный ID рассылки' }, { status: 400 })
  }

  const { error } = await auth.supabase
    .from('official_broadcasts')
    .delete()
    .eq('id', broadcastId)

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, deletedId: broadcastId })
}
