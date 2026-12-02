import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import {
  getSafeGroupInviteByCode,
  hasBlockBetweenUsers,
  isUserMemberOfGroup,
} from '@/lib/server/group-invite'
import { isValidInviteCodeFormat, normalizeInviteCode } from '@/lib/server/invite-code'
import { getServerSupabase } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return NextResponse.json(
      { ok: false, error: 'Необходима авторизация для вступления в группу' },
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
      { ok: false, error: 'Ссылка-приглашение в группу недействительна или была обновлена' },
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

  const found = await getSafeGroupInviteByCode(supabase, code)
  if (!found) {
    return NextResponse.json(
      { ok: false, error: 'Ссылка-приглашение в группу недействительна или была обновлена' },
      { status: 404 }
    )
  }

  try {
    const blocked = await hasBlockBetweenUsers(supabase, viewerId, found.creatorId)
    if (blocked) {
      return NextResponse.json(
        { ok: false, error: 'Вступление в группу недоступно из-за настроек блокировки' },
        { status: 403 }
      )
    }

    const alreadyMember = await isUserMemberOfGroup(
      supabase,
      viewerId,
      found.group.id,
      found.creatorId
    )

    if (!alreadyMember) {
      const { error: joinErr } = await supabase
        .from('chat_group_members')
        .upsert(
          {
            group_id: found.group.id,
            user_id: viewerId,
            role: 'member',
          },
          { onConflict: 'group_id,user_id', ignoreDuplicates: true }
        )

      if (joinErr) {
        return NextResponse.json(
          { ok: false, error: joinErr.message || 'Не удалось вступить в группу' },
          { status: 500 }
        )
      }

      // Системное сообщение в групповой чат о новом участнике по ссылке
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
            : `@${viewerUsername}`)

        const nowISO = new Date().toISOString()
        const threadKey = `group:group-${found.group.id}`
        const clientId = `sys-join-${found.group.id.slice(0, 8)}-${viewerId.slice(0, 8)}-${Date.now().toString(36)}`

        await supabase.from('direct_messages').insert({
          client_id: clientId,
          user_id: viewerId,
          author_id: viewerId,
          recipient_id: null,
          thread_key: threadKey,
          body: `${viewerDisplayName} (@${viewerUsername}) вступил(а) в группу по приглашению`,
          type: 'system',
          is_system: true,
          reactions: [],
          is_read: false,
          read_by: [viewerId],
          sent_at: nowISO,
        })
      } catch {
        // Non-fatal system message failure
      }
    }

    return NextResponse.json({
      ok: true,
      alreadyMember,
      threadId: `group-${found.group.id}`,
      group: {
        ...found.group,
        memberCount: alreadyMember ? found.group.memberCount : found.group.memberCount + 1,
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось вступить в группу' },
      { status: 500 }
    )
  }
}
