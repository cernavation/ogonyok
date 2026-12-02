import type { SupabaseClient } from '@supabase/supabase-js'
import {
  generateCandidateInviteCode,
  isValidInviteCodeFormat,
  normalizeInviteCode,
} from './invite-code.ts'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface SafeGroupInvitePreview {
  id: string
  title: string
  description: string
  avatarColor: string
  avatarEmoji: string
  avatarImage: string | null
  memberCount: number
}

export interface GroupInviteLookupResult {
  group: SafeGroupInvitePreview
  creatorId: string | null
}

export function extractGroupUuid(rawGroupId: string | null | undefined): string | null {
  if (!rawGroupId || typeof rawGroupId !== 'string') return null
  const cleaned = rawGroupId
    .trim()
    .replace(/^group:(group-)?/i, '')
    .replace(/^group-/i, '')
    .toLowerCase()
  return UUID_REGEX.test(cleaned) ? cleaned : null
}

export async function generateUniqueGroupInviteCode(
  supabase: SupabaseClient
): Promise<string> {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const candidate = generateCandidateInviteCode()
    const [groupCheck, profileCheck] = await Promise.all([
      supabase
        .from('chat_groups')
        .select('id')
        .eq('invite_code', candidate)
        .limit(1)
        .maybeSingle(),
      supabase
        .from('profiles')
        .select('id')
        .eq('invite_code', candidate)
        .limit(1)
        .maybeSingle(),
    ])

    const groupTaken = !groupCheck.error && Boolean(groupCheck.data?.id)
    const profileTaken = !profileCheck.error && Boolean(profileCheck.data?.id)
    if (!groupTaken && !profileTaken) {
      return candidate
    }
  }
  return generateCandidateInviteCode(14)
}

export async function userCanManageGroup(
  supabase: SupabaseClient,
  userId: string,
  groupUuid: string
): Promise<boolean> {
  if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(groupUuid)) return false

  const [groupRes, memberRes] = await Promise.all([
    supabase
      .from('chat_groups')
      .select('id, creator_id')
      .eq('id', groupUuid)
      .maybeSingle(),
    supabase
      .from('chat_group_members')
      .select('role')
      .eq('group_id', groupUuid)
      .eq('user_id', userId)
      .maybeSingle(),
  ])

  if (groupRes.data?.creator_id && String(groupRes.data.creator_id).toLowerCase() === userId.toLowerCase()) {
    return true
  }
  const role = String(memberRes.data?.role || '').toLowerCase()
  return role === 'owner' || role === 'admin'
}

export async function isUserMemberOfGroup(
  supabase: SupabaseClient,
  userId: string,
  groupUuid: string,
  creatorId?: string | null
): Promise<boolean> {
  if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(groupUuid)) return false
  if (creatorId && creatorId.toLowerCase() === userId.toLowerCase()) {
    return true
  }
  const { data } = await supabase
    .from('chat_group_members')
    .select('user_id')
    .eq('group_id', groupUuid)
    .eq('user_id', userId)
    .maybeSingle()

  return Boolean(data?.user_id)
}

export async function hasBlockBetweenUsers(
  supabase: SupabaseClient,
  userA: string,
  userB: string | null | undefined
): Promise<boolean> {
  if (!userB || !UUID_REGEX.test(userA) || !UUID_REGEX.test(userB) || userA === userB) {
    return false
  }
  try {
    const { data } = await supabase
      .from('blocks')
      .select('id')
      .or(
        `and(blocker_id.eq.${userA},blocked_id.eq.${userB}),and(blocker_id.eq.${userB},blocked_id.eq.${userA})`
      )
      .limit(1)
      .maybeSingle()
    return Boolean(data?.id)
  } catch {
    return false
  }
}

export async function getSafeGroupInviteByCode(
  supabase: SupabaseClient | null,
  rawCode: string | null | undefined
): Promise<GroupInviteLookupResult | null> {
  if (!supabase) return null
  const code = normalizeInviteCode(rawCode)
  if (!isValidInviteCodeFormat(code)) return null

  try {
    let { data: row, error } = await supabase
      .from('chat_groups')
      .select('id, title, description, avatar_color, avatar_emoji, avatar_image, creator_id, invite_code')
      .eq('invite_code', code)
      .maybeSingle()

    if (!error && !row) {
      const ilikeRes = await supabase
        .from('chat_groups')
        .select('id, title, description, avatar_color, avatar_emoji, avatar_image, creator_id, invite_code')
        .ilike('invite_code', code)
        .maybeSingle()
      row = ilikeRes.data
      error = ilikeRes.error
    }

    if (error || !row?.id) {
      return null
    }

    const groupId = String(row.id)
    const creatorId = row.creator_id ? String(row.creator_id) : null

    const { data: members } = await supabase
      .from('chat_group_members')
      .select('user_id')
      .eq('group_id', groupId)

    const memberIdsSet = new Set<string>()
    if (creatorId) memberIdsSet.add(creatorId.toLowerCase())
    if (Array.isArray(members)) {
      for (const m of members) {
        if (m?.user_id) memberIdsSet.add(String(m.user_id).toLowerCase())
      }
    }

    return {
      group: {
        id: groupId,
        title: String(row.title || 'Группа').trim() || 'Группа',
        description: String(row.description || '').trim(),
        avatarColor: String(row.avatar_color || '#16181c'),
        avatarEmoji: String(row.avatar_emoji || '👥'),
        avatarImage: row.avatar_image ? String(row.avatar_image) : null,
        memberCount: Math.max(1, memberIdsSet.size),
      },
      creatorId,
    }
  } catch {
    return null
  }
}
