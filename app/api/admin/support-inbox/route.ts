import { NextResponse } from 'next/server'
import { authorizeFounder } from '@/lib/server/founder'
import { isSafeImageSrc, isSafeUrl } from '@/lib/ogonek/safe-url'
import type { ChatMessageMedia } from '@/lib/ogonek/types'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type SupportInboxMessage = {
  id: string
  sender: 'user' | 'priday'
  kind: string
  text: string
  mediaUrl: string | null
  attachments: ChatMessageMedia[]
  createdAtISO: string
  founderRead: boolean
  isAutoReply: boolean
}

export type SupportInboxThread = {
  userId: string
  user: {
    id: string
    username: string
    displayName: string
    avatar: string | null
    avatarColor: string
    verified: boolean
    streak: number
  }
  unreadCount: number
  lastMessageAt: string
  messages: SupportInboxMessage[]
}

function normalizeAttachmentsFromRow(row: Record<string, any>): {
  mediaUrl: string | null
  attachments: ChatMessageMedia[]
} {
  const meta =
    row.meta && typeof row.meta === 'object'
      ? row.meta
      : row.metadata && typeof row.metadata === 'object'
        ? row.metadata
        : {}

  const rawList: ChatMessageMedia[] = []
  const pushCandidate = (cand: any) => {
    if (!cand || typeof cand !== 'object') return
    const rawUrl = typeof cand.url === 'string' ? cand.url.trim() : ''
    if (!rawUrl || (!isSafeUrl(rawUrl) && !isSafeImageSrc(rawUrl))) return
    const type: ChatMessageMedia['type'] =
      cand.type === 'video' || cand.type === 'audio' || cand.type === 'file' ? cand.type : 'image'
    rawList.push({
      type,
      url: rawUrl,
      name: typeof cand.name === 'string' ? cand.name : undefined,
      sizeBytes: typeof cand.sizeBytes === 'number' ? cand.sizeBytes : undefined,
      durationSec: typeof cand.durationSec === 'number' ? cand.durationSec : undefined,
    })
  }

  if (Array.isArray(meta.attachments)) {
    for (const item of meta.attachments) pushCandidate(item)
  }
  if (rawList.length === 0 && meta.media) {
    pushCandidate(meta.media)
  }

  const rawMediaUrl =
    typeof meta.media_url === 'string' && meta.media_url.trim()
      ? meta.media_url.trim()
      : typeof meta.mediaUrl === 'string' && meta.mediaUrl.trim()
        ? meta.mediaUrl.trim()
        : rawList[0]?.url || null

  const safeMediaUrl =
    rawMediaUrl && (isSafeUrl(rawMediaUrl) || isSafeImageSrc(rawMediaUrl)) ? rawMediaUrl : null

  if (rawList.length === 0 && safeMediaUrl) {
    rawList.push({ type: 'image', url: safeMediaUrl, name: 'Вложение' })
  }

  return {
    mediaUrl: safeMediaUrl,
    attachments: rawList,
  }
}

export async function GET(request: Request) {
  const auth = await authorizeFounder(request, {
    rateLimitKey: 'admin-support-inbox-get',
    forbidMessage: 'Forbidden: только @cernavation может просматривать входящие Winlog',
  })
  if (!auth.ok) return auth.response

  try {
    const { data: rows, error } = await auth.supabase
      .from('priday_messages')
      .select('id, user_id, sender, kind, body, meta, metadata, is_read, founder_read, created_at')
      .order('created_at', { ascending: false })
      .limit(500)

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 })
    }

    const supportRows = ((rows || []) as Array<Record<string, any>>).filter((r) => {
      const uid = String(r.user_id || '')
      if (!UUID_REGEX.test(uid)) return false
      if (uid === auth.userId) return false
      const kind = String(r.kind || '')
      if (kind === 'support_user' || kind === 'support_reply') return true
      if (!kind && r.sender === 'user') return true
      return false
    })

    const groupedByUser = new Map<string, Array<Record<string, any>>>()
    for (const row of supportRows) {
      const uid = String(row.user_id)
      const arr = groupedByUser.get(uid) || []
      arr.push(row)
      groupedByUser.set(uid, arr)
    }

    // Only keep threads that actually contain at least one message sent by the user
    const activeUserIds: string[] = []
    for (const [uid, list] of groupedByUser.entries()) {
      if (list.some((r) => r.sender === 'user')) {
        activeUserIds.push(uid)
      }
    }

    if (activeUserIds.length === 0) {
      return NextResponse.json({ ok: true, threads: [], totalUnread: 0 })
    }

    const { data: profilesData } = await auth.supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, avatar_image, avatar_color, verified, streak_count, streak')
      .in('id', activeUserIds)

    const profileMap = new Map<string, Record<string, any>>()
    for (const p of profilesData || []) {
      profileMap.set(String(p.id), p)
    }

    const threads: SupportInboxThread[] = []
    let totalUnread = 0

    for (const uid of activeUserIds) {
      const rawList = (groupedByUser.get(uid) || [])
        .slice()
        .sort(
          (a, b) =>
            new Date(String(a.created_at || 0)).getTime() -
            new Date(String(b.created_at || 0)).getTime(),
        )

      const prof = profileMap.get(uid)
      const username =
        typeof prof?.username === 'string' && prof.username.trim()
          ? prof.username.trim()
          : 'user'
      const displayName =
        typeof prof?.display_name === 'string' && prof.display_name.trim()
          ? prof.display_name.trim()
          : `@${username}`

      let threadUnread = 0
      const mappedMessages: SupportInboxMessage[] = rawList.map((row) => {
        const meta =
          row.meta && typeof row.meta === 'object'
            ? row.meta
            : row.metadata && typeof row.metadata === 'object'
              ? row.metadata
              : {}
        const sender: 'user' | 'priday' = row.sender === 'user' ? 'user' : 'priday'
        const founderRead = sender === 'priday' ? true : row.founder_read === true
        if (sender === 'user' && !founderRead) {
          threadUnread += 1
        }
        const { mediaUrl, attachments } = normalizeAttachmentsFromRow(row)
        return {
          id: String(row.id),
          sender,
          kind: String(row.kind || (sender === 'user' ? 'support_user' : 'support_reply')),
          text: typeof row.body === 'string' ? row.body : '',
          mediaUrl,
          attachments,
          createdAtISO: String(row.created_at || new Date().toISOString()),
          founderRead,
          isAutoReply: Boolean(meta?.isAutoReply),
        }
      })

      totalUnread += threadUnread
      const lastMessageAt =
        mappedMessages[mappedMessages.length - 1]?.createdAtISO || new Date().toISOString()

      threads.push({
        userId: uid,
        user: {
          id: uid,
          username,
          displayName,
          avatar: prof?.avatar_image || prof?.avatar_url || null,
          avatarColor: prof?.avatar_color || '#d76737',
          verified: Boolean(prof?.verified),
          streak: Number(prof?.streak_count ?? prof?.streak ?? 0),
        },
        unreadCount: threadUnread,
        lastMessageAt,
        messages: mappedMessages,
      })
    }

    threads.sort((a, b) => {
      if ((b.unreadCount > 0 ? 1 : 0) !== (a.unreadCount > 0 ? 1 : 0)) {
        return (b.unreadCount > 0 ? 1 : 0) - (a.unreadCount > 0 ? 1 : 0)
      }
      return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
    })

    return NextResponse.json({
      ok: true,
      threads,
      totalUnread,
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки входящих' },
      { status: 500 },
    )
  }
}

export async function POST(request: Request) {
  const auth = await authorizeFounder(request, {
    rateLimitKey: 'admin-support-inbox-post',
    forbidMessage: 'Forbidden: только @cernavation может управлять входящими Winlog',
  })
  if (!auth.ok) return auth.response

  let body: Record<string, unknown> = {}
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }

  const action = typeof body.action === 'string' ? body.action : 'mark_read'
  if (action !== 'mark_read') {
    return NextResponse.json({ ok: false, error: 'Unsupported action' }, { status: 400 })
  }

  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : ''
  const nowISO = new Date().toISOString()

  try {
    let query = auth.supabase
      .from('priday_messages')
      .update({ founder_read: true })
      .eq('sender', 'user')
      .eq('founder_read', false)

    if (targetUserId && UUID_REGEX.test(targetUserId)) {
      query = query.eq('user_id', targetUserId)
    }

    await query

    // Also clear bell notifications of type support_inbox for the founder
    if (targetUserId && UUID_REGEX.test(targetUserId)) {
      const { data: unreadInboxNotifs } = await auth.supabase
        .from('notifications')
        .select('id, data, payload')
        .eq('user_id', auth.userId)
        .eq('type', 'support_inbox')
        .eq('is_read', false)

      const matchingIds = (unreadInboxNotifs || [])
        .filter((n: any) => {
          const d = n.data || n.payload || {}
          return String(d.fromUserId || '') === targetUserId
        })
        .map((n: any) => String(n.id))

      if (matchingIds.length > 0) {
        await auth.supabase
          .from('notifications')
          .update({ is_read: true, updated_at: nowISO })
          .eq('user_id', auth.userId)
          .in('id', matchingIds)
      }
    } else {
      await auth.supabase
        .from('notifications')
        .update({ is_read: true, updated_at: nowISO })
        .eq('user_id', auth.userId)
        .eq('type', 'support_inbox')
        .eq('is_read', false)
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Ошибка обновления' },
      { status: 500 },
    )
  }
}
