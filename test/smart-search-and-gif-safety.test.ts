import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  canViewerSeeExploreChildItem,
  canViewerSeeExploreDay,
  extractTopicsFromText,
  isMilestoneDay,
  resolveSearchExpansion,
  scoreAndMatchPost,
} from '../lib/ogonek/smart-search.ts'
import {
  GIF_SAFETY_MESSAGE,
  filterSafeGifs,
  isBlockedGifQuery,
} from '../lib/ogonek/gif-safety.ts'
import {
  RU_TO_EN_GIF_MAP,
  enhanceGifSearchQuery,
  transliterateRuToEn,
} from '../lib/ogonek/gif-query-enhancer.ts'
import {
  buildProviderEndpoints,
  mergeGifPages,
  parseGiphyApiResults,
  parseKlipyOrTenorResults,
  searchGifsServer,
  type GifResult,
} from '../lib/server/gif-service.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

describe('Умный глобальный поиск 2.0 и GIF 2.0 (Safety, Пагинация, RU→EN)', () => {
  it('1. Семантика поиска: «спорт» / «#Спорт» находит «пробежал 10 км» и «жим 80 кг в зале» без ложных совпадений', () => {
    const runPost = scoreAndMatchPost({
      text: 'Утром пробежал 10 км по набережной, отличный темп',
      rawQuery: 'спорт',
    })
    assert.equal(runPost.matched, true)
    assert.ok(runPost.matchedTopics.includes('sport'))
    assert.ok(
      runPost.matchedHighlights.some((h) => h.toLowerCase().includes('пробеж') || h.toLowerCase() === 'км')
    )

    const gymPost = scoreAndMatchPost({
      text: 'Сделал жим 80 кг в зале и 4 подхода на турнике',
      rawQuery: '#Спорт',
    })
    assert.equal(gymPost.matched, true)
    assert.ok(gymPost.matchedTopics.includes('sport'))

    const unrelated = extractTopicsFromText('Сказал другу привет, хорошая работа над книгой')
    assert.equal(unrelated.topicIds.includes('sport'), false, 'Слово «сказал» не должно цеплять корень «зал»')
    assert.equal(unrelated.topicIds.includes('coding'), false, 'Слово «работа» не должно цеплять корень «бот»')
    assert.ok(unrelated.topicIds.includes('education'), '«книгой» должно определяться как #Учёба')
    assert.ok(unrelated.topicIds.includes('family'), '«другу» должно определяться как #Люди и семья')

    const expansion = resolveSearchExpansion('#Спорт')
    assert.ok(expansion.matchedTopics.some((t) => t.id === 'sport'))

    assert.equal(isMilestoneDay(1), true)
    assert.equal(isMilestoneDay(7), true)
    assert.equal(isMilestoneDay(30), true)
    assert.equal(isMilestoneDay(50), true)
    assert.equal(isMilestoneDay(100), true)
    assert.equal(isMilestoneDay(365), true)
    assert.equal(isMilestoneDay(700), true)
    assert.equal(isMilestoneDay(1000), true)
    assert.equal(isMilestoneDay(42), false)
  })

  it('2. Железная приватность Поиска 2.0: чужие private и заблокированные записи никогда не утекают', () => {
    const viewerId = '11111111-1111-4111-8111-111111111111'
    const friendId = '22222222-2222-4222-8222-222222222222'
    const strangerId = '33333333-3333-4333-8333-333333333333'
    const blockedId = '44444444-4444-4444-8444-444444444444'

    const mutual = new Set([friendId])
    const blocked = new Set([blockedId])

    // Чужой private день не виден никому (даже другу)
    assert.equal(
      canViewerSeeExploreDay({
        dayUserId: strangerId,
        dayVisibility: 'private',
        viewerId,
        scope: 'all',
        mutualFriendIds: mutual,
        blockedIds: blocked,
      }),
      false
    )
    assert.equal(
      canViewerSeeExploreDay({
        dayUserId: friendId,
        dayVisibility: 'private',
        viewerId,
        scope: 'all',
        mutualFriendIds: mutual,
        blockedIds: blocked,
      }),
      false
    )

    // Свой private день виден только самому себе
    assert.equal(
      canViewerSeeExploreDay({
        dayUserId: viewerId,
        dayVisibility: 'private',
        viewerId,
        scope: 'all',
        mutualFriendIds: mutual,
        blockedIds: blocked,
      }),
      true
    )

    // Чужой friends день виден ТОЛЬКО взаимному другу
    assert.equal(
      canViewerSeeExploreDay({
        dayUserId: friendId,
        dayVisibility: 'friends',
        viewerId,
        scope: 'all',
        mutualFriendIds: mutual,
        blockedIds: blocked,
      }),
      true
    )
    assert.equal(
      canViewerSeeExploreDay({
        dayUserId: strangerId,
        dayVisibility: 'friends',
        viewerId,
        scope: 'all',
        mutualFriendIds: mutual,
        blockedIds: blocked,
      }),
      false
    )

    // Public день заблокированного пользователя строго скрыт
    assert.equal(
      canViewerSeeExploreDay({
        dayUserId: blockedId,
        dayVisibility: 'public',
        viewerId,
        scope: 'all',
        mutualFriendIds: mutual,
        blockedIds: blocked,
      }),
      false
    )

    // Внутри публичного дня чужая private гордость не утекает
    assert.equal(
      canViewerSeeExploreChildItem({
        dayUserId: strangerId,
        itemVisibility: 'private',
        viewerId,
        mutualFriendIds: mutual,
      }),
      false
    )
    assert.equal(
      canViewerSeeExploreChildItem({
        dayUserId: strangerId,
        itemVisibility: 'public',
        viewerId,
        mutualFriendIds: mutual,
      }),
      true
    )
  })

  it('3. Блокировка 18+ GIF (RU, EN, транслит, обходы) и вырезание NSFW из ответа API', async () => {
    const blockedSamples = [
      'порно',
      'секс',
      'сиськи',
      'хентай',
      'голые',
      'грудь 18+',
      'бдсм',
      'porn',
      'xxx',
      'nsfw',
      'nude',
      'hentai',
      'onlyfans',
      'twerk',
      'bikini',
      'pornuha',
      'seks',
      'siski',
      'striptiz',
      'p 0 r n',
      'с е к с',
    ]

    for (const q of blockedSamples) {
      assert.equal(isBlockedGifQuery(q), true, `Запрос "${q}" обязан блокироваться`)
    }

    const safeSamples = [
      'Дэвид Гоггинс',
      'бег',
      'спортивный зал',
      'победа',
      'classic',
      'analytics',
      'document',
      'страх побеждён',
      'мебель',
    ]
    for (const q of safeSamples) {
      assert.equal(isBlockedGifQuery(q), false, `Обычный запрос "${q}" не должен ложно блокироваться`)
    }

    const blockedResponse = await searchGifsServer({ query: 'порно' })
    assert.equal(blockedResponse.blocked, true)
    assert.equal(blockedResponse.results.length, 0)
    assert.equal(blockedResponse.gifs.length, 0)
    assert.equal(blockedResponse.next, null)
    assert.equal(blockedResponse.message, GIF_SAFETY_MESSAGE)

    // Проверка пост-фильтрации ответа провайдера
    const dirtyApiItems = [
      {
        id: 'safe-1',
        title: 'David Goggins Running',
        tags: ['workout', 'motivation'],
        rating: 'g',
        url: 'https://media.giphy.com/media/abc123/giphy.gif',
        previewUrl: 'https://i.giphy.com/media/abc123/200w.gif',
      },
      {
        id: 'bad-rating',
        title: 'Dance clip',
        rating: 'pg-13',
        url: 'https://media.giphy.com/media/bad1/giphy.gif',
      },
      {
        id: 'bad-tag',
        title: 'Party clip',
        tags: ['nsfw', 'party'],
        rating: 'g',
        url: 'https://media.giphy.com/media/bad2/giphy.gif',
      },
      {
        id: 'bad-slug',
        title: 'Clip',
        slug: 'hot-bikini-model-beach',
        url: 'https://media.giphy.com/media/bad3/giphy.gif',
      },
      {
        id: 'bad-title-ru',
        title: 'Жесткий стриптиз 18+',
        url: 'https://media.giphy.com/media/bad4/giphy.gif',
      },
    ]

    const cleaned = filterSafeGifs(dirtyApiItems)
    assert.equal(cleaned.length, 1)
    assert.equal(cleaned[0]?.id, 'safe-1')

    // Проверка строгих параметров провайдера на сервере
    const klipyUrl = buildProviderEndpoints({ provider: 'klipy', apiKey: 'k', query: 'running' })
    const tenorUrl = buildProviderEndpoints({ provider: 'tenor', apiKey: 'k', query: 'running' })
    const giphyUrl = buildProviderEndpoints({ provider: 'giphy', apiKey: 'k', query: 'running', cursor: '24' })
    assert.ok(klipyUrl.includes('contentfilter=high'))
    assert.ok(tenorUrl.includes('contentfilter=high'))
    assert.ok(giphyUrl.includes('rating=g') && giphyUrl.includes('offset=24'))
  })

  it('4. Умный RU→EN переводчик мемов и авто-транслитерация', () => {
    assert.ok(Object.keys(RU_TO_EN_GIF_MAP).length >= 60, 'Словарь должен содержать >= 60 записей')
    assert.equal(enhanceGifSearchQuery('Дэвид Гоггинс').primaryQuery, 'david goggins')
    assert.equal(enhanceGifSearchQuery('спортивный зал').primaryQuery, 'gym workout lifting')
    assert.equal(enhanceGifSearchQuery('бег').primaryQuery, 'running sprint marathon')
    assert.equal(enhanceGifSearchQuery('Илон Маск').primaryQuery, 'elon musk')
    assert.equal(enhanceGifSearchQuery('сигма').primaryQuery, 'sigma patrick bateman')

    const unknownName = enhanceGifSearchQuery('Конор Макгрегор')
    assert.equal(unknownName.isCyrillic, true)
    assert.equal(unknownName.wasTranslated, true)
    assert.equal(transliterateRuToEn('Конор Макгрегор'), 'konor makgregor')
  })

  it('5. Пагинация GIF возвращает nextCursor и склеивает >24 уникальных гифок без дублей', () => {
    const mkTenorRows = (start: number, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: `gif-${start + idx}`,
        content_description: `Running workout ${start + idx}`,
        rating: 'g',
        media_formats: {
          gif: { url: `https://media.tenor.com/id${start + idx}/run.gif`, dims: [220, 220] },
          tinygif: { url: `https://media.tenor.com/id${start + idx}/tiny.gif` },
        },
      }))

    const page1 = parseKlipyOrTenorResults({ results: mkTenorRows(1, 24), next: 'cursor_24' })
    const page2 = parseKlipyOrTenorResults({
      results: [...mkTenorRows(20, 5), ...mkTenorRows(25, 24)], // намеренно 5 дублей + 24 новых
      next: 'cursor_48',
    })

    assert.equal(page1.items.length, 24)
    assert.equal(page1.nextCursor, 'cursor_24')
    assert.equal(page2.nextCursor, 'cursor_48')

    const merged: GifResult[] = mergeGifPages(page1.items, page2.items)
    assert.equal(merged.length, 48, 'Склейка должна давать 48 уникальных GIF без дублей')

    const giphyPage1 = parseGiphyApiResults(
      {
        data: Array.from({ length: 24 }, (_, idx) => ({
          id: `gp-${idx}`,
          title: `Victory ${idx}`,
          rating: 'g',
          images: { fixed_height: { url: `https://media.giphy.com/media/gp${idx}/giphy.gif` } },
        })),
        pagination: { total_count: 100, count: 24, offset: 0 },
      },
      0
    )
    assert.equal(giphyPage1.items.length, 24)
    assert.equal(giphyPage1.nextCursor, '24')
  })

  it('6. Контракты интеграции: пикер в Чатах, Сторис, Комментариях и чистый роутинг сохранены', () => {
    const gifModal = readRepoFile('components/ogonek/messenger/chat-gif-modal.tsx')
    assert.ok(gifModal.includes('Загрузить ещё'))
    assert.ok(gifModal.includes('IntersectionObserver'))
    assert.ok(gifModal.includes('GIF_CATEGORIES'))

    const chatPane = readRepoFile('components/ogonek/messenger/messenger-chat-pane.tsx')
    const storyStudio = readRepoFile('components/ogonek/story-composer-modal.tsx')
    const comments = readRepoFile('components/ogonek/comments-thread.tsx')
    assert.ok(chatPane.includes('ChatGifModal'))
    assert.ok(storyStudio.includes('ChatGifModal'))
    assert.ok(comments.includes('ChatGifModal'))

    const routes = readRepoFile('lib/ogonek/routes.ts')
    assert.ok(routes.includes("explore: '/explore'"))
    const exploreApi = readRepoFile('app/api/explore/search/route.ts')
    assert.ok(exploreApi.includes('getAuthenticatedUser'))
  })
})
