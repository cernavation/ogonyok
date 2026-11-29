import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Evidence Vault · Winlog',
  description: 'Архив подтверждённых побед и доказательств в Winlog',
}

export default function VaultPage() {
  return <AppRoutePage initialRoute={{ view: 'vault' }} />
}
