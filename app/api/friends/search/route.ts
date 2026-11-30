import { NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import {
  canFindProfileInSearch,
  canSeeStreakForViewer,
  isProfilePrivateForViewer,
  resolveAllowMessagesFrom,
} from '@/lib/ogonek/privacy'
import { normalizeSearchQuery, type SocialUser, type FriendshipStatus } from '@/lib/ogonek/social'
import { FALLBACK_SEED_PROFILES } from '@/lib/supabase/api'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function loadMutualAndBlockSets(
  supabase: any,
  viewerId: string | null
): Promise<{ mutualSet: Set<string>; blockedSet: Set<string> }> {
  const mutualSet = new Set<string>()
  const blockedSet = new Set<string>()
  if (!supabase || !viewerId || !UUID_REGEX.test(viewerId)) {
    return { mutualSet, blockedSet }
  }
  try {
    const [{ data: outRows }, { data: inRows }, { data: myBlocks }, { data: blockedMe }] =
      await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', viewerId),
        supabase.from('follows').select('follower_id').eq('following_id', viewerId),
        supabase.from('blocks').select('blocked_id').eq('blocker_id', viewerId),
        supabase.from('blocks').select('blocker_id').eq('blocked_id', viewerId),
      ])

    const outSet = new Set<string>((outRows || []).map((r: any) => String(r.following_id)))
    for (const r of inRows || []) {
      if (outSet.has(String((r as any).follower_id))) mutualSet.add(String((r as any).follower_id))
    }
    for (const b of myBlocks || []) {
      if ((b as any).blocked_id) blockedSet.add(String((b as any).blocked_id))
    }
    for (const b of blockedMe || []) {
      if ((b as any).blocker_id) blockedSet.add(String((b as any).blocker_id))
    }
  } catch {}
  return { mutualSet, blockedSet }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawQuery = searchParams.get('q') || ''
  const limit = Math.min(Math.max(Number(searchParams.get('limit') || 20), 1), 50)
  const offset = Math.max(Number(searchParams.get('offset') || 0), 0)
  const viewerId = searchParams.get('viewerId') || null

  const { clean, spaceless, words } = normalizeSearchQuery(rawQuery)
  const supabase = getServerSupabase()

  // 1. Поиск в SQL `profiles` напрямую (гарантирует видимость ВСЕХ не-заблокированных пользователей без устаревших RPC фильтров)
  if (supabase) {
    try {
      let queryBuilder = supabase.from('profiles').select('*')

      if (viewerId && UUID_REGEX.test(viewerId)) {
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

      const [{ data: profiles, error }, { blockedSet }] = await Promise.all([
        queryBuilder.order('updated_at', { ascending: false }).range(offset, offset + limit - 1),
        loadMutualAndBlockSets(supabase, viewerId),
      ])

      if (!error && Array.isArray(profiles)) {
        const filteredByQuery = profiles.filter((p) => {
          if (viewerId && !UUID_REGEX.test(viewerId) && p.username?.toLowerCase() === viewerId.toLowerCase()) {
            return false
          }
          return canFindProfileInSearch({
            viewerId,
            targetProfile: p,
            isBlocked: blockedSet.has(String(p.id)),
          })
        })

        let friendshipsMap: Record<string, { status: string; isRequester: boolean }> = {}
        const myFollowingSet = new Set<string>()
        const myFollowersSet = new Set<string>()

        if (viewerId && UUID_REGEX.test(viewerId) && filteredByQuery.length > 0) {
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

        const users: SocialUser[] = filteredByQuery.map((p) => {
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

          const isPrivate = isProfilePrivateForViewer({
            viewerId,
            targetProfile: p,
            isMutualFriend: isMutual,
          })
          const showStreak = canSeeStreakForViewer({
            viewerId,
            targetProfile: p,
            isMutualFriend: isMutual,
          })

          return {
            id: p.id,
            username: p.username,
            displayName: p.display_name || `@${p.username}`,
            avatarUrl: p.avatar_image || p.avatar_url || null,
            avatarColor: p.avatar_color || '#d76737',
            bio: isPrivate ? '' : p.bio || '',
            city: isPrivate ? '' : p.city || '',
            streak: showStreak ? Number(p.streak_count ?? p.streak ?? 0) : 0,
            streakHidden: !showStreak,
            isPrivate,
            verified: Boolean(p.verified),
            isFounder: Boolean(p.is_founder),
            difficultyLevel: isPrivate ? undefined : Number(p.level ?? p.difficulty_level ?? 1),
            friendshipStatus,
            isRequester: fInfo?.isRequester ?? false,
            isFollowing,
            allowMessagesFrom: resolveAllowMessagesFrom(p),
          }
        })

        return NextResponse.json({ users, total: users.length })
      }
    } catch {}
  }

  // 2. Fallback через FALLBACK_SEED_PROFILES (для оффлайн/тестовой среды)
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
    avatarColor: s.avatar_color || '#d76737',
    bio: s.bio || '',
    city: s.city || '',
    streak: s.streak_count ?? 0,
    verified: Boolean(s.verified),
    isFounder: false,
    difficultyLevel: s.level ?? 1,
    friendshipStatus: 'none',
    allowMessagesFrom: resolveAllowMessagesFrom(s),
  }))

  return NextResponse.json({ users, total: users.length })
}
