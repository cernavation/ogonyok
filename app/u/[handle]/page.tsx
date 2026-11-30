import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Профиль участника · Winlog',
  description: 'Профиль участника сообщества Winlog',
}

type Props = {
  params: Promise<{ handle: string }>
}

export default async function UserProfileHandlePage({ params }: Props) {
  const resolved = await params
  const cleanHandle = decodeURIComponent(resolved.handle || '').trim().replace(/^@+/, '')
  return <AppRoutePage initialRoute={{ view: 'profile', targetUserId: cleanHandle || null }} />
}
