import { getServerSupabase } from '@/lib/supabase/server'
import { getSafeGroupInviteByCode } from '@/lib/server/group-invite'
import { getSafeInviterByCode } from '@/lib/server/invite-code'
import {
  renderWinlogGroupInviteOgImage,
  renderWinlogInviteOgImage,
  renderWinlogMainOgImage,
} from '@/lib/og/winlog-og'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('mode')
  const code = searchParams.get('code')

  if (mode === 'invite') {
    const supabase = getServerSupabase()
    const inviter = await getSafeInviterByCode(supabase, code)
    const response = await renderWinlogInviteOgImage(
      inviter ? { name: inviter.name, username: inviter.username } : null
    )
    response.headers.set(
      'Cache-Control',
      'public, max-age=300, s-maxage=300, stale-while-revalidate=600'
    )
    return response
  }

  if (mode === 'group_invite') {
    const supabase = getServerSupabase()
    const found = await getSafeGroupInviteByCode(supabase, code)
    const response = await renderWinlogGroupInviteOgImage(
      found
        ? {
            title: found.group.title,
            description: found.group.description,
            memberCount: found.group.memberCount,
          }
        : null
    )
    response.headers.set(
      'Cache-Control',
      'public, max-age=300, s-maxage=300, stale-while-revalidate=600'
    )
    return response
  }

  const response = await renderWinlogMainOgImage()
  response.headers.set(
    'Cache-Control',
    'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
  )
  return response
}
