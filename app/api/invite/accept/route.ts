import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import {
  getSafeInviterByCode,
  isValidInviteCodeFormat,
  normalizeInviteCode,
} from '@/lib/server/invite-code'
import { getServerSupabase } from '@/lib/supabase/server'
import { runAfterResponse } from '@/lib/server/after-response'
import { escapeTelegramHtml } from '@/lib/server/telegram'
import { notifyUserInTelegram } from '@/lib/server/telegram-notify'

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return NextResponse.json(
      { ok: false, error: 'Необходима авторизация для принятия приглашения' },
      { status: 401 }
    )
  }

  const viewerId = auth.userId
  const viewerMeta = auth.user.user_metadata || {}

  let body: { code?: string } = {}
  try {
    body = await request.json()
  } catch {
    body = {}
  }

  const code = normalizeInviteCode(body?.code)
  if (!isValidInviteCodeFormat(code)) {
    return NextResponse.json(
      { ok: false, error: 'Ссылка недействительна или была обновлена' },
      { status: 400 }
    )
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: 'База данных временно недоступна' },
      { status: 503 }
    )
  }

  const inviter = await getSafeInviterByCode(supabase, code)
  if (!inviter) {
    return NextResponse.json(
      { ok: false, error: 'Ссылка недействительна или была обновлена' },
      { status: 404 }
    )
  }

  if (inviter.id === viewerId) {
    return NextResponse.json(
      { ok: false, isSelf: true, error: 'Это твоя ссылка-приглашение' },
      { status: 400 }
    )
  }

  try {
    // Проверяем блокировки в обе стороны
    const { data: blockRow } = await supabase
      .from('blocks')
      .select('id')
      .or(
        `and(blocker_id.eq.${viewerId},blocked_id.eq.${inviter.id}),and(blocker_id.eq.${inviter.id},blocked_id.eq.${viewerId})`
      )
      .limit(1)
      .maybeSingle()

    if (blockRow?.id) {
      return NextResponse.json(
        { ok: false, error: 'Приглашение недоступно из-за настроек блокировки' },
        { status: 403 }
      )
    }

    // 1. Устанавливаем взаимную подписку в `follows` (SSOT дружбы и доступа к чату)
    const [{ data: f1 }, { data: f2 }] = await Promise.all([
      supabase
        .from('follows')
        .select('id')
        .eq('follower_id', viewerId)
        .eq('following_id', inviter.id)
        .maybeSingle(),
      supabase
        .from('follows')
        .select('id')
        .eq('follower_id', inviter.id)
        .eq('following_id', viewerId)
        .maybeSingle(),
    ])

    const alreadyFriends = Boolean(f1?.id && f2?.id)
    const nowISO = new Date().toISOString()

    const missingFollows: Array<{ follower_id: string; following_id: string; created_at: string }> = []
    if (!f1?.id) {
      missingFollows.push({
        follower_id: viewerId,
        following_id: inviter.id,
        created_at: nowISO,
      })
    }
    if (!f2?.id) {
      missingFollows.push({
        follower_id: inviter.id,
        following_id: viewerId,
        created_at: nowISO,
      })
    }

    if (missingFollows.length > 0) {
      for (const pair of missingFollows) {
        const { error: followErr } = await supabase.from('follows').insert(pair)
        if (followErr && !/duplicate|unique|23505/i.test(followErr.message || followErr.code || '')) {
          return NextResponse.json(
            { ok: false, error: followErr.message || 'Не удалось добавить в друзья' },
            { status: 500 }
          )
        }
      }
    }

    // 2. Синхронизируем таблицу `friendships` со статусом 'accepted'
    try {
      const { data: existingFriendship } = await supabase
        .from('friendships')
        .select('id, status')
        .or(
          `and(user_id.eq.${viewerId},friend_id.eq.${inviter.id}),and(user_id.eq.${inviter.id},friend_id.eq.${viewerId})`
        )
        .maybeSingle()

      if (existingFriendship?.id) {
        const updRes = await supabase
          .from('friendships')
          .update({ status: 'accepted', updated_at: nowISO })
          .eq('id', existingFriendship.id)

        if (updRes.error) {
          await supabase
            .from('friendships')
            .update({ status: 'friend', updated_at: nowISO })
            .eq('id', existingFriendship.id)
        }
      } else {
        const insRes = await supabase.from('friendships').insert({
          user_id: inviter.id,
          friend_id: viewerId,
          requester_id: inviter.id,
          addressee_id: viewerId,
          status: 'accepted',
          created_at: nowISO,
          updated_at: nowISO,
        })

        if (insRes.error) {
          await supabase.from('friendships').insert({
            user_id: inviter.id,
            friend_id: viewerId,
            requester_id: inviter.id,
            addressee_id: viewerId,
            status: 'friend',
            created_at: nowISO,
            updated_at: nowISO,
          })
        }
      }
    } catch {
      // Non-fatal if friendships uses a strict fallback schema; `follows` is canonical SSOT
    }

    // 3. Системное уведомление о новой дружбе для обоих участников
    if (!alreadyFriends) {
      try {
        const { data: viewerProfile } = await supabase
          .from('profiles')
          .select('username, display_name')
          .eq('id', viewerId)
          .maybeSingle()

        const viewerUsername =
          viewerProfile?.username ||
          (typeof viewerMeta.username === 'string' ? viewerMeta.username : 'user')
        const viewerDisplayName =
          viewerProfile?.display_name ||
          (typeof viewerMeta.display_name === 'string'
            ? viewerMeta.display_name
            : viewerUsername)

        await supabase.from('notifications').insert([
          {
            user_id: inviter.id,
            type: 'priday_mutual',
            title: 'Winlog',
            body: `Вы с ${viewerDisplayName} (@${viewerUsername}) теперь друзья в Winlog по приглашению! Можете общаться в чате.`,
            data: {
              source: 'priday_chat',
              kind: 'mutual',
              actorId: viewerId,
              actorUsername: viewerUsername,
              actorDisplayName: viewerDisplayName,
            },
            is_read: false,
            created_at: nowISO,
          },
          {
            user_id: viewerId,
            type: 'priday_mutual',
            title: 'Winlog',
            body: `Вы с ${inviter.name} (@${inviter.username}) теперь друзья в Winlog по приглашению! Можете общаться в чате.`,
            data: {
              source: 'priday_chat',
              kind: 'mutual',
              actorId: inviter.id,
              actorUsername: inviter.username,
              actorDisplayName: inviter.name,
            },
            is_read: false,
            created_at: nowISO,
          },
        ])

        runAfterResponse(async () => {
          await notifyUserInTelegram(
            inviter.id,
            'followers',
            {
              actorUserId: viewerId,
              text: `Вы с <b>${escapeTelegramHtml(viewerDisplayName)}</b> (@${escapeTelegramHtml(viewerUsername)}) теперь друзья в Winlog по приглашению!`,
              url: `/u/${encodeURIComponent(viewerUsername)}`,
              buttonLabel: 'Открыть профиль ↗',
            },
            { supabase },
          )
        })
      } catch {
        // Non-fatal notification failure
      }
    }

    return NextResponse.json({
      ok: true,
      alreadyFriends,
      friend: inviter,
    })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось принять приглашение' },
      { status: 500 }
    )
  }
}
