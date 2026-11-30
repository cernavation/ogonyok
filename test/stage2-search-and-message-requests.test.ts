import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  canFindProfileInSearch,
  canMessageUser,
  canSeeStreakForViewer,
  isProfilePrivateForViewer,
  sanitizePrivacySettings,
} from '../lib/ogonek/privacy.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

describe('Этап 2: Открытый глобальный поиск и Запросы на переписку (Message Requests)', () => {
  it('1. Глобальный поиск находит всех незаблокированных пользователей, но скрывает приватные детали от не-друзей', () => {
    const privateProfile = {
      id: 'u-private',
      who_can_find: 'nobody',
      is_hidden_from_search: true,
      allow_messages_from: 'nobody',
      streak_count: 42,
      privacy: {
        profileVisibility: 'private',
        defaultDayVisibility: 'private',
        showStreakPublicly: false,
        whoCanFind: 'nobody',
        isHiddenFromSearch: true,
        allowMessagesFrom: 'nobody',
      },
    }

    assert.equal(canFindProfileInSearch({ viewerId: 'u-viewer', targetProfile: privateProfile, isBlocked: false }), true)
    assert.equal(canFindProfileInSearch({ viewerId: 'u-viewer', targetProfile: privateProfile, isBlocked: true }), false)

    assert.equal(
      isProfilePrivateForViewer({ viewerId: 'u-viewer', targetProfile: privateProfile, isMutualFriend: false }),
      true
    )
    assert.equal(
      isProfilePrivateForViewer({ viewerId: 'u-viewer', targetProfile: privateProfile, isMutualFriend: true }),
      false
    )

    const privateDefaultStreakProfile = {
      id: 'u-private-2',
      privacy: {
        profileVisibility: 'private',
        defaultDayVisibility: 'private',
        showStreakPublicly: true,
      },
    }

    assert.equal(
      canSeeStreakForViewer({ viewerId: 'u-viewer', targetProfile: privateProfile, isMutualFriend: false }),
      false
    )
    assert.equal(
      canSeeStreakForViewer({ viewerId: 'u-viewer', targetProfile: privateProfile, isMutualFriend: true }),
      false
    )
    assert.equal(
      canSeeStreakForViewer({ viewerId: 'u-viewer', targetProfile: privateDefaultStreakProfile, isMutualFriend: false }),
      false
    )
    assert.equal(
      canSeeStreakForViewer({ viewerId: 'u-viewer', targetProfile: privateDefaultStreakProfile, isMutualFriend: true }),
      true
    )

    const sanitized = sanitizePrivacySettings({ whoCanFind: 'nobody', isHiddenFromSearch: true, searchableByUsername: false })
    assert.equal(sanitized.whoCanFind, 'everyone')
    assert.equal(sanitized.isHiddenFromSearch, false)
    assert.equal(sanitized.searchableByUsername, true)
  })

  it('2. Правила canMessageUser: блокировка -> запрет; everyone -> сразу чат; друзья или accepted -> чат; иначе запрос', () => {
    const reqOnlyTarget = { id: 'u2', allow_messages_from: 'nobody' }
    const friendsOnlyTarget = { id: 'u3', allow_messages_from: 'friends' }
    const everyoneTarget = { id: 'u4', allow_messages_from: 'everyone' }

    assert.equal(canMessageUser({ viewerId: 'u1', targetProfile: everyoneTarget, isMutualFriend: false }).allowed, true)

    const blocked = canMessageUser({
      viewerId: 'u1',
      targetProfile: everyoneTarget,
      isMutualFriend: true,
      messageRequestStatus: 'accepted',
      isBlocked: true,
    })
    assert.equal(blocked.allowed, false)
    assert.equal(blocked.blocked, true)
    assert.equal(blocked.canRequest, false)

    const needReqFriends = canMessageUser({
      viewerId: 'u1',
      targetProfile: friendsOnlyTarget,
      isMutualFriend: false,
      messageRequestStatus: 'none',
    })
    assert.equal(needReqFriends.allowed, false)
    assert.equal(needReqFriends.canRequest, true)

    const needReqNobody = canMessageUser({
      viewerId: 'u1',
      targetProfile: reqOnlyTarget,
      isMutualFriend: false,
      messageRequestStatus: 'none',
    })
    assert.equal(needReqNobody.allowed, false)
    assert.equal(needReqNobody.canRequest, true)

    const pendingReq = canMessageUser({
      viewerId: 'u1',
      targetProfile: reqOnlyTarget,
      isMutualFriend: false,
      messageRequestStatus: 'pending',
    })
    assert.equal(pendingReq.allowed, false)
    assert.equal(pendingReq.pending, true)
    assert.equal(pendingReq.canRequest, false)

    assert.equal(
      canMessageUser({
        viewerId: 'u1',
        targetProfile: reqOnlyTarget,
        isMutualFriend: true,
      }).allowed,
      true
    )

    assert.equal(
      canMessageUser({
        viewerId: 'u1',
        targetProfile: reqOnlyTarget,
        isMutualFriend: false,
        messageRequestStatus: 'accepted',
      }).allowed,
      true
    )
  })

  it('3. Настройки и Мастер: убран пункт поиска, оставлен рейтинг, добавлено «Только по запросу»', () => {
    const privacyPanel = readRepoFile('components/ogonek/settings/privacy-panel.tsx')
    assert.ok(!privacyPanel.includes('Кто может находить меня в поиске'), 'PrivacyPanel не содержит опцию скрытия из поиска')
    assert.ok(!privacyPanel.includes('Скрыть меня из поиска'), 'PrivacyPanel не содержит переключатель скрытия из поиска')
    assert.ok(privacyPanel.includes('isHiddenFromSearch: false'), 'PrivacyPanel принудительно открывает поиск при сохранении')
    assert.ok(privacyPanel.includes('Участие в рейтинге'), 'PrivacyPanel сохраняет настройку рейтинга')
    assert.ok(privacyPanel.includes('Только по запросу'), 'PrivacyPanel переименовал «Никто» в «Только по запросу»')

    const wizard = readRepoFile('components/ogonek/onboarding/profile-setup-wizard.tsx')
    assert.ok(!wizard.includes('Кто может находить меня в поиске'), 'Wizard Шаг 3 не содержит пункт скрытия из поиска')
    assert.ok(wizard.includes('Отображение в рейтинге'), 'Wizard Шаг 3 сохраняет настройку рейтинга')
    assert.ok(wizard.includes('Только по запросу'), 'Wizard Шаг 3 содержит «Только по запросу»')
  })

  it('4. API /api/friends/search, /api/messages/requests, чаты, бейджи и SQL-миграция 141', () => {
    const searchRoute = readRepoFile('app/api/friends/search/route.ts')
    assert.ok(searchRoute.includes("from('blocks')"), 'Поиск фильтрует чёрный список public.blocks')
    assert.ok(!searchRoute.includes('isHiddenFromSearch'), 'Поиск больше не скрывает по флагам онбординга')

    const reqRoute = readRepoFile('app/api/messages/requests/route.ts')
    assert.ok(reqRoute.includes("from('message_requests')"))
    assert.ok(reqRoute.includes("from('blocks')"))
    assert.ok(reqRoute.includes('req-intro-'))

    const dialogList = readRepoFile('components/ogonek/messenger/messenger-dialog-list.tsx')
    assert.ok(dialogList.includes('Запросы на переписку'))

    const reqPane = readRepoFile('components/ogonek/messenger/message-request-pane.tsx')
    assert.ok(reqPane.includes('Отклонить запрос и заблокировать?'))
    assert.ok(reqPane.includes('Принять'))

    const sql = readRepoFile('supabase/migrations/141_open_search_and_message_requests.sql')
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.message_requests'))
    assert.ok(sql.includes('public.has_accepted_message_request'))
    assert.ok(sql.includes('direct_messages_insert'))
    assert.ok(sql.includes('NOTIFY pgrst'))
  })
})
