import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'

const CHAT_ID_REGEX = /^-?\d{5,20}$/

export async function POST(request: Request) {
  const ip = getClientIp(request)
  const rate = await checkRateLimit(`telegram-test:${ip}`, 10, 60)
  if (!rate.allowed) {
    return NextResponse.json(
      { success: false, error: 'Слишком много тестовых отправок. Подождите минуту.' },
      { status: 429 }
    )
  }

  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) {
    return NextResponse.json(
      {
        success: false,
        error: 'Сервис Telegram-бота не настроен в переменных окружения сервера',
      },
      { status: 503 }
    )
  }

  const body = (await request.json().catch(() => ({}))) as {
    chatId?: string
    userId?: string
  }

  let chatId = (body.chatId || '').trim()

  if (!body.userId) {
    return NextResponse.json(
      { success: false, error: 'Требуется авторизация профиля для проверки Telegram' },
      { status: 400 }
    )
  }

  const supabase = getServerSupabase()
  if (supabase) {
    const { data: profileRow } = await supabase
      .from('profiles')
      .select('id, telegram_chat_id')
      .eq('id', body.userId)
      .maybeSingle()

    if (!profileRow) {
      return NextResponse.json(
        { success: false, error: 'Профиль не найден' },
        { status: 404 }
      )
    }
    if (!chatId) {
      chatId = profileRow.telegram_chat_id || ''
    }
  }

  if (!chatId || !CHAT_ID_REGEX.test(chatId)) {
    return NextResponse.json(
      {
        success: false,
        error: 'Укажите корректный числовой Telegram Chat ID.',
      },
      { status: 400 }
    )
  }

  try {
    const text = '✦ <b>Winlog: Тестовое сообщение!</b>\n\nСвязь с @winlog_life_bot успешно установлена. Напоминания о дневнике активны!'

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
      signal: AbortSignal.timeout(8000),
    })

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { description?: string }
      const rawDesc = String(errData.description || '')
      const isBotNotStartedOrBlocked =
        /chat not found|bot was blocked by the user|user is deactivated|forbidden/i.test(rawDesc)
      const friendlyError = isBotNotStartedOrBlocked
        ? 'Бот ещё не может тебе написать: сначала нажми «Открыть бота в Telegram», кликни Запустить (/start) в @winlog_life_bot, а затем нажми «Проверить связь».'
        : `Не удалось отправить сообщение (${rawDesc || 'проверьте Chat ID и запустите /start в @winlog_life_bot'})`
      return NextResponse.json(
        {
          success: false,
          code: isBotNotStartedOrBlocked ? 'telegram_start_required' : 'telegram_send_failed',
          error: friendlyError,
        },
        { status: isBotNotStartedOrBlocked ? 400 : 502 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Тестовое уведомление успешно отправлено в Telegram!',
    })
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: 'Не удалось связаться с сервером Telegram',
      },
      { status: 500 }
    )
  }
}
