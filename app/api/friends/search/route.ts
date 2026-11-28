import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { canFindProfileInSearch } from '@/lib/ogonek/privacy'
import { normalizeSearchQuery, type SocialUser, type FriendshipStatus } from '@/lib/ogonek/social'
import { FALLBACK_SEED_PROFILES } from '@/lib/supabase/api'

async function loadMutualFriendIds(supabase: any, viewerId: string | null): Promise<Set<string>> {
  const mutualSet = new Set<string>()
  if (!supabase || !viewerId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(viewerId)) {
    return mutualSet
  }
  try {
    const [{ data: outRows }, { data: inRows }] = await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', viewerId),
      supabase.from('follows').select('follower_id').eq('following_id', viewerId),
    ])
    const outSet = new Set<string>((outRows || []).map((r: any) => String(r.following_id)))
    for (const r of inRows || []) {
      if (outSet.has(String((r as any).follower_id))) mutualSet.add(String((r as any).follower_id))
    }
  } catch {}
  return mutualSet
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawQuery = searchParams.get('q') || ''
  const limit = Math.min(Math.max(Number(searchParams.get('limit') || 20), 1), 50)
  const offset = Math.max(Number(searchParams.get('offset') || 0), 0)
  const viewerId = searchParams.get('viewerId') || null

  const { clean, spaceless, words } = normalizeSearchQuery(rawQuery)
  const supabase = getServerSupabase()

  // 1. Попытка вызвать RPC search_profiles_v2 (с дофильтрацией скрытых профилей)
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('search_profiles_v2', {
        search_query: rawQuery,
        page_limit: limit,
        page_offset: offset,
        viewer_id: viewerId || undefined,
      })

      if (!error && Array.isArray(data)) {
        const ids = data.map((r: any) => r.id).filter(Boolean)
        const privacyById = new Map<string, any>()
        const [privacyRowsRes, mutualSet] = await Promise.all([
          ids.length > 0
            ? supabase
                .from('profiles')
                .select('id, is_anonymous, is_hidden_from_search, who_can_find, privacy')
                .in('id', ids)
            : Promise.resolve({ data: [] as any[] }),
          loadMutualFriendIds(supabase, viewerId),
        ])
        for (const row of privacyRowsRes.data || []) {
          privacyById.set(row.id, row)
        }

        const visibleRows = data.filter((r: any) => {
          const pRow = privacyById.get(r.id) || r
          return canFindProfileInSearch({
            viewerId,
            targetProfile: pRow,
            isMutualFriend: mutualSet.has(String(r.id)) || r.friendship_status === 'accepted',
          })
        })

        const users: SocialUser[] = visibleRows.map((r: any) => ({
          id: r.id,
          username: r.username,
          displayName: r.display_name || `@${r.username}`,
          avatarUrl: r.avatar_url,
          bio: r.bio || '',
          city: r.city || '',
          streak: Number(r.streak || 0),
          verified: Boolean(r.verified),
          isFounder: Boolean(r.is_founder),
          difficultyLevel: Number(r.difficulty_level || 1),
          friendshipStatus: (r.friendship_status as FriendshipStatus) || 'none',
          isRequester: Boolean(r.is_requester),
          isFollowing: Boolean(r.is_following),
        }))

        return NextResponse.json({ users, total: users.length })
      }
    } catch {}
  }

  // 2. Fallback SQL-запрос через profiles
  if (supabase) {
    try {
      let queryBuilder = supabase.from('profiles').select('*')

      if (viewerId) {
        queryBuilder = queryBuilder.neq('id', viewerId)
      }

      if (clean) {
        if (words.length > 1 && spaceless) {
          queryBuilder = queryBuilder.or(
            `username.ilike.%${clean}%,display_name.ilike.%${clean}%,username.ilike.%${spaceless}%,display_name.ilike.%${spaceless}%`
          )
        } else {
          queryBuilder = queryBuilder.or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
        }
      }

      const { data: profiles, error } = await queryBuilder
        .order('streak_count', { ascending: false })
        .range(offset, offset + limit - 1)

      if (!error && Array.isArray(profiles)) {
        // Подгружаем реальные подписки из `follows` и заявки из `friendships`
        const targetIds = profiles.map((p) => p.id)
        let friendshipsMap: Record<string, { status: string; isRequester: boolean }> = {}
        const myFollowingSet = new Set<string>()
        const myFollowersSet = new Set<string>()

        if (viewerId && targetIds.length > 0) {
          try {
            const [followingRes, followersRes, fRes] = await Promise.all([
              supabase.from('follows').select('following_id').eq('follower_id', viewerId),
              supabase.from('follows').select('follower_id').eq('following_id', viewerId),
              supabase
                .from('friendships')
                .select('id, user_id, friend_id, status')
                .or(`user_id.eq.${viewerId},friend_id.eq.${viewerId}`),
            ])

            for (const row of followingRes.data || []) {
              if (row.following_id) myFollowingSet.add(row.following_id)
            }
            for (const row of followersRes.data || []) {
              if (row.follower_id) myFollowersSet.add(row.follower_id)
            }

            if (Array.isArray(fRes.data)) {
              for (const f of fRes.data) {
                const otherId = f.user_id === viewerId ? f.friend_id : f.user_id
                friendshipsMap[otherId] = {
                  status: f.status,
                  isRequester: f.user_id === viewerId,
                }
              }
            }
          } catch {}
        }

        const visibleProfiles = profiles.filter((p) => {
          const isMutual = myFollowingSet.has(p.id) && myFollowersSet.has(p.id)
          return canFindProfileInSearch({
            viewerId,
            targetProfile: p,
            isMutualFriend: isMutual,
          })
        })

        const users: SocialUser[] = visibleProfiles.map((p) => {
          const isFollowing = myFollowingSet.has(p.id)
          const isFollower = myFollowersSet.has(p.id)
          const isMutual = isFollowing && isFollower
          const fInfo = friendshipsMap[p.id]
          let friendshipStatus: FriendshipStatus = isMutual ? 'accepted' : 'none'
          if (!isMutual && fInfo) {
            const fStatus = String(fInfo.status || '').toLowerCase()
            if (
              fStatus === 'pending' ||
              fStatus === 'outgoing-request' ||
              fStatus === 'incoming-request'
            ) {
              friendshipStatus = fInfo.isRequester ? 'outgoing_pending' : 'incoming_pending'
            }
          }

          return {
            id: p.id,
            username: p.username,
            displayName: p.display_name || `@${p.username}`,
            avatarUrl: p.avatar_image || p.avatar_url || null,
            avatarColor: p.avatar_color || '#d76737',
            bio: p.bio || '',
            city: p.city || '',
            streak: Number(p.streak_count ?? p.streak ?? 0),
            verified: Boolean(p.verified),
            isFounder: Boolean(p.is_founder),
            difficultyLevel: Number(p.level ?? p.difficulty_level ?? 1),
            friendshipStatus,
            isRequester: fInfo?.isRequester ?? false,
            isFollowing,
          }
        })

        return NextResponse.json({ users, total: users.length })
      }
    } catch {}
  }

  // 3. Fallback через FALLBACK_SEED_PROFILES (для оффлайн/тестовой среды)
  const matched = FALLBACK_SEED_PROFILES.filter((seed) => {
    if (viewerId && seed.id === viewerId) return false
    if (!clean) return true
    const uName = seed.username.toLowerCase()
    const dName = seed.display_name.toLowerCase()
    return (
      uName.includes(clean) ||
      dName.includes(clean) ||
      (spaceless && (uName.includes(spaceless) || dName.replace(/\s+/g, '').includes(spaceless))) ||
      (words.length > 1 && words.every((w) => uName.includes(w) || dName.includes(w)))
    )
  })

  const users: SocialUser[] = matched.slice(offset, offset + limit).map((s) => ({
    id: s.id,
    username: s.username,
    displayName: s.display_name,
    avatarUrl: s.avatar_url,
    bio: s.bio || '',
    city: s.city || '',
    streak: s.streak_count ?? 0,
    verified: Boolean(s.verified),
    isFounder: false,
    difficultyLevel: s.level ?? 1,
    friendshipStatus: 'none',
  }))

  return NextResponse.json({ users, total: users.length })
}
