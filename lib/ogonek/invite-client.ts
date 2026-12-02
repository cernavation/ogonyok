'use client'

import { buildInviteUrl } from '@/lib/ogonek/profile-share'
import { getSupabase } from '@/lib/supabase/browser'

export const PENDING_INVITE_STORAGE_KEY = 'winlog.pending_invite_code'

export interface SafeInviterInfo {
  id: string
  name: string
  username: string
  avatar: string | null
  avatarColor?: string | null
  verified: boolean
}

export interface InviteLookupResponse {
  ok: boolean
  valid: boolean
  reason?: string
  inviter: SafeInviterInfo | null
  isSelf?: boolean
  isAlreadyFriend?: boolean
  isBlocked?: boolean
}

export function normalizeInviteCodeClient(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toLowerCase()
}

export function isValidInviteCodeClient(raw: string | null | undefined): boolean {
  return /^[a-z0-9]{8,32}$/.test(normalizeInviteCodeClient(raw))
}

export function savePendingInviteCode(rawCode: string | null | undefined): void {
  const code = normalizeInviteCodeClient(rawCode)
  if (!isValidInviteCodeClient(code) || typeof window === 'undefined') return
  try {
    window.localStorage?.setItem(PENDING_INVITE_STORAGE_KEY, code)
  } catch {}
  try {
    window.sessionStorage?.setItem(PENDING_INVITE_STORAGE_KEY, code)
  } catch {}
}

export function getPendingInviteCode(): string | null {
  if (typeof window === 'undefined') return null
  let raw: string | null = null
  try {
    raw = window.sessionStorage?.getItem(PENDING_INVITE_STORAGE_KEY) || null
  } catch {}
  if (!raw) {
    try {
      raw = window.localStorage?.getItem(PENDING_INVITE_STORAGE_KEY) || null
    } catch {}
  }
  const normalized = normalizeInviteCodeClient(raw)
  return isValidInviteCodeClient(normalized) ? normalized : null
}

export function clearPendingInviteCode(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage?.removeItem(PENDING_INVITE_STORAGE_KEY)
  } catch {}
  try {
    window.localStorage?.removeItem(PENDING_INVITE_STORAGE_KEY)
  } catch {}
}

export async function getInviteAuthHeaders(): Promise<Record<string, string>> {
  try {
    const supabase = getSupabase()
    if (!supabase) return {}
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (token) {
      return { Authorization: `Bearer ${token}` }
    }
  } catch {}
  return {}
}

export async function fetchMyInviteCode(): Promise<{
  ok: boolean
  inviteCode?: string
  error?: string
  status?: number
}> {
  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch('/api/invite/code', {
      method: 'GET',
      headers,
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok || !payload?.ok || !payload?.inviteCode) {
      return {
        ok: false,
        status: res.status,
        error: payload?.error || 'Не удалось получить ссылку-приглашение',
      }
    }
    return { ok: true, inviteCode: String(payload.inviteCode) }
  } catch {
    return { ok: false, error: 'Ошибка соединения при загрузке ссылки-приглашения' }
  }
}

export async function resetMyInviteCode(): Promise<{
  ok: boolean
  inviteCode?: string
  error?: string
  status?: number
}> {
  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch('/api/invite/code', {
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
        error: payload?.error || 'Не удалось обновить ссылку-приглашение',
      }
    }
    return { ok: true, inviteCode: String(payload.inviteCode) }
  } catch {
    return { ok: false, error: 'Ошибка соединения при обновлении ссылки-приглашения' }
  }
}

export async function fetchInviteInfo(code: string): Promise<InviteLookupResponse> {
  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch(`/api/invite/${encodeURIComponent(normalizeInviteCodeClient(code))}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    })
    const payload = await res.json().catch(() => null)
    if (!payload) {
      return { ok: false, valid: false, inviter: null }
    }
    return payload as InviteLookupResponse
  } catch {
    return { ok: false, valid: false, inviter: null }
  }
}

export async function acceptInviteCodeApi(code: string): Promise<{
  ok: boolean
  alreadyFriends?: boolean
  isSelf?: boolean
  friend?: SafeInviterInfo
  error?: string
  status?: number
}> {
  try {
    const headers = await getInviteAuthHeaders()
    const res = await fetch('/api/invite/accept', {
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
        isSelf: Boolean(payload?.isSelf),
        error: payload?.error || 'Не удалось принять приглашение',
      }
    }
    return {
      ok: true,
      alreadyFriends: Boolean(payload?.alreadyFriends),
      friend: payload?.friend,
    }
  } catch {
    return { ok: false, error: 'Ошибка соединения при принятии приглашения' }
  }
}

export async function writeTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === 'undefined') return false
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', 'true')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export async function ensureAndCopyMyInviteLink(
  currentInviteCode?: string | null,
  onResolved?: (code: string) => void
): Promise<{ ok: boolean; url?: string; code?: string; error?: string }> {
  let code = normalizeInviteCodeClient(currentInviteCode)
  if (!isValidInviteCodeClient(code)) {
    const fetched = await fetchMyInviteCode()
    if (!fetched.ok || !fetched.inviteCode) {
      return { ok: false, error: fetched.error || 'Не удалось получить ссылку-приглашение' }
    }
    code = fetched.inviteCode
    onResolved?.(code)
  }

  const url = buildInviteUrl(code)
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
