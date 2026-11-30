import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'

const FOUNDER_USERNAME = 'cernavation'
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function normalizeFounderUsername(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^[\s@]+/, '')
    .trim()
    .toLowerCase()
}

function isGenuineServiceRoleKey(serviceKey: string, anonKey: string): boolean {
  if (!serviceKey || serviceKey === anonKey) return false
  if (serviceKey.startsWith('sb_secret_')) return true
  const parts = serviceKey.split('.')
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
      if (payload?.role && payload.role !== 'service_role') return false
    } catch {
      // Ignore malformed JWT check and rely on distinct non-anon key
    }
  }
  return true
}

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization') || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  const token = match ? match[1].trim() : ''
  return token || null
}

async function authorizeFounder(request: Request) {
  const ip = getClientIp(request)
  const rl = await checkRateLimit('admin-broadcast', ip, 60, 60_000)
  if (!rl.allowed) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: 'Too Many Requests' }, { status: 429 }),
    }
  }

  const token = extractBearerToken(request)
  if (!token) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 }),
    }
  }

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim()
  const rawServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()

  if (!url || (!anonKey && !rawServiceKey)) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: 'Database unavailable' }, { status: 503 }),
    }
  }

  // Клиент с проброшенным Bearer JWT пользователя (гарантирует auth.uid() = user.id для RLS)
  const userClient = createClient(url, anonKey || rawServiceKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const { data: userData, error: userErr } = await userClient.auth.getUser(token)
  const user = userData?.user
  if (userErr || !user) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 }),
    }
  }

  const serviceClient = isGenuineServiceRoleKey(rawServiceKey, anonKey)
    ? createClient(url, rawServiceKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      })
    : null

  let dbClient: SupabaseClient = serviceClient || userClient

  let { data: profile, error: profErr } = await dbClient
    .from('profiles')
    .select('id, username')
    .eq('id', user.id)
    .maybeSingle()

  if (profErr && serviceClient) {
    const fallbackRes = await userClient
      .from('profiles')
      .select('id, username')
      .eq('id', user.id)
      .maybeSingle()
    if (!fallbackRes.error && fallbackRes.data) {
      profile = fallbackRes.data
      profErr = null
      dbClient = userClient
    }
  }

  const normalizedUsername = normalizeFounderUsername(profile?.username)
  if (profErr || !profile || normalizedUsername !== FOUNDER_USERNAME) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, error: 'Forbidden: только основатель @cernavation может управлять рассылками' },
        { status: 403 }
      ),
    }
  }

  return {
    ok: true as const,
    userId: user.id,
    user,
    supabase: dbClient,
    userClient,
  }
}

async function countAllProfiles(supabase: SupabaseClient): Promise<number> {
  try {
    const { count } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
    return typeof count === 'number' ? count : 0
  } catch {
    return 0
  }
}

export async function GET(request: Request) {
  const auth = await authorizeFounder(request)
  if (!auth.ok) return auth.response

  const totalUsers = await countAllProfiles(auth.supabase)
  return NextResponse.json({
    ok: true,
    totalUsers,
  })
}

export async function POST(request: Request) {
  const auth = await authorizeFounder(request)
  if (!auth.ok) return auth.response

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Некорректный JSON' }, { status: 400 })
  }

  const rawText = typeof body?.text === 'string' ? body.text.trim() : ''
  const rawAttachments = Array.isArray(body?.attachments)
    ? body.attachments.filter(
        (item: any) =>
          item &&
          typeof item === 'object' &&
          typeof item.url === 'string' &&
          (/^https?:\/\//i.test(item.url.trim()) || item.url.trim().startsWith('/'))
      )
    : []
  const rawMediaUrl =
    typeof body?.mediaUrl === 'string'
      ? body.mediaUrl.trim()
      : typeof body?.media_url === 'string'
        ? body.media_url.trim()
        : rawAttachments[0]?.url?.trim() || ''

  if (rawMediaUrl && (/^data:/i.test(rawMediaUrl) || /^blob:/i.test(rawMediaUrl))) {
    return NextResponse.json(
      { ok: false, error: 'Изображение ещё загружается или имеет неподдерживаемый формат' },
      { status: 400 }
    )
  }

  const cleanText = rawText.slice(0, 32768)
  const cleanMediaUrl =
    rawMediaUrl && (/^https?:\/\//i.test(rawMediaUrl) || rawMediaUrl.startsWith('/'))
      ? rawMediaUrl.slice(0, 4096)
      : null
  const cleanAttachments =
    rawAttachments.length > 0
      ? rawAttachments.map((a: any) => ({
          type: a.type || 'image',
          url: String(a.url).trim().slice(0, 4096),
          ...(a.name ? { name: String(a.name).slice(0, 200) } : {}),
          ...(typeof a.sizeBytes === 'number' ? { sizeBytes: a.sizeBytes } : {}),
        }))
      : null

  if (!cleanText && !cleanMediaUrl) {
    return NextResponse.json(
      { ok: false, error: 'Введите текст объявления или прикрепите изображение' },
      { status: 400 }
    )
  }

  let { data: inserted, error: insertErr } = await auth.supabase
    .from('official_broadcasts')
    .insert({
      author_id: auth.userId,
      text: cleanText,
      media_url: cleanMediaUrl,
    })
    .select('id, author_id, text, media_url, created_at')
    .single()

  if (insertErr && auth.supabase !== auth.userClient) {
    const retryRes = await auth.userClient
      .from('official_broadcasts')
      .insert({
        author_id: auth.userId,
        text: cleanText,
        media_url: cleanMediaUrl,
      })
      .select('id, author_id, text, media_url, created_at')
      .single()
    if (!retryRes.error && retryRes.data) {
      inserted = retryRes.data
      insertErr = null
    }
  }

  if (insertErr || !inserted) {
    return NextResponse.json(
      { ok: false, error: insertErr?.message || 'Не удалось сохранить рассылку' },
      { status: 500 }
    )
  }

  try {
    await auth.supabase
      .from('profiles')
      .update({ last_read_official_at: inserted.created_at })
      .eq('id', auth.userId)
  } catch {}

  const totalUsers = await countAllProfiles(auth.supabase)

  return NextResponse.json({
    ok: true,
    broadcast: {
      ...inserted,
      ...(cleanAttachments ? { attachments: cleanAttachments } : {}),
    },
    totalUsers,
  })
}

export async function DELETE(request: Request) {
  const auth = await authorizeFounder(request)
  if (!auth.ok) return auth.response

  const { searchParams } = new URL(request.url)
  let broadcastId = (searchParams.get('id') || '').trim()
  if (!broadcastId) {
    try {
      const json = await request.json()
      broadcastId = String(json?.id || '').trim()
    } catch {}
  }

  if (!broadcastId || !UUID_REGEX.test(broadcastId)) {
    return NextResponse.json({ ok: false, error: 'Некорректный ID рассылки' }, { status: 400 })
  }

  const { error } = await auth.supabase
    .from('official_broadcasts')
    .delete()
    .eq('id', broadcastId)

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, deletedId: broadcastId })
}
