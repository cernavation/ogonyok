/**
 * Optional non-blocking Telegram delivery helper for urgent founder support alerts.
 * Silently no-ops if TELEGRAM_BOT_TOKEN or target chatId is missing or fails.
 */
export async function sendTelegramPush(
  chatId: string | null | undefined,
  text: string,
): Promise<{ sent: boolean }> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim()
  const target = (chatId || '').trim()
  const cleanText = (text || '').trim()

  if (!token || !target || !cleanText || typeof fetch !== 'function') {
    return { sent: false }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3500)

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: target,
        text: cleanText.slice(0, 3800),
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    })
    return { sent: res.ok }
  } catch {
    return { sent: false }
  } finally {
    clearTimeout(timer)
  }
}
