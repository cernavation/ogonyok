import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import type { FriendFeedPost } from '@/lib/ogonek/social'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
}

function jsonNoStore(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      ...NO_STORE_HEADERS,
      ...(init?.headers ?? {}),
    },
  })
}

function extractRequestAccessToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const t = authHeader.slice(7).trim()
    if (t) return t
  }
  const cookieHeader = request.headers.get('cookie') || ''
  const match =
    cookieHeader.match(/sb-[a-zA-Z0-9_-]+-auth-token=([^;]+)/) ||
    cookieHeader.match(/sb-access-token=([^;]+)/) ||
    cookieHeader.match(/supabase-auth-token=([^;]+)/)
  if (match && match[1]) {
    try {
      const decoded = decodeURIComponent(match[1])
      if (decoded.startsWith('[') || decoded.startsWith('{')) {
        const parsed = JSON.parse(decoded)
        return Array.isArray(parsed) ? parsed[0] || null : parsed.access_token || parsed[0] || null
      }
      return decoded
    } catch {
      return match[1]
    }
  }
  return null
}

function getFeedSupabaseClient(request: Request): SupabaseClient | null {
  const hasServiceRole = Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim())
  if (hasServiceRole) {
    return getServerSupabase()
  }
  const token = extractRequestAccessToken(request)
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim()
  if (token && url && anonKey) {
    return createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    })
  }
  return getServerSupabase()
}

function normGroupUuid(val?: string | null): string | null {
  if (!val || typeof val !== 'string') return null
  const cleaned = val
    .trim()
    .replace(/^group:(group-)?/i, '')
    .replace(/^group-/i, '')
    .toLowerCase()
  return cleaned || null
}

function dayBelongsToAnyGroup(d: any, targetSet: Set<string>): boolean {
  if (d.visibility !== 'group') return false
  const single = normGroupUuid(d.group_id)
  if (single && targetSet.has(single)) return true
  if (Array.isArray(d.target_group_ids)) {
    return d.target_group_ids.some((tid: string) => {
      const n = normGroupUuid(tid)
      return Boolean(n && targetSet.has(n))
    })
  }
  return false
}

function dayBelongsToGroup(d: any, targetGroupUuid: string): boolean {
  if (d.visibility !== 'group') return false
  const single = normGroupUuid(d.group_id)
  if (single === targetGroupUuid) return true
  if (Array.isArray(d.target_group_ids)) {
    return d.target_group_ids.some((tid: string) => normGroupUuid(tid) === targetGroupUuid)
  }
  return false
}

function mapRpcRowsToPosts(rows: any[], tab: 'friends' | 'following'): FriendFeedPost[] {
  return (rows || []).map((r: any) => {
    const rawPrides = Array.isArray(r.prides) ? r.prides : []
    const rawGrats = Array.isArray(r.gratitudes) ? r.gratitudes : []
    const dayVis = (r.visibility || (tab === 'following' ? 'public' : 'friends')) as
      | 'public'
      | 'friends'
      | 'group'
    const dayPrides = rawPrides
      .filter((p: any) => {
        const vis = p?.visibility || dayVis
        if (vis === 'private') return false
        if (tab === 'following' && vis !== 'public') return false
        return true
      })
      .map((p: any, idx: number) => ({
        id: String(p.id || `${r.day_uuid || r.day_id}_p_${idx}`),
        text: p.text || '',
        scale: typeof p.scale === 'number' ? p.scale : undefined,
        overcome: typeof p.overcome === 'number' ? p.overcome : undefined,
        visibility: p.visibility || dayVis,
        groupId: p.groupId || p.group_id || r.group_id || null,
      }))
    const dayGrats = rawGrats
      .filter((g: any) => {
        const vis = g?.visibility || dayVis
        if (vis === 'private') return false
        if (tab === 'following' && vis !== 'public') return false
        return true
      })
      .map((g: any, idx: number) => ({
        id: String(g.id || `${r.day_uuid || r.day_id}_g_${idx}`),
        text: g.text || '',
        rating: typeof g.rating === 'number' ? g.rating : undefined,
        visibility: g.visibility || dayVis,
        groupId: g.groupId || g.group_id || r.group_id || null,
      }))

    return {
      id: String(r.day_id || r.day_client_id || r.day_uuid),
      dayUuid: r.day_uuid || null,
      dayNumber: Number(r.day_id || r.day_client_id) || 1,
      userId: String(r.user_id),
      username: r.username || 'user',
      displayName: r.display_name || `@${r.username || 'user'}`,
      avatarUrl: r.avatar_url || null,
      avatarColor: r.avatar_color || '#FF5C00',
      verified: Boolean(r.verified),
      streak: Number(r.streak ?? 0),
      lastSeenAt: r.last_seen_at || null,
      dayDate: r.date_iso || r.day_date || r.created_at,
      title: dayPrides[0]?.text || r.title || `День #${r.day_id || 1}`,
      visibility: dayVis,
      groupId: r.group_id || null,
      groupName: r.group_name || null,
      photos: Array.isArray(r.photos) ? r.photos : [],
      score: typeof r.ai_score === 'number' ? r.ai_score : undefined,
      aiScore: typeof r.ai_score === 'number' ? r.ai_score : undefined,
      aiVerdict: r.ai_verdict || undefined,
      createdAt: r.created_at,
      prides: dayPrides,
      gratitudes: dayGrats,
    }
  })
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const authUser = await getAuthenticatedUser(request).catch(() => null)
  const queryViewer = searchParams.get('viewerId')
  const viewerId =
    authUser?.userId ||
    (queryViewer && UUID_REGEX.test(queryViewer) ? queryViewer : null)

  const tab = searchParams.get('tab') === 'following' ? 'following' : 'friends'
  const summaryOnly = searchParams.get('summary') === '1'
  const rawGroupId = searchParams.get('groupId')
  const requestedGroupUuid = rawGroupId ? normGroupUuid(rawGroupId) : null
  const sinceFriendsAt = searchParams.get('sinceFriendsAt')
  const sinceFollowingAt = searchParams.get('sinceFollowingAt')
  const limit = Math.min(Math.max(Number(searchParams.get('limit') || 30), 1), 60)
  const offset = Math.max(Number(searchParams.get('offset') || 0), 0)

  if (!viewerId) {
    return jsonNoStore(summaryOnly ? { friendsUnread: 0, followingUnread: 0 } : { posts: [] })
  }

  const supabase = getFeedSupabaseClient(request)
  if (!supabase) {
    return jsonNoStore(summaryOnly ? { friendsUnread: 0, followingUnread: 0 } : { posts: [] })
  }

  try {
    // 1. Социальный граф зрителя: подписки, подписчики, legacy-дружбы, блокировки и группы
    const [followingRes, followersRes, legacyFriendsRes, blockRes, memberGroupsRes, ownedGroupsRes] =
      await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', viewerId),
        supabase.from('follows').select('follower_id').eq('following_id', viewerId),
        supabase
          .from('friendships')
          .select('*')
          .or(`user_id.eq.${viewerId},friend_id.eq.${viewerId}`),
        supabase
          .from('blocks')
          .select('blocker_id, blocked_id')
          .or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`),
        supabase.from('chat_group_members').select('group_id').eq('user_id', viewerId),
        supabase.from('chat_groups').select('id, title, avatar_emoji').eq('creator_id', viewerId),
      ])

    const blockedSet = new Set<string>()
    for (const b of blockRes.data || []) {
      const other = b.blocker_id === viewerId ? b.blocked_id : b.blocker_id
      if (other) blockedSet.add(String(other))
    }

    const rawFollowingSet = new Set<string>(
      (followingRes.data || []).map((r: any) => String(r.following_id || '')).filter(Boolean)
    )
    const rawFollowersSet = new Set<string>(
      (followersRes.data || []).map((r: any) => String(r.follower_id || '')).filter(Boolean)
    )

    const mutualFriendSet = new Set<string>()
    for (const fid of rawFollowersSet) {
      if (fid !== viewerId && rawFollowingSet.has(fid) && !blockedSet.has(fid)) {
        mutualFriendSet.add(fid)
      }
    }

    for (const f of (legacyFriendsRes.data || []) as Array<Record<string, any>>) {
      const status = String(f.status || '').toLowerCase()
      if (status !== 'accepted' && status !== 'friend') continue
      const peerId: string = String(
        f.user_id === viewerId
          ? f.friend_id || f.addressee_id || ''
          : f.friend_id === viewerId || f.addressee_id === viewerId
          ? f.user_id || f.requester_id || ''
          : ''
      )
      if (peerId && peerId !== viewerId && !blockedSet.has(peerId)) {
        mutualFriendSet.add(peerId)
        rawFollowingSet.add(peerId)
      }
    }

    const activeFollowingIds = Array.from(rawFollowingSet).filter(
      (id) => id && id !== viewerId && !blockedSet.has(id)
    )
    const activeFriendIds = Array.from(mutualFriendSet)

    const viewerGroupIdsSet = new Set<string>()
    const groupMetaMap = new Map<string, { title: string; emoji?: string }>()
    for (const m of memberGroupsRes.data || []) {
      const gid = normGroupUuid(m.group_id)
      if (gid) viewerGroupIdsSet.add(gid)
    }
    for (const g of ownedGroupsRes.data || []) {
      const gid = normGroupUuid(g.id)
      if (gid) {
        viewerGroupIdsSet.add(gid)
        groupMetaMap.set(gid, { title: g.title || 'Группа', emoji: g.avatar_emoji || '👥' })
      }
    }

    const extraGroupIds = Array.from(viewerGroupIdsSet).filter((id) => !groupMetaMap.has(id))
    if (extraGroupIds.length > 0) {
      const { data: extraGroups } = await supabase
        .from('chat_groups')
        .select('id, title, avatar_emoji')
        .in('id', extraGroupIds)
      for (const g of extraGroups || []) {
        const gid = normGroupUuid(g.id)
        if (gid) {
          groupMetaMap.set(gid, {
            title: g.title || 'Группа',
            emoji: g.avatar_emoji || '👥',
          })
        }
      }
    }

    // 2. Режим краткой сводки непрочитанных постов на вкладках «Друзья» и «Подписки»
    if (summaryOnly) {
      const checkDayGroupVisible = (d: any): boolean => {
        if (d.visibility === 'public' || d.visibility === 'friends') return true
        if (d.visibility === 'group') {
          return dayBelongsToAnyGroup(d, viewerGroupIdsSet)
        }
        return false
      }

      const [viewerProfRes, friendsRecentRes, followingRecentRes] = await Promise.all([
        !sinceFriendsAt || !sinceFollowingAt
          ? supabase
              .from('profiles')
              .select('last_viewed_friends_feed_at, last_viewed_following_feed_at')
              .eq('id', viewerId)
              .maybeSingle()
          : Promise.resolve({ data: null as any }),
        activeFriendIds.length > 0
          ? supabase
              .from('days')
              .select('id, visibility, group_id, target_group_ids, created_at')
              .in('user_id', activeFriendIds)
              .in('visibility', ['public', 'friends', 'group'])
              .order('created_at', { ascending: false })
              .limit(100)
          : Promise.resolve({ data: [] as any[] }),
        activeFollowingIds.length > 0
          ? supabase
              .from('days')
              .select('id, visibility, created_at')
              .in('user_id', activeFollowingIds)
              .eq('visibility', 'public')
              .order('created_at', { ascending: false })
              .limit(100)
          : Promise.resolve({ data: [] as any[] }),
      ])

      const effectiveFriendsIso =
        sinceFriendsAt || viewerProfRes.data?.last_viewed_friends_feed_at || null
      const effectiveFollowingIso =
        sinceFollowingAt || viewerProfRes.data?.last_viewed_following_feed_at || null

      const sinceFriendsMs = effectiveFriendsIso ? new Date(effectiveFriendsIso).getTime() : 0
      const sinceFollowingMs = effectiveFollowingIso ? new Date(effectiveFollowingIso).getTime() : 0

      const friendsUnread = (friendsRecentRes.data || []).filter((d: any) => {
        if (!checkDayGroupVisible(d)) return false
        if (!sinceFriendsMs || !Number.isFinite(sinceFriendsMs)) return true
        const createdMs = new Date(d.created_at).getTime()
        return Number.isFinite(createdMs) && createdMs > sinceFriendsMs
      }).length

      const followingUnread = (followingRecentRes.data || []).filter((d: any) => {
        if (!sinceFollowingMs || !Number.isFinite(sinceFollowingMs)) return true
        const createdMs = new Date(d.created_at).getTime()
        return Number.isFinite(createdMs) && createdMs > sinceFollowingMs
      }).length

      return jsonNoStore({ friendsUnread, followingUnread })
    }

    // 3. Прямая, железобетонная загрузка дней для вкладок «Друзья» и «Подписки»
    const includeSelfInGroup =
      tab === 'friends' && Boolean(requestedGroupUuid && viewerGroupIdsSet.has(requestedGroupUuid))

    let visibleDays: any[] = []

    if (tab === 'following') {
      if (activeFollowingIds.length > 0) {
        const { data: pubDays, error: pubErr } = await supabase
          .from('days')
          .select('*')
          .in('user_id', activeFollowingIds)
          .eq('visibility', 'public')
          .order('created_at', { ascending: false })
          .order('day_number', { ascending: false })
          .range(offset, offset + limit - 1)

        if (!pubErr && Array.isArray(pubDays)) {
          visibleDays = pubDays.filter((d: any) => d.visibility === 'public')
        }
      }

      if (visibleDays.length === 0) {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('get_following_feed_v1', {
          p_limit: limit,
          p_offset: offset,
          p_viewer_id: viewerId,
        })
        if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
          return jsonNoStore({ posts: mapRpcRowsToPosts(rpcRows, 'following') })
        }
      }
    } else {
      // Вкладка «Друзья»
      if (requestedGroupUuid) {
        if (viewerGroupIdsSet.has(requestedGroupUuid)) {
          const { data: groupDays } = await supabase
            .from('days')
            .select('*')
            .eq('visibility', 'group')
            .order('created_at', { ascending: false })
            .order('day_number', { ascending: false })
            .range(offset, offset + Math.min(limit * 3, 120) - 1)

          visibleDays = (groupDays || [])
            .filter((d: any) => {
              const uid = String(d.user_id || '')
              if (!uid || blockedSet.has(uid)) return false
              if (uid === viewerId && !includeSelfInGroup) return false
              return dayBelongsToGroup(d, requestedGroupUuid)
            })
            .slice(0, limit)
        }
      } else {
        const viewerGroupIds = Array.from(viewerGroupIdsSet)
        const [friendDaysRes, groupDaysRes] = await Promise.all([
          activeFriendIds.length > 0
            ? supabase
                .from('days')
                .select('*')
                .in('user_id', activeFriendIds)
                .in('visibility', ['public', 'friends'])
                .order('created_at', { ascending: false })
                .order('day_number', { ascending: false })
                .range(offset, offset + limit - 1)
            : Promise.resolve({ data: [] as any[], error: null }),
          viewerGroupIds.length > 0
            ? supabase
                .from('days')
                .select('*')
                .eq('visibility', 'group')
                .neq('user_id', viewerId)
                .order('created_at', { ascending: false })
                .order('day_number', { ascending: false })
                .limit(limit * 2)
            : Promise.resolve({ data: [] as any[], error: null }),
        ])

        const mergedById = new Map<string, any>()
        for (const d of friendDaysRes.data || []) {
          if (d?.visibility === 'public' || d?.visibility === 'friends') {
            mergedById.set(String(d.id), d)
          }
        }
        for (const d of groupDaysRes.data || []) {
          const uid = String(d?.user_id || '')
          if (!uid || uid === viewerId || blockedSet.has(uid)) continue
          if (dayBelongsToAnyGroup(d, viewerGroupIdsSet)) {
            mergedById.set(String(d.id), d)
          }
        }

        visibleDays = Array.from(mergedById.values())
          .sort((a: any, b: any) => {
            const tb = b?.created_at ? new Date(b.created_at).getTime() : 0
            const ta = a?.created_at ? new Date(a.created_at).getTime() : 0
            if (tb !== ta) return tb - ta
            return Number(b?.day_number || 0) - Number(a?.day_number || 0)
          })
          .slice(0, limit)
      }

      if (visibleDays.length === 0 && !requestedGroupUuid) {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('get_friend_feed_v1', {
          p_limit: limit,
          p_offset: offset,
          p_viewer_id: viewerId,
        })
        if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
          return jsonNoStore({ posts: mapRpcRowsToPosts(rpcRows, 'friends') })
        }
      }
    }

    if (visibleDays.length === 0) {
      return jsonNoStore({ posts: [] })
    }

    // 4. Подтягиваем профили авторов, не-приватные prides и gratitudes по day_client_id И/ИЛИ day_id
    const dayAuthorIds = Array.from(new Set(visibleDays.map((d: any) => String(d.user_id))))
    const dayClientIds = Array.from(
      new Set(
        visibleDays.flatMap((d: any) => {
          const keys: string[] = []
          if (d.client_id != null && String(d.client_id).trim() !== '') {
            keys.push(String(d.client_id).trim())
          }
          if (d.day_number != null && String(d.day_number).trim() !== '') {
            keys.push(String(d.day_number).trim())
          }
          return keys
        })
      )
    )
    const dayUuids = Array.from(
      new Set(visibleDays.map((d: any) => String(d.id || '')).filter((id) => UUID_REGEX.test(id)))
    )

    const [
      profilesRes,
      pridesByClientRes,
      pridesByDayIdRes,
      gratsByClientRes,
      gratsByDayIdRes,
    ] = await Promise.all([
      supabase.from('profiles').select('*').in('id', dayAuthorIds),
      dayClientIds.length > 0
        ? supabase
            .from('prides')
            .select('*')
            .in('user_id', dayAuthorIds)
            .in('day_client_id', dayClientIds)
            .neq('visibility', 'private')
            .order('position', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      dayUuids.length > 0
        ? supabase
            .from('prides')
            .select('*')
            .in('user_id', dayAuthorIds)
            .in('day_id', dayUuids)
            .neq('visibility', 'private')
            .order('position', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      dayClientIds.length > 0
        ? supabase
            .from('gratitudes')
            .select('*')
            .in('user_id', dayAuthorIds)
            .in('day_client_id', dayClientIds)
            .neq('visibility', 'private')
            .order('position', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
      dayUuids.length > 0
        ? supabase
            .from('gratitudes')
            .select('*')
            .in('user_id', dayAuthorIds)
            .in('day_id', dayUuids)
            .neq('visibility', 'private')
            .order('position', { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
    ])

    const profileMap = new Map<string, any>()
    for (const p of profilesRes.data || []) {
      profileMap.set(String(p.id), p)
    }

    const indexChildEntries = (rowsA: any[], rowsB: any[]) => {
      const map = new Map<string, any[]>()
      const addToKey = (key: string, item: any) => {
        const arr = map.get(key) ?? []
        const itemId = item?.id != null ? String(item.id) : `${item?.position ?? ''}:${item?.text ?? ''}`
        if (!arr.some((x) => (x?.id != null ? String(x.id) : `${x?.position ?? ''}:${x?.text ?? ''}`) === itemId)) {
          arr.push(item)
          map.set(key, arr)
        }
      }
      for (const row of [...(rowsA || []), ...(rowsB || [])]) {
        if (!row) continue
        if (row.day_client_id != null && String(row.day_client_id).trim() !== '') {
          addToKey(`${row.user_id}:c:${String(row.day_client_id).trim()}`, row)
        }
        if (row.day_id != null && String(row.day_id).trim() !== '') {
          addToKey(`${row.user_id}:d:${String(row.day_id).trim()}`, row)
        }
      }
      return map
    }

    const pridesIndex = indexChildEntries(pridesByClientRes.data || [], pridesByDayIdRes.data || [])
    const gratIndex = indexChildEntries(gratsByClientRes.data || [], gratsByDayIdRes.data || [])

    const collectForDay = (indexMap: Map<string, any[]>, d: any): any[] => {
      const merged: any[] = []
      const seen = new Set<string>()
      const keysToCheck: string[] = []
      if (d.client_id != null && String(d.client_id).trim() !== '') {
        keysToCheck.push(`${d.user_id}:c:${String(d.client_id).trim()}`)
      }
      if (d.day_number != null && String(d.day_number).trim() !== '') {
        keysToCheck.push(`${d.user_id}:c:${String(d.day_number).trim()}`)
      }
      if (d.id != null && String(d.id).trim() !== '') {
        keysToCheck.push(`${d.user_id}:d:${String(d.id).trim()}`)
      }
      for (const k of keysToCheck) {
        for (const item of indexMap.get(k) ?? []) {
          const itemKey = item?.id != null ? String(item.id) : `${item?.position ?? ''}:${item?.text ?? ''}`
          if (seen.has(itemKey)) continue
          seen.add(itemKey)
          merged.push(item)
        }
      }
      return merged.sort((a, b) => {
        const pa = typeof a?.position === 'number' ? a.position : Number.MAX_SAFE_INTEGER
        const pb = typeof b?.position === 'number' ? b.position : Number.MAX_SAFE_INTEGER
        if (pa !== pb) return pa - pb
        return String(a?.num ?? '').localeCompare(String(b?.num ?? ''), 'en', { numeric: true })
      })
    }

    const missingGids = Array.from(
      new Set(
        visibleDays
          .map((d: any) => normGroupUuid(d.group_id))
          .filter((gid): gid is string => Boolean(gid && !groupMetaMap.has(gid)))
      )
    )
    if (missingGids.length > 0) {
      const { data: gRows } = await supabase
        .from('chat_groups')
        .select('id, title, avatar_emoji')
        .in('id', missingGids)
      for (const g of gRows || []) {
        const gid = normGroupUuid(g.id)
        if (gid) {
          groupMetaMap.set(gid, {
            title: g.title || 'Группа',
            emoji: g.avatar_emoji || '👥',
          })
        }
      }
    }

    const posts: FriendFeedPost[] = visibleDays.map((d: any) => {
      const prof = profileMap.get(String(d.user_id)) || {}
      const dayPrides = collectForDay(pridesIndex, d)
        .filter((p: any) => {
          const itemVis = p.visibility || d.visibility || 'public'
          if (itemVis === 'private') return false
          if (tab === 'following' && itemVis !== 'public') return false
          if (itemVis === 'group') {
            const pgid = normGroupUuid(p.group_id || d.group_id)
            return Boolean(pgid && viewerGroupIdsSet.has(pgid))
          }
          return true
        })
        .map((p: any) => ({
          id: String(p.id),
          text: p.text || '',
          scale: typeof p.scale === 'number' ? p.scale : undefined,
          overcome: typeof p.overcome === 'number' ? p.overcome : undefined,
          visibility: p.visibility || d.visibility,
          groupId: p.group_id || d.group_id || null,
        }))

      const dayGrats = collectForDay(gratIndex, d)
        .filter((g: any) => {
          const itemVis = g.visibility || d.visibility || 'public'
          if (itemVis === 'private') return false
          if (tab === 'following' && itemVis !== 'public') return false
          if (itemVis === 'group') {
            const ggid = normGroupUuid(g.group_id || d.group_id)
            return Boolean(ggid && viewerGroupIdsSet.has(ggid))
          }
          return true
        })
        .map((g: any) => ({
          id: String(g.id),
          text: g.text || '',
          rating: typeof g.rating === 'number' ? g.rating : undefined,
          visibility: g.visibility || d.visibility,
          groupId: g.group_id || d.group_id || null,
        }))

      const groupKey = normGroupUuid(d.group_id)
      const gMeta = groupKey ? groupMetaMap.get(groupKey) : undefined
      const fallbackFirstPride = dayPrides[0]?.text
      const parsedNum = Number(d.day_number || d.client_id) || 1
      const profStreak = Math.max(Number(prof.streak_count ?? 0) || 0, Number(prof.streak ?? 0) || 0)

      return {
        id: String(d.day_number || d.client_id || d.id),
        dayUuid: String(d.id),
        dayNumber: parsedNum,
        userId: String(d.user_id),
        username: prof.username || 'user',
        displayName: prof.display_name || `@${prof.username || 'user'}`,
        avatarUrl: prof.avatar_image || prof.avatar_url || null,
        avatarColor: prof.avatar_color || '#FF5C00',
        verified: Boolean(prof.verified),
        streak: profStreak,
        lastSeenAt: prof.last_seen_at || null,
        dayDate: d.date_iso || d.day_date || d.created_at,
        title:
          d.visibility === 'public' || dayPrides.length > 0
            ? fallbackFirstPride || d.title || `День #${parsedNum}`
            : `День #${parsedNum}`,
        visibility: d.visibility,
        groupId: d.group_id || null,
        groupName: gMeta?.title || null,
        photos: Array.isArray(d.photos) ? d.photos : [],
        score: typeof d.ai_score === 'number' ? d.ai_score : undefined,
        aiScore: typeof d.ai_score === 'number' ? d.ai_score : undefined,
        aiVerdict: d.ai_verdict || undefined,
        createdAt: d.created_at,
        prides: dayPrides,
        gratitudes: dayGrats,
      }
    })

    return jsonNoStore({ posts })
  } catch (err: any) {
    return jsonNoStore({ error: err?.message || 'Server error', posts: [] }, { status: 500 })
  }
}
