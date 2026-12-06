import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'
import crypto from 'crypto'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request)
    const rate = await checkRateLimit(`telegram-link:${ip}`, 20, 60)
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Слишком много запросов. Попробуйте через минуту.' },
        { status: 429 }
      )
    }

    const body = (await request.json().catch(() => ({}))) as { userId?: string }
    const userId = (body.userId || '').trim()

    if (!userId || !UUID_REGEX.test(userId)) {
      return NextResponse.json(
        { success: false, error: 'Требуется корректный идентификатор профиля' },
        { status: 400 }
      )
    }

    const botUsername = (
      process.env.TELEGRAM_BOT_USERNAME ||
      process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ||
      'winlog_life_bot'
    )
      .replace(/^@/, '')
      .trim()

    const code = 'wlg_' + crypto.randomBytes(8).toString('hex')

    const supabase = getServerSupabase()
    if (supabase) {
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', userId)
        .maybeSingle()

      if (!profileRow) {
        return NextResponse.json(
          { success: false, error: 'Профиль не найден' },
          { status: 404 }
        )
      }

      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString()
      const { error: linkErr } = await supabase.from('telegram_links').insert({
        user_id: userId,
        code,
        expires_at: expiresAt,
      })

      if (linkErr) {
        await supabase.from('telegram_links').insert({
          user_id: userId,
          code,
          token: code,
          expires_at: expiresAt,
        })
      }
    }

    const link = `https://t.me/${botUsername}?start=${code}`
    return NextResponse.json({
      success: true,
      code,
      link,
      botUsername,
    })
  } catch {
    return NextResponse.json(
      { success: false, error: 'Не удалось сформировать ссылку подключения Telegram' },
      { status: 500 }
    )
  }
}
