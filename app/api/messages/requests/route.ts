import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getDirectThreadKey } from '@/lib/ogonek/messenger'
import { resolveAllowMessagesFrom } from '@/lib/ogonek/privacy'
import { getServerSupabase } from '@/lib/supabase/server'
import { runAfterResponse } from '@/lib/server/after-response'
import { escapeTelegramHtml, sanitizeTelegramSnippet } from '@/lib/server/telegram'
import { notifyUserInTelegram } from '@/lib/server/telegram-notify'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface MessageRequestDto {
  id: string
  senderId: string
  recipientId: string
  introText: string
  status: 'pending' | 'accepted' | 'rejected'
  createdAt: string
  updatedAt: string
  direction: 'incoming' | 'outgoing'
  peer: {
    id: string
    name: string
    username: string
    avatarUrl: string | null
    avatarColor: string
    verified: boolean
    lastSeenAt?: string | null
  }
}

function toPeerMeta(row: any, fallbackId: string) {
  const username = String(row?.username || 'user').replace(/^@+/, '')
  const name = String(row?.display_name || '').trim() || `@${username}`
  return {
    id: String(row?.id || fallbackId),
    name,
    username,
    avatarUrl: row?.avatar_image || row?.avatar_url || null,
    avatarColor: row?.avatar_color || '#d76737',
    verified: Boolean(row?.verified),
    lastSeenAt: row?.last_seen_at || null,
  }
}

export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'Необходима авторизация' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'База данных недоступна' }, { status: 503 })
  }

  const viewerId = auth.userId

  try {
    const [reqRes, myBlocksRes, blockedMeRes] = await Promise.all([
      supabase
        .from('message_requests')
        .select('*')
        .or(`sender_id.eq.${viewerId},recipient_id.eq.${viewerId}`)
        .order('updated_at', { ascending: false }),
      supabase.from('blocks').select('blocked_id').eq('blocker_id', viewerId),
      supabase.from('blocks').select('blocker_id').eq('blocked_id', viewerId),
    ])

    if (reqRes.error && /message_requests/i.test(reqRes.error.message || '')) {
      return NextResponse.json({
        ok: true,
        incoming: [],
        outgoing: [],
        acceptedPeerIds: [],
        blockedPeerIds: [],
        statusByPeerId: {},
        missingTable: true,
      })
    }

    const blockedSet = new Set<string>()
    for (const r of myBlocksRes.data || []) {
      if ((r as any).blocked_id) blockedSet.add(String((r as any).blocked_id))
    }
    for (const r of blockedMeRes.data || []) {
      if ((r as any).blocker_id) blockedSet.add(String((r as any).blocker_id))
    }

    const rows = Array.isArray(reqRes.data) ? reqRes.data : []
    const peerIds = Array.from(
      new Set(
        rows
          .map((r: any) => (r.sender_id === viewerId ? r.recipient_id : r.sender_id))
          .filter((id: any) => typeof id === 'string' && UUID_REGEX.test(id))
      )
    )

    const profilesMap = new Map<string, any>()
    if (peerIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, avatar_image, avatar_color, verified, last_seen_at')
        .in('id', peerIds)
      for (const p of profs || []) {
        profilesMap.set(String(p.id), p)
      }
    }

    const incoming: MessageRequestDto[] = []
    const outgoing: MessageRequestDto[] = []
    const acceptedPeerSet = new Set<string>()
    const statusByPeerId: Record<
      string,
      {
        id: string
        status: 'pending' | 'accepted' | 'rejected'
        direction: 'incoming' | 'outgoing'
        introText: string
      }
    > = {}

    for (const r of rows) {
      const direction: 'incoming' | 'outgoing' =
        r.recipient_id === viewerId ? 'incoming' : 'outgoing'
      const peerId = direction === 'incoming' ? String(r.sender_id) : String(r.recipient_id)
      const isBlocked = blockedSet.has(peerId)
      const status = String(r.status || 'pending') as 'pending' | 'accepted' | 'rejected'

      if (!isBlocked) {
        if (status === 'accepted') {
          acceptedPeerSet.add(peerId)
        }
        if (!statusByPeerId[peerId] || status === 'accepted') {
          statusByPeerId[peerId] = {
            id: String(r.id),
            status,
            direction,
            introText: String(r.intro_text || ''),
          }
        }
      }

      if (status === 'pending' && !isBlocked) {
        const dto: MessageRequestDto = {
          id: String(r.id),
          senderId: String(r.sender_id),
          recipientId: String(r.recipient_id),
          introText: String(r.intro_text || ''),
          status,
          createdAt: String(r.created_at || r.updated_at || new Date().toISOString()),
          updatedAt: String(r.updated_at || r.created_at || new Date().toISOString()),
          direction,
          peer: toPeerMeta(profilesMap.get(peerId), peerId),
        }
        if (direction === 'incoming') {
          incoming.push(dto)
        } else {
          outgoing.push(dto)
        }
      }
    }

    return NextResponse.json({
      ok: true,
      incoming,
      outgoing,
      acceptedPeerIds: Array.from(acceptedPeerSet),
      blockedPeerIds: Array.from(blockedSet),
      statusByPeerId,
    })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Ошибка загрузки запросов на переписку' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'Необходима авторизация' }, { status: 401 })
  }

  let body: {
    action?: 'send' | 'accept' | 'reject'
    targetUserId?: string
    introText?: string
    requestId?: string
  } = {}
  try {
    body = await request.json()
  } catch {
    body = {}
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'База данных недоступна' }, { status: 503 })
  }

  const viewerId = auth.userId
  const action = body?.action
  const nowISO = new Date().toISOString()

  try {
    if (action === 'send') {
      const targetUserId = String(body?.targetUserId || '').trim()
      const introText = String(body?.introText || '').trim().slice(0, 32768)

      if (!UUID_REGEX.test(targetUserId) || targetUserId === viewerId) {
        return NextResponse.json(
          { ok: false, error: 'Некорректный получатель запроса' },
          { status: 400 }
        )
      }

      if (!introText) {
        return NextResponse.json(
          { ok: false, error: 'Напиши короткое приветственное сообщение' },
          { status: 400 }
        )
      }

      // 1. Проверка блокировки в обе стороны
      const { data: blockRow } = await supabase
        .from('blocks')
        .select('id')
        .or(
          `and(blocker_id.eq.${viewerId},blocked_id.eq.${targetUserId}),and(blocker_id.eq.${targetUserId},blocked_id.eq.${viewerId})`
        )
        .limit(1)
        .maybeSingle()

      if (blockRow?.id) {
        return NextResponse.json(
          { ok: false, blocked: true, error: 'Пользователь недоступен' },
          { status: 403 }
        )
      }

      // 2. Проверка профиля получателя и текущей возможности писать напрямую
      const [{ data: targetProfile }, f1Res, f2Res, existingPairRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', targetUserId).maybeSingle(),
        supabase
          .from('follows')
          .select('id')
          .eq('follower_id', viewerId)
          .eq('following_id', targetUserId)
          .maybeSingle(),
        supabase
          .from('follows')
          .select('id')
          .eq('follower_id', targetUserId)
          .eq('following_id', viewerId)
          .maybeSingle(),
        supabase
          .from('message_requests')
          .select('*')
          .or(
            `and(sender_id.eq.${viewerId},recipient_id.eq.${targetUserId}),and(sender_id.eq.${targetUserId},recipient_id.eq.${viewerId})`
          ),
      ])

      if (existingPairRes.error && /message_requests/i.test(existingPairRes.error.message || '')) {
        return NextResponse.json(
          {
            ok: false,
            missingTable: true,
            error: 'Таблица message_requests ещё не создана в Supabase. Выполни SQL-миграцию.',
          },
          { status: 503 }
        )
      }

      if (!targetProfile?.id) {
        return NextResponse.json({ ok: false, error: 'Пользователь не найден' }, { status: 404 })
      }

      const isMutual = Boolean(f1Res.data?.id && f2Res.data?.id)
      const allowPolicy = resolveAllowMessagesFrom(targetProfile)
      const pairRows = Array.isArray(existingPairRes.data) ? existingPairRes.data : []
      const alreadyAccepted = pairRows.find((r: any) => r.status === 'accepted')

      if (isMutual || allowPolicy === 'everyone' || alreadyAccepted) {
        return NextResponse.json({
          ok: true,
          mode: 'direct',
          alreadyAllowed: true,
          peerId: targetUserId,
        })
      }

      const myOutgoing = pairRows.find((r: any) => r.sender_id === viewerId)
      if (myOutgoing?.status === 'pending') {
        return NextResponse.json(
          {
            ok: false,
            pending: true,
            error: 'Запрос уже отправлен · ждём ответа',
            request: myOutgoing,
          },
          { status: 409 }
        )
      }

      // Если получатель сам ранее прислал нам pending-запрос — сразу подтверждаем переписку и доставляем оба сообщения
      const reversePending = pairRows.find(
        (r: any) => r.sender_id === targetUserId && r.status === 'pending'
      )
      if (reversePending) {
        await supabase
          .from('message_requests')
          .update({ status: 'accepted', updated_at: nowISO })
          .eq('id', reversePending.id)

        const threadKey = getDirectThreadKey(viewerId, targetUserId)
        if (String(reversePending.intro_text || '').trim()) {
          const { data: existingIntro } = await supabase
            .from('direct_messages')
            .select('id')
            .eq('client_id', `req-intro-${reversePending.id}`)
            .maybeSingle()
          if (!existingIntro?.id) {
            await supabase.from('direct_messages').insert({
              client_id: `req-intro-${reversePending.id}`,
              user_id: reversePending.sender_id,
              author_id: reversePending.sender_id,
              recipient_id: reversePending.recipient_id,
              thread_key: threadKey,
              body: String(reversePending.intro_text).trim(),
              type: 'text',
              reactions: [],
              is_read: true,
              is_system: false,
              sent_at: reversePending.created_at || nowISO,
            })
          }
        }
        await supabase.from('direct_messages').insert({
          client_id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          user_id: viewerId,
          author_id: viewerId,
          recipient_id: targetUserId,
          thread_key: threadKey,
          body: introText,
          type: 'text',
          reactions: [],
          is_read: false,
          is_system: false,
          sent_at: nowISO,
        })
        return NextResponse.json({
          ok: true,
          mode: 'direct',
          alreadyAllowed: true,
          autoAcceptedIncoming: true,
          peerId: targetUserId,
        })
      }

      let savedRequest: any = null
      if (myOutgoing?.id) {
        const { data: updRow, error: updErr } = await supabase
          .from('message_requests')
          .update({
            intro_text: introText,
            status: 'pending',
            updated_at: nowISO,
          })
          .eq('id', myOutgoing.id)
          .select('*')
          .single()
        if (updErr) {
          return NextResponse.json(
            { ok: false, error: updErr.message || 'Не удалось отправить запрос' },
            { status: 500 }
          )
        }
        savedRequest = updRow
      } else {
        const { data: insRow, error: insErr } = await supabase
          .from('message_requests')
          .insert({
            sender_id: viewerId,
            recipient_id: targetUserId,
            intro_text: introText,
            status: 'pending',
            created_at: nowISO,
            updated_at: nowISO,
          })
          .select('*')
          .single()
        if (insErr) {
          return NextResponse.json(
            { ok: false, error: insErr.message || 'Не удалось отправить запрос' },
            { status: 500 }
          )
        }
        savedRequest = insRow
      }

      // Неблокирующее системное уведомление получателю
      try {
        const { data: senderProf } = await supabase
          .from('profiles')
          .select('username, display_name')
          .eq('id', viewerId)
          .maybeSingle()
        const senderName =
          senderProf?.display_name || (senderProf?.username ? `@${senderProf.username}` : 'Пользователь')
        await supabase.from('notifications').insert({
          user_id: targetUserId,
          type: 'message_request',
          title: 'Запрос на переписку',
          body: `${senderName}: ${introText.slice(0, 120)}`,
          data: {
            kind: 'message_request',
            requestId: savedRequest?.id,
            senderId: viewerId,
            senderUsername: senderProf?.username || null,
          },
          is_read: false,
          created_at: nowISO,
        })

        runAfterResponse(async () => {
          const safeSender = escapeTelegramHtml(senderName)
          const snippet = sanitizeTelegramSnippet(introText, 120)
          await notifyUserInTelegram(
            targetUserId,
            'directMessages',
            {
              actorUserId: viewerId,
              text: `<b>${safeSender}</b> отправил(а) тебе запрос на переписку\n\n«${snippet}»`,
              url: '/messages?tab=inbox',
              buttonLabel: 'Ответить ↗',
            },
            { supabase },
          )
        })
      } catch {}

      return NextResponse.json({
        ok: true,
        mode: 'pending',
        request: savedRequest,
      })
    }

    if (action === 'accept') {
      const requestId = String(body?.requestId || '').trim()
      if (!UUID_REGEX.test(requestId)) {
        return NextResponse.json({ ok: false, error: 'Некорректный ID запроса' }, { status: 400 })
      }

      const { data: reqRow, error: reqErr } = await supabase
        .from('message_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle()

      if (reqErr || !reqRow) {
        return NextResponse.json({ ok: false, error: 'Запрос не найден' }, { status: 404 })
      }

      if (String(reqRow.recipient_id) !== viewerId) {
        return NextResponse.json({ ok: false, error: 'Нет доступа к этому запросу' }, { status: 403 })
      }

      const senderId = String(reqRow.sender_id)

      const { data: blockRow } = await supabase
        .from('blocks')
        .select('id')
        .or(
          `and(blocker_id.eq.${viewerId},blocked_id.eq.${senderId}),and(blocker_id.eq.${senderId},blocked_id.eq.${viewerId})`
        )
        .limit(1)
        .maybeSingle()

      if (blockRow?.id) {
        return NextResponse.json({ ok: false, blocked: true, error: 'Пользователь недоступен' }, { status: 403 })
      }

      const { error: updErr } = await supabase
        .from('message_requests')
        .update({ status: 'accepted', updated_at: nowISO })
        .eq('id', requestId)

      if (updErr) {
        return NextResponse.json(
          { ok: false, error: updErr.message || 'Не удалось принять запрос' },
          { status: 500 }
        )
      }

      // Переносим intro_text как первое сообщение в direct_messages (идемпотентно по client_id)
      const introBody = String(reqRow.intro_text || '').trim() || 'Привет! Хочу пообщаться в Winlog.'
      const clientId = `req-intro-${requestId}`
      const threadKey = getDirectThreadKey(senderId, viewerId)

      const { data: existingMsg } = await supabase
        .from('direct_messages')
        .select('*')
        .eq('client_id', clientId)
        .maybeSingle()

      let introMessage = existingMsg
      if (!existingMsg?.id) {
        const { data: insMsg } = await supabase
          .from('direct_messages')
          .insert({
            client_id: clientId,
            user_id: senderId,
            author_id: senderId,
            recipient_id: viewerId,
            thread_key: threadKey,
            body: introBody,
            type: 'text',
            reactions: [],
            is_read: true,
            is_system: false,
            sent_at: reqRow.created_at || nowISO,
          })
          .select('*')
          .maybeSingle()
        introMessage = insMsg
      }

      try {
        const { data: recipientProf } = await supabase
          .from('profiles')
          .select('username, display_name')
          .eq('id', viewerId)
          .maybeSingle()
        const recipientName =
          recipientProf?.display_name ||
          (recipientProf?.username ? `@${recipientProf.username}` : 'Пользователь')
        await supabase.from('notifications').insert({
          user_id: senderId,
          type: 'message_request_accepted',
          title: 'Winlog',
          body: `${recipientName} принял(а) твой запрос на переписку! Теперь можете общаться свободно.`,
          data: {
            kind: 'message_request_accepted',
            requestId,
            actorId: viewerId,
          },
          is_read: false,
          created_at: nowISO,
        })
      } catch {}

      const { data: senderProfile } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, avatar_image, avatar_color, verified, last_seen_at')
        .eq('id', senderId)
        .maybeSingle()

      return NextResponse.json({
        ok: true,
        status: 'accepted',
        requestId,
        peerId: senderId,
        peer: toPeerMeta(senderProfile, senderId),
        introMessage,
      })
    }

    if (action === 'reject') {
      const requestId = String(body?.requestId || '').trim()
      if (!UUID_REGEX.test(requestId)) {
        return NextResponse.json({ ok: false, error: 'Некорректный ID запроса' }, { status: 400 })
      }

      const { data: reqRow, error: reqErr } = await supabase
        .from('message_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle()

      if (reqErr || !reqRow) {
        return NextResponse.json({ ok: false, error: 'Запрос не найден' }, { status: 404 })
      }

      if (String(reqRow.recipient_id) !== viewerId) {
        return NextResponse.json({ ok: false, error: 'Нет доступа к этому запросу' }, { status: 403 })
      }

      const senderId = String(reqRow.sender_id)

      const { error: updErr } = await supabase
        .from('message_requests')
        .update({ status: 'rejected', updated_at: nowISO })
        .eq('id', requestId)

      if (updErr) {
        return NextResponse.json(
          { ok: false, error: updErr.message || 'Не удалось отклонить запрос' },
          { status: 500 }
        )
      }

      // Добавляем отправителя в public.blocks и очищаем дружбу/подписки
      const { error: blockErr } = await supabase.from('blocks').upsert({
        blocker_id: viewerId,
        blocked_id: senderId,
      })
      if (blockErr && !/duplicate|unique|23505/i.test(blockErr.message || blockErr.code || '')) {
        const { error: insertBlockErr } = await supabase.from('blocks').insert({
          blocker_id: viewerId,
          blocked_id: senderId,
        })
        void insertBlockErr
      }

      await Promise.all([
        supabase
          .from('friendships')
          .delete()
          .or(
            `and(user_id.eq.${viewerId},friend_id.eq.${senderId}),and(user_id.eq.${senderId},friend_id.eq.${viewerId})`
          ),
        supabase
          .from('follows')
          .delete()
          .or(
            `and(follower_id.eq.${viewerId},following_id.eq.${senderId}),and(follower_id.eq.${senderId},following_id.eq.${viewerId})`
          ),
      ])

      return NextResponse.json({
        ok: true,
        status: 'rejected',
        requestId,
        blockedUserId: senderId,
      })
    }

    return NextResponse.json({ ok: false, error: 'Неизвестное действие' }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Ошибка сервера при обработке запроса' },
      { status: 500 }
    )
  }
}
