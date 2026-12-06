import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit } from '@/lib/server/rate-limit'
import { runAfterResponse } from '@/lib/server/after-response'
import {
  extractDayNumberFromTarget,
  parsePostAuthorIdFromTarget,
} from '@/lib/ogonek/comments'
import {
  extractMentionUsernames,
  MAX_MENTIONS_PER_BATCH,
  normalizeMentionUsername,
} from '@/lib/ogonek/mentions'
import { escapeTelegramHtml, sanitizeTelegramSnippet } from '@/lib/server/telegram'
import { notifyUserInTelegram, notifyUsersBatchInTelegram } from '@/lib/server/telegram-notify'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function escapeIlike(val: string): string {
  return val.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request).catch(() => null)
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  const rl = await checkRateLimit('telegram-notify-event', user.userId, 60, 60_000)
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, error: 'Too Many Requests' }, { status: 429 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: true, queued: false })
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, any>
  const eventType = String(body.eventType || '').trim()
  const actorId = user.userId

  if (!['comments', 'reactions', 'directMessages', 'followers'].includes(eventType)) {
    return NextResponse.json({ ok: false, error: 'Unsupported eventType' }, { status: 400 })
  }

  runAfterResponse(async () => {
    const { data: actorProf } = await supabase
      .from('profiles')
      .select('id, username, display_name')
      .eq('id', actorId)
      .maybeSingle()

    const actorUsername = actorProf?.username ? String(actorProf.username).replace(/^@+/, '') : null
    const actorName =
      String(actorProf?.display_name || '').trim() ||
      (actorUsername ? `@${actorUsername}` : 'Участник Winlog')
    const safeActor = escapeTelegramHtml(actorName)

    if (eventType === 'directMessages') {
      const recipientId = String(body.recipientId || '').trim()
      if (!UUID_REGEX.test(recipientId) || recipientId === actorId) return

      const messageType = String(body.messageType || 'text')
      const rawPreview = String(body.previewText || '').trim()
      const preview =
        messageType === 'pride_card'
          ? 'Поделился(ась) записью дня'
          : rawPreview
          ? sanitizeTelegramSnippet(rawPreview, 140)
          : 'Отправил(а) медиафайл'

      const chatUrl = actorUsername
        ? `/messages/@${encodeURIComponent(actorUsername)}`
        : `/messages/${encodeURIComponent(actorId)}`

      await notifyUserInTelegram(
        recipientId,
        'directMessages',
        {
          actorUserId: actorId,
          text: `<b>${safeActor}</b> написал(а) тебе:\n\n«${preview}»`,
          url: chatUrl,
          buttonLabel: 'Ответить ↗',
        },
        { supabase },
      )
      return
    }

    if (eventType === 'followers') {
      const targetUserId = String(body.targetUserId || '').trim()
      if (!UUID_REGEX.test(targetUserId) || targetUserId === actorId) return

      const [{ data: followRow }, { data: reverseRow }] = await Promise.all([
        supabase
          .from('follows')
          .select('id')
          .eq('follower_id', actorId)
          .eq('following_id', targetUserId)
          .maybeSingle(),
        supabase
          .from('follows')
          .select('id')
          .eq('follower_id', targetUserId)
          .eq('following_id', actorId)
          .maybeSingle(),
      ])
      if (!followRow?.id) return

      const isMutual = Boolean(reverseRow?.id || body.isMutual)
      const profileUrl = actorUsername
        ? `/u/${encodeURIComponent(actorUsername)}`
        : `/u/${encodeURIComponent(actorId)}`

      const text = isMutual
        ? `Вы с <b>${safeActor}</b> теперь взаимные друзья в Winlog!`
        : `<b>${safeActor}</b> подписался(ась) на тебя в Winlog`

      await notifyUserInTelegram(
        targetUserId,
        'followers',
        {
          actorUserId: actorId,
          text,
          url: profileUrl,
          buttonLabel: 'Открыть профиль ↗',
        },
        { supabase },
      )
      return
    }

    if (eventType === 'reactions') {
      const targetKey = String(body.targetKey || '').trim()
      const commentId = typeof body.commentId === 'string' && UUID_REGEX.test(body.commentId) ? body.commentId : null
      const emojiId = String(body.emojiId || body.emoji || 'fire').trim()
      if (emojiId !== 'fire' && emojiId !== '🔥') return

      let recipientId =
        typeof body.postAuthorId === 'string' && UUID_REGEX.test(body.postAuthorId)
          ? body.postAuthorId
          : parsePostAuthorIdFromTarget(targetKey)

      if (!recipientId && commentId) {
        const { data: commentRow } = await supabase
          .from('comments')
          .select('user_id, target_key')
          .eq('id', commentId)
          .maybeSingle()
        if (commentRow?.user_id && UUID_REGEX.test(String(commentRow.user_id))) {
          recipientId = String(commentRow.user_id)
        }
      }

      if (!recipientId || recipientId === actorId) return
      const dayNum = extractDayNumberFromTarget(targetKey)
      const dayUrl = dayNum
        ? `/feed/friends?highlightDay=${encodeURIComponent(dayNum)}&authorId=${encodeURIComponent(recipientId)}`
        : '/feed/friends'

      const text = commentId
        ? `<b>${safeActor}</b> поставил(а) огонёк 🔥 твоему комментарию`
        : `<b>${safeActor}</b> поставил(а) огонёк 🔥 твоему Дню${dayNum ? ` #${dayNum}` : ''}`

      await notifyUserInTelegram(
        recipientId,
        'reactions',
        {
          actorUserId: actorId,
          text,
          url: dayUrl,
          buttonLabel: 'Открыть ↗',
        },
        { supabase },
      )
      return
    }

    if (eventType === 'comments') {
      const targetKey = String(body.targetKey || '').trim()
      const commentText = String(body.commentText || '').trim()
      const parentId = typeof body.parentId === 'string' && UUID_REGEX.test(body.parentId) ? body.parentId : null

      const postAuthorId =
        typeof body.postAuthorId === 'string' && UUID_REGEX.test(body.postAuthorId)
          ? body.postAuthorId
          : parsePostAuthorIdFromTarget(targetKey)

      const dayNum = extractDayNumberFromTarget(targetKey)
      const dayUrl =
        dayNum && postAuthorId
          ? `/feed/friends?highlightDay=${encodeURIComponent(dayNum)}&authorId=${encodeURIComponent(postAuthorId)}`
          : dayNum
          ? `/feed/friends?highlightDay=${encodeURIComponent(dayNum)}`
          : '/feed/friends'

      const snippet = commentText
        ? sanitizeTelegramSnippet(commentText, 120)
        : body.isGif
        ? 'GIF-реакция'
        : ''

      let parentAuthorId: string | null = null
      if (parentId) {
        const { data: parentRow } = await supabase
          .from('comments')
          .select('user_id')
          .eq('id', parentId)
          .maybeSingle()
        if (parentRow?.user_id && UUID_REGEX.test(String(parentRow.user_id))) {
          parentAuthorId = String(parentRow.user_id)
        }
      }

      const notifiedUsers = new Set<string>([actorId])
      const batch: Array<{
        targetUserId: string
        eventType: 'comments' | 'mentions'
        payload: { actorUserId: string; text: string; url: string; buttonLabel: string }
      }> = []

      if (postAuthorId && !notifiedUsers.has(postAuthorId)) {
        notifiedUsers.add(postAuthorId)
        batch.push({
          targetUserId: postAuthorId,
          eventType: 'comments',
          payload: {
            actorUserId: actorId,
            text: `<b>${safeActor}</b> прокомментировал(а) твой День${dayNum ? ` #${dayNum}` : ''}${snippet ? `\n\n«${snippet}»` : ''}`,
            url: dayUrl,
            buttonLabel: 'Открыть ↗',
          },
        })
      }

      if (parentAuthorId && !notifiedUsers.has(parentAuthorId)) {
        notifiedUsers.add(parentAuthorId)
        batch.push({
          targetUserId: parentAuthorId,
          eventType: 'comments',
          payload: {
            actorUserId: actorId,
            text: `<b>${safeActor}</b> ответил(а) на твой комментарий${dayNum ? ` к Дню #${dayNum}` : ''}${snippet ? `\n\n«${snippet}»` : ''}`,
            url: dayUrl,
            buttonLabel: 'Открыть ↗',
          },
        })
      }

      const mentionUsernames = extractMentionUsernames(commentText).slice(0, MAX_MENTIONS_PER_BATCH)
      if (mentionUsernames.length > 0) {
        const orFilters = mentionUsernames.map((u) => `username.ilike.${escapeIlike(u)}`).join(',')
        const { data: mentionedProfs } = await supabase
          .from('profiles')
          .select('id, username')
          .or(orFilters)

        for (const row of mentionedProfs || []) {
          const mid = String(row?.id || '')
          const uname = normalizeMentionUsername(row?.username || '')
          if (!mid || !UUID_REGEX.test(mid) || !uname || notifiedUsers.has(mid)) continue
          notifiedUsers.add(mid)
          batch.push({
            targetUserId: mid,
            eventType: 'mentions',
            payload: {
              actorUserId: actorId,
              text: `<b>${safeActor}</b> отметил(а) тебя в комментарии${dayNum ? ` к Дню #${dayNum}` : ''}${snippet ? `\n\n«${snippet}»` : ''}`,
              url: dayUrl,
              buttonLabel: 'Открыть ↗',
            },
          })
        }
      }

      if (batch.length > 0) {
        await notifyUsersBatchInTelegram(batch, { supabase })
      }
    }
  })

  return NextResponse.json({ ok: true, queued: true })
}
