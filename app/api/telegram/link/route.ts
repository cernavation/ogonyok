import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import crypto from 'crypto'

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { userId?: string }
    const userId = body.userId

    if (!userId) {
      return NextResponse.json({ success: false, error: 'Требуется идентификатор пользователя' }, { status: 400 })
    }

    const botUsername = (
      process.env.TELEGRAM_BOT_USERNAME ||
      process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ||
      ''
    ).replace(/^@/, '').trim()

    if (!botUsername) {
      return NextResponse.json(
        {
          success: false,
          error: 'Telegram-бот не настроен в переменных окружения. Введите Chat ID вручную.',
        },
        { status: 400 }
      )
    }

    const code = 'wlg_' + crypto.randomBytes(4).toString('hex')

    const supabase = getServerSupabase()
    if (supabase) {
      await supabase.from('telegram_links').insert({
        user_id: userId,
        code,
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      })
    }

    const link = `https://t.me/${botUsername}?start=${code}`
    return NextResponse.json({
      success: true,
      code,
      link,
      botUsername,
    })
  } catch (err) {
    return NextResponse.json({ success: false, error: String(err) }, { status: 500 })
  }
}
