import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'

export const FOUNDER_USERNAME = 'cernavation'

export function normalizeFounderUsername(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^[\s@]+/, '')
    .trim()
    .toLowerCase()
}

export function isGenuineServiceRoleKey(serviceKey: string, anonKey: string): boolean {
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

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization') || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  const token = match ? match[1].trim() : ''
  return token || null
}

export async function authorizeFounder(
  request: Request,
  options: { rateLimitKey?: string; forbidMessage?: string } = {},
) {
  const ip = getClientIp(request)
  const rl = await checkRateLimit(options.rateLimitKey || 'admin-founder', ip, 90, 60_000)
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
        {
          ok: false,
          error:
            options.forbidMessage ||
            'Forbidden: доступ разрешён только основателю @cernavation',
        },
        { status: 403 },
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

export async function findFounderProfile(supabase: SupabaseClient): Promise<{
  id: string
  username: string
  display_name: string | null
  telegram_chat_id: string | null
} | null> {
  try {
    const { data } = await supabase
      .from('profiles')
      .select('id, username, display_name, telegram_chat_id')
      .ilike('username', FOUNDER_USERNAME)
      .limit(1)
      .maybeSingle()

    if (!data?.id) return null
    return {
      id: String(data.id),
      username: String(data.username || FOUNDER_USERNAME),
      display_name: typeof data.display_name === 'string' ? data.display_name : null,
      telegram_chat_id:
        typeof data.telegram_chat_id === 'string' && data.telegram_chat_id.trim()
          ? data.telegram_chat_id.trim()
          : null,
    }
  } catch {
    return null
  }
}
