import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'
import { canMessageUser, isProfileHiddenFromSearch } from '@/lib/ogonek/privacy'
import { FALLBACK_SEED_PROFILES } from '@/lib/supabase/api'
import {
  MAX_MENTIONS_PER_BATCH,
  isValidMentionUsername,
  normalizeMentionUsername,
  selectLatestVisiblePride,
  type MentionPrideDayRow,
  type MentionPrideRow,
  type MentionProfile,
} from '@/lib/ogonek/mentions'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function escapeIlike(val: string): string {
  return val.replace(/[\\%_]/g, (m) => `\\${m}`)
}

export async function GET(request: Request) {
  const ip = getClientIp(request)
  const rl = await checkRateLimit('profiles-mentions-get', ip, 120, 60_000)
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
  }

  const { searchParams } = new URL(request.url)
  const rawList = (searchParams.get('usernames') || '')
    .split(',')
    .map((u) => normalizeMentionUsername(u))
    .filter((u) => isValidMentionUsername(u))

  const uniqueUsernames = Array.from(new Set(rawList)).slice(0, MAX_MENTIONS_PER_BATCH)
  if (uniqueUsernames.length === 0) {
    return NextResponse.json({ profiles: {} })
  }

  const authUser = await getAuthenticatedUser(request).catch(() => null)
  const viewerId = authUser?.userId && UUID_REGEX.test(authUser.userId) ? authUser.userId : null
  const supabase = getServerSupabase()

  if (!supabase) {
    const profiles: Record<string, MentionProfile> = {}
    for (const uname of uniqueUsernames) {
      const seed = FALLBACK_SEED_PROFILES.find((p) => p.username.toLowerCase() === uname)
      if (!seed) continue
      profiles[uname] = {
        id: seed.id,
        username: seed.username,
        name: seed.display_name || `@${seed.username}`,
        avatar: seed.avatar_image || seed.avatar_url || null,
        avatarColor: seed.avatar_color || '#18181f',
        verified: Boolean(seed.verified),
        streak: Number(seed.streak_count ?? seed.streak ?? 0),
        bio: seed.bio || '',
        latestVisiblePride: null,
        isMutualFriend: false,
        canMessage: true,
      }
    }
    return NextResponse.json({ profiles })
  }

  try {
    const orFilters = uniqueUsernames
      .map((u) => `username.ilike.${escapeIlike(u)}`)
      .join(',')

    const { data: profileRows, error: profError } = await supabase
      .from('profiles')
      .select(
        'id, username, display_name, avatar_url, avatar_image, avatar_color, verified, streak_count, streak, bio, is_anonymous, who_can_message, allow_messages_from, privacy'
      )
      .or(orFilters)

    if (profError || !Array.isArray(profileRows) || profileRows.length === 0) {
      return NextResponse.json({ profiles: {} })
    }

    const rowByKey = new Map<string, any>()
    for (const row of profileRows) {
      const key = normalizeMentionUsername(row?.username || '')
      if (key && uniqueUsernames.includes(key) && !rowByKey.has(key)) {
        rowByKey.set(key, row)
      }
    }

    const matchedRows = Array.from(rowByKey.values())
    const targetIds = matchedRows.map((r) => String(r.id)).filter((id) => UUID_REGEX.test(id))
    if (targetIds.length === 0) {
      return NextResponse.json({ profiles: {} })
    }

    const blockedSet = new Set<string>()
    const followingSet = new Set<string>()
    const followerSet = new Set<string>()
    const mutualSet = new Set<string>()

    if (viewerId) {
      const inList = `(${targetIds.join(',')})`
      const [blockRes, followingRes, followerRes, friendshipRes] = await Promise.all([
        supabase
          .from('blocks')
          .select('blocker_id, blocked_id')
          .or(`and(blocker_id.eq.${viewerId},blocked_id.in.${inList}),and(blocked_id.eq.${viewerId},blocker_id.in.${inList})`),
        supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', viewerId)
          .in('following_id', targetIds),
        supabase
          .from('follows')
          .select('follower_id')
          .eq('following_id', viewerId)
          .in('follower_id', targetIds),
        supabase
          .from('friendships')
          .select('user_id, friend_id')
          .eq('status', 'accepted')
          .or(`and(user_id.eq.${viewerId},friend_id.in.${inList}),and(friend_id.eq.${viewerId},user_id.in.${inList})`),
      ])

      for (const b of blockRes.data || []) {
        const peer = b.blocker_id === viewerId ? b.blocked_id : b.blocker_id
        if (peer) blockedSet.add(String(peer))
      }
      for (const f of followingRes.data || []) {
        if (f.following_id) followingSet.add(String(f.following_id))
      }
      for (const f of followerRes.data || []) {
        if (f.follower_id) followerSet.add(String(f.follower_id))
      }
      for (const tid of targetIds) {
        if (tid !== viewerId && followingSet.has(tid) && followerSet.has(tid) && !blockedSet.has(tid)) {
          mutualSet.add(tid)
        }
      }
      const frList = (friendshipRes as { data?: Array<{ user_id?: string | null; friend_id?: string | null }> | null })?.data || []
      for (const fr of frList) {
        const peer: string = String(fr.user_id === viewerId ? (fr.friend_id || '') : (fr.user_id || ''))
        if (peer && peer !== viewerId && !blockedSet.has(peer)) {
          mutualSet.add(peer)
        }
      }
    }

    // Дни подгружаем только для незаблокированных пользователей, допускающих хотя бы public или friends
    const allowedForDaysIds = matchedRows
      .filter((r) => {
        const id = String(r.id)
        if (blockedSet.has(id)) return false
        const isAnon = r.is_anonymous === true || r.privacy?.is_anonymous === true
        if (isAnon && viewerId !== id) return false
        return true
      })
      .map((r) => String(r.id))

    const daysByUser = new Map<string, MentionPrideDayRow[]>()
    const pridesByUser = new Map<string, MentionPrideRow[]>()

    if (allowedForDaysIds.length > 0) {
      const { data: batchDays } = await supabase
        .from('days')
        .select('id, user_id, client_id, day_number, day_date, date_iso, created_at, status, visibility')
        .in('user_id', allowedForDaysIds)
        .in('visibility', ['public', 'friends'])
        .order('date_iso', { ascending: false })
        .order('day_number', { ascending: false })
        .limit(300)

      for (const d of batchDays || []) {
        const uid = String(d.user_id)
        const list = daysByUser.get(uid) ?? []
        if (list.length < 5) {
          list.push(d)
          daysByUser.set(uid, list)
        }
      }

      // Если у кого-то >300 дней вытеснили остальных участников из общего батча, добираем top-5 для недостающих
      if (allowedForDaysIds.length > 1 && (batchDays?.length ?? 0) >= 300) {
        const missingIds = allowedForDaysIds.filter((id) => !daysByUser.has(id))
        if (missingIds.length > 0) {
          const extra = await Promise.all(
            missingIds.map((uid) =>
              supabase
                .from('days')
                .select('id, user_id, client_id, day_number, day_date, date_iso, created_at, status, visibility')
                .eq('user_id', uid)
                .in('visibility', ['public', 'friends'])
                .order('date_iso', { ascending: false })
                .order('day_number', { ascending: false })
                .limit(5)
            )
          )
          extra.forEach((res, idx) => {
            if (Array.isArray(res.data) && res.data.length > 0) {
              daysByUser.set(missingIds[idx], res.data)
            }
          })
        }
      }

      // Собираем идентификаторы этих дней и одним запросом получаем видимые гордости
      const collectedDays = Array.from(daysByUser.values()).flat()
      if (collectedDays.length > 0) {
        const activeUserIds = Array.from(daysByUser.keys())
        const dayUuids = Array.from(
          new Set(
            collectedDays
              .map((d) => (d.id != null ? String(d.id) : ''))
              .filter((id) => UUID_REGEX.test(id))
          )
        )
        const dayClientIds = Array.from(
          new Set(
            collectedDays
              .flatMap((d) => [
                d.client_id != null ? String(d.client_id) : '',
                d.day_number != null ? String(d.day_number) : '',
              ])
              .filter(Boolean)
          )
        )

        const orClauses: string[] = []
        if (dayUuids.length > 0) {
          orClauses.push(`day_id.in.(${dayUuids.join(',')})`)
        }
        if (dayClientIds.length > 0) {
          const quoted = dayClientIds.map((c) => `"${c.replace(/"/g, '\\"')}"`).join(',')
          orClauses.push(`day_client_id.in.(${quoted})`)
        }

        if (orClauses.length > 0) {
          const { data: batchPrides } = await supabase
            .from('prides')
            .select('id, user_id, day_id, day_client_id, position, num, text, visibility')
            .in('user_id', activeUserIds)
            .in('visibility', ['public', 'friends'])
            .or(orClauses.join(','))
            .order('position', { ascending: true })
            .limit(400)

          for (const p of batchPrides || []) {
            const uid = String(p.user_id)
            const list = pridesByUser.get(uid) ?? []
            list.push(p)
            pridesByUser.set(uid, list)
          }
        }
      }
    }

    const profiles: Record<string, MentionProfile> = {}

    for (const [key, row] of rowByKey.entries()) {
      const targetId = String(row.id)
      const isSelf = Boolean(viewerId && viewerId === targetId)
      const isBlocked = blockedSet.has(targetId)
      const isMutual = mutualSet.has(targetId)
      const isAnon = !isSelf && (row.is_anonymous === true || row.privacy?.is_anonymous === true)

      if (isAnon && !isMutual) {
        // Анонимные профили не раскрывают личные данные посторонним
        continue
      }

      const hideStreak =
        !isSelf && !isMutual && row.privacy?.showStreakPublicly === false

      const latestVisiblePride =
        isBlocked || isAnon
          ? null
          : selectLatestVisiblePride({
              viewerId,
              targetUserId: targetId,
              isMutualFriend: isMutual,
              isBlocked,
              days: daysByUser.get(targetId) ?? [],
              prides: pridesByUser.get(targetId) ?? [],
            })

      const msgPerm = isBlocked
        ? { allowed: false }
        : canMessageUser({
            viewerId,
            targetProfile: row,
            isMutualFriend: isMutual,
          })

      profiles[key] = {
        id: targetId,
        username: row.username,
        name: isAnon ? 'Анонимный друг' : row.display_name || `@${row.username}`,
        avatar: isAnon ? null : row.avatar_image || row.avatar_url || null,
        avatarColor: row.avatar_color || '#18181f',
        verified: Boolean(row.verified) && !isAnon,
        streak: hideStreak ? 0 : Number(row.streak_count ?? row.streak ?? 0),
        bio: isAnon || isBlocked ? '' : row.bio || '',
        latestVisiblePride,
        isMutualFriend: isMutual,
        isBlocked,
        canMessage: !isSelf && msgPerm.allowed,
        hydrated: true,
      }
    }

    return NextResponse.json({ profiles })
  } catch (err: any) {
    return NextResponse.json(
      { profiles: {}, error: err?.message || 'Internal error' },
      { status: 500 }
    )
  }
}
