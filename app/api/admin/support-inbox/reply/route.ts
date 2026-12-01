import { NextResponse } from 'next/server'
import { authorizeFounder } from '@/lib/server/founder'
import { isSafeImageSrc, isSafeUrl } from '@/lib/ogonek/safe-url'
import type { ChatMessageMedia } from '@/lib/ogonek/types'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const auth = await authorizeFounder(request, {
    rateLimitKey: 'admin-support-inbox-reply',
    forbidMessage: 'Forbidden: только основатель @cernavation может отвечать от имени Winlog',
  })
  if (!auth.ok) return auth.response

  let body: Record<string, any> = {}
  try {
    body = (await request.json()) as Record<string, any>
  } catch {
    return NextResponse.json({ ok: false, error: 'Некорректный JSON' }, { status: 400 })
  }

  const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : ''
  if (!UUID_REGEX.test(targetUserId)) {
    return NextResponse.json({ ok: false, error: 'Некорректный получатель' }, { status: 400 })
  }

  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 8000) : ''
  const rawAttachments: ChatMessageMedia[] = Array.isArray(body?.attachments)
    ? body.attachments.filter((item: any) => {
        if (!item || typeof item !== 'object') return false
        const u = typeof item.url === 'string' ? item.url.trim() : ''
        return Boolean(u && (isSafeUrl(u) || isSafeImageSrc(u)) && !/^blob:/i.test(u) && !/^data:/i.test(u))
      })
    : []

  const rawMedia =
    body?.media &&
    typeof body.media === 'object' &&
    typeof body.media.url === 'string' &&
    (isSafeUrl(body.media.url) || isSafeImageSrc(body.media.url)) &&
    !/^blob:/i.test(body.media.url) &&
    !/^data:/i.test(body.media.url)
      ? body.media
      : null

  const normalizedMedia: ChatMessageMedia | null = rawAttachments[0] || rawMedia || null
  const normalizedAttachments =
    rawAttachments.length > 0 ? rawAttachments : normalizedMedia ? [normalizedMedia] : []
  const mediaUrl = normalizedMedia?.url || null

  if (!text && normalizedAttachments.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'Напиши ответ или прикрепи вложение' },
      { status: 400 },
    )
  }

  const nowISO = new Date().toISOString()
  const replyMeta: Record<string, any> = {
    actionId: 'founder_reply',
    founderId: auth.userId,
    founderUsername: 'cernavation',
    isAutoReply: false,
    ...(normalizedMedia ? { media: normalizedMedia } : {}),
    ...(mediaUrl ? { media_url: mediaUrl } : {}),
    ...(normalizedAttachments.length > 0 ? { attachments: normalizedAttachments } : {}),
  }

  try {
    const { data: insertedMsg, error: insertErr } = await auth.supabase
      .from('priday_messages')
      .insert({
        user_id: targetUserId,
        sender: 'priday',
        kind: 'support_reply',
        body: text,
        is_read: false, // Получатель увидит непрочитанный ответ Winlog
        founder_read: true,
        meta: replyMeta,
        metadata: replyMeta,
        created_at: nowISO,
      })
      .select('id, sender, kind, body, meta, metadata, is_read, founder_read, created_at')
      .single()

    if (insertErr) {
      return NextResponse.json({ ok: false, error: insertErr.message }, { status: 400 })
    }

    // Отмечаем входящие пользователя как прочитанные основателем
    await auth.supabase
      .from('priday_messages')
      .update({ founder_read: true })
      .eq('user_id', targetUserId)
      .eq('sender', 'user')
      .eq('founder_read', false)

    // Уведомляем пользователя через notifications (с привязкой pridayMessageId для дедупликации)
    const notifData = {
      source: 'priday_chat',
      kind: 'support_reply',
      pridayMessageId: insertedMsg?.id ? String(insertedMsg.id) : null,
      ...replyMeta,
    }
    await auth.supabase.from('notifications').insert({
      user_id: targetUserId,
      type: 'priday_support_reply',
      title: 'Ответ команды Winlog',
      body: text || '📎 Команда Winlog отправила вложение',
      data: notifData,
      payload: notifData,
      is_read: false,
      created_at: nowISO,
    })

    return NextResponse.json({
      ok: true,
      message: {
        id: String(insertedMsg?.id || ''),
        sender: 'priday',
        kind: 'support_reply',
        text,
        mediaUrl,
        attachments: normalizedAttachments,
        createdAtISO: String(insertedMsg?.created_at || nowISO),
        founderRead: true,
        isAutoReply: false,
      },
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Не удалось отправить ответ' },
      { status: 500 },
    )
  }
}
