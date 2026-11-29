import type { Metadata } from 'next'
import { getServerSupabase } from '@/lib/supabase/server'
import { getSafeInviterByCode, normalizeInviteCode } from '@/lib/server/invite-code'
import { InviteClientCard } from './invite-client-card'

export const dynamic = 'force-dynamic'

interface Props {
  params: Promise<{ code: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code: rawCode } = await params
  const code = normalizeInviteCode(rawCode)
  const supabase = getServerSupabase()
  const inviter = await getSafeInviterByCode(supabase, code)

  const title = 'Приглашение в друзья · Winlog'
  const description = inviter
    ? `${inviter.name} приглашает тебя в друзья в Winlog.`
    : 'Ссылка приглашения в друзья в Winlog недействительна или была обновлена.'

  const ogUrl = inviter
    ? `/og?mode=invite&code=${encodeURIComponent(code)}&v=winlog3`
    : '/og?v=winlog3'

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `https://winlog.life/invite/${encodeURIComponent(code)}`,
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

export default async function InvitePage({ params }: Props) {
  const { code: rawCode } = await params
  const code = normalizeInviteCode(rawCode)
  const supabase = getServerSupabase()
  const inviter = await getSafeInviterByCode(supabase, code)

  return (
    <main className="min-h-screen bg-[#060608] text-white flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <div
        className="pointer-events-none fixed inset-0 opacity-75"
        style={{
          background:
            'radial-gradient(ellipse 65% 45% at 50% 0%, rgba(215, 103, 55, 0.14), transparent 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md">
        <InviteClientCard code={code} initialInviter={inviter} />
      </div>
    </main>
  )
}
