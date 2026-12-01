import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getServerSupabase } from '@/lib/supabase/server'
import { findFounderProfile } from '@/lib/server/founder'
import { sendTelegramPush } from '@/lib/server/telegram'
import {
  PRIDAY_SUPPORT_CUSTOM_REPLY,
  PRIDAY_WELCOME_TEXT,
  matchPridayQuickAction,
  shouldSendSupportAutoReply,
} from '@/lib/ogonek/priday-system-chat'

async function getAuthenticatedUserId(request: Request): Promise<string | null> {
  const authHeader = request.headers.get('authorization') || ''
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null

  try {
    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await authClient.auth.getUser(token)
    if (!error && data?.user?.id) return data.user.id
  } catch {}
  return null
}

export async function GET(request: Request) {
  const userId = await getAuthenticatedUserId(request)
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Database unavailable' }, { status: 503 })
  }

  const collected: any[] = []

  try {
    const { data: rows, error } = await supabase
      .from('priday_messages')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
    if (!error && Array.isArray(rows)) {
      collected.push(...rows)
    }
  } catch {}

  try {
    const { data: notifRows, error: nErr } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .in('type', [
        'priday_follow',
        'priday_mutual',
        'priday_support_user',
        'priday_support_reply',
        'priday_milestone',
      ])
      .order('created_at', { ascending: true })
    if (!nErr && Array.isArray(notifRows)) {
      collected.push(...notifRows)
    }
  } catch {}

  return NextResponse.json({ ok: true, messages: collected })
}

export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId(request)
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }

  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 32768) : ''
  const actionId = typeof body?.actionId === 'string' ? body.actionId : null
  const clientId = typeof body?.clientId === 'string' ? body.clientId.slice(0, 160) : null
  const rawMedia = body?.media && typeof body.media === 'object' && typeof body.media.url === 'string' ? body.media : null
  const rawAttachments = Array.isArray(body?.attachments)
    ? body.attachments.filter((item: any) => item && typeof item === 'object' && typeof item.url === 'string' && item.url.trim())
    : []
  const rawMediaUrl =
    typeof body?.mediaUrl === 'string' && body.mediaUrl.trim()
      ? body.mediaUrl.trim().slice(0, 4096)
      : typeof body?.media_url === 'string' && body.media_url.trim()
      ? body.media_url.trim().slice(0, 4096)
      : rawMedia?.url?.slice(0, 4096) || rawAttachments[0]?.url?.slice(0, 4096) || null
  const cardAttachment = body?.attachment && typeof body.attachment === 'object' ? body.attachment : null

  if (!text && !actionId && !rawMedia && !rawMediaUrl && rawAttachments.length === 0 && !cardAttachment) {
    return NextResponse.json({ ok: false, error: 'Message text or media is required' }, { status: 400 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Database unavailable' }, { status: 503 })
  }

  const matched = matchPridayQuickAction(text)
  const replyText = matched ? matched.replyText : PRIDAY_SUPPORT_CUSTOM_REPLY
  const isSupport = !matched || Boolean(matched.isSupport)
  const nowISO = new Date().toISOString()
  const replyISO = new Date(Date.now() + 50).toISOString()

  if (body?.seedWelcome) {
    try {
      await supabase.from('priday_messages').insert({
        user_id: userId,
        sender: 'priday',
        kind: 'welcome',
        body: PRIDAY_WELCOME_TEXT,
        is_read: true,
        founder_read: true,
        created_at: nowISO,
      })
    } catch {}
    return NextResponse.json({ ok: true })
  }

  // Проверяем 10-минутный cooldown на автоответ поддержки, чтобы серия сообщений не спамила ответами
  let shouldAutoReply = true
  if (isSupport && (!matched || matched.id === 'support')) {
    try {
      const { data: recentReplies } = await supabase
        .from('priday_messages')
        .select('id, sender, kind, created_at')
        .eq('user_id', userId)
        .eq('sender', 'priday')
        .eq('kind', 'support_reply')
        .order('created_at', { ascending: false })
        .limit(5)

      shouldAutoReply = shouldSendSupportAutoReply(recentReplies || [])
    } catch {
      shouldAutoReply = true
    }
  }

  const normalizedMedia =
    rawMedia ||
    rawAttachments[0] ||
    (rawMediaUrl ? { type: 'image', url: rawMediaUrl, name: 'Фото' } : null)
  const normalizedAttachments =
    rawAttachments.length > 0 ? rawAttachments : normalizedMedia ? [normalizedMedia] : undefined

  const userMeta: Record<string, any> = {
    actionId: matched?.id || actionId || 'custom',
    ...(clientId ? { clientId } : {}),
    ...(normalizedMedia ? { media: normalizedMedia } : {}),
    ...(rawMediaUrl ? { media_url: rawMediaUrl } : {}),
    ...(normalizedAttachments ? { attachments: normalizedAttachments } : {}),
    ...(cardAttachment ? { attachment: cardAttachment } : {}),
  }

  const replyMeta: Record<string, any> = {
    actionId: matched?.id || actionId || 'custom',
    ...(isSupport ? { isAutoReply: true } : {}),
  }

  let persisted = false
  let userMessageId: string | null = null
  let replyMessageId: string | null = null

  try {
    const { data: insertedUserMsg, error: userInsertErr } = await supabase
      .from('priday_messages')
      .insert({
        user_id: userId,
        sender: 'user',
        kind: isSupport ? 'support_user' : 'canned',
        body: text,
        is_read: true, // Не раздуваем unread-бейдж у самого отправителя
        founder_read: !isSupport,
        meta: userMeta,
        metadata: userMeta,
        created_at: nowISO,
      })
      .select('id')
      .single()

    if (!userInsertErr && insertedUserMsg?.id) {
      userMessageId = String(insertedUserMsg.id)
      persisted = true
    }

    if (shouldAutoReply) {
      const { data: insertedReply, error: replyInsertErr } = await supabase
        .from('priday_messages')
        .insert({
          user_id: userId,
          sender: 'priday',
          kind: isSupport ? 'support_reply' : 'canned',
          body: replyText,
          is_read: true,
          founder_read: true,
          meta: replyMeta,
          metadata: replyMeta,
          created_at: replyISO,
        })
        .select('id')
        .single()

      if (!replyInsertErr && insertedReply?.id) {
        replyMessageId = String(insertedReply.id)
        persisted = true
      }
    }
  } catch {}

  if (!persisted && isSupport) {
    try {
      const fallbackRows: Array<Record<string, any>> = [
        {
          user_id: userId,
          type: 'priday_support_user',
          title: 'Обращение в поддержку Winlog',
          body: text,
          data: {
            source: 'priday_chat',
            kind: 'support_user',
            ...userMeta,
          },
          payload: {
            source: 'priday_chat',
            kind: 'support_user',
            ...userMeta,
          },
          is_read: true,
          created_at: nowISO,
        },
      ]
      if (shouldAutoReply) {
        fallbackRows.push({
          user_id: userId,
          type: 'priday_support_reply',
          title: 'Winlog',
          body: replyText,
          data: { source: 'priday_chat', kind: 'support_reply', ...replyMeta },
          payload: { source: 'priday_chat', kind: 'support_reply', ...replyMeta },
          is_read: true,
          created_at: replyISO,
        })
      }
      const { error: notifErr } = await supabase.from('notifications').insert(fallbackRows)
      if (!notifErr) persisted = true
    } catch {}
  }

  // Доставляем уведомление основателю @cernavation (+ опциональный Telegram push)
  if (isSupport) {
    try {
      const [senderProfRes, founderProf] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, username, display_name, avatar_url, avatar_image')
          .eq('id', userId)
          .maybeSingle(),
        findFounderProfile(supabase),
      ])

      if (founderProf?.id && founderProf.id !== userId) {
        const senderProf = senderProfRes?.data as Record<string, any> | null
        const senderUsername =
          typeof senderProf?.username === 'string' && senderProf.username.trim()
            ? senderProf.username.trim()
            : 'user'
        const senderDisplayName =
          typeof senderProf?.display_name === 'string' && senderProf.display_name.trim()
            ? senderProf.display_name.trim()
            : `@${senderUsername}`

        const preview = text
          ? text.slice(0, 140)
          : normalizedMedia
            ? '📎 Отправил(а) вложение в чат Winlog'
            : 'Новое обращение в чат Winlog'

        const inboxPayload = {
          source: 'support_inbox',
          fromUserId: userId,
          fromUsername: senderUsername,
          fromDisplayName: senderDisplayName,
          fromAvatarUrl: senderProf?.avatar_image || senderProf?.avatar_url || null,
          pridayMessageId: userMessageId,
          hasMedia: Boolean(normalizedMedia),
          previewText: preview,
          url: '/messages/winlog?tab=inbox',
        }

        await supabase.from('notifications').insert({
          user_id: founderProf.id,
          type: 'support_inbox',
          title: `Новое сообщение в Winlog от ${senderDisplayName} (@${senderUsername})`,
          body: preview,
          data: inboxPayload,
          payload: inboxPayload,
          is_read: false,
          created_at: nowISO,
        })

        // Неблокирующий push в Telegram основателю (если настроен TELEGRAM_BOT_TOKEN)
        void sendTelegramPush(
          founderProf.telegram_chat_id,
          `💬 Новое обращение в Winlog от ${senderDisplayName} (@${senderUsername}):\n\n${preview}`,
        )
      }
    } catch {
      // Notification failure must never break chat persistence
    }
  }

  return NextResponse.json({
    ok: true,
    persisted,
    isSupport,
    autoReplied: shouldAutoReply,
    replyText: shouldAutoReply ? replyText : null,
    userMessageId,
    replyMessageId,
  })
}
