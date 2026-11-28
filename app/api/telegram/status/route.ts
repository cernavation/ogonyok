import { NextResponse } from 'next/server'

export async function GET() {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const fallbackUsername = (
    process.env.TELEGRAM_BOT_USERNAME ||
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ||
    'winlog_life_bot'
  )
    .replace(/^@/, '')
    .trim()

  if (!token) {
    return NextResponse.json({
      configured: false,
      botUsername: fallbackUsername,
    })
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(5000),
    })

    if (!res.ok) {
      return NextResponse.json({
        configured: false,
        botUsername: fallbackUsername,
      })
    }

    const data = (await res.json()) as {
      ok?: boolean
      result?: { username?: string; first_name?: string }
    }

    return NextResponse.json({
      configured: true,
      botUsername: data.result?.username || fallbackUsername,
      botName: data.result?.first_name || 'Winlog',
    })
  } catch {
    return NextResponse.json({
      configured: true,
      botUsername: fallbackUsername,
    })
  }
}
