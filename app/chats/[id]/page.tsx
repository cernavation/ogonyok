import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'
import { normalizeChatIdFromSlug } from '@/lib/ogonek/routes'

export const metadata: Metadata = {
  title: 'Диалог · Winlog',
  description: 'Полноэкранный мессенджер Winlog',
}

type Props = {
  params: Promise<{ id: string }>
}

export default async function LegacyChatRoutePage({ params }: Props) {
  const resolved = await params
  const chatId = normalizeChatIdFromSlug(resolved.id)
  return <AppRoutePage initialRoute={{ view: 'messages', chatId }} />
}
