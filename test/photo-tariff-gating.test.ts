import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  FOUNDER_PHOTO_LIMIT,
  canUploadChatMedia,
  canUploadDayPhoto,
  getDayPhotoLimit,
  isFounderUsername,
  sanitizeDayForPhotoTier,
} from '../lib/ogonek/permissions.ts'
import {
  countRichTextImagesInEntries,
  sanitizePersistedPhotoRef,
  stripImagesFromRichTextHtml,
} from '../lib/ogonek/rich-text.ts'
import { uploadChatMedia } from '../lib/ogonek/chat-media-service.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

describe('Тарифная матрица фото (permissions.ts + rich-text.ts)', () => {
  it('Базовый (free): 0 фото в записях и в чатах', () => {
    assert.equal(getDayPhotoLimit('free'), 0)

    const dayCheck = canUploadDayPhoto({ tier: 'free', currentCount: 0 })
    assert.equal(dayCheck.allowed, false)
    assert.equal(dayCheck.max, 0)
    assert.equal(dayCheck.requiredTier, 'pro')
    assert.match(dayCheck.error || '', /Премиум/i)

    const chatCheck = canUploadChatMedia({ tier: 'free' })
    assert.equal(chatCheck.allowed, false)
    assert.equal(chatCheck.requiredTier, 'pro')
    assert.match(chatCheck.error || '', /Премиум/i)
  })

  it('Премиум (pro): 1 фото в день, чат-медиа разрешено', () => {
    assert.equal(getDayPhotoLimit('pro'), 1)

    const first = canUploadDayPhoto({ tier: 'pro', currentCount: 0 })
    assert.equal(first.allowed, true)
    assert.equal(first.max, 1)
    assert.equal(first.remaining, 1)

    const second = canUploadDayPhoto({ tier: 'pro', currentCount: 1 })
    assert.equal(second.allowed, false)
    assert.equal(second.remaining, 0)
    assert.equal(second.requiredTier, 'ultra')

    const chatCheck = canUploadChatMedia({ tier: 'pro' })
    assert.equal(chatCheck.allowed, true)
  })

  it('Ultra (обычный пользователь): до 3 фото в день, чат-медиа разрешено', () => {
    assert.equal(getDayPhotoLimit('ultra'), 3)

    const third = canUploadDayPhoto({ tier: 'ultra', currentCount: 2 })
    assert.equal(third.allowed, true)
    assert.equal(third.remaining, 1)

    const fourth = canUploadDayPhoto({ tier: 'ultra', currentCount: 3 })
    assert.equal(fourth.allowed, false)
    assert.equal(fourth.max, 3)

    const chatCheck = canUploadChatMedia({ tier: 'ultra' })
    assert.equal(chatCheck.allowed, true)
  })

  it('Основатель @cernavation: безлимитный доступ к фото в записях и чатах', () => {
    assert.equal(isFounderUsername('@cernavation'), true)
    assert.equal(isFounderUsername('CERNAVATION'), true)
    assert.equal(isFounderUsername('alex'), false)

    assert.equal(getDayPhotoLimit('free', null, 'cernavation'), FOUNDER_PHOTO_LIMIT)
    const founderCheck = canUploadDayPhoto({ tier: 'ultra', username: '@cernavation', currentCount: 12 })
    assert.equal(founderCheck.allowed, true)
    assert.equal(founderCheck.isUnlimited, true)
    assert.equal(founderCheck.isFounder, true)

    const chatFounder = canUploadChatMedia({ tier: 'free', username: 'cernavation' })
    assert.equal(chatFounder.allowed, true)
    assert.equal(chatFounder.isFounder, true)
  })

  it('Истёкшая подписка отключает фото в записях и чатах (кроме основателя)', () => {
    const expired = new Date(Date.now() - 86_400_000).toISOString()
    assert.equal(getDayPhotoLimit('pro', expired, 'regular_user'), 0)
    assert.equal(canUploadDayPhoto({ tier: 'ultra', validUntil: expired, username: 'regular_user' }).allowed, false)
    assert.equal(canUploadChatMedia({ tier: 'ultra', validUntil: expired, username: 'regular_user' }).allowed, false)
    assert.equal(canUploadChatMedia({ tier: 'pro', validUntil: expired, username: 'cernavation' }).allowed, true)
  })

  it('Сервис загрузки чата uploadChatMedia отклоняет image/file для Базового тарифа', async () => {
    const fakeFile = new Blob(['test'], { type: 'image/png' })
    const res = await uploadChatMedia(fakeFile, {
      userId: 'u-free',
      threadId: 'th-1',
      fileName: 'shot.png',
      mediaType: 'image',
      tier: 'free',
      username: 'basic_user',
    })
    assert.equal(res.ok, false)
    assert.match(res.error || '', /Премиум/i)
  })
})

describe('Защита при сохранении дня и очистка битых превью blob:', () => {
  it('Очищает протухшие blob: URL и невалидные ссылки из черновиков (sanitizePersistedPhotoRef)', () => {
    assert.equal(sanitizePersistedPhotoRef('blob:https://winlog.life/123-456'), null)
    assert.equal(sanitizePersistedPhotoRef('BLOB:http://127.0.0.1:3079/abc'), null)
    assert.equal(sanitizePersistedPhotoRef(''), null)
    assert.equal(sanitizePersistedPhotoRef('null'), null)
    assert.equal(sanitizePersistedPhotoRef('undefined'), null)
    assert.equal(sanitizePersistedPhotoRef('javascript:alert(1)'), null)

    assert.equal(sanitizePersistedPhotoRef('https://cdn.winlog.life/p1.webp'), 'https://cdn.winlog.life/p1.webp')
    assert.equal(sanitizePersistedPhotoRef('photo_1700000_xyz'), 'photo_1700000_xyz')
    assert.equal(sanitizePersistedPhotoRef('/opengraph-image'), '/opengraph-image')
  })

  it('Подсчёт inline-фото по всем пунктам дня (countRichTextImagesInEntries)', () => {
    const total = countRichTextImagesInEntries(
      [
        '<p>Текст <img src="https://cdn.winlog.life/1.webp"></p>',
        '<p>Второй <img src="https://cdn.winlog.life/2.png"><img src="https://cdn.winlog.life/3.png"></p>',
      ],
      ['<p>Благодарность <img src="https://cdn.winlog.life/4.jpg"></p>'],
    )
    assert.equal(total, 4)
  })

  it('stripImagesFromRichTextHtml удаляет <img>, сохраняя текст, жирный шрифт и ссылки', () => {
    const html =
      '<h2>Победа</h2><p><strong>Текст</strong> <a href="https://winlog.life">ссылка</a></p>' +
      '<p><img src="https://cdn.winlog.life/test.webp" alt="Photo"></p>'
    const clean = stripImagesFromRichTextHtml(html)
    assert.equal(clean.includes('<img'), false)
    assert.ok(clean.includes('<h2>Победа</h2>'))
    assert.ok(clean.includes('<strong>Текст</strong>'))
    assert.ok(clean.includes('<a href="https://winlog.life/"'))
  })

  it('sanitizeDayForPhotoTier вырезает новые <img> и photos на Базовом тарифе, но сохраняет исторические при редактировании', () => {
    const cleanNew = sanitizeDayForPhotoTier(
      {
        id: 1,
        title: 'День #1',
        tags: [],
        dateISO: '2026-12-06T12:00:00.000Z',
        status: 'normal',
        photos: ['https://cdn.winlog.life/sneak.webp', 'blob:https://winlog.life/dead'],
        media_url: 'https://cdn.winlog.life/sneak.webp',
        prides: [
          {
            num: '01',
            text: '<p><strong>Сделал фичу</strong><img src="https://cdn.winlog.life/sneak.webp"></p>',
            scale: 9,
            overcome: 0,
            visibility: 'public',
          },
        ],
        gratitudes: ['<p>Спасибо</p>'],
      },
      { tier: 'free', username: 'basic_user', existingDay: null },
    )
    assert.deepEqual(cleanNew.photos, [])
    assert.equal(cleanNew.media_url, null)
    assert.equal(cleanNew.prides[0].text.includes('<img'), false)
    assert.ok(cleanNew.prides[0].text.includes('<strong>Сделал фичу</strong>'))

    const existingOldDay = {
      id: 10,
      title: 'Старый Pro день',
      tags: [],
      dateISO: '2026-11-01T12:00:00.000Z',
      status: 'normal' as const,
      photos: ['https://cdn.winlog.life/legacy.webp'],
      media_url: 'https://cdn.winlog.life/legacy.webp',
      prides: [
        {
          num: '01',
          text: '<p>Старая победа <img src="https://cdn.winlog.life/legacy.webp"></p>',
          scale: 9,
          overcome: 0 as const,
          visibility: 'public' as const,
        },
      ],
      gratitudes: [],
    }

    const editedOnFree = sanitizeDayForPhotoTier(
      {
        ...existingOldDay,
        prides: [
          {
            num: '01',
            text: '<p>Обновлено <img src="https://cdn.winlog.life/legacy.webp"> <img src="https://cdn.winlog.life/new-blocked.webp"></p>',
            scale: 9,
            overcome: 0,
            visibility: 'public',
          },
        ],
      },
      { tier: 'free', username: 'expired_user', existingDay: existingOldDay },
    )
    assert.ok(editedOnFree.prides[0].text.includes('legacy.webp'))
    assert.equal(editedOnFree.prides[0].text.includes('new-blocked.webp'), false)
    assert.deepEqual(editedOnFree.photos, ['https://cdn.winlog.life/legacy.webp'])
  })
})

describe('UI-контракты 4 каналов блокировки в RichTextEditor, Composer и Чатах', () => {
  it('RichTextEditor оставляет форматирование открытым, а фото блокирует по canInsertImages (кнопка/paste/drop)', () => {
    const src = readRepoFile('components/ui/rich-text-editor.tsx')
    assert.ok(src.includes('canInsertImages'), 'Есть флаг canInsertImages')
    assert.ok(src.includes('richtext-insert-image-lock'), 'Показывается иконка замка Lock на заблокированной кнопке фото')
    assert.ok(src.includes('transformPastedHTML') && src.includes('stripImagesFromRichTextHtml'), 'Блокируется вставка HTML с <img> из буфера')
    assert.ok(src.includes("onBlockedImageRef.current?.('paste')") && src.includes("onBlockedImageRef.current?.('drop')"), 'Перехватываются paste и drag-and-drop картинок')
    assert.equal(src.includes('Вставить фото в текст (до 6)'), false, 'Убрана обманчивая захардкоженная подсказка "до 6"')
  })

  it('Composer чистит протухшие blob: URL черновиков, скрывает битый Фото дня по onError и показывает апгрейд /premium', () => {
    const src = readRepoFile('components/ogonek/composer.tsx')
    assert.ok(src.includes('canUploadDayPhoto') && src.includes('sanitizePersistedPhotoRef'), 'Используются единые проверки из permissions.ts и rich-text.ts')
    assert.ok(src.includes('setPreviewBroken(true)') && src.includes('handleRemovePhoto()'), 'Битый img очищается через onError без показа сломанного блока')
    assert.ok(src.includes('composer-photo-upgrade-banner') && src.includes('href="/premium"'), 'Есть Pure Black уведомление апгрейда на /premium')
    assert.ok(src.includes('composer-footer-photo-lock'), 'Нижняя кнопка фото также показывает замок')
  })

  it('Чаты (messenger-chat-pane, chat-composer) синхронизированы по фото и не ломают GIF', () => {
    const pane = readRepoFile('components/ogonek/messenger/messenger-chat-pane.tsx')
    assert.ok(pane.includes('canUploadChatMedia') && pane.includes('notifyBlockedChatMedia'), 'MessengerChatPane проверяет тариф перед загрузкой/вставкой/дропом')
    assert.ok(pane.includes('mobile-chat-upload-media-btn') && pane.includes('desktop-chat-upload-media-btn'), 'Кнопки Файл / Медиа оснащены блокировкой по тарифу')
    assert.ok(pane.includes('ChatGifModal') && pane.includes('setGifModalOpen(true)'), 'Поиск GIF не сломан')

    const chatComposer = readRepoFile('components/ogonek/messenger/chat-composer.tsx')
    assert.ok(chatComposer.includes('canUploadChatMedia') && chatComposer.includes('notifyBlockedChatMedia'), 'ChatComposer проверяет тариф для Файл/Медиа и paste')

    const pkg = JSON.parse(readRepoFile('package.json'))
    assert.equal(pkg.dependencies?.next, '16.4.0', 'Next.js строго зафиксирован на 16.4.0')
  })
})
