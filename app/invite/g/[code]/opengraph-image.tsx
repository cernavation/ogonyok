import { getServerSupabase } from '@/lib/supabase/server'
import { getSafeGroupInviteByCode } from '@/lib/server/group-invite'
import { OG_SIZE, renderWinlogGroupInviteOgImage } from '@/lib/og/winlog-og'

export const runtime = 'nodejs'
export const alt = 'Приглашение в группу · Winlog'
export const size = OG_SIZE
export const contentType = 'image/png'

interface Props {
  params: Promise<{ code: string }>
}

export default async function GroupInviteOpenGraphImage({ params }: Props) {
  const { code } = await params
  const supabase = getServerSupabase()
  const found = await getSafeGroupInviteByCode(supabase, code)
  return renderWinlogGroupInviteOgImage(
    found
      ? {
          title: found.group.title,
          description: found.group.description,
          memberCount: found.group.memberCount,
        }
      : null
  )
}
