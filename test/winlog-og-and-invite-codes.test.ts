import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  generateCandidateInviteCode,
  isValidInviteCodeFormat,
  normalizeInviteCode,
} from '../lib/server/invite-code.ts'
import { buildInviteUrl, buildProfileShareUrl } from '../lib/ogonek/profile-share.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

function repoFileExists(relPath: string): boolean {
  return fs.existsSync(path.resolve(process.cwd(), relPath))
}

function walkFiles(dir: string): string[] {
  const fullDir = path.resolve(process.cwd(), dir)
  if (!fs.existsSync(fullDir)) return []
  const out: string[] = []
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const full = path.join(fullDir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkFiles(path.relative(process.cwd(), full)))
    } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) {
      out.push(path.relative(process.cwd(), full))
    }
  }
  return out
}

test('Winlog Pure Black OG cards replace all legacy Огонёк / ogonek.app banners', () => {
  assert.equal(repoFileExists('public/og-image.png'), false, 'Legacy public/og-image.png must be deleted')
  assert.ok(repoFileExists('lib/og/fonts/Inter-Regular.ttf'), 'Bundled Inter-Regular.ttf exists')
  assert.ok(repoFileExists('lib/og/fonts/Inter-SemiBold.ttf'), 'Bundled Inter-SemiBold.ttf exists')
  assert.ok(repoFileExists('lib/og/fonts/Inter-Bold.ttf'), 'Bundled Inter-Bold.ttf exists')

  const ogHelper = readRepoFile('lib/og/winlog-og.tsx')
  assert.ok(ogHelper.includes('#060608'), 'OG background uses Pure Black #060608')
  assert.ok(ogHelper.includes('#d76737'), 'OG uses terracotta flame accent #d76737')
  assert.ok(ogHelper.includes('Твой личный дневник побед.'), 'OG includes Winlog main headline')
  assert.ok(
    ogHelper.includes('1–5 гордостей и благодарностей каждый день. Стрик, который не сгорает.'),
    'OG includes clean Winlog subtitle without em-dash'
  )
  assert.ok(ogHelper.includes('winlog.life'), 'OG displays winlog.life')
  assert.ok(!ogHelper.includes('Огонёк'), 'OG must not mention Огонёк')
  assert.ok(!ogHelper.includes('ogonek.app'), 'OG must not mention ogonek.app')
  assert.ok(!ogHelper.includes('700 дней'), 'OG must not mention 700 дней')
  assert.ok(!ogHelper.includes('Мессенджер соратников'), 'OG must not mention Мессенджер соратников')

  const layout = readRepoFile('app/layout.tsx')
  assert.ok(layout.includes('/og?v=winlog3'), 'Root metadata versions OG URL with ?v=winlog3')
  assert.ok(layout.includes('?v=winlog2'), 'Root metadata preserves ?v=winlog2 on favicon/manifest')
  assert.ok(!layout.includes('og-image.png'), 'Root metadata must not point to old /og-image.png')

  const ogRoute = readRepoFile('app/og/route.tsx')
  assert.ok(ogRoute.includes('renderWinlogMainOgImage'))
  assert.ok(ogRoute.includes('renderWinlogInviteOgImage'))
})

test('Invite code generation & URL building strictly use 12-char tokens and never username/?ref=', () => {
  for (let i = 0; i < 20; i += 1) {
    const code = generateCandidateInviteCode()
    assert.match(code, /^[a-z0-9]{12}$/, 'Generated invite code must be 12 lowercase [a-z0-9] chars')
    assert.equal(isValidInviteCodeFormat(code), true)
  }

  assert.equal(normalizeInviteCode('  AbC123xYz999  '), 'abc123xyz999')
  assert.equal(isValidInviteCodeFormat('leamontan'), true)
  assert.equal(isValidInviteCodeFormat('@leamontan'), false)
  assert.equal(isValidInviteCodeFormat('short'), false)
  assert.equal(isValidInviteCodeFormat('bad_code!'), false)

  assert.equal(buildInviteUrl('a1b2c3d4e5f6'), 'https://winlog.life/invite/a1b2c3d4e5f6')
  assert.equal(buildInviteUrl(null), 'https://winlog.life')
  assert.equal(buildProfileShareUrl('leamontan', 'a1b2c3d4e5f6'), 'https://winlog.life/u/leamontan')
  assert.equal(buildProfileShareUrl(null, 'a1b2c3d4e5f6'), 'https://winlog.life/invite/a1b2c3d4e5f6')
  assert.equal(buildProfileShareUrl(null, null), 'https://winlog.life')
})

test('Zero ?ref= invite links or legacy [username] invite routes remain across app/components/lib', () => {
  assert.equal(repoFileExists('app/invite/[username]/page.tsx'), false, 'Old [username] invite route removed')
  assert.ok(repoFileExists('app/invite/[code]/page.tsx'), 'New /invite/[code] route exists')
  assert.ok(repoFileExists('app/api/invite/[code]/route.ts'), 'Public invite lookup API exists')
  assert.ok(repoFileExists('app/api/invite/code/route.ts'), 'User invite code GET/POST API exists')
  assert.ok(repoFileExists('app/api/invite/accept/route.ts'), 'Invite accept API exists')

  const codeFiles = [...walkFiles('app'), ...walkFiles('components'), ...walkFiles('lib')]
  for (const rel of codeFiles) {
    const content = readRepoFile(rel)
    assert.ok(!content.includes('?ref='), `${rel} must not contain ?ref= invite links`)
  }
})

test('Settings, Friends UI, /invite/[code] and SQL migration satisfy full contract', () => {
  const profilePanel = readRepoFile('components/ogonek/settings/profile-panel.tsx')
  const privacyPanel = readRepoFile('components/ogonek/settings/privacy-panel.tsx')
  const friendsModal = readRepoFile('components/ogonek/friends/friends-modal.tsx')
  const inviteCardUi = readRepoFile('components/ogonek/friends/invite-link-card.tsx')

  assert.ok(profilePanel.includes('<InviteLinkCard'), 'Profile settings includes InviteLinkCard')
  assert.ok(privacyPanel.includes('<InviteLinkCard'), 'Privacy settings includes InviteLinkCard')
  assert.ok(friendsModal.includes('<InviteLinkCard'), 'Friends modal includes InviteLinkCard')
  assert.ok(inviteCardUi.includes('Ссылка-приглашение в друзья'))
  assert.ok(inviteCardUi.includes('Скопировать ссылку'))
  assert.ok(inviteCardUi.includes('Сбросить и создать новую'))
  assert.ok(inviteCardUi.includes('#d76737'))

  const invitePage = readRepoFile('app/invite/[code]/page.tsx')
  const inviteClient = readRepoFile('app/invite/[code]/invite-client-card.tsx')
  assert.ok(invitePage.includes('Приглашение в друзья · Winlog'))
  assert.ok(invitePage.includes('приглашает тебя в друзья в Winlog.'))
  assert.ok(inviteClient.includes('Принять приглашение и добавить в друзья'))
  assert.ok(inviteClient.includes('Войти или создать аккаунт Winlog'))
  assert.ok(inviteClient.includes('Это твоя ссылка-приглашение'))
  assert.ok(inviteClient.includes('Ссылка недействительна или была обновлена'))

  const sql = readRepoFile('supabase/migrations/140_invite_code_and_friends.sql')
  assert.ok(sql.includes('invite_code text'))
  assert.ok(sql.includes('profiles_invite_code_key'))
  assert.ok(sql.includes('trg_profiles_ensure_invite_code'))
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"))
})
