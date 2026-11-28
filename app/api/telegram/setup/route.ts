import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET
  const authHeader = request.headers.get('authorization')
  const bearer = authHeader?.replace(/^Bearer\s+/i, '').trim()

  const authed = await getAuthenticatedUser(request).catch(() => null)
  const isOwner = authed?.user?.user_metadata?.username === 'cernavation'

  if (secret) {
    if (bearer !== secret && !isOwner) {
      return NextResponse.json({ success: false, error: 'Недостаточно прав' }, { status: 401 })
    }
  } else if (!isOwner) {
    return NextResponse.json({ success: false, error: 'Требуется авторизация администратора' }, { status: 401 })
  }

  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) {
    return NextResponse.json({ success: false, error: 'Токен бота не настроен на сервере' }, { status: 503 })
  }

  const urlObj = new URL(request.url)
  const host = request.headers.get('host') || urlObj.host
  const proto = request.headers.get('x-forwarded-proto') || 'https'
  const webhookUrl = `${proto}://${host}/api/telegram/webhook`

  try {
    const payload: Record<string, any> = { url: webhookUrl }
    if (process.env.TELEGRAM_WEBHOOK_SECRET) {
      payload.secret_token = process.env.TELEGRAM_WEBHOOK_SECRET
    }

    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json()
    return NextResponse.json({
      success: Boolean(data?.ok),
      webhookUrl,
    })
  } catch {
    return NextResponse.json({ success: false, error: 'Ошибка настройки вебхука' }, { status: 500 })
  }
}
