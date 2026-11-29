import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Чаты · Winlog',
  description: 'Полноэкранный мессенджер Winlog',
}

export default function LegacyChatsPage() {
  return <AppRoutePage initialRoute={{ view: 'messages', chatId: null }} />
}
