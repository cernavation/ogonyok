'use client'

import { buildGroupInviteUrl } from '@/lib/ogonek/profile-share'
import {
  getInviteAuthHeaders,
  isValidInviteCodeClient,
  normalizeInviteCodeClient,
  writeTextToClipboard,
} from '@/lib/ogonek/invite-client'

export const PENDING_GROUP_INVITE_STORAGE_KEY = 'winlog.pending_group_invite_code'

export interface SafeGroupInviteInfo {
  id: string
  title: string
  description: string
  avatarColor: string
  avatarEmoji: string
  avatarImage: string | null
  memberCount: number
}

export interface GroupInviteLookupResponse {
  ok: boolean
  valid: boolean
  reason?: string
  group: SafeGroupInviteInfo | null
  isAlreadyMember?: boolean
  isBlocked?: boolean
}

function normalizeGroupIdParam(groupId: string): string {
  return String(groupId || '')
    .trim()
    .replace(/^group:(group-)?/i, '')
    .replace(/^group-/i, '')
}

export function savePendingGroupInviteCode(rawCode: string | null | undefined): void {
  const code = normalizeInviteCodeClient(rawCode)
  if (!isValidInviteCodeClient(code) || typeof window === 'undefined') return
  try {
    window.localStorage?.setItem(PENDING_GROUP_INVITE_STORAGE_KEY, code)
  } catch {}
  try {
    window.sessionStorage?.setItem(PENDING_GROUP_INVITE_STORAGE_KEY, code)
  } catch {}
}

export function getPendingGroupInviteCode(): string | null {
  if (typeof window === 'undefined') return null
  let raw: string | null = null
  try {
    raw = window.sessionStorage?.getItem(PENDING_GROUP_INVITE_STORAGE_KEY) || null
  } catch {}
  if (!raw) {
    try {
      raw = window.localStorage?.getItem(PENDING_GROUP_INVITE_STORAGE_KEY) || null
    } catch {}
  }
  const normalized = normalizeInviteCodeClient(raw)
  return isValidInviteCodeClient(normalized) ? normalized : null
}

export function clearPendingGroupInviteCode(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage?.removeItem(PENDING_GROUP_INVITE_STORAGE_KEY)
  } catch {}
  try {
    window.localStorage?.removeItem(PENDING_GROUP_INVITE_STORAGE_KEY)
  } catch {}
}

export function extractGroupInviteCodeFromUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  try {
    const parsed = rawUrl.startsWith('/')
      ? new URL(rawUrl, 'https://winlog.life')
      : new URL(rawUrl)
    const match = parsed.pathname.match(/^\/invite\/g\/([a-z0-9]{8,32})\/?$/i)
    if (!match) return null
    const code = normalizeInviteCodeClient(match[1])
    return isValidInviteCodeClient(code) ? code : null
  } catch {
    return null
  }
}

export async function fetchGroupInviteCode(
  groupId: string,
  options?: { ensure?: boolean }
): Promise<{
  ok: boolean
  inviteCode?: string | null
  error?: string
  status?: number
}> {
  const gid = normalizeGroupIdParam(groupId)
  if (!gid) return { ok: false, error: 'Некорректный ID группы' }

  try {
    const headers = await getInviteAuthHeaders()
    const qs = options?.ensure ? '?ensure=1' : ''
    const res = await fetch(`/api/groups/${encodeURIComponent(gid)}/invite-code${qs}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        error: payload?.error || 'Не удалось получить ссылку группы',
      }
    }
    return {
      ok: true,
      inviteCode: payload?.inviteCode ? normalizeInviteCodeClient(payload.inviteCode) : null,
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при загрузке ссылки группы' }
  }
}

export async function generateOrResetGroupInviteCode(groupId: string): Promise<{
  ok: boolean
  inviteCode?: string
  error?: string
  status?: number
}> {
  const gid = normalizeGroupIdParam(groupId)
  if (!gid) return { ok: false, error: 'Некорректный ID группы' }

  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch(`/api/groups/${encodeURIComponent(gid)}/invite-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok || !payload?.inviteCode) {
      return {
        ok: false,
        status: res.status,
        error: payload?.error || 'Не удалось создать ссылку-приглашение в группу',
      }
    }
    return { ok: true, inviteCode: normalizeInviteCodeClient(payload.inviteCode) }
  } catch {
    return { ok: false, error: 'Ошибка соединения при создании ссылки группы' }
  }
}

export async function revokeGroupInviteCode(groupId: string): Promise<{
  ok: boolean
  error?: string
  status?: number
}> {
  const gid = normalizeGroupIdParam(groupId)
  if (!gid) return { ok: false, error: 'Некорректный ID группы' }

  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch(`/api/groups/${encodeURIComponent(gid)}/invite-code`, {
      method: 'DELETE',
      headers,
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        error: payload?.error || 'Не удалось отключить ссылку группы',
      }
    }
    return { ok: true }
  } catch {
    return { ok: false, error: 'Ошибка соединения при отключении ссылки группы' }
  }
}

export async function fetchGroupInviteInfo(code: string): Promise<GroupInviteLookupResponse> {
  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch(
      `/api/groups/invite/${encodeURIComponent(normalizeInviteCodeClient(code))}`,
      {
        method: 'GET',
        headers,
        cache: 'no-store',
      }
    )
    const payload = await res.json().catch(() => null)
    if (!payload) {
      return { ok: false, valid: false, group: null }
    }
    return payload as GroupInviteLookupResponse
  } catch {
    return { ok: false, valid: false, group: null }
  }
}

export async function joinGroupByInviteCodeApi(code: string): Promise<{
  ok: boolean
  alreadyMember?: boolean
  threadId?: string
  group?: SafeGroupInviteInfo
  error?: string
  status?: number
}> {
  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch('/api/groups/join', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ code: normalizeInviteCodeClient(code) }),
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        error: payload?.error || 'Не удалось вступить в группу',
      }
    }
    return {
      ok: true,
      alreadyMember: Boolean(payload?.alreadyMember),
      threadId: payload?.threadId ? String(payload.threadId) : undefined,
      group: payload?.group,
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при вступлении в группу' }
  }
}

export async function ensureAndCopyGroupInviteLink(
  groupId: string,
  currentInviteCode?: string | null,
  onResolved?: (code: string) => void
): Promise<{ ok: boolean; url?: string; code?: string; error?: string }> {
  let code = normalizeInviteCodeClient(currentInviteCode)
  if (!isValidInviteCodeClient(code)) {
    const fetched = await fetchGroupInviteCode(groupId, { ensure: true })
    if (!fetched.ok || !fetched.inviteCode) {
      return { ok: false, error: fetched.error || 'Не удалось создать ссылку группы' }
    }
    code = fetched.inviteCode
    onResolved?.(code)
  }

  const url = buildGroupInviteUrl(code)
  const copied = await writeTextToClipboard(url)
  if (!copied) {
    return {
      ok: false,
      url,
      code,
      error: 'Ссылка сформирована, но браузер ограничил буфер обмена. Нажми «Скопировать ссылку» ещё раз.',
    }
  }
  return { ok: true, url, code }
}
