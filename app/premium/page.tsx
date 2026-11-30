import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Премиум · Winlog',
  description: 'Подписка и тарифы Winlog',
}

export default function PremiumPage() {
  return <AppRoutePage initialRoute={{ view: 'premium' }} />
}
