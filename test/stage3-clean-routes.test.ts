import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  PRIDAY_INTERNAL_CHAT_ID,
  ROUTE_PATHS,
  buildAppPath,
  buildChatUrl,
  buildFeedUrl,
  buildGroupChatUrl,
  buildProfilePath,
  buildStoryShareUrl,
  getSafeAuthRedirect,
  isAppPathname,
  isMessagesRoute,
  parseAppRoute,
} from '../lib/ogonek/routes.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

function repoFileExists(relPath: string): boolean {
  return fs.existsSync(path.resolve(process.cwd(), relPath))
}

function walkCodeFiles(dir: string): string[] {
  const full = path.resolve(process.cwd(), dir)
  if (!fs.existsSync(full)) return []
  const result: string[] = []
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const abs = path.join(full, entry.name)
    if (entry.isDirectory()) {
      result.push(...walkCodeFiles(path.relative(process.cwd(), abs)))
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      result.push(path.relative(process.cwd(), abs))
    }
  }
  return result
}

describe('Этап 3: Чистые URL по всему приложению и обратная совместимость', () => {
  it('1. Генерация всех чистых URL из единого модуля routes.ts', () => {
    assert.equal(buildAppPath('home'), '/feed')
    assert.equal(buildFeedUrl({ tab: 'mine' }), '/feed')
    assert.equal(buildFeedUrl({ tab: 'friends' }), '/feed/friends')
    assert.equal(
      buildFeedUrl({ tab: 'friends', groupId: 'group-11111111-1111-4111-8111-111111111111' }),
      '/feed/friends?group=11111111-1111-4111-8111-111111111111'
    )
    assert.equal(buildFeedUrl({ tab: 'following' }), '/feed/following')

    assert.equal(buildAppPath('explore'), '/explore')
    assert.equal(buildAppPath('messages'), '/messages')
    assert.equal(buildChatUrl(PRIDAY_INTERNAL_CHAT_ID), '/messages/winlog')
    assert.equal(buildGroupChatUrl('group-22222222-2222-4222-8222-222222222222'), '/messages/g/22222222-2222-4222-8222-222222222222')
    assert.equal(buildChatUrl('33333333-3333-4333-8333-333333333333'), '/messages/33333333-3333-4333-8333-333333333333')
    assert.equal(buildChatUrl('33333333-3333-4333-8333-333333333333', { username: '@alex' }), '/messages/@alex')

    assert.equal(buildAppPath('profile'), '/profile')
    assert.equal(buildProfilePath('uuid-1', { username: '@cernavation' }), '/u/cernavation')
    assert.equal(buildProfilePath('uuid-1'), '/u/uuid-1')

    assert.equal(buildAppPath('vault'), '/vault')
    assert.equal(buildAppPath('premium'), '/premium')
    assert.equal(buildAppPath('analytics'), '/stats')
    assert.equal(buildAppPath('leaderboard'), '/leaderboard')
    assert.equal(buildAppPath('intentions'), '/intents')
    assert.equal(buildAppPath('settings'), '/settings')
    assert.equal(buildStoryShareUrl('story-abc'), 'https://winlog.life/feed?story=story-abc')
  })

  it('2. Парсинг новых маршрутов и 100% обратная совместимость со старыми ссылками', () => {
    const winlogLegacy = parseAppRoute('/app', '?view=messages&chat=priday-official')
    assert.equal(winlogLegacy.isAppRoute, true)
    assert.equal(winlogLegacy.isLegacy, true)
    assert.equal(winlogLegacy.view, 'messages')
    assert.equal(winlogLegacy.chatId, 'priday-official')
    assert.equal(winlogLegacy.canonicalUrl, '/messages/winlog')

    const profileLegacy = parseAppRoute('/app', '?view=profile&userId=cernavation&toast=friends_added')
    assert.equal(profileLegacy.view, 'profile')
    assert.equal(profileLegacy.targetUserId, 'cernavation')
    assert.equal(profileLegacy.toast, 'friends_added')
    assert.equal(profileLegacy.canonicalUrl, '/u/cernavation?toast=friends_added')

    const friendsFeedLegacy = parseAppRoute('/app', '?tab=friends&highlightDay=42&groupId=group-99')
    assert.equal(friendsFeedLegacy.view, 'home')
    assert.equal(friendsFeedLegacy.feedTab, 'friends')
    assert.equal(friendsFeedLegacy.highlightDay, 42)
    assert.equal(friendsFeedLegacy.groupId, 'group-99')
    assert.equal(friendsFeedLegacy.canonicalUrl, '/feed/friends?group=99&highlightDay=42')

    const storyLegacy = parseAppRoute('/app', '?story=my-story-7')
    assert.equal(storyLegacy.view, 'home')
    assert.equal(storyLegacy.storyId, 'my-story-7')
    assert.equal(storyLegacy.canonicalUrl, '/feed?story=my-story-7')

    const oldChats = parseAppRoute('/chats/priday-official', '')
    assert.equal(oldChats.isLegacy, true)
    assert.equal(oldChats.view, 'messages')
    assert.equal(oldChats.chatId, 'priday-official')
    assert.equal(oldChats.canonicalUrl, '/messages/winlog')

    const newWinlog = parseAppRoute('/messages/winlog', '')
    assert.equal(newWinlog.isLegacy, false)
    assert.equal(newWinlog.view, 'messages')
    assert.equal(newWinlog.chatId, 'priday-official')

    const newGroup = parseAppRoute('/messages/g/55555555-5555-4555-8555-555555555555', '')
    assert.equal(newGroup.view, 'messages')
    assert.equal(newGroup.chatId, 'group-55555555-5555-4555-8555-555555555555')

    const newHandle = parseAppRoute('/u/@cernavation', '')
    assert.equal(newHandle.view, 'profile')
    assert.equal(newHandle.targetUserId, 'cernavation')

    assert.equal(isMessagesRoute('/messages/winlog', ''), true)
    assert.equal(isMessagesRoute('/feed', ''), false)
    assert.equal(isAppPathname('/settings'), true)
    assert.equal(getSafeAuthRedirect('/messages/winlog?toast=1', ROUTE_PATHS.feed), '/messages/winlog?toast=1')
    assert.equal(getSafeAuthRedirect('https://evil.com', ROUTE_PATHS.feed), '/feed')
    assert.equal(getSafeAuthRedirect('//evil.com', ROUTE_PATHS.feed), '/feed')
  })

  it('3. Все Next.js App Router страницы для чистых URL созданы + старые обёртки сохранены', () => {
    const requiredPages = [
      'app/feed/page.tsx',
      'app/feed/friends/page.tsx',
      'app/feed/following/page.tsx',
      'app/explore/page.tsx',
      'app/messages/page.tsx',
      'app/messages/[chatSlug]/page.tsx',
      'app/messages/g/[groupId]/page.tsx',
      'app/profile/page.tsx',
      'app/u/[handle]/page.tsx',
      'app/vault/page.tsx',
      'app/premium/page.tsx',
      'app/stats/page.tsx',
      'app/leaderboard/page.tsx',
      'app/intents/page.tsx',
      'app/settings/page.tsx',
      'app/app/page.tsx',
      'app/chats/page.tsx',
      'app/chats/[id]/page.tsx',
    ]
    for (const rel of requiredPages) {
      assert.ok(repoFileExists(rel), `${rel} должен существовать`)
    }
  })

  it('4. В components/ и app/ больше нет генерации ссылок с ?view= или /app? или priday.life', () => {
    const files = [...walkCodeFiles('app'), ...walkCodeFiles('components')]
    for (const rel of files) {
      const content = readRepoFile(rel)
      const lines = content.split('\n')
      lines.forEach((line, idx) => {
        const trimmed = line.trim()
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return
        assert.ok(!line.includes('?view='), `${rel}:${idx + 1} содержит ?view=`)
        assert.ok(!line.includes('/app?'), `${rel}:${idx + 1} содержит /app?`)
        assert.ok(!line.includes("href=\"/app\""), `${rel}:${idx + 1} содержит href="/app"`)
        assert.ok(!line.includes('priday.life') || rel.includes('chat-message-bubble') || rel.includes('comments-thread'), `${rel}:${idx + 1} содержит priday.life`)
      })
    }
  })

  it('5. Хотфикс навигации, PWA SW, /stats стрика, Моя история и защиты /messages', () => {
    const nextCfg = readRepoFile('next.config.mjs')
    assert.ok(!nextCfg.includes("source: '/feed'") && !nextCfg.includes('source: "/feed"'), 'next.config.mjs не должен редиректить /feed -> /app')

    const sw = readRepoFile('public/sw.js')
    assert.ok(sw.includes('winlog-pwa-v6'), 'SW должен использовать новую версию кэша winlog-pwa-v6')
    assert.ok(
      sw.includes("pathname.startsWith('/_next/')") &&
        sw.includes("pathname.startsWith('/api/')") &&
        sw.includes('self.skipWaiting()') &&
        sw.includes('self.clients.claim()'),
      'SW должен исключать /_next/ и /api/ из кэша и вызывать skipWaiting/clients.claim'
    )
    assert.ok(sw.includes("request.mode === 'navigate'") && sw.includes("cache: 'no-store'"), 'SW должен отдавать HTML Network-Only')

    const swReg = readRepoFile('components/ogonek/sw-register.tsx')
    assert.ok(
      swReg.includes("register('/sw.js'") &&
        swReg.includes('registration.update()') &&
        swReg.includes('visibilitychange') &&
        swReg.includes('controllerchange') &&
        swReg.includes('sessionStorage'),
      'ServiceWorkerRegister должен обновлять SW, слушать controllerchange и защищаться от цикла через sessionStorage'
    )

    const msgErr = readRepoFile('components/ogonek/messenger/messenger-error-boundary.tsx')
    assert.ok(msgErr.includes('caches.keys()') && msgErr.includes('.update()'), 'MessengerErrorBoundary должен сбрасывать CacheStorage и обновлять SW')

    const preloader = readRepoFile('components/ui/preloader.tsx')
    assert.ok(preloader.includes('#d76737') && preloader.includes('MAX_VISIBLE_MS = 950'), 'Preloader должен использовать #d76737 и <= 1.2s')

    const reveal = readRepoFile('components/ui/liquid-glass-logo-reveal.tsx')
    assert.ok(reveal.includes('logoColor: "#d76737"') && !reveal.includes('#ffa600'), 'GlassRevealPriday не должен вспыхивать старым #ffa600')

    const authForm = readRepoFile('components/ogonek/auth/auth-form.tsx')
    assert.ok(!authForm.includes('placeholder="cernavation"') && authForm.includes('placeholder="alex_ivanov"'), 'Placeholder в auth-form должен быть alex_ivanov')

    const errorPage = readRepoFile('app/error.tsx')
    assert.ok(errorPage.includes("'/feed'") || errorPage.includes('"/feed"'), 'app/error.tsx должен вести на /feed')
    assert.ok(errorPage.includes('data-testid="error-boundary-diagnostic"'), 'app/error.tsx должен показывать диагностический код')

    const analytics = readRepoFile('components/ogonek/views/analytics-view.tsx')
    assert.ok(analytics.includes('streak?: number') && analytics.includes('days.length'), 'AnalyticsView должен принимать единый streak сверху')

    const storiesBar = readRepoFile('components/ogonek/stories-bar.tsx')
    assert.ok(storiesBar.includes('latest?.prides?.[0]?.text'), 'stories-bar должен безопасно читать latest?.prides?.[0]?.text')

    const sidebar = readRepoFile('components/ogonek/sidebar.tsx')
    assert.ok(sidebar.includes('data-nav-id={id}') && !sidebar.includes('<Tooltip content={label}'), 'Sidebar nav items не должны оборачиваться в floating Tooltip')

    const appShell = readRepoFile('components/ogonek/app-shell.tsx')
    assert.ok(appShell.includes('hasSyncedInitialRouteRef') && appShell.includes('MessengerErrorBoundary'), 'AppShell должен защищать роутинг и /messages')
  })
})
