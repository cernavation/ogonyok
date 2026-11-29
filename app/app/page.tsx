import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Winlog',
  description: 'Твой личный дневник побед',
}

export default function LegacyAppPage() {
  return <AppRoutePage guestRedirectIfNoParams="/ru" />
}
