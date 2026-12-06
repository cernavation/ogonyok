import { NextResponse } from 'next/server'
import { authorizeFounder } from '@/lib/server/founder'
import {
  callTelegramBotApi,
  getAppBaseUrl,
  getTelegramBotToken,
  getTelegramBotUsername,
  getTelegramWebhookSecret,
  isAuthorizedCronRequest,
} from '@/lib/server/telegram'

export const dynamic = 'force-dynamic'

const BOT_COMMANDS = [
  { command: 'start', description: 'Подключить Winlog или показать статус' },
  { command: 'id', description: 'Узнать свой Chat ID' },
  { command: 'status', description: 'Мой стрик и статус сегодняшнего дня' },
  { command: 'settings', description: 'Открыть настройки уведомлений' },
]

async function authorizeSetupRequest(request: Request) {
  if (isAuthorizedCronRequest(request)) {
    return { ok: true as const, via: 'cron_secret' as const }
  }

  const founderAuth = await authorizeFounder(request, {
    rateLimitKey: 'telegram-setup',
    forbidMessage: 'Forbidden: настройка webhook доступна только основателю @cernavation',
  })
  if (!founderAuth.ok) {
    return { ok: false as const, response: founderAuth.response }
  }
  return { ok: true as const, via: 'founder' as const }
}

export async function GET(request: Request) {
  const auth = await authorizeSetupRequest(request)
  if (!auth.ok) return auth.response

  const token = getTelegramBotToken()
  const fallbackUsername = getTelegramBotUsername()
  if (!token) {
    return NextResponse.json(
      { ok: false, configured: false, botUsername: fallbackUsername, error: 'TELEGRAM_BOT_TOKEN не настроен' },
      { status: 503 },
    )
  }

  const [webhookRes, meRes] = await Promise.all([
    callTelegramBotApi('getWebhookInfo', {}, { token }),
    callTelegramBotApi('getMe', {}, { token }),
  ])

  const info = webhookRes.result || {}
  const expectedUrl = `${getAppBaseUrl()}/api/telegram/webhook`

  return NextResponse.json({
    ok: webhookRes.ok,
    configured: true,
    botUsername: meRes.result?.username || fallbackUsername,
    expectedWebhookUrl: expectedUrl,
    webhookInfo: {
      url: String(info.url || ''),
      has_custom_certificate: Boolean(info.has_custom_certificate),
      pending_update_count: Number(info.pending_update_count || 0),
      last_error_date: info.last_error_date ?? null,
      last_error_message: info.last_error_message || null,
      max_connections: info.max_connections ?? null,
      allowed_updates: Array.isArray(info.allowed_updates) ? info.allowed_updates : [],
    },
  })
}

export async function POST(request: Request) {
  const auth = await authorizeSetupRequest(request)
  if (!auth.ok) return auth.response

  const token = getTelegramBotToken()
  if (!token) {
    return NextResponse.json(
      { ok: false, success: false, error: 'Токен бота не настроен на сервере' },
      { status: 503 },
    )
  }

  const webhookUrl = `${getAppBaseUrl()}/api/telegram/webhook`
  const secretToken = getTelegramWebhookSecret(token)

  try {
    const webhookPayload: Record<string, unknown> = {
      url: webhookUrl,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false,
      ...(secretToken ? { secret_token: secretToken } : {}),
    }

    const [setWebhookRes, setCommandsRes] = await Promise.all([
      callTelegramBotApi('setWebhook', webhookPayload, { token }),
      callTelegramBotApi('setMyCommands', { commands: BOT_COMMANDS }, { token }),
    ])

    const infoRes = await callTelegramBotApi('getWebhookInfo', {}, { token })
    const info = infoRes.result || {}

    return NextResponse.json({
      ok: Boolean(setWebhookRes.ok),
      success: Boolean(setWebhookRes.ok),
      webhookUrl,
      commandsUpdated: Boolean(setCommandsRes.ok),
      webhookError: setWebhookRes.ok ? null : setWebhookRes.description || 'Failed to set webhook',
      commandsError: setCommandsRes.ok ? null : setCommandsRes.description || null,
      webhookInfo: {
        url: String(info.url || webhookUrl),
        pending_update_count: Number(info.pending_update_count || 0),
        last_error_date: info.last_error_date ?? null,
        last_error_message: info.last_error_message || null,
        allowed_updates: Array.isArray(info.allowed_updates)
          ? info.allowed_updates
          : ['message', 'callback_query'],
      },
    })
  } catch {
    return NextResponse.json(
      { ok: false, success: false, error: 'Ошибка настройки вебхука' },
      { status: 500 },
    )
  }
}
