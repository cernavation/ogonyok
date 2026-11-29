import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Поиск · Winlog',
  description: 'Поиск людей и участников сообщества Winlog',
}

export default function ExplorePage() {
  return <AppRoutePage initialRoute={{ view: 'explore' }} />
}
