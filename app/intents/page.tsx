import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Намерения · Winlog',
  description: 'Утренний фокус и главные намерения дня в Winlog',
}

export default function IntentsPage() {
  return <AppRoutePage initialRoute={{ view: 'intentions' }} />
}
