import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Подписки · Winlog',
  description: 'Лента подписок в Winlog',
}

export default function FeedFollowingPage() {
  return <AppRoutePage initialRoute={{ view: 'home', feedTab: 'following' }} />
}
