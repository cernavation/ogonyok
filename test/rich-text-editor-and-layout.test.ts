import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  MAX_INLINE_IMAGES_PER_ENTRY,
  countRichTextImages,
  decodeHtmlEntities,
  extractRichTextImageUrls,
  isRichTextEmpty,
  isRichTextHtml,
  parseRichTextAst,
  richTextToPlainText,
  sanitizeRichTextHtml,
  sanitizeRichTextUrl,
} from '../lib/ogonek/rich-text.ts'
import {
  extractMentionUsernames,
  extractTagSlugs,
  selectLatestVisiblePride,
} from '../lib/ogonek/mentions.ts'
import {
  buildVaultEntries,
  filterAndSortVaultEntries,
  findMatchedGratitude,
} from '../lib/ogonek/vault-2.ts'
import { formatDayAsText, generateDayCardSvg } from '../lib/ogonek/card-export.ts'
import { buildMyDigest } from '../lib/ogonek/story-digest.ts'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

describe('Rich Text Sanitizer, Converter & AST (lib/ogonek/rich-text.ts)', () => {
  it('detects HTML rich text vs legacy plain text accurately', () => {
    assert.equal(isRichTextHtml('<p>Привет <strong>Winlog</strong></p>'), true)
    assert.equal(isRichTextHtml('<ul><li>Пункт</li></ul>'), true)
    assert.equal(isRichTextHtml('Обычная строка\nВторая строка'), false)
    assert.equal(isRichTextHtml('5 < 10 и 20 > 3'), false)
    assert.equal(isRichTextHtml(''), false)
  })

  it('decodes common and numeric HTML entities safely', () => {
    assert.equal(decodeHtmlEntities('AT&amp;T &lt;tag&gt; &quot;ok&quot;&#39;s &nbsp;'), 'AT&T <tag> "ok"\'s  ')
    assert.equal(decodeHtmlEntities('&#x27;hex&#x27;'), "'hex'")
  })

  it('validates URLs strictly: allows http/https and rejects javascript/data HTML/relative URLs', () => {
    assert.equal(sanitizeRichTextUrl('https://winlog.life/feed?a=1#b'), 'https://winlog.life/feed?a=1#b')
    assert.equal(sanitizeRichTextUrl('http://127.0.0.1:3079/icon.svg'), 'http://127.0.0.1:3079/icon.svg')
    assert.equal(sanitizeRichTextUrl('javascript:alert(1)'), null)
    assert.equal(sanitizeRichTextUrl('&#106;avascript:alert(1)'), null)
    assert.equal(sanitizeRichTextUrl('data:text/html,<script>alert(1)</script>'), null)
    assert.equal(sanitizeRichTextUrl('data:image/png;base64,iVBORw0KGgo='), null)
    assert.equal(sanitizeRichTextUrl('data:image/png;base64,iVBORw0KGgo=', { allowDataImage: true }), 'data:image/png;base64,iVBORw0KGgo=')
    assert.equal(sanitizeRichTextUrl('//evil.example.com'), null)
  })

  it('strips XSS vectors while preserving safe Rich Text formatting, marks, alignments & links', () => {
    const dirty =
      '<h1>Итоги дня</h1>' +
      '<p style="color: red; text-align: center; position: fixed"><strong>Сильный</strong> <mark>фокус</mark> ' +
      '<script>alert(1)</script><iframe src="https://evil.test"></iframe>' +
      '<a href="https://winlog.life/feed" onclick="evil()">ссылка</a> ' +
      '<a href="javascript:alert(2)">битая</a></p>' +
      '<ul><li><p>Пункт 1</p></li></ul>' +
      '<img src="https://cdn.winlog.life/photo.webp" alt="Победа" onerror="alert(3)">' +
      '<img src="javascript:alert(4)" alt="bad">'

    const clean = sanitizeRichTextHtml(dirty)
    assert.equal(clean.includes('<script'), false)
    assert.equal(clean.includes('<iframe'), false)
    assert.equal(clean.includes('onclick='), false)
    assert.equal(clean.includes('onerror='), false)
    assert.equal(clean.includes('javascript:'), false)
    assert.equal(clean.includes('color: red'), false)
    assert.equal(clean.includes('position: fixed'), false)

    assert.ok(clean.includes('<h1>Итоги дня</h1>'))
    assert.ok(clean.includes('<p style="text-align: center">'))
    assert.ok(clean.includes('<strong>Сильный</strong>'))
    assert.ok(clean.includes('<mark>фокус</mark>'))
    assert.ok(clean.includes('<a href="https://winlog.life/feed" target="_blank" rel="noopener noreferrer">ссылка</a>'))
    // Orphan closing tag unwrapped for rejected javascript: href, text preserved
    assert.ok(clean.includes('битая') && !clean.includes('битая</a>'))
    assert.ok(clean.includes('<ul><li><p>Пункт 1</p></li></ul>'))
    assert.ok(clean.includes('<img src="https://cdn.winlog.life/photo.webp" alt="Победа">'))
  })

  it('converts Tiptap HTML cleanly to readable plain text & preserves legacy line breaks', () => {
    const html =
      '<h2>Победа</h2><p>Закрыл задачу с <strong>@cernavation</strong> и <a href="https://winlog.life">ссылкой</a></p>' +
      '<ul><li><p>Бег 5 км</p></li><li><p>Холодный душ</p></li></ul>' +
      '<p><img src="https://cdn.winlog.life/a.png" alt="photo"></p>'

    const plain = richTextToPlainText(html)
    assert.equal(plain.includes('<'), false)
    assert.ok(plain.includes('Победа'))
    assert.ok(plain.includes('Закрыл задачу с @cernavation и ссылкой'))
    assert.ok(plain.includes('Бег 5 км\nХолодный душ'))

    const legacy = 'Строка 1\r\n\r\nСтрока 2\nСтрока 3'
    assert.equal(richTextToPlainText(legacy), 'Строка 1\n\nСтрока 2\nСтрока 3')
  })

  it('checks emptiness & extracts inline HTTPS images accurately (max 6 per slot)', () => {
    assert.equal(MAX_INLINE_IMAGES_PER_ENTRY, 6)
    assert.equal(isRichTextEmpty(''), true)
    assert.equal(isRichTextEmpty('<p></p>'), true)
    assert.equal(isRichTextEmpty('<p><br></p>'), true)
    assert.equal(isRichTextEmpty('<p>   &nbsp;  </p>'), true)
    assert.equal(isRichTextEmpty('<p><img src="https://cdn.winlog.life/1.webp"></p>'), false)

    const twoImgs =
      '<p>Фото <img src="https://cdn.winlog.life/1.webp"> текст <img src="https://cdn.winlog.life/2.png"> <img src="javascript:alert(1)"></p>'
    assert.deepEqual(extractRichTextImageUrls(twoImgs), [
      'https://cdn.winlog.life/1.webp',
      'https://cdn.winlog.life/2.png',
    ])
    assert.equal(countRichTextImages(twoImgs), 2)
  })

  it('builds deterministic AST nodes via parseRichTextAst without script injection', () => {
    const ast = parseRichTextAst(
      '<p style="text-align: right"><mark>Важно</mark> <a href="https://winlog.life">Winlog</a><img src="https://cdn.winlog.life/x.png" alt="X"><script>bad()</script></p>'
    )
    assert.equal(ast.length, 1)
    const p = ast[0]
    assert.equal(p.type, 'element')
    if (p.type === 'element') {
      assert.equal(p.tag, 'p')
      assert.equal(p.attrs.textAlign, 'right')
      assert.equal(p.children.some((c) => c.type === 'element' && c.tag === 'script'), false)
      assert.equal(p.children.some((c) => c.type === 'element' && c.tag === 'mark'), true)
      assert.equal(p.children.some((c) => c.type === 'element' && c.tag === 'a' && c.attrs.href === 'https://winlog.life/'), true)
      assert.equal(p.children.some((c) => c.type === 'element' && c.tag === 'img' && c.attrs.src === 'https://cdn.winlog.life/x.png'), true)
    }
  })
})

describe('Integration: @mentions, #tags, Vault search & Export strips HTML cleanly', () => {
  it('extracts @mentions and #tags inside HTML without false matching URL #anchors', () => {
    const html =
      '<p>Вместе с <strong>@cernavation</strong> и @Alex запускаем <mark>#спорт</mark> и #Winlog_2026 — ' +
      'детали <a href="https://example.com/docs/#section1">https://example.com/docs/#section1</a></p>'
    assert.deepEqual(extractMentionUsernames(html), ['cernavation', 'alex'])
    assert.deepEqual(extractTagSlugs(html), ['спорт', 'winlog_2026'])

    const latest = selectLatestVisiblePride({
      viewerId: 'u2',
      targetUserId: 'u1',
      isMutualFriend: false,
      isBlocked: false,
      days: [
        { id: 100, day_number: 100, visibility: 'public', date_iso: '2026-12-06T12:00:00.000Z' },
      ],
      prides: [
        { day_id: 100, num: '01', position: 0, text: '<p><br></p>', visibility: 'public' },
        { day_id: 100, num: '02', position: 1, text: '<h2>Главная победа</h2><p>Финиш полумарафона</p>', visibility: 'public' },
      ],
    })
    assert.ok(latest)
    assert.equal(latest.text.includes('<'), false)
    assert.ok(latest.text.includes('Финиш полумарафона'))
  })

  it('Vault 2.0 filters HTML entries by visible words and indexes inline images', () => {
    const entries = buildVaultEntries([
      {
        id: 762,
        title: '<p><strong>Сильный старт</strong></p>',
        tags: ['#фокус'],
        dateISO: '2026-12-06T12:00:00.000Z',
        status: 'normal',
        prides: [
          {
            num: '01',
            text: '<p><mark>Пробежал</mark> 10 км <img src="https://cdn.winlog.life/run.webp"></p>',
            scale: 9.5,
            overcome: 1,
            visibility: 'public',
          },
        ],
        gratitudes: ['<p>Спасибо команде <strong>Winlog</strong></p>'],
      },
    ])

    assert.equal(entries.length, 1)
    assert.deepEqual(entries[0].photos, ['https://cdn.winlog.life/run.webp'])

    const byWord = filterAndSortVaultEntries(entries, { query: 'пробежал 10 км', filter: 'all', sort: 'newest' })
    assert.equal(byWord.length, 1)

    // Searching an HTML tag name or href attribute must NOT match hidden markup
    const byTagMarkup = filterAndSortVaultEntries(entries, { query: '<mark>', filter: 'all', sort: 'newest' })
    assert.equal(byTagMarkup.length, 0)

    const matchedGrat = findMatchedGratitude(entries[0], 'команде')
    assert.equal(matchedGrat, 'Спасибо команде Winlog')
  })

  it('Card export (text/SVG) and Story digest strip Rich Text markup completely', () => {
    const day = {
      id: 765,
      title: '<p><strong>День прорыва</strong></p>',
      tags: ['#бизнес'],
      dateISO: '2026-12-06T12:00:00.000Z',
      status: 'normal' as const,
      prides: [
        {
          num: '01',
          text: '<p><strong>Выкатили редактор</strong> <a href="https://winlog.life">Winlog</a></p>',
          scale: 9,
          overcome: 0 as const,
          visibility: 'public' as const,
        },
      ],
      gratitudes: ['<p><em>Благодарен за энергию</em></p>'],
    }

    const txt = formatDayAsText(day)
    assert.equal(txt.includes('<p>'), false)
    assert.equal(txt.includes('<strong>'), false)
    assert.ok(txt.includes('1. Выкатили редактор Winlog (сила 9/10)'))

    const svg = generateDayCardSvg(day)
    assert.equal(svg.includes('&lt;p&gt;'), false)
    assert.ok(svg.includes('1. Выкатили редактор Winlog'))

    const digest = buildMyDigest(day, { displayName: 'Alex' })
    assert.equal(digest.mainPride.includes('<p>'), false)
    assert.ok(digest.mainPride.includes('Выкатили редактор Winlog'))
  })
})

describe('UI Contracts: Full-width desktop DayCard/views + Tiptap RichTextEditor', () => {
  it('DayCard uses col-span-2 symmetrical full-width body and places badges above entry text', () => {
    const src = readRepoFile('components/ogonek/day-card.tsx')
    assert.ok(src.includes('col-span-2 min-w-0 w-full'), 'DayCard body spans full symmetrical card width')
    assert.ok(src.includes('RichTextContent'), 'DayCard renders formatted rich text via RichTextContent')
    // Must not use legacy narrow md:w-[180px] badge column pushing text left
    assert.equal(src.includes('md:w-[180px]'), false)
  })

  it('DayEntries, DayDetailModal, ProfileView, VaultView, ExploreView use RichTextContent full-width', () => {
    for (const rel of [
      'components/ogonek/day-entries.tsx',
      'components/ogonek/analytics/day-detail-modal.tsx',
      'components/ogonek/views/profile-view.tsx',
      'components/ogonek/views/vault-view.tsx',
      'components/ogonek/views/explore-view.tsx',
      'components/ogonek/vault/random-proof-modal.tsx',
    ]) {
      const code = readRepoFile(rel)
      assert.ok(code.includes('RichTextContent'), `${rel} должен рендерить RichTextContent`)
    }
    const exploreCardSrc = readRepoFile('components/ogonek/explore/explore-post-card.tsx')
    assert.ok(
      exploreCardSrc.includes('richTextToPlainText') && exploreCardSrc.includes('extractRichTextImageUrls'),
      'ExplorePostCard очищает HTML и вытаскивает превью inline-картинок'
    )
  })

  it('RichTextEditor uses Tiptap v3, #60a5fa blue links, Pure Black palette & inline image upload guard', () => {
    const editorSrc = readRepoFile('components/ui/rich-text-editor.tsx')
    assert.ok(editorSrc.includes('@tiptap/react'), 'Используется @tiptap/react')
    assert.ok(editorSrc.includes('Highlight'), 'Поддерживается выделение цветом Highlight')
    assert.ok(editorSrc.includes('TextAlign'), 'Поддерживается выравнивание TextAlign')
    assert.ok(editorSrc.includes('ReactNodeViewRenderer'), 'Inline-картинки рендерятся через ReactNodeViewRenderer')
    assert.ok(editorSrc.includes('#60a5fa'), 'Синие ссылки #60a5fa настроены')
    assert.ok(
      editorSrc.includes('flex-nowrap overflow-x-auto') && editorSrc.includes('md:flex-wrap'),
      'Мобильный тулбар прокручивается без переноса'
    )
    assert.ok(editorSrc.includes('text-[16px] md:text-[15px]'), 'Размер шрифта на мобиле >= 16px против авто-зума iOS')
    assert.ok(editorSrc.includes('handlePaste') && editorSrc.includes('handleDrop'), 'Поддерживаются paste & drag-drop картинок')
  })

  it('Composer integrates RichTextEditor while preserving @/# autocomplete, tour hooks, batch privacy & 1-10 scale', () => {
    const composerSrc = readRepoFile('components/ogonek/composer.tsx')
    assert.ok(composerSrc.includes('<RichTextEditor'), 'Composer рендерит RichTextEditor')
    assert.ok(composerSrc.includes('MAX_INLINE_IMAGES_PER_ENTRY'), 'Лимит 6 inline-картинок соблюдён')
    assert.ok(composerSrc.includes('data-tour="composer-pride"'), 'Сохранен onboarding hook composer-pride')
    assert.ok(composerSrc.includes('uploadDayPhotoToStorage'), 'Inline-картинки загружаются в Supabase Storage без base64')
    assert.ok(composerSrc.includes('ComposerMentionMenu') && composerSrc.includes('ComposerTagMenu'), '@-упоминания и #-теги подключены')
    assert.ok(composerSrc.includes('isCurrentTabAllPrivate') && composerSrc.includes('handleApplyToAll') && composerSrc.includes('handleToggleAllVisibility'), 'Сохранена пакетная приватность')
    assert.ok(composerSrc.includes('EvaluationCeremonyModal'), 'Сохранена AI-оценка')

    const appShellSrc = readRepoFile('components/ogonek/app-shell.tsx')
    assert.ok(
      appShellSrc.includes('isContentEditable') && appShellSrc.includes("closest('[contenteditable=\"true\"]"),
      'Глобальные шорткаты app-shell (p/з) игнорируют ввод внутри contenteditable редактора'
    )
  })

  it('Next.js stays strictly pinned to 16.4.0 in package.json', () => {
    const pkg = JSON.parse(readRepoFile('package.json'))
    assert.equal(pkg.dependencies?.next, '16.4.0')
    assert.ok(pkg.dependencies?.['@tiptap/react'], '@tiptap/react установлен')
    assert.ok(pkg.dependencies?.['@tiptap/starter-kit'], '@tiptap/starter-kit установлен')
  })
})
