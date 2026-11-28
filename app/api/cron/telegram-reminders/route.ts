import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

function getLocalClockInTimezone(tz?: string | null): { timeHHMM: string; dateStr: string } {
  const now = new Date()
  const safeTz = tz && tz.trim() ? tz.trim() : 'UTC'
  const formatWithTz = (zone: string) => {
    const timeParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now)
    const hh = timeParts.find((p) => p.type === 'hour')?.value ?? '00'
    const mm = timeParts.find((p) => p.type === 'minute')?.value ?? '00'

    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const y = dateParts.find((p) => p.type === 'year')?.value ?? '1970'
    const m = dateParts.find((p) => p.type === 'month')?.value ?? '01'
    const d = dateParts.find((p) => p.type === 'day')?.value ?? '01'

    return {
      timeHHMM: `${hh === '24' ? '00' : hh}:${mm}`,
      dateStr: `${y}-${m}-${d}`,
    }
  }

  try {
    return formatWithTz(safeTz)
  } catch {
    return formatWithTz('UTC')
  }
}

export async function GET(request: Request) {
  return handleCron(request)
}

export async function POST(request: Request) {
  return handleCron(request)
}

async function handleCron(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const cronSecret = process.env.CRON_SECRET

  if (cronSecret) {
    const authHeader = request.headers.get('authorization')
    const url = new URL(request.url)
    const querySecret = url.searchParams.get('secret')

    const isMatch =
      authHeader === `Bearer ${cronSecret}` ||
      querySecret === cronSecret ||
      request.headers.get('x-vercel-cron') === '1'

    if (!isMatch) {
      return NextResponse.json({ error: 'Доступ запрещён (неверный CRON_SECRET)' }, { status: 401 })
    }
  }

  if (!token) {
    return NextResponse.json({ error: 'TELEGRAM_BOT_TOKEN не настроен' }, { status: 400 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase не подключен' }, { status: 400 })
  }

  const url = new URL(request.url)
  const forceAll = url.searchParams.get('force') === '1'

  try {
    const { data: users, error: userError } = await supabase
      .from('profiles')
      .select('*')
      .not('telegram_chat_id', 'is', null)

    if (userError || !users) {
      return NextResponse.json({ error: userError?.message || 'Пользователи не найдены' }, { status: 500 })
    }

    let sentCount = 0
    let skippedClosedCount = 0
    let skippedTimeMismatchCount = 0
    let skippedDisabledCount = 0

    for (const u of users as any[]) {
      const chatId = u.telegram_chat_id
      if (!chatId) continue

      const isEnabled =
        typeof u.telegram_reminder_enabled === 'boolean'
          ? u.telegram_reminder_enabled
          : typeof u.privacy?.telegram_reminder_enabled === 'boolean'
          ? u.privacy.telegram_reminder_enabled
          : true

      if (!isEnabled) {
        skippedDisabledCount += 1
        continue
      }

      const { timeHHMM, dateStr } = getLocalClockInTimezone(u.timezone || 'Europe/Chisinau')
      const targetTime =
        u.telegram_reminder_time ||
        u.privacy?.telegram_reminder_time ||
        (Array.isArray(u.reminder_times) && u.reminder_times[0]) ||
        '21:00'

      if (!forceAll && targetTime !== timeHHMM) {
        skippedTimeMismatchCount += 1
        continue
      }

      // Проверяем, закрыт ли сегодняшний день пользователя
      const { data: todayDays } = await supabase
        .from('diary_days')
        .select('id, day_number, day_date, closed_at')
        .eq('user_id', u.id)
        .order('day_number', { ascending: false })
        .limit(2)

      const isAlreadyClosed = (todayDays || []).some(
        (d: any) =>
          Boolean(d.closed_at) &&
          (d.day_date === dateStr || String(d.closed_at).slice(0, 10) === dateStr)
      )

      if (isAlreadyClosed) {
        skippedClosedCount += 1
        continue
      }

      const name = u.display_name || `@${u.username}` || 'друг'
      const text = `✦ <b>Winlog ждёт тебя!</b>\n\nПривет, ${name}! Пора зафиксировать 1–5 гордостей и благодарностей за сегодня — это займёт пару минут.`

      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: 'HTML',
          }),
          signal: AbortSignal.timeout(6000),
        })
        if (res.ok) sentCount += 1
      } catch (e) {
        console.error(`Failed to send Telegram reminder to ${chatId}:`, e)
      }
    }

    return NextResponse.json({
      success: true,
      sentCount,
      skippedClosedCount,
      skippedTimeMismatchCount,
      skippedDisabledCount,
      totalUsersWithTg: users.length,
    })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
