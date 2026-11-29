import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Рейтинг · Winlog',
  description: 'Рейтинг дисциплины и побед в Winlog',
}

export default function LeaderboardPage() {
  return <AppRoutePage initialRoute={{ view: 'leaderboard' }} />
}
