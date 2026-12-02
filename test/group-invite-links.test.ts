import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildGroupInviteUrl } from '../lib/ogonek/profile-share.ts'
import { extractGroupUuid } from '../lib/server/group-invite.ts'
import { buildLinkPreview as buildMessengerLinkPreview } from '../lib/ogonek/messenger.ts'
import { buildLinkPreview as buildChatMediaLinkPreview } from '../lib/ogonek/chat-media-service.ts'
import { getSafeAuthRedirect } from '../lib/ogonek/routes.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

function repoFileExists(relPath: string): boolean {
  return fs.existsSync(path.resolve(process.cwd(), relPath))
}

test('buildGroupInviteUrl produces canonical /invite/g/<code> URLs without ?ref=', () => {
  assert.equal(
    buildGroupInviteUrl('AbC123xYz999'),
    'https://winlog.life/invite/g/abc123xyz999'
  )
  assert.equal(buildGroupInviteUrl(null), 'https://winlog.life')
  assert.equal(buildGroupInviteUrl(''), 'https://winlog.life')
  assert.equal(buildGroupInviteUrl('a1b2c3d4e5f6').includes('?ref='), false)
})

test('extractGroupUuid parses group-<uuid>, group:group-<uuid>, and raw UUIDs safely', () => {
  const uuid = '550e8400-e29b-41d4-a716-446655440000'
  assert.equal(extractGroupUuid(uuid), uuid)
  assert.equal(extractGroupUuid(`group-${uuid}`), uuid)
  assert.equal(extractGroupUuid(`group:group-${uuid}`), uuid)
  assert.equal(extractGroupUuid('group-invalid-id'), null)
  assert.equal(extractGroupUuid(null), null)
})

test('buildLinkPreview formats Winlog group and friend invite cards accurately', () => {
  const groupUrl = 'https://winlog.life/invite/g/abc123xyz999'
  const mPreview = buildMessengerLinkPreview(groupUrl)
  const cPreview = buildChatMediaLinkPreview(groupUrl)

  assert.equal(mPreview.title, 'Приглашение в группу · Winlog')
  assert.equal(mPreview.siteName, 'Winlog')
  assert.equal(cPreview.title, 'Приглашение в группу · Winlog')
  assert.equal(cPreview.siteName, 'Winlog')

  const friendUrl = 'https://winlog.life/invite/abc123xyz999'
  assert.equal(buildMessengerLinkPreview(friendUrl).title, 'Приглашение в друзья · Winlog')
  assert.equal(buildChatMediaLinkPreview(friendUrl).title, 'Приглашение в друзья · Winlog')
})

test('getSafeAuthRedirect allows /invite/g/<code> and rejects external redirects', () => {
  assert.equal(
    getSafeAuthRedirect('/invite/g/abc123xyz999'),
    '/invite/g/abc123xyz999'
  )
  assert.equal(getSafeAuthRedirect('//evil.example/invite/g/abc123xyz999'), '/feed')
  assert.equal(getSafeAuthRedirect('https://evil.example/invite/g/abc123xyz999'), '/feed')
})

test('Group invite API routes, pages, OG cards, UI components, and SQL migration exist with full contract', () => {
  assert.ok(repoFileExists('app/api/groups/[groupId]/invite-code/route.ts'))
  assert.ok(repoFileExists('app/api/groups/invite/[code]/route.ts'))
  assert.ok(repoFileExists('app/api/groups/join/route.ts'))
  assert.ok(repoFileExists('app/invite/g/[code]/page.tsx'))
  assert.ok(repoFileExists('app/invite/g/[code]/group-invite-client-card.tsx'))
  assert.ok(repoFileExists('app/invite/g/[code]/opengraph-image.tsx'))
  assert.ok(repoFileExists('app/invite/g/[code]/twitter-image.tsx'))
  assert.ok(repoFileExists('components/ogonek/messenger/group-invite-link-card.tsx'))
  assert.ok(repoFileExists('lib/ogonek/group-invite-client.ts'))
  assert.ok(repoFileExists('supabase/migrations/143_group_invite_links.sql'))

  const inviteCodeApi = readRepoFile('app/api/groups/[groupId]/invite-code/route.ts')
  assert.ok(inviteCodeApi.includes('userCanManageGroup'))
  assert.ok(inviteCodeApi.includes('export async function GET'))
  assert.ok(inviteCodeApi.includes('export async function POST'))
  assert.ok(inviteCodeApi.includes('export async function DELETE'))

  const joinApi = readRepoFile('app/api/groups/join/route.ts')
  assert.ok(joinApi.includes('getAuthenticatedUser'))
  assert.ok(joinApi.includes('hasBlockBetweenUsers'))
  assert.ok(joinApi.includes("from('chat_group_members')"))
  assert.ok(joinApi.includes("from('direct_messages')"))

  const groupModal = readRepoFile('components/ogonek/messenger/group-management-modal.tsx')
  assert.ok(groupModal.includes('<GroupInviteLinkCard'))
  assert.ok(groupModal.includes('Пригласить по ссылке'))

  const friendsModal = readRepoFile('components/ogonek/friends/friends-modal.tsx')
  assert.ok(friendsModal.includes('<GroupInviteLinkCard'))

  const inviteCard = readRepoFile('components/ogonek/messenger/group-invite-link-card.tsx')
  assert.ok(inviteCard.includes('Ссылка-приглашение в группу'))
  assert.ok(inviteCard.includes('Сгенерировать ссылку-приглашение'))
  assert.ok(inviteCard.includes('Отправить в чат'))
  assert.ok(inviteCard.includes('Скопировать'))
  assert.ok(inviteCard.includes('Сбросить'))

  const joinCard = readRepoFile('app/invite/g/[code]/group-invite-client-card.tsx')
  assert.ok(joinCard.includes('Вступить в группу'))
  assert.ok(joinCard.includes('Открыть чат группы'))
  assert.ok(joinCard.includes('savePendingGroupInviteCode'))

  const bubble = readRepoFile('components/ogonek/messenger/chat-message-bubble.tsx')
  assert.ok(bubble.includes('resolveInternalInvitePath'))
  assert.ok(bubble.includes('Вступить в группу →'))

  const sql = readRepoFile('supabase/migrations/143_group_invite_links.sql')
  assert.ok(sql.includes('idx_chat_groups_invite_code_unique'))
  assert.ok(sql.includes('rotate_group_invite_code'))
  assert.ok(sql.includes('join_group_by_invite_code'))
  assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.join_group_by_invite_code(text) FROM PUBLIC, anon'))
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"))
})
