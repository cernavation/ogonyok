import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  emptyThread,
  makeChatMessage,
  sanitizeChatThreads,
  MY_CHAT_ID,
} from '../lib/ogonek/messenger.ts'
import {
  PRIDAY_CHAT_ID,
  mapOfficialBroadcastToChatMessage,
  mapPridayRecordToChatMessage,
} from '../lib/ogonek/priday-system-chat.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

describe('Медиа-вложения в чате Winlog (Поддержка / тест + Рассылка всем)', () => {
  it('1. makeChatMessage и sanitizeChatMessages сохраняют фото с текстом и фото без текста', () => {
    const photoUrl = 'https://cdn.example.supabase.co/storage/v1/object/public/chat-media/u1/winlog/test.png'

    const photoAndText = makeChatMessage({
      authorId: MY_CHAT_ID,
      text: 'Проверяем вложение',
      media: { type: 'image', url: photoUrl, name: 'screen.png', sizeBytes: 4096 },
      actorMeta: { kind: 'support_user' },
    })

    assert.equal(photoAndText.media?.url, photoUrl)
    assert.equal(photoAndText.mediaUrl, photoUrl)
    assert.equal(photoAndText.attachments?.[0]?.url, photoUrl)
    assert.equal(photoAndText.text, 'Проверяем вложение')

    const photoOnly = makeChatMessage({
      authorId: MY_CHAT_ID,
      text: '',
      media: { type: 'image', url: photoUrl, name: 'only.png', sizeBytes: 2048 },
      actorMeta: { kind: 'support_user' },
    })

    assert.equal(photoOnly.text, '')
    assert.equal(photoOnly.media?.type, 'image')
    assert.equal(photoOnly.mediaUrl, photoUrl)

    const sanitizedThreads = sanitizeChatThreads({
      [PRIDAY_CHAT_ID]: {
        ...emptyThread(),
        messages: [photoAndText, photoOnly],
      },
    })
    const sanitized = sanitizedThreads[PRIDAY_CHAT_ID]?.messages ?? []
    assert.equal(sanitized.length, 2)
    assert.equal(sanitized[0]?.media?.url, photoUrl)
    assert.equal(sanitized[1]?.media?.url, photoUrl)
    assert.equal(sanitized[1]?.attachments?.[0]?.url, photoUrl)
  })

  it('2. mapPridayRecordToChatMessage восстанавливает поддержку (фото+текст, только фото и ответ бота)', () => {
    const imgUrl = 'https://cdn.example.supabase.co/storage/v1/object/public/chat-media/u1/winlog/support.webp'

    const withText = mapPridayRecordToChatMessage({
      id: 'row-1',
      client_id: 'client-1',
      sender: 'user',
      type: 'priday_support_user',
      body: 'Вот скриншот проблемы',
      meta: {
        kind: 'support_user',
        media: { type: 'image', url: imgUrl, name: 'support.webp', sizeBytes: 1234 },
        mediaUrl: imgUrl,
      },
      created_at: '2026-11-29T10:00:00.000Z',
    })

    assert.ok(withText)
    assert.equal(withText.authorId, 'me')
    assert.equal(withText.text, 'Вот скриншот проблемы')
    assert.equal(withText.media?.type, 'image')
    assert.equal(withText.media?.url, imgUrl)
    assert.equal(withText.mediaUrl, imgUrl)
    assert.equal(withText.actorMeta?.kind, 'support_user')

    const photoOnly = mapPridayRecordToChatMessage({
      id: 'row-2',
      client_id: 'client-2',
      sender: 'user',
      type: 'priday_support_user',
      body: '',
      meta: {
        kind: 'support_user',
        media_url: imgUrl,
      },
      created_at: '2026-11-29T10:01:00.000Z',
    })

    assert.ok(photoOnly, 'Сообщение только с фото не должно отфильтровываться после F5')
    assert.equal(photoOnly.authorId, 'me')
    assert.equal(photoOnly.text, '')
    assert.equal(photoOnly.media?.url, imgUrl)
    assert.equal(photoOnly.mediaUrl, imgUrl)

    const botReply = mapPridayRecordToChatMessage({
      id: 'row-3',
      sender: 'bot',
      type: 'priday_support_reply',
      body: 'Спасибо! Передали в команду.',
      meta: { kind: 'support_reply' },
      created_at: '2026-11-29T10:02:00.000Z',
    })

    assert.ok(botReply)
    assert.equal(botReply.authorId, PRIDAY_CHAT_ID)
    assert.equal(botReply.actorMeta?.kind, 'support_reply')
  })

  it('3. mapOfficialBroadcastToChatMessage маппит media_url и attachments в ОБНОВЛЕНИЕ WINLOG', () => {
    const bannerUrl = 'https://cdn.example.supabase.co/storage/v1/object/public/chat-media/founder/release.png'
    const longPost = Array.from({ length: 5 }, (_, i) => `${i + 1}. Пункт большого релиза Winlog`).join('\n')

    const mapped = mapOfficialBroadcastToChatMessage({
      id: 'bc-1',
      author_id: 'founder-id',
      text: longPost,
      media_url: bannerUrl,
      created_at: '2026-11-29T12:00:00.000Z',
    })

    assert.ok(mapped)
    assert.equal(mapped.actorMeta?.kind, 'official_broadcast')
    assert.equal(mapped.text, longPost)
    assert.equal(mapped.media?.type, 'image')
    assert.equal(mapped.media?.url, bannerUrl)
    assert.equal(mapped.mediaUrl, bannerUrl)
    assert.equal(mapped.attachments?.[0]?.url, bannerUrl)

    const mappedAttachmentsOnly = mapOfficialBroadcastToChatMessage({
      id: 'bc-2',
      author_id: 'founder-id',
      text: '',
      attachments: [{ type: 'image', url: bannerUrl, name: 'card.png', sizeBytes: 9000 }],
      created_at: '2026-11-29T12:05:00.000Z',
    })

    assert.ok(mappedAttachmentsOnly)
    assert.equal(mappedAttachmentsOnly.mediaUrl, bannerUrl)
    assert.equal(mappedAttachmentsOnly.attachments?.[0]?.name, 'card.png')
  })

  it('4. Контракты API, стора и UI соблюдены (загрузка, превью в модалке, F5-гидратация и object-contain)', () => {
    const pridayRoute = readRepoFile('app/api/priday/chat/route.ts')
    assert.ok(pridayRoute.includes('Message text or media is required'))
    assert.ok(pridayRoute.includes('rawMediaUrl'))
    assert.ok(pridayRoute.includes('attachments'))

    const broadcastRoute = readRepoFile('app/api/admin/broadcast/route.ts')
    assert.ok(broadcastRoute.includes('attachments'))
    assert.ok(broadcastRoute.includes('/^blob:/i') && broadcastRoute.includes('/^data:/i'))

    const store = readRepoFile('lib/ogonek/use-ogonek-store.ts')
    assert.ok(store.includes("kind === 'support_user' ||") && store.includes("kind === 'support_reply'"))
    assert.ok(store.includes('mediaUrl: extra?.media?.url ?? null'))
    assert.ok(store.includes('attachments: mediaAttachments'))

    const pane = readRepoFile('components/ogonek/messenger/messenger-chat-pane.tsx')
    assert.ok(pane.includes('URL.revokeObjectURL'))
    assert.ok(pane.includes('broadcast-confirm-preview-img'))
    assert.ok(pane.includes('composer-media-preview-img'))
    assert.ok(pane.includes('disabled={isUploading || (!canSend && !editingMessage)}'))
    assert.ok(pane.includes('sendOfficialBroadcast(draft.trim(), imageUrl, attachmentsPayload)'))

    const bubble = readRepoFile('components/ogonek/messenger/chat-message-bubble.tsx')
    assert.ok(bubble.includes('max-h-[380px] w-full rounded-xl object-contain'))
    assert.ok(bubble.includes('message.attachments'))
    assert.ok(bubble.includes('message.mediaUrl'))
    assert.ok(bubble.includes('official-broadcast-image'))

    const lightbox = readRepoFile('components/ogonek/messenger/chat-media-lightbox.tsx')
    assert.ok(lightbox.includes('createPortal'))
    assert.ok(lightbox.includes('z-[9999]'))
  })
})
