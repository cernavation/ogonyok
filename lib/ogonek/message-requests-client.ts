'use client'

import { useEffect, useState } from 'react'
import type { MessageRequestStatus } from '@/lib/ogonek/privacy'
import { getSupabase } from '@/lib/supabase/browser'
import { getSupabase as getRealtimeSupabase } from '@/lib/supabase/client'

export interface MessageRequestPeer {
  id: string
  name: string
  username: string
  avatarUrl: string | null
  avatarColor: string
  verified: boolean
  lastSeenAt?: string | null
}

export interface IncomingMessageRequestItem {
  id: string
  senderId: string
  recipientId: string
  introText: string
  status: 'pending' | 'accepted' | 'rejected'
  createdAt: string
  updatedAt: string
  direction: 'incoming' | 'outgoing'
  peer: MessageRequestPeer
}

export interface MessageRequestsSnapshot {
  incoming: IncomingMessageRequestItem[]
  outgoing: IncomingMessageRequestItem[]
  acceptedPeerIds: string[]
  blockedPeerIds: string[]
  statusByPeerId: Record<
    string,
    {
      id: string
      status: 'pending' | 'accepted' | 'rejected'
      direction: 'incoming' | 'outgoing'
      introText: string
    }
  >
}

const EMPTY_SNAPSHOT: MessageRequestsSnapshot = {
  incoming: [],
  outgoing: [],
  acceptedPeerIds: [],
  blockedPeerIds: [],
  statusByPeerId: {},
}

let globalSnapshot: MessageRequestsSnapshot = EMPTY_SNAPSHOT
let loadedForUserId: string | null = null
let inFlightUserId: string | null = null
const listeners = new Set<() => void>()

function emitSnapshot() {
  for (const listener of listeners) {
    listener()
  }
}

export function getMessageRequestsSnapshot(): MessageRequestsSnapshot {
  return globalSnapshot
}

export function resetMessageRequestsSnapshot(): void {
  globalSnapshot = EMPTY_SNAPSHOT
  loadedForUserId = null
  inFlightUserId = null
  emitSnapshot()
}

export function applyOptimisticAcceptedRequest(requestId: string, peerId: string): void {
  const prev = globalSnapshot
  const acceptedPeerIds = Array.from(new Set([...prev.acceptedPeerIds, peerId]))
  globalSnapshot = {
    ...prev,
    incoming: prev.incoming.filter((r) => r.id !== requestId && r.senderId !== peerId),
    acceptedPeerIds,
    statusByPeerId: {
      ...prev.statusByPeerId,
      [peerId]: {
        id: requestId,
        status: 'accepted',
        direction: 'incoming',
        introText: prev.statusByPeerId[peerId]?.introText || '',
      },
    },
  }
  emitSnapshot()
}

export function applyOptimisticRejectedRequest(requestId: string, peerId: string): void {
  const prev = globalSnapshot
  const blockedPeerIds = Array.from(new Set([...prev.blockedPeerIds, peerId]))
  globalSnapshot = {
    ...prev,
    incoming: prev.incoming.filter((r) => r.id !== requestId && r.senderId !== peerId),
    outgoing: prev.outgoing.filter((r) => r.id !== requestId && r.recipientId !== peerId),
    acceptedPeerIds: prev.acceptedPeerIds.filter((id) => id !== peerId),
    blockedPeerIds,
    statusByPeerId: {
      ...prev.statusByPeerId,
      [peerId]: {
        id: requestId,
        status: 'rejected',
        direction: 'incoming',
        introText: prev.statusByPeerId[peerId]?.introText || '',
      },
    },
  }
  emitSnapshot()
}

export function applyOptimisticOutgoingPending(targetUserId: string, introText: string, requestId?: string): void {
  const prev = globalSnapshot
  const nowISO = new Date().toISOString()
  const existing = prev.outgoing.find((r) => r.recipientId === targetUserId)
  const item: IncomingMessageRequestItem = existing || {
    id: requestId || `temp-${targetUserId}`,
    senderId: loadedForUserId || 'me',
    recipientId: targetUserId,
    introText,
    status: 'pending',
    createdAt: nowISO,
    updatedAt: nowISO,
    direction: 'outgoing',
    peer: {
      id: targetUserId,
      name: 'Пользователь',
      username: 'user',
      avatarUrl: null,
      avatarColor: '#d76737',
      verified: false,
    },
  }
  globalSnapshot = {
    ...prev,
    outgoing: [item, ...prev.outgoing.filter((r) => r.recipientId !== targetUserId)],
    statusByPeerId: {
      ...prev.statusByPeerId,
      [targetUserId]: {
        id: item.id,
        status: 'pending',
        direction: 'outgoing',
        introText,
      },
    },
  }
  emitSnapshot()
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  try {
    const supabase = getSupabase()
    if (!supabase) return {}
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (token) return { Authorization: `Bearer ${token}` }
  } catch {}
  return {}
}

function sanitizeRequestItem(raw: any): IncomingMessageRequestItem | null {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
  const senderId = typeof raw.senderId === 'string' ? raw.senderId : ''
  const recipientId = typeof raw.recipientId === 'string' ? raw.recipientId : ''
  if (!id && !senderId && !recipientId) return null
  const rawPeer = raw.peer && typeof raw.peer === 'object' ? raw.peer : {}
  const peerUsername =
    typeof rawPeer.username === 'string' && rawPeer.username.trim()
      ? rawPeer.username.trim()
      : 'user'
  const peerName =
    typeof rawPeer.name === 'string' && rawPeer.name.trim()
      ? rawPeer.name.trim()
      : `@${peerUsername}`
  return {
    id: id || `${senderId}-${recipientId}`,
    senderId,
    recipientId,
    introText: typeof raw.introText === 'string' ? raw.introText : '',
    status: raw.status === 'accepted' || raw.status === 'rejected' ? raw.status : 'pending',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    direction: raw.direction === 'outgoing' ? 'outgoing' : 'incoming',
    peer: {
      id: typeof rawPeer.id === 'string' && rawPeer.id ? rawPeer.id : senderId || recipientId,
      name: peerName,
      username: peerUsername,
      avatarUrl: typeof rawPeer.avatarUrl === 'string' ? rawPeer.avatarUrl : null,
      avatarColor: typeof rawPeer.avatarColor === 'string' && rawPeer.avatarColor ? rawPeer.avatarColor : '#d76737',
      verified: Boolean(rawPeer.verified),
      lastSeenAt: typeof rawPeer.lastSeenAt === 'string' ? rawPeer.lastSeenAt : null,
    },
  }
}

export async function fetchMessageRequestsApi(): Promise<{
  ok: boolean
  data?: MessageRequestsSnapshot
  error?: string
}> {
  try {
    const headers = await getBearerHeaders()
    const res = await fetch('/api/messages/requests', {
      method: 'GET',
      headers,
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => null)
    if (!res.ok || !payload?.ok) {
      return { ok: false, error: payload?.error || 'Не удалось загрузить запросы на переписку' }
    }
    const incoming: IncomingMessageRequestItem[] = Array.isArray(payload.incoming)
      ? payload.incoming
          .map(sanitizeRequestItem)
          .filter((x: IncomingMessageRequestItem | null): x is IncomingMessageRequestItem => Boolean(x))
      : []
    const outgoing: IncomingMessageRequestItem[] = Array.isArray(payload.outgoing)
      ? payload.outgoing
          .map(sanitizeRequestItem)
          .filter((x: IncomingMessageRequestItem | null): x is IncomingMessageRequestItem => Boolean(x))
      : []
    const acceptedPeerIds = Array.isArray(payload.acceptedPeerIds)
      ? payload.acceptedPeerIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      : []
    const blockedPeerIds = Array.isArray(payload.blockedPeerIds)
      ? payload.blockedPeerIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      : []
    const statusByPeerId =
      payload.statusByPeerId && typeof payload.statusByPeerId === 'object' && !Array.isArray(payload.statusByPeerId)
        ? payload.statusByPeerId
        : {}
    return {
      ok: true,
      data: {
        incoming,
        outgoing,
        acceptedPeerIds,
        blockedPeerIds,
        statusByPeerId,
      },
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при загрузке запросов' }
  }
}

export async function refreshMessageRequests(userId?: string | null): Promise<MessageRequestsSnapshot> {
  if (!userId || userId.startsWith('anon-') || userId.startsWith('acct-guest') || userId === 'local-user') {
    return globalSnapshot
  }
  inFlightUserId = userId
  try {
    const res = await fetchMessageRequestsApi()
    if (res.ok && res.data) {
      loadedForUserId = userId
      globalSnapshot = res.data
      emitSnapshot()
    }
  } finally {
    if (inFlightUserId === userId) {
      inFlightUserId = null
    }
  }
  return globalSnapshot
}

export function useMessageRequests(userId?: string | null): MessageRequestsSnapshot {
  const [snapshot, setSnapshot] = useState<MessageRequestsSnapshot>(() => globalSnapshot)

  useEffect(() => {
    const update = () => setSnapshot(globalSnapshot)
    listeners.add(update)
    return () => {
      listeners.delete(update)
    }
  }, [])

  useEffect(() => {
    if (!userId || userId.startsWith('anon-') || userId.startsWith('acct-guest') || userId === 'local-user') {
      return
    }
    if (loadedForUserId !== userId && inFlightUserId !== userId) {
      void refreshMessageRequests(userId)
    }
  }, [userId])

  return snapshot
}

export async function sendMessageRequestApi(
  targetUserId: string,
  introText: string
): Promise<{
  ok: boolean
  mode?: 'direct' | 'pending'
  alreadyAllowed?: boolean
  pending?: boolean
  blocked?: boolean
  requestId?: string
  error?: string
}> {
  try {
    const headers = await getBearerHeaders()
    const res = await fetch('/api/messages/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ action: 'send', targetUserId, introText }),
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok) {
      if (payload?.pending) {
        applyOptimisticOutgoingPending(targetUserId, introText, payload?.request?.id)
      }
      return {
        ok: false,
        pending: Boolean(payload?.pending),
        blocked: Boolean(payload?.blocked),
        error: payload?.error || 'Не удалось отправить запрос на переписку',
      }
    }
    if (payload.mode === 'pending') {
      applyOptimisticOutgoingPending(targetUserId, introText, payload?.request?.id)
    }
    if (loadedForUserId) {
      void refreshMessageRequests(loadedForUserId)
    }
    return {
      ok: true,
      mode: payload.mode,
      requestId: payload?.request?.id,
      alreadyAllowed: Boolean(payload.alreadyAllowed),
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при отправке запроса' }
  }
}

export async function acceptMessageRequestApi(requestId: string): Promise<{
  ok: boolean
  peerId?: string
  peer?: MessageRequestPeer
  introMessage?: any
  blocked?: boolean
  error?: string
}> {
  try {
    const headers = await getBearerHeaders()
    const res = await fetch('/api/messages/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ action: 'accept', requestId }),
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        blocked: Boolean(payload?.blocked),
        error: payload?.error || 'Не удалось принять запрос',
      }
    }
    if (payload.peerId) {
      applyOptimisticAcceptedRequest(requestId, String(payload.peerId))
    }
    if (loadedForUserId) {
      void refreshMessageRequests(loadedForUserId)
    }
    return {
      ok: true,
      peerId: payload.peerId,
      peer: payload.peer,
      introMessage: payload.introMessage,
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при принятии запроса' }
  }
}

export async function rejectMessageRequestApi(requestId: string, knownPeerId?: string): Promise<{
  ok: boolean
  blockedUserId?: string
  error?: string
}> {
  try {
    const headers = await getBearerHeaders()
    const res = await fetch('/api/messages/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ action: 'reject', requestId }),
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        error: payload?.error || 'Не удалось отклонить запрос',
      }
    }
    const blockedId = String(payload.blockedUserId || knownPeerId || '')
    if (blockedId) {
      applyOptimisticRejectedRequest(requestId, blockedId)
    }
    if (loadedForUserId) {
      void refreshMessageRequests(loadedForUserId)
    }
    return {
      ok: true,
      blockedUserId: blockedId || undefined,
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при отклонении запроса' }
  }
}

export function resolvePeerMessageRequestStatus(
  snapshot: MessageRequestsSnapshot | null | undefined,
  peerId: string | null | undefined,
  blockedUserIdsStore?: string[] | null
): {
  status: MessageRequestStatus
  isBlocked: boolean
  direction?: 'incoming' | 'outgoing'
  requestId?: string
} {
  if (!peerId) return { status: 'none', isBlocked: false }
  const isBlocked =
    Boolean(snapshot?.blockedPeerIds?.includes(peerId)) ||
    Boolean(blockedUserIdsStore?.includes(peerId))
  if (isBlocked) return { status: 'rejected', isBlocked: true }
  if (!snapshot) return { status: 'none', isBlocked: false }

  const entry = snapshot.statusByPeerId?.[peerId]
  if (entry) {
    return {
      status: entry.status,
      isBlocked: false,
      direction: entry.direction,
      requestId: entry.id,
    }
  }
  if ((snapshot.acceptedPeerIds || []).includes(peerId)) {
    return { status: 'accepted', isBlocked: false }
  }
  return { status: 'none', isBlocked: false }
}

/** Realtime-подписка на таблицу `public.message_requests` и `public.blocks` */
export function subscribeToMessageRequests(
  viewerId: string,
  onChange: () => void
): () => void {
  const supabase = getRealtimeSupabase()
  if (!supabase || !viewerId || viewerId.startsWith('anon-') || viewerId.startsWith('acct-guest')) {
    return () => {}
  }

  const ch = supabase
    .channel(`message-requests-${viewerId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'message_requests',
        filter: `recipient_id=eq.${viewerId}`,
      },
      () => onChange()
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'message_requests',
        filter: `sender_id=eq.${viewerId}`,
      },
      () => onChange()
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'blocks',
        filter: `blocker_id=eq.${viewerId}`,
      },
      () => onChange()
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'blocks',
        filter: `blocked_id=eq.${viewerId}`,
      },
      () => onChange()
    )
    .subscribe()

  return () => {
    void supabase.removeChannel(ch)
  }
}
