import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

describe('Хотфикс Realtime channel collision и UX Telegram-бота', () => {
  it('1. message-requests-client.ts реализует строгий refcounted-синглтон, очистку getChannels и try/catch', () => {
    const src = readRepoFile('lib/ogonek/message-requests-client.ts')
    assert.ok(src.includes('activeRequestSubs = new Map'), 'Должен вести реестр активных подписок activeRequestSubs')
    assert.ok(src.includes('requestChannelSeq'), 'Должен иметь монотонный счётчик requestChannelSeq')
    assert.ok(
      src.includes('message-requests-${viewerId}-${++requestChannelSeq}'),
      'Имя канала должно содержать уникальный суффикс инстанса'
    )
    assert.ok(/supabase\s*\.\s*getChannels\(\)/.test(src), 'Должен чистить старые каналы через getChannels()')
    assert.ok(src.includes('current.refs === 0'), 'Должен удалять канал из Supabase только при refs === 0')
    assert.ok(
      src.includes('subscribeToMessageRequests(userId'),
      'useMessageRequests должен разделять общий refcounted-синглтон'
    )
    assert.ok(src.includes('try {') && src.includes('catch (err)'), 'Подписка должна быть защищена try/catch')
  })

  it('2. Все postgres_changes каналы в lib/ и components/ имеют уникальный суффикс инстанса и try/catch', () => {
    const realtimeHub = readRepoFile('lib/supabase/realtime-hub.ts')
    assert.ok(realtimeHub.includes('user_hub_${this.userId}_${++realtimeHubSeq}'))
    assert.ok(/supabase\s*\.\s*getChannels\(\)/.test(realtimeHub))
    assert.ok(realtimeHub.includes('try {'))

    const social = readRepoFile('lib/ogonek/social.ts')
    assert.ok(social.includes('friendshipsChannelSeq'))
    assert.ok(social.includes('${++friendshipsChannelSeq}'))
    assert.ok(social.includes('try {'))

    const api = readRepoFile('lib/supabase/api.ts')
    assert.ok(api.includes('function nextRealtimeChannelName(prefix: string)'))
    assert.ok(api.includes('function safeRemoveRealtimeChannel('))
    const nextCalls = (api.match(/nextRealtimeChannelName\(/g) || []).length
    assert.ok(nextCalls >= 8, `Ожидалось >= 8 защищённых каналов в lib/supabase/api.ts, найдено ${nextCalls}`)

    const chatPane = readRepoFile('components/ogonek/messenger/messenger-chat-pane.tsx')
    assert.ok(chatPane.includes('chat_${threadKey}_${Date.now().toString(36)}'))
    assert.ok(chatPane.includes('threadChannelRef.current = null'))

    const appShell = readRepoFile('components/ogonek/app-shell.tsx')
    assert.ok(appShell.includes('global_notif_${myId}_${Date.now().toString(36)}'))
    assert.ok(appShell.includes('call_sessions_${myId}_${Date.now().toString(36)}'))
    assert.ok(appShell.includes('realtime:${broadcastName}'))
  })

  it('3. /api/telegram/test, /api/telegram/webhook и telegram-reminder-panel.tsx улучшены для пользователя', () => {
    const testRoute = readRepoFile('app/api/telegram/test/route.ts')
    assert.ok(testRoute.includes('chat not found|bot was blocked by the user'))
    assert.ok(
      testRoute.includes(
        'Бот ещё не может отправить сообщение: сначала нажми «Открыть бота в Telegram» и отправь /start в @winlog_life_bot, а затем нажми «Проверить связь».'
      )
    )

    const webhookRoute = readRepoFile('app/api/telegram/webhook/route.ts')
    assert.ok(
      webhookRoute.includes(
        'Твой Chat ID для Winlog: <code>${chatId}</code> — скопируй и вставь его в Настройки → Уведомления на winlog.life'
      )
    )

    const panel = readRepoFile('components/ogonek/settings/telegram-reminder-panel.tsx')
    assert.ok(panel.includes('data-testid="telegram-chat-id-info-btn"'))
    assert.ok(panel.includes('data-testid="telegram-chat-id-guide"'))
    assert.ok(panel.includes('@winlog_life_bot'))
    assert.ok(panel.includes('Проверить связь'))
    assert.ok(panel.includes('telegram_start_required'))
  })

  it('4. Все текстовые лимиты расширены до 32 768 символов и не обрезают длинные посты', () => {
    const messenger = readRepoFile('lib/ogonek/messenger.ts')
    assert.ok(messenger.includes('export const CHAT_MESSAGE_LIMIT = 32768'))

    const comments = readRepoFile('lib/ogonek/comments.ts')
    assert.ok(comments.includes('export const MAX_COMMENT_LENGTH = 32768'))

    const stories = readRepoFile('lib/ogonek/stories.ts')
    assert.ok(stories.includes('export const MAX_STORY_TEXT_LENGTH = 32768'))

    const broadcast = readRepoFile('app/api/admin/broadcast/route.ts')
    assert.ok(broadcast.includes('.slice(0, 32768)'))

    const api = readRepoFile('lib/supabase/api.ts')
    assert.ok(api.includes('rowSizeBytes > 131072'))
    assert.ok(!api.includes('rowSizeBytes > 4096'))

    const chatPane = readRepoFile('components/ogonek/messenger/messenger-chat-pane.tsx')
    assert.ok(chatPane.includes('maxLength={32768}') && chatPane.includes('overflow-y-auto'))
  })
})
