import { randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

const INVITE_CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
export const INVITE_CODE_LENGTH = 12
const INVITE_CODE_REGEX = /^[a-z0-9]{8,32}$/

export interface SafeInviterProfile {
  id: string
  name: string
  username: string
  avatar: string | null
  avatarColor: string | null
  verified: boolean
}

export function normalizeInviteCode(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toLowerCase()
}

export function isValidInviteCodeFormat(raw: string | null | undefined): boolean {
  const code = normalizeInviteCode(raw)
  return INVITE_CODE_REGEX.test(code)
}

export function generateCandidateInviteCode(length = INVITE_CODE_LENGTH): string {
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += INVITE_CODE_ALPHABET[randomInt(0, INVITE_CODE_ALPHABET.length)]
  }
  return out
}

export async function generateUniqueInviteCode(
  supabase: SupabaseClient,
  username?: string | null
): Promise<string> {
  const lowerUsername = String(username ?? '').trim().toLowerCase()
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const candidate = generateCandidateInviteCode()
    if (candidate === lowerUsername) continue
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .eq('invite_code', candidate)
      .limit(1)
      .maybeSingle()

    // If invite_code column is not migrated yet, fail gracefully when writing later,
    // or return a unique random candidate on PGRST error so caller can handle it cleanly.
    if (error && /invite_code/i.test(error.message || '')) {
      return candidate
    }
    if (!error && !data) {
      return candidate
    }
  }
  return generateCandidateInviteCode(14)
}

function toSafeInviterProfile(row: any): SafeInviterProfile {
  const username = String(row?.username || 'user').replace(/^@+/, '')
  const rawName = String(row?.display_name || '').trim()
  return {
    id: String(row.id),
    name: rawName || username,
    username,
    avatar: row?.avatar_image || row?.avatar_url || null,
    avatarColor: row?.avatar_color || '#d76737',
    verified: Boolean(row?.verified),
  }
}

/**
 * Looks up an inviter strictly by `profiles.invite_code` (never by username fallback).
 * Works even for completely private/hidden accounts while returning ONLY safe fields.
 */
export async function getSafeInviterByCode(
  supabase: SupabaseClient | null,
  rawCode: string | null | undefined
): Promise<SafeInviterProfile | null> {
  if (!supabase) return null
  const code = normalizeInviteCode(rawCode)
  if (!isValidInviteCodeFormat(code)) return null

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, avatar_image, avatar_color, verified')
      .eq('invite_code', code)
      .maybeSingle()

    if (!error && data?.id) {
      return toSafeInviterProfile(data)
    }

    // Fallback in case one of the optional avatar columns differs in an older schema snapshot
    if (error && !/invite_code/i.test(error.message || '')) {
      const { data: fallbackRow, error: fbError } = await supabase
        .from('profiles')
        .select('*')
        .eq('invite_code', code)
        .maybeSingle()
      if (!fbError && fallbackRow?.id) {
        return toSafeInviterProfile(fallbackRow)
      }
    }
  } catch {
    return null
  }

  return null
}

/**
 * Ensures the authenticated user has a valid `invite_code` persisted in `public.profiles`.
 * Returns null only if the DB schema has not yet added the `invite_code` column.
 */
export async function ensureUserInviteCode(
  supabase: SupabaseClient,
  userId: string,
  usernameHint?: string | null
): Promise<{ code: string | null; missingColumn?: boolean }> {
  const { data: row, error } = await supabase
    .from('profiles')
    .select('id, username, invite_code')
    .eq('id', userId)
    .maybeSingle()

  if (error) {
    if (/invite_code/i.test(error.message || '')) {
      return { code: null, missingColumn: true }
    }
    throw new Error(error.message || 'Failed to read profile invite_code')
  }

  const effectiveUsername = String(row?.username || usernameHint || '').trim().toLowerCase()
  const existingCode = normalizeInviteCode(row?.invite_code)
  if (existingCode && isValidInviteCodeFormat(existingCode) && existingCode !== effectiveUsername) {
    return { code: existingCode }
  }

  const nextCode = await generateUniqueInviteCode(supabase, effectiveUsername)
  const { error: updateError } = await supabase
    .from('profiles')
    .update({ invite_code: nextCode })
    .eq('id', userId)

  if (updateError) {
    if (/invite_code/i.test(updateError.message || '')) {
      return { code: null, missingColumn: true }
    }
    throw new Error(updateError.message || 'Failed to persist profile invite_code')
  }

  return { code: nextCode }
}
