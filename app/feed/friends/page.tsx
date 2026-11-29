import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Друзья · Winlog',
  description: 'Лента побед друзей и групп в Winlog',
}

export default function FeedFriendsPage() {
  return <AppRoutePage initialRoute={{ view: 'home', feedTab: 'friends' }} />
}
