import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { getTelegramBotToken, isAuthorizedCronRequest } from '@/lib/server/telegram'
import { runTelegramRemindersCron } from '@/lib/server/telegram-cron'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  return handleCron(request)
}

export async function POST(request: Request) {
  return handleCron(request)
}

async function handleCron(request: Request) {
  const token = getTelegramBotToken()
  if (!token) {
    return NextResponse.json({ error: 'TELEGRAM_BOT_TOKEN не настроен' }, { status: 503 })
  }

  if (!isAuthorizedCronRequest(request, token)) {
    return NextResponse.json({ error: 'Доступ запрещён (неверный CRON_SECRET)' }, { status: 401 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase не подключен' }, { status: 503 })
  }

  const url = new URL(request.url)
  const forceAll = url.searchParams.get('force') === '1'

  try {
    const report = await runTelegramRemindersCron({
      supabase,
      token,
      forceAll,
    })
    return NextResponse.json(report)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    )
  }
}
