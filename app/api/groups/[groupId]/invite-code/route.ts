import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import {
  extractGroupUuid,
  generateUniqueGroupInviteCode,
  userCanManageGroup,
} from '@/lib/server/group-invite'
import { isValidInviteCodeFormat, normalizeInviteCode } from '@/lib/server/invite-code'
import { getServerSupabase } from '@/lib/supabase/server'

interface RouteContext {
  params: Promise<{ groupId: string }>
}

async function authorizeGroupManager(request: NextRequest, context: RouteContext) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return {
      errorResponse: NextResponse.json({ ok: false, error: 'Необходима авторизация' }, { status: 401 }),
    }
  }

  const { groupId: rawGroupId } = await context.params
  const groupUuid = extractGroupUuid(rawGroupId)
  if (!groupUuid) {
    return {
      errorResponse: NextResponse.json({ ok: false, error: 'Некорректный ID группы' }, { status: 400 }),
    }
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return {
      errorResponse: NextResponse.json({ ok: false, error: 'Supabase недоступен' }, { status: 503 }),
    }
  }

  const canManage = await userCanManageGroup(supabase, auth.userId, groupUuid)
  if (!canManage) {
    return {
      errorResponse: NextResponse.json(
        { ok: false, error: 'Управлять ссылкой могут только создатель и админы группы' },
        { status: 403 }
      ),
    }
  }

  return { supabase, groupUuid }
}

export async function GET(request: NextRequest, context: RouteContext) {
  const gate = await authorizeGroupManager(request, context)
  if ('errorResponse' in gate) return gate.errorResponse
  const { supabase, groupUuid } = gate

  try {
    const { data: row, error } = await supabase
      .from('chat_groups')
      .select('id, invite_code')
      .eq('id', groupUuid)
      .maybeSingle()

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    if (!row?.id) {
      return NextResponse.json({ ok: false, error: 'Группа не найдена' }, { status: 404 })
    }

    const existing = normalizeInviteCode(row.invite_code)
    if (existing && isValidInviteCodeFormat(existing)) {
      return NextResponse.json({ ok: true, inviteCode: existing })
    }

    const shouldEnsure = request.nextUrl.searchParams.get('ensure') === '1'
    if (!shouldEnsure) {
      return NextResponse.json({ ok: true, inviteCode: null })
    }

    const nextCode = await generateUniqueGroupInviteCode(supabase)
    const { error: updateErr } = await supabase
      .from('chat_groups')
      .update({
        invite_code: nextCode,
        updated_at: new Date().toISOString(),
      })
      .eq('id', groupUuid)

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: updateErr.message || 'Не удалось сгенерировать ссылку-приглашение' },
        { status: 500 }
      )
    }

    return NextResponse.json({ ok: true, inviteCode: nextCode })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось получить ссылку группы' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const gate = await authorizeGroupManager(request, context)
  if ('errorResponse' in gate) return gate.errorResponse
  const { supabase, groupUuid } = gate

  try {
    const nextCode = await generateUniqueGroupInviteCode(supabase)
    const { data: updated, error: updateErr } = await supabase
      .from('chat_groups')
      .update({
        invite_code: nextCode,
        updated_at: new Date().toISOString(),
      })
      .eq('id', groupUuid)
      .select('id, invite_code')
      .maybeSingle()

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: updateErr.message || 'Не удалось обновить ссылку группы' },
        { status: 500 }
      )
    }
    if (!updated?.id) {
      return NextResponse.json({ ok: false, error: 'Группа не найдена' }, { status: 404 })
    }

    return NextResponse.json({ ok: true, inviteCode: updated.invite_code || nextCode })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось обновить ссылку группы' },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const gate = await authorizeGroupManager(request, context)
  if ('errorResponse' in gate) return gate.errorResponse
  const { supabase, groupUuid } = gate

  try {
    const { error: updateErr } = await supabase
      .from('chat_groups')
      .update({
        invite_code: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', groupUuid)

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: updateErr.message || 'Не удалось отключить ссылку группы' },
        { status: 500 }
      )
    }

    return NextResponse.json({ ok: true, inviteCode: null })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось отключить ссылку группы' },
      { status: 500 }
    )
  }
}
