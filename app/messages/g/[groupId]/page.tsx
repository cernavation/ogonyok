import type { Metadata } from 'next'
import { AppRoutePage } from '@/components/ogonek/app-route-page'
import { normalizeGroupSlug } from '@/lib/ogonek/routes'

export const metadata: Metadata = {
  title: 'Групповой чат · Winlog',
  description: 'Групповой чат в Winlog',
}

type Props = {
  params: Promise<{ groupId: string }>
}

export default async function GroupChatRoutePage({ params }: Props) {
  const resolved = await params
  const cleanGroup = normalizeGroupSlug(decodeURIComponent(resolved.groupId || ''))
  const chatId = cleanGroup ? `group-${cleanGroup}` : null
  return <AppRoutePage initialRoute={{ view: 'messages', chatId }} />
}
