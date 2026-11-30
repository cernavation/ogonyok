import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { ensureUserInviteCode, generateUniqueInviteCode } from '@/lib/server/invite-code'
import { getServerSupabase } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'Необходима авторизация' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Supabase недоступен' }, { status: 503 })
  }

  try {
    const res = await ensureUserInviteCode(
      supabase,
      auth.userId,
      typeof auth.user.user_metadata?.username === 'string'
        ? auth.user.user_metadata.username
        : null
    )
    if (res.missingColumn || !res.code) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Колонка profiles.invite_code ещё не создана в Supabase. Выполни SQL-миграцию.',
          missingColumn: true,
        },
        { status: 503 }
      )
    }

    return NextResponse.json({ ok: true, inviteCode: res.code })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось получить код приглашения' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedUser(request)
  if (!auth) {
    return NextResponse.json({ ok: false, error: 'Необходима авторизация' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Supabase недоступен' }, { status: 503 })
  }

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', auth.userId)
      .maybeSingle()

    const usernameHint =
      profile?.username ||
      (typeof auth.user.user_metadata?.username === 'string'
        ? auth.user.user_metadata.username
        : null)

    const nextCode = await generateUniqueInviteCode(supabase, usernameHint)
    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        invite_code: nextCode,
        updated_at: new Date().toISOString(),
      })
      .eq('id', auth.userId)

    if (updateError) {
      if (/invite_code/i.test(updateError.message || '')) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Колонка profiles.invite_code ещё не создана в Supabase. Выполни SQL-миграцию.',
            missingColumn: true,
          },
          { status: 503 }
        )
      }
      return NextResponse.json(
        { ok: false, error: updateError.message || 'Не удалось обновить ссылку-приглашение' },
        { status: 500 }
      )
    }

    return NextResponse.json({ ok: true, inviteCode: nextCode })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Не удалось обновить ссылку-приглашение' },
      { status: 500 }
    )
  }
}
