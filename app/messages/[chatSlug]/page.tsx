import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'
import { normalizeChatIdFromSlug } from '@/lib/ogonek/routes'

export const metadata: Metadata = {
  title: 'Диалог · Winlog',
  description: 'Личный чат в Winlog',
}

type Props = {
  params: Promise<{ chatSlug: string }>
}

export default async function MessageSlugPage({ params }: Props) {
  const resolved = await params
  const chatId = normalizeChatIdFromSlug(resolved.chatSlug)
  return <AppRoutePage initialRoute={{ view: 'messages', chatId }} />
}
