import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { resolveTagsBatch } from '@/lib/server/tags'
import { isLikelyHexColor, MAX_TAGS_PER_BATCH, normalizeTagSlug } from '@/lib/ogonek/tags'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const rawSlugs = url.searchParams.get('slugs') || ''

  const slugs = Array.from(
    new Set(
      rawSlugs
        .split(',')
        .map((s) => normalizeTagSlug(s))
        .filter((s) => s.length >= 2 && s.length <= 32 && /\p{L}/u.test(s) && !isLikelyHexColor(s)),
    ),
  ).slice(0, MAX_TAGS_PER_BATCH)

  if (slugs.length === 0) {
    return NextResponse.json({ tags: {} })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    const empty: Record<string, null> = {}
    for (const s of slugs) empty[s] = null
    return NextResponse.json({ tags: empty })
  }

  const authUser = await getAuthenticatedUser(request)
  const tags = await resolveTagsBatch(supabase, slugs, authUser?.userId ?? null, {
    withCounts: true,
  })

  return NextResponse.json({ tags })
}
