import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { isValidUuid, validateSlugForApi } from '@/lib/server/tags'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const rawSlug = url.searchParams.get('slug') || ''
  const excludeId = url.searchParams.get('excludeId') || ''

  const check = validateSlugForApi(rawSlug)
  if (!check.ok) {
    return NextResponse.json({
      valid: false,
      available: false,
      slug: check.slugNormalized,
      reason: check.error || 'Некорректный #слаг',
      existingOwnerUsername: null,
    })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({
      valid: true,
      available: true,
      slug: check.slugNormalized,
      existingOwnerUsername: null,
    })
  }

  const authUser = await getAuthenticatedUser(request)

  let pubQuery = supabase
    .from('winlog_tags')
    .select('id, owner_id')
    .eq('slug_normalized', check.slugNormalized)
    .eq('is_public', true)

  if (isValidUuid(excludeId)) {
    pubQuery = pubQuery.neq('id', excludeId)
  }

  const [publicRes, ownRes] = await Promise.all([
    pubQuery.maybeSingle(),
    authUser
      ? supabase
          .from('winlog_tags')
          .select('id')
          .eq('owner_id', authUser.userId)
          .eq('slug_normalized', check.slugNormalized)
          .neq('id', isValidUuid(excludeId) ? excludeId : '00000000-0000-0000-0000-000000000000')
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const pubHit = publicRes.data
  let existingOwnerUsername: string | null = null
  if (pubHit?.owner_id) {
    const { data: ownerProf } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', String(pubHit.owner_id))
      .maybeSingle()
    existingOwnerUsername = typeof ownerProf?.username === 'string' ? ownerProf.username : null
  }

  const ownConflict = Boolean(ownRes.data)
  const publicTaken = Boolean(pubHit)
  const available = !publicTaken && !ownConflict

  return NextResponse.json({
    valid: true,
    available,
    publicTaken,
    ownConflict,
    slug: check.slugNormalized,
    existingOwnerUsername,
    reason: ownConflict
      ? 'У тебя уже есть тег с таким #слагом'
      : publicTaken
        ? `Публичный #${check.slugNormalized} уже занят`
        : undefined,
  })
}
