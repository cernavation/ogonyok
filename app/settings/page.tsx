import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Настройки · Winlog',
  description: 'Настройки профиля, приватности и уведомлений в Winlog',
}

export default function SettingsPage() {
  return <AppRoutePage initialRoute={{ view: 'settings' }} />
}
