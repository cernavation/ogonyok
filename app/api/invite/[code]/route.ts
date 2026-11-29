import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import {
  getSafeInviterByCode,
  isValidInviteCodeFormat,
  normalizeInviteCode,
} from '@/lib/server/invite-code'
import { getServerSupabase } from '@/lib/supabase/server'

interface RouteContext {
  params: Promise<{ code: string }>
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { code: rawCode } = await context.params
  const code = normalizeInviteCode(rawCode)

  if (!isValidInviteCodeFormat(code)) {
    return NextResponse.json(
      { ok: false, valid: false, reason: 'invalid', inviter: null },
      { status: 404 }
    )
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json(
      { ok: false, valid: false, reason: 'unavailable', inviter: null },
      { status: 503 }
    )
  }

  const inviter = await getSafeInviterByCode(supabase, code)
  if (!inviter) {
    return NextResponse.json(
      { ok: false, valid: false, reason: 'not_found', inviter: null },
      { status: 404 }
    )
  }

  const auth = await getAuthenticatedUser(request)
  const viewerId = auth?.userId || null
  const isSelf = Boolean(viewerId && viewerId === inviter.id)
  let isAlreadyFriend = false
  let isBlocked = false

  if (viewerId && !isSelf) {
    try {
      const [followsAB, followsBA, blockCheck] = await Promise.all([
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
        supabase
          .from('user_blocks')
          .select('id')
          .or(
            `and(blocker_id.eq.${viewerId},blocked_id.eq.${inviter.id}),and(blocker_id.eq.${inviter.id},blocked_id.eq.${viewerId})`
          )
          .limit(1)
          .maybeSingle(),
      ])

      isAlreadyFriend = Boolean(followsAB.data?.id && followsBA.data?.id)
      isBlocked = Boolean(blockCheck.data?.id)
    } catch {
      // Safe fallback if optional table unavailable
    }
  }

  return NextResponse.json({
    ok: true,
    valid: true,
    inviter,
    isSelf,
    isAlreadyFriend,
    isBlocked,
  })
}
