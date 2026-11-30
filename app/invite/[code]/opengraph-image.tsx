import { getServerSupabase } from '@/lib/supabase/server'
import { getSafeInviterByCode } from '@/lib/server/invite-code'
import { OG_SIZE, renderWinlogInviteOgImage } from '@/lib/og/winlog-og'

export const runtime = 'nodejs'
export const alt = 'Приглашение в друзья · Winlog'
export const size = OG_SIZE
export const contentType = 'image/png'

interface Props {
  params: Promise<{ code: string }>
}

export default async function InviteOpenGraphImage({ params }: Props) {
  const { code } = await params
  const supabase = getServerSupabase()
  const inviter = await getSafeInviterByCode(supabase, code)
  return renderWinlogInviteOgImage(
    inviter ? { name: inviter.name, username: inviter.username } : null
  )
}
