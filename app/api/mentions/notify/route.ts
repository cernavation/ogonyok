import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { getServerSupabase } from '@/lib/supabase/server'
import { checkRateLimit } from '@/lib/server/rate-limit'
import { runAfterResponse } from '@/lib/server/after-response'
import { escapeTelegramHtml, sanitizeTelegramSnippet } from '@/lib/server/telegram'
import { notifyUsersBatchInTelegram } from '@/lib/server/telegram-notify'
import { normalizeVisibility } from '@/lib/ogonek/visibility'
import {
  MAX_MENTIONS_PER_BATCH,
  extractMentionUsernames,
  isValidMentionUsername,
  normalizeMentionUsername,
} from '@/lib/ogonek/mentions'
import type { VisibilityLevel } from '@/lib/ogonek/types'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function escapeIlike(val: string): string {
  return val.replace(/[\\%_]/g, (m) => `\\${m}`)
}

type MentionEntryInput = {
  text?: string
  visibility?: string
  groupId?: string | null
}

type MentionTargetContext = {
  visibility: VisibilityLevel
  groupIds: Set<string>
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request).catch(() => null)
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const rl = await checkRateLimit('mentions-notify', user.userId, 40, 60_000)
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
  }

  const supabase = getServerSupabase()
  if (!supabase) {
    return NextResponse.json({ ok: true, notified: 0 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const dayId = Number(body.dayId || 0)
    const dayVisibility = normalizeVisibility(body.visibility || 'private')
    const defaultGroupId =
      typeof body.groupId === 'string' && UUID_REGEX.test(body.groupId) ? body.groupId : null

    if (!dayId || !Number.isFinite(dayId)) {
      return NextResponse.json({ ok: true, notified: 0 })
    }

    // Собираем упомянутых пользователей строго из не-приватных пунктов дня
    const mentionContextMap = new Map<string, MentionTargetContext>()
    const mentionSnippetByUsername = new Map<string, string>()

    const registerMention = (uname: string, vis: VisibilityLevel, gid: string | null, snippet?: string) => {
      if (vis === 'private') return
      if (snippet && !mentionSnippetByUsername.has(uname)) {
        mentionSnippetByUsername.set(uname, snippet)
      }
      const existing = mentionContextMap.get(uname)
      if (!existing) {
        const groupIds = new Set<string>()
        if (vis === 'group' && gid) groupIds.add(gid)
        mentionContextMap.set(uname, { visibility: vis, groupIds })
        return
      }
      // Если хотя бы одно упоминание в дне публичное — разрешаем публичное уведомление;
      // иначе friends шире group.
      if (vis === 'public') {
        existing.visibility = 'public'
      } else if (vis === 'friends' && existing.visibility === 'group') {
        existing.visibility = 'friends'
      } else if (vis === 'group' && gid) {
        existing.groupIds.add(gid)
      }
    }

    if (Array.isArray(body.entries) && body.entries.length > 0) {
      for (const rawEntry of body.entries as MentionEntryInput[]) {
        if (!rawEntry || typeof rawEntry.text !== 'string') continue
        const entryVis = normalizeVisibility(rawEntry.visibility || dayVisibility)
        if (entryVis === 'private') continue
        const entryGid =
          typeof rawEntry.groupId === 'string' && UUID_REGEX.test(rawEntry.groupId)
            ? rawEntry.groupId
            : defaultGroupId
        for (const uname of extractMentionUsernames(rawEntry.text)) {
          registerMention(uname, entryVis, entryGid, rawEntry.text)
        }
      }
    } else if (dayVisibility !== 'private' && Array.isArray(body.usernames)) {
      for (const raw of body.usernames) {
        const uname = normalizeMentionUsername(String(raw || ''))
        if (isValidMentionUsername(uname)) {
          registerMention(uname, dayVisibility, defaultGroupId)
        }
      }
    }

    const usernames = Array.from(mentionContextMap.keys()).slice(0, MAX_MENTIONS_PER_BATCH)
    if (usernames.length === 0) {
      return NextResponse.json({ ok: true, notified: 0 })
    }

    const uid = user.userId
    const orFilters = usernames.map((u) => `username.ilike.${escapeIlike(u)}`).join(',')

    const [authorRes, targetProfilesRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, avatar_image, verified')
        .eq('id', uid)
        .maybeSingle(),
      supabase.from('profiles').select('id, username').or(orFilters),
    ])

    const targetIdByUsername = new Map<string, string>()
    for (const row of targetProfilesRes.data || []) {
      const targetId = String(row?.id || '')
      const uname = normalizeMentionUsername(row?.username || '')
      if (!targetId || targetId === uid || !UUID_REGEX.test(targetId) || !uname) continue
      if (mentionContextMap.has(uname) && !targetIdByUsername.has(uname)) {
        targetIdByUsername.set(uname, targetId)
      }
    }

    const candidateIds = Array.from(new Set(targetIdByUsername.values()))
    if (candidateIds.length === 0) {
      return NextResponse.json({ ok: true, notified: 0 })
    }

    const inList = `(${candidateIds.join(',')})`
    const allGroupIds = Array.from(
      new Set(
        Array.from(mentionContextMap.values()).flatMap((ctx) => Array.from(ctx.groupIds))
      )
    )

    const [blockRes, followingRes, followerRes, legacyFriendsRes, groupMembersRes, groupCreatorsRes] =
      await Promise.all([
        supabase
          .from('blocks')
          .select('blocker_id, blocked_id')
          .or(`and(blocker_id.eq.${uid},blocked_id.in.${inList}),and(blocked_id.eq.${uid},blocker_id.in.${inList})`),
        supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', uid)
          .in('following_id', candidateIds),
        supabase
          .from('follows')
          .select('follower_id')
          .eq('following_id', uid)
          .in('follower_id', candidateIds),
        supabase
          .from('friendships')
          .select('user_id, friend_id')
          .eq('status', 'accepted')
          .or(`and(user_id.eq.${uid},friend_id.in.${inList}),and(friend_id.eq.${uid},user_id.in.${inList})`),
        allGroupIds.length > 0
          ? supabase
              .from('chat_group_members')
              .select('group_id, user_id')
              .in('group_id', allGroupIds)
              .in('user_id', candidateIds)
          : Promise.resolve({ data: [] as any[] }),
        allGroupIds.length > 0
          ? supabase
              .from('chat_groups')
              .select('id, creator_id')
              .in('id', allGroupIds)
          : Promise.resolve({ data: [] as any[] }),
      ])

    const blockedSet = new Set<string>()
    for (const b of blockRes.data || []) {
      const peer = b.blocker_id === uid ? b.blocked_id : b.blocker_id
      if (peer) blockedSet.add(String(peer))
    }

    const followingSet = new Set((followingRes.data || []).map((r: any) => String(r.following_id || '')))
    const followerSet = new Set((followerRes.data || []).map((r: any) => String(r.follower_id || '')))
    const mutualFriends = new Set<string>()
    for (const peerId of candidateIds) {
      if (!blockedSet.has(peerId) && followingSet.has(peerId) && followerSet.has(peerId)) {
        mutualFriends.add(peerId)
      }
    }
    for (const f of legacyFriendsRes.data || []) {
      const peerId = String(f.user_id === uid ? f.friend_id : f.user_id)
      if (peerId && peerId !== uid && !blockedSet.has(peerId)) {
        mutualFriends.add(peerId)
      }
    }

    const groupMemberLookup = new Map<string, Set<string>>()
    for (const m of groupMembersRes.data || []) {
      const gid = String(m.group_id)
      const set = groupMemberLookup.get(gid) ?? new Set<string>()
      set.add(String(m.user_id))
      groupMemberLookup.set(gid, set)
    }
    for (const g of groupCreatorsRes.data || []) {
      const gid = String(g.id)
      const set = groupMemberLookup.get(gid) ?? new Set<string>()
      if (g.creator_id) set.add(String(g.creator_id))
      groupMemberLookup.set(gid, set)
    }

    const eligibleByRecipientId = new Map<string, VisibilityLevel>()
    for (const [uname, targetId] of targetIdByUsername.entries()) {
      if (blockedSet.has(targetId)) continue
      const ctx = mentionContextMap.get(uname)
      if (!ctx) continue

      if (ctx.visibility === 'public') {
        eligibleByRecipientId.set(targetId, 'public')
      } else if (ctx.visibility === 'friends') {
        if (mutualFriends.has(targetId)) {
          eligibleByRecipientId.set(targetId, 'friends')
        }
      } else if (ctx.visibility === 'group') {
        const isInAnyAllowedGroup = Array.from(ctx.groupIds).some((gid) =>
          groupMemberLookup.get(gid)?.has(targetId)
        )
        if (isInAnyAllowedGroup) {
          eligibleByRecipientId.set(targetId, 'group')
        }
      }
    }

    const eligibleIds = Array.from(eligibleByRecipientId.keys())
    if (eligibleIds.length === 0) {
      return NextResponse.json({ ok: true, notified: 0 })
    }

    // Исключаем дубли уведомлений при повторном редактировании того же дня
    const { data: existingNotifs } = await supabase
      .from('notifications')
      .select('user_id, data')
      .eq('type', 'mention')
      .in('user_id', eligibleIds)
      .order('created_at', { ascending: false })
      .limit(200)

    const alreadyNotified = new Set<string>()
    for (const n of existingNotifs || []) {
      if (
        n.data &&
        String(n.data.actorId || '') === uid &&
        Number(n.data.dayId || 0) === dayId
      ) {
        alreadyNotified.add(String(n.user_id))
      }
    }

    const toNotify = eligibleIds.filter((id) => !alreadyNotified.has(id))
    if (toNotify.length === 0) {
      return NextResponse.json({ ok: true, notified: 0 })
    }

    const prof = authorRes.data
    const actorName = prof?.display_name || (prof?.username ? `@${prof.username}` : 'Участник Winlog')
    const actorAvatar = prof?.avatar_image || prof?.avatar_url || null
    const bodyText = `${actorName} упомянул(а) тебя в записи Дня #${dayId}`

    const rows = toNotify.map((recipientId) => {
      const vis = eligibleByRecipientId.get(recipientId) || 'friends'
      return {
        user_id: recipientId,
        type: 'mention',
        title: actorName,
        body: bodyText,
        data: {
          actorId: uid,
          actorName,
          actorUsername: prof?.username || null,
          actorAvatar,
          actorVerified: Boolean(prof?.verified),
          dayId,
          dayNumber: dayId,
          visibility: vis,
          groupId: defaultGroupId,
          tab: vis === 'public' ? 'following' : 'friends',
        },
        is_read: false,
      }
    })

    const { error: insErr } = await supabase.from('notifications').insert(rows)
    if (insErr) {
      return NextResponse.json({ ok: false, notified: 0, error: insErr.message })
    }

    const snippetByRecipientId = new Map<string, string>()
    for (const [uname, targetId] of targetIdByUsername.entries()) {
      const raw = mentionSnippetByUsername.get(uname)
      if (raw && !snippetByRecipientId.has(targetId)) {
        snippetByRecipientId.set(targetId, sanitizeTelegramSnippet(raw, 120))
      }
    }

    runAfterResponse(async () => {
      const safeActor = escapeTelegramHtml(actorName)
      await notifyUsersBatchInTelegram(
        toNotify.map((recipientId) => {
          const vis = eligibleByRecipientId.get(recipientId) || 'friends'
          const snippet = snippetByRecipientId.get(recipientId) || ''
          const feedUrl =
            vis === 'public'
              ? `/feed/following?highlightDay=${dayId}&authorId=${encodeURIComponent(uid)}`
              : vis === 'group' && defaultGroupId
              ? `/feed/friends?group=${encodeURIComponent(defaultGroupId)}&highlightDay=${dayId}&authorId=${encodeURIComponent(uid)}`
              : `/feed/friends?highlightDay=${dayId}&authorId=${encodeURIComponent(uid)}`
          return {
            targetUserId: recipientId,
            eventType: 'mentions' as const,
            payload: {
              actorUserId: uid,
              text: `<b>${safeActor}</b> отметил(а) тебя в Дне #${dayId}${snippet ? `\n\n«${snippet}»` : ''}`,
              url: feedUrl,
              buttonLabel: 'Открыть ↗',
            },
          }
        }),
        { supabase },
      )
    })

    return NextResponse.json({ ok: true, notified: toNotify.length })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Error' }, { status: 500 })
  }
}
