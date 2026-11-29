import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Лента · Winlog',
  description: 'Личная лента побед и благодарностей в Winlog',
}

export default function FeedPage() {
  return <AppRoutePage initialRoute={{ view: 'home', feedTab: 'mine' }} />
}
