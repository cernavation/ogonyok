import type { Metadata } from 'next'
import { getServerSupabase } from '@/lib/supabase/server'
import { getSafeGroupInviteByCode } from '@/lib/server/group-invite'
import { normalizeInviteCode } from '@/lib/server/invite-code'
import { GroupInviteClientCard } from './group-invite-client-card'

export const dynamic = 'force-dynamic'

interface Props {
  params: Promise<{ code: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code: rawCode } = await params
  const code = normalizeInviteCode(rawCode)
  const supabase = getServerSupabase()
  const found = await getSafeGroupInviteByCode(supabase, code)
  const group = found?.group || null

  const title = group
    ? `Группа «${group.title}» · Winlog`
    : 'Приглашение в группу · Winlog'
  const description = group
    ? group.description ||
      `Присоединяйся к группе «${group.title}» в Winlog (${group.memberCount} уч.).`
    : 'Ссылка-приглашение в группу Winlog недействительна или была обновлена.'

  const ogUrl = group
    ? `/og?mode=group_invite&code=${encodeURIComponent(code)}&v=winlog3`
    : '/og?v=winlog3'

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `https://winlog.life/invite/g/${encodeURIComponent(code)}`,
      siteName: 'Winlog',
      images: [
        {
          url: ogUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      locale: 'ru_RU',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogUrl],
    },
  }
}

export default async function GroupInvitePage({ params }: Props) {
  const { code: rawCode } = await params
  const code = normalizeInviteCode(rawCode)
  const supabase = getServerSupabase()
  const found = await getSafeGroupInviteByCode(supabase, code)

  return (
    <main className="min-h-screen bg-[var(--bg,#060608)] text-[var(--text,#fff)] flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <div
        className="pointer-events-none fixed inset-0 opacity-75"
        style={{
          background:
            'radial-gradient(ellipse 65% 45% at 50% 0%, var(--accent-soft, rgba(215, 103, 55, 0.14)), transparent 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md">
        <GroupInviteClientCard code={code} initialGroup={found?.group ?? null} />
      </div>
    </main>
  )
}
