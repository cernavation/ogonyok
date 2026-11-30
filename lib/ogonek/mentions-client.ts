'use client'

import { useEffect, useMemo, useState } from 'react'
import { getSupabase } from '@/lib/supabase/client'
import { getCachedProfileSync, type ProfileRecord } from '@/lib/supabase/api'
import { getFriend } from './friends'
import {
  MAX_MENTIONS_PER_BATCH,
  extractMentionsFromTexts,
  normalizeMentionUsername,
  selectLatestVisiblePride,
  type MentionProfile,
} from './mentions'
import type { Day, OgonekStoreState } from './types'
import { normalizeVisibility } from './visibility'

const mentionCache = new Map<string, MentionProfile | null>()
const inFlightKeys = new Set<string>()
const pendingBatchKeys = new Set<string>()
const listeners = new Set<() => void>()
let flushTimer: ReturnType<typeof setTimeout> | null = null

function emitUpdate() {
  for (const listener of listeners) {
    try {
      listener()
    } catch {}
  }
}

export function clearMentionCache() {
  mentionCache.clear()
  inFlightKeys.clear()
  pendingBatchKeys.clear()
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  emitUpdate()
}

export function getCachedMentionProfile(username: string): MentionProfile | null {
  const key = normalizeMentionUsername(username)
  if (!key) return null
  return mentionCache.get(key) ?? null
}

export function seedMentionProfile(profile: MentionProfile) {
  const key = normalizeMentionUsername(profile.username)
  if (!key) return
  mentionCache.set(key, { ...profile, hydrated: profile.hydrated ?? true })
  emitUpdate()
}

function profileRecordToSeed(p: ProfileRecord, isMutual = false): MentionProfile {
  return {
    id: p.id,
    username: p.username,
    name: p.display_name || `@${p.username}`,
    avatar: p.avatar_image || p.avatar_url || null,
    avatarColor: p.avatar_color || '#18181f',
    verified: Boolean(p.verified),
    streak: Number(p.streak_count ?? p.streak ?? 0),
    bio: p.bio || '',
    latestVisiblePride: null,
    isMutualFriend: isMutual,
    canMessage: true,
    hydrated: false,
  }
}

export function getSeedMentionFromStore(
  usernameKey: string,
  state?: OgonekStoreState,
  currentUserId?: string | null
): MentionProfile | null {
  const key = normalizeMentionUsername(usernameKey)
  if (!key) return null

  const friendIdsSet = new Set(state?.friendIds ?? [])
  const blockedSet = new Set(state?.blockedUserIds ?? [])

  // 1. Текущий пользователь
  const ownUsername = normalizeMentionUsername(state?.profile?.username || '')
  if (ownUsername && ownUsername === key) {
    const uid = currentUserId || state?.auth?.activeAccountId || 'me'
    const ownLatest = selectLatestVisiblePride({
      viewerId: uid,
      targetUserId: uid,
      isMutualFriend: true,
      isBlocked: false,
      days: (state?.days || []).map((d) => ({
        id: d.id,
        client_id: String(d.id),
        day_number: d.id,
        date_iso: d.dateISO,
        status: d.status,
        visibility: d.visibility || 'public',
      })),
      prides: (state?.days || []).flatMap((d) =>
        (d.prides || []).map((p, idx) => ({
          day_id: d.id,
          day_client_id: String(d.id),
          position: idx,
          num: p.num,
          text: p.text,
          visibility: p.visibility || d.visibility || 'public',
        }))
      ),
    })

    return {
      id: uid,
      username: state?.profile?.username || key,
      name: state?.profile?.displayName || `@${state?.profile?.username || key}`,
      avatar: state?.profile?.avatarImage || null,
      avatarColor: state?.profile?.avatarColor || '#18181f',
      verified: Boolean(state?.profile?.verified),
      streak: Number(state?.profile?.streak_count ?? state?.profile?.streak ?? state?.days?.length ?? 0),
      bio: state?.profile?.bio || '',
      latestVisiblePride: ownLatest,
      isMutualFriend: false,
      canMessage: false,
      hydrated: true,
    }
  }

  // 2. Память api.ts (включает загруженные профили друзей/поиска/сообщества)
  const cachedRecord = getCachedProfileSync(key)
  if (cachedRecord && !blockedSet.has(cachedRecord.id)) {
    return profileRecordToSeed(cachedRecord, friendIdsSet.has(cachedRecord.id))
  }

  // 3. Локальный кэш друзей (friends.ts)
  const friend = getFriend(key)
  if (friend && !blockedSet.has(friend.id)) {
    return {
      id: friend.id,
      username: friend.username,
      name: friend.name || `@${friend.username}`,
      avatar: friend.avatarUrl || null,
      avatarColor: friend.avatarColor || '#18181f',
      verified: Boolean(friend.verified),
      streak: Number(friend.streak ?? 0),
      bio: friend.bio || '',
      latestVisiblePride: null,
      isMutualFriend: friendIdsSet.has(friend.id),
      canMessage: true,
      hydrated: false,
    }
  }

  // 4. Метаданные собеседников из чатов
  if (state?.chatThreads) {
    for (const [threadId, thread] of Object.entries(state.chatThreads)) {
      const peer = thread?.peerMeta
      if (!peer?.username) continue
      if (normalizeMentionUsername(peer.username) === key && !blockedSet.has(threadId)) {
        return {
          id: threadId,
          username: peer.username,
          name: peer.name || `@${peer.username}`,
          avatar: peer.avatarUrl || null,
          avatarColor: peer.avatarColor || '#18181f',
          verified: Boolean(peer.verified),
          streak: 0,
          bio: '',
          latestVisiblePride: null,
          isMutualFriend: friendIdsSet.has(threadId),
          canMessage: true,
          hydrated: false,
        }
      }
    }
  }

  return null
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const supabase = getSupabase()
  if (!supabase) return {}
  try {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

async function flushMentionBatch() {
  flushTimer = null
  if (pendingBatchKeys.size === 0) return

  const batch = Array.from(pendingBatchKeys)
  pendingBatchKeys.clear()

  for (let i = 0; i < batch.length; i += MAX_MENTIONS_PER_BATCH) {
    const chunk = batch.slice(i, i + MAX_MENTIONS_PER_BATCH)
    for (const k of chunk) inFlightKeys.add(k)

    try {
      const headers = await getBearerHeaders()
      const params = new URLSearchParams({ usernames: chunk.join(',') })
      const res = await fetch(`/api/profiles/mentions?${params.toString()}`, {
        method: 'GET',
        headers,
      })

      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          profiles?: Record<string, MentionProfile>
        } | null
        const resolved = json?.profiles || {}

        for (const key of chunk) {
          const hit = resolved[key]
          if (hit && hit.id && hit.username) {
            mentionCache.set(key, { ...hit, hydrated: true })
          } else if (!mentionCache.has(key)) {
            mentionCache.set(key, null)
          } else {
            // Если был seed из стора, помечаем как hydrated чтобы не спамить повторно
            const prev = mentionCache.get(key)
            if (prev) mentionCache.set(key, { ...prev, hydrated: true })
          }
        }
      }
    } catch {
      // Сетевая ошибка — не затираем seed и не кэшируем null навсегда
    } finally {
      for (const k of chunk) inFlightKeys.delete(k)
      emitUpdate()
    }
  }
}

export function requestMentionsResolution(usernames: string[]) {
  if (typeof window === 'undefined' || usernames.length === 0) return
  let scheduledNew = false

  for (const raw of usernames) {
    const key = normalizeMentionUsername(raw)
    if (!key) continue
    const existing = mentionCache.get(key)
    if (existing === null) continue
    if (existing && existing.hydrated) continue
    if (inFlightKeys.has(key) || pendingBatchKeys.has(key)) continue
    pendingBatchKeys.add(key)
    scheduledNew = true
  }

  if (scheduledNew && !flushTimer) {
    flushTimer = setTimeout(() => {
      void flushMentionBatch()
    }, 16)
  }
}

/**
 * React-хук для мгновенного получения профилей упомянутых пользователей:
 * 1) моментально возвращает данные из клиентского кэша / стора (без мерцания);
 * 2) батчем догружает недостающие или неполные профили одним запросом на /api/profiles/mentions.
 */
export function useResolvedMentions(
  usernames: string[],
  state?: OgonekStoreState,
  currentUserId?: string | null
): Record<string, MentionProfile> {
  const [, setVersion] = useState(0)

  const normalizedKeys = useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>()
    for (const u of usernames) {
      const k = normalizeMentionUsername(u)
      if (!k || seen.has(k)) continue
      seen.add(k)
      out.push(k)
    }
    return out
  }, [usernames.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (normalizedKeys.length === 0) return
    const listener = () => setVersion((v) => v + 1)
    listeners.add(listener)

    const missingOrUnhydrated: string[] = []
    for (const key of normalizedKeys) {
      const cached = mentionCache.get(key)
      if (cached === null || cached?.hydrated) continue
      const seed = getSeedMentionFromStore(key, state, currentUserId)
      if (seed && !mentionCache.has(key)) {
        mentionCache.set(key, seed)
        emitUpdate()
      }
      if (!seed?.hydrated) {
        missingOrUnhydrated.push(key)
      }
    }

    if (missingOrUnhydrated.length > 0) {
      requestMentionsResolution(missingOrUnhydrated)
    }

    return () => {
      listeners.delete(listener)
    }
  }, [normalizedKeys.join(','), currentUserId]) // eslint-disable-line react-hooks/exhaustive-deps

  const result: Record<string, MentionProfile> = {}
  for (const key of normalizedKeys) {
    const cached = mentionCache.get(key)
    if (cached) {
      result[key] = cached
      continue
    }
    if (cached === undefined) {
      const seed = getSeedMentionFromStore(key, state, currentUserId)
      if (seed) {
        result[key] = seed
      }
    }
  }
  return result
}

/**
 * Фоновое уведомление упомянутых в не-private дне пользователей.
 */
export async function notifyMentionsInPublishedDay(day: Day): Promise<void> {
  if (!day || typeof window === 'undefined') return
  const dayVis = normalizeVisibility(day.visibility)

  // Собираем тексты ТОЛЬКО из не-приватных пунктов дня
  const visibleEntries: Array<{ text: string; visibility: string; groupId?: string | null }> = []

  for (const p of day.prides || []) {
    if (!p?.text || p.text === '—') continue
    const vis = normalizeVisibility(p.visibility || dayVis)
    if (vis === 'private') continue
    visibleEntries.push({
      text: p.text,
      visibility: vis,
      groupId: p.groupId ?? day.groupId ?? null,
    })
  }

  for (const g of day.gratitudes || []) {
    const text = typeof g === 'string' ? g : g?.text
    if (!text || text === '—') continue
    const vis = normalizeVisibility((typeof g === 'object' ? g?.visibility : undefined) || dayVis)
    if (vis === 'private') continue
    visibleEntries.push({
      text,
      visibility: vis,
      groupId: (typeof g === 'object' ? g?.groupId : undefined) ?? day.groupId ?? null,
    })
  }

  if (visibleEntries.length === 0) return
  const usernames = extractMentionsFromTexts(visibleEntries.map((e) => e.text))
  if (usernames.length === 0) return

  try {
    const headers = await getBearerHeaders()
    await fetch('/api/mentions/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({
        dayId: day.id,
        visibility: dayVis,
        groupId: day.groupId || null,
        entries: visibleEntries,
      }),
    }).catch(() => {})
  } catch {}
}
