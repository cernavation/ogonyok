import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import {
  getSafeGroupInviteByCode,
  hasBlockBetweenUsers,
  isUserMemberOfGroup,
} from '@/lib/server/group-invite'
import { isValidInviteCodeFormat, normalizeInviteCode } from '@/lib/server/invite-code'
import { getServerSupabase } from '@/lib/supabase/server'

interface RouteContext {
  params: Promise<{ code: string }>
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { code: rawCode } = await context.params
  const code = normalizeInviteCode(rawCode)

  if (!isValidInviteCodeFormat(code)) {
    return NextResponse.json(
      { ok: false, valid: false, reason: 'invalid', group: null },
      { status: 404 }
    )
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json(
      { ok: false, valid: false, reason: 'unavailable', group: null },
      { status: 503 }
    )
  }

  const found = await getSafeGroupInviteByCode(supabase, code)
  if (!found) {
    return NextResponse.json(
      { ok: false, valid: false, reason: 'not_found', group: null },
      { status: 404 }
    )
  }

  const auth = await getAuthenticatedUser(request)
  const viewerId = auth?.userId || null

  let isAlreadyMember = false
  let isBlocked = false

  if (viewerId) {
    try {
      const [memberRes, blockedRes] = await Promise.all([
        isUserMemberOfGroup(supabase, viewerId, found.group.id, found.creatorId),
        hasBlockBetweenUsers(supabase, viewerId, found.creatorId),
      ])
      isAlreadyMember = memberRes
      isBlocked = blockedRes
    } catch {
      // Safe fallback
    }
  }

  return NextResponse.json({
    ok: true,
    valid: true,
    group: found.group,
    isAlreadyMember,
    isBlocked,
  })
}
