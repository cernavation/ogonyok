import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'

export async function POST(request: Request) {
  const ip = getClientIp(request)
  const rateLimit = await checkRateLimit(`telegram-webhook:${ip}`, 120, 60)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
  }

  // Если задан секрет вебхука — проверяем заголовок от Telegram Bot API
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET
  if (expectedSecret) {
    const headerSecret = request.headers.get('x-telegram-bot-api-secret-token')
    if (headerSecret !== expectedSecret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  try {
    const token = process.env.TELEGRAM_BOT_TOKEN
    if (!token) {
      return NextResponse.json({ error: 'Сервис Telegram-бота не настроен' }, { status: 503 })
    }

    const update = (await request.json().catch(() => ({}))) as {
      message?: {
        chat?: { id: number }
        text?: string
        from?: { first_name?: string }
      }
    }

    const message = update?.message
    if (!message || !message.chat || !message.text) {
      return NextResponse.json({ ok: true })
    }

    const chatId = message.chat.id
    const text = message.text.trim()

    // 1. Команда /start <code>
    if (text.startsWith('/start')) {
      const parts = text.split(/\s+/)
      const code = parts[1]?.trim()

      if (code && (code.startsWith('wlg_') || code.startsWith('ogk_'))) {
        const supabase = getServerSupabase()
        if (supabase) {
          const { data: linkRecord } = await supabase
            .from('telegram_links')
            .select('*')
            .eq('code', code)
            .is('used_at', null)
            .gt('expires_at', new Date().toISOString())
            .maybeSingle()

          if (linkRecord) {
            await supabase
              .from('profiles')
              .update({
                telegram_chat_id: String(chatId),
                telegram_reminder_enabled: true,
              })
              .eq('id', linkRecord.user_id)

            await supabase
              .from('telegram_links')
              .update({ used_at: new Date().toISOString() })
              .eq('id', linkRecord.id)

            await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                text: '🔥 <b>Winlog успешно подключён!</b>\n\nБот @winlog_life_bot теперь будет бережно напоминать тебе о дневнике гордостей и благодарностей в выбранное время — только если день ещё не закрыт.',
                parse_mode: 'HTML',
              }),
            })

            return NextResponse.json({ ok: true, linked: true })
          }
        }
      }

      // Обычный /start без кода или с истекшим кодом
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: `Привет! Это бот Winlog (@winlog_life_bot).\nТвой Telegram Chat ID: <code>${chatId}</code>\n\nЧтобы привязать бота к аккаунту, открой Настройки -> Уведомления и Telegram в Winlog и нажми «Подключить» либо вставь этот Chat ID.`,
          parse_mode: 'HTML',
        }),
      })

      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: false, error: 'Webhook processing error' }, { status: 500 })
  }
}
