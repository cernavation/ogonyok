import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'
import { getTelegramBotToken, getTelegramWebhookSecret } from '@/lib/server/telegram'
import { handleTelegramWebhookUpdate, type TelegramUpdate } from '@/lib/server/telegram-webhook'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const ip = getClientIp(request)
  const rateLimit = await checkRateLimit(`telegram-webhook:${ip}`, 120, 60)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
  }

  const expectedSecret = getTelegramWebhookSecret()
  if (expectedSecret) {
    const headerSecret = request.headers.get('x-telegram-bot-api-secret-token')
    if (headerSecret !== expectedSecret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  try {
    const token = getTelegramBotToken()
    if (!token) {
      return NextResponse.json({ error: 'Сервис Telegram-бота не настроен' }, { status: 503 })
    }

    const update = (await request.json().catch(() => ({}))) as TelegramUpdate
    const supabase = getServerSupabase()

    const result = await handleTelegramWebhookUpdate(update, {
      supabase,
      token,
      unlinkedStartTextBuilder: (chatId) =>
        `Твой Chat ID для Winlog: <code>${chatId}</code> — скопируй и вставь его в Настройки → Уведомления на winlog.life`,
    })

    return NextResponse.json(result)
  } catch {
    return NextResponse.json({ ok: false, error: 'Webhook processing error' }, { status: 500 })
  }
}
