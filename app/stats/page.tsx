import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Статистика · Winlog',
  description: 'Аналитика, стрик и ритм недели в Winlog',
}

export default function StatsPage() {
  return <AppRoutePage initialRoute={{ view: 'analytics' }} />
}
