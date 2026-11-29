import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Профиль · Winlog',
  description: 'Ваш профиль и стрик в Winlog',
}

export default function ProfilePage() {
  return <AppRoutePage initialRoute={{ view: 'profile', targetUserId: null }} />
}
