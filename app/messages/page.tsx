import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'

export const metadata: Metadata = {
  title: 'Чаты · Winlog',
  description: 'Личные чаты и группы в Winlog',
}

export default function MessagesPage() {
  return <AppRoutePage initialRoute={{ view: 'messages', chatId: null }} />
}
