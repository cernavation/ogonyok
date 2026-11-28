import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import {
  buildCanvasDataFromSlide,
  extractPrimaryTextFromCanvas,
  getRealStoryId,
  getSmartStoryTypography,
  isStoryEdited,
  MAX_STORY_TEXT_LENGTH,
  sanitizeAmbientEmojis,
  sanitizeStoryCanvasData,
  STORY_STUDIO_BACKGROUNDS,
} from '../lib/ogonek/stories.ts'
import { buildStoryPermalink, generateStoryCardSvgAsync } from '../lib/ogonek/story-share.ts'

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
const exists = (rel: string) => fs.existsSync(path.resolve(process.cwd(), rel))

test('Favicon & PWA icons: adaptive Winlog flame SVG and pure black app icons', () => {
  assert.equal(exists('app/favicon.ico'), false, 'old app/favicon.ico must be removed')
  assert.equal(exists('public/favicon.ico'), false, 'old public/favicon.ico must be removed')

  for (const svgPath of ['app/icon.svg', 'public/favicon.svg', 'public/icon.svg']) {
    const svg = read(svgPath)
    assert.ok(svg.includes('viewBox="0 0 32 32"'), `${svgPath} has 32x32 viewBox`)
    assert.ok(svg.includes('prefers-color-scheme: dark'), `${svgPath} adapts to dark tabs`)
    assert.ok(svg.includes('#d76737'), `${svgPath} uses Winlog #d76737`)
    assert.ok(svg.includes('prefers-color-scheme: light'), `${svgPath} adapts to light tabs`)
    assert.ok(svg.includes('#b84a1e'), `${svgPath} uses high-contrast #b84a1e on light tabs`)
    assert.ok(svg.includes('M8.5 14.5'), `${svgPath} contains canonical Winlog flame silhouette`)
  }

  for (const pwaSvg of ['public/icons/icon-192.svg', 'public/icons/icon-512.svg', 'public/icons/icon-maskable.svg']) {
    const svg = read(pwaSvg)
    assert.ok(svg.includes('#000000'), `${pwaSvg} uses pure black #000000 background`)
    assert.ok(svg.includes('#d76737'), `${pwaSvg} uses #d76737 flame`)
    assert.ok(!svg.includes('21st'), `${pwaSvg} has no leftover template branding`)
  }

  const layout = read('app/layout.tsx')
  assert.ok(layout.includes('?v=winlog2'), 'app/layout.tsx busts favicon browser cache with ?v=winlog2')
  const manifest = read('public/manifest.json')
  assert.ok(manifest.includes('?v=winlog2'), 'manifest.json versions icon URLs with ?v=winlog2')
})

test('Stories Studio 9:16: 600-char limit, smart typography, 8 presets, canvas layers & edited flag', () => {
  assert.equal(MAX_STORY_TEXT_LENGTH, 600)

  const short = getSmartStoryTypography('753 дня подряд 🔥')
  assert.ok(short.fontSize >= 26 && short.fontSize <= 30)
  assert.equal(short.tier, 'short')

  const medium = getSmartStoryTypography('Сегодня закрыл сложный релиз, не сдался на полпути и поддержал команду вечером — горжусь выдержкой.'.repeat(1))
  assert.ok(medium.fontSize >= 18 && medium.fontSize <= 22)
  assert.equal(medium.tier, 'medium')

  const long = getSmartStoryTypography('Длинная гордость целиком '.repeat(18))
  assert.ok(long.fontSize >= 14 && long.fontSize <= 16)
  assert.equal(long.tier, 'long')
  assert.equal(long.recommendGlass, true)

  assert.equal(STORY_STUDIO_BACKGROUNDS.length, 8)
  const softPaper = STORY_STUDIO_BACKGROUNDS.find((bg) => bg.id === 'soft-paper')
  assert.ok(softPaper?.isLight, 'Soft Paper Light preset marks isLight: true')

  assert.deepEqual(sanitizeAmbientEmojis(['🔥', '✨', '🔥', '🚀', '💪']), ['🔥', '✨', '🚀'])

  const sanitized = sanitizeStoryCanvasData({
    version: 1,
    backgroundId: 'winlog-terracotta',
    ambientEmojis: ['🔥', '✨'],
    items: [
      { id: 't1', type: 'text', x: 50, y: 45, text: 'А'.repeat(700), textBackdrop: 'terracotta' },
      { id: 'e1', type: 'emoji', x: -10, y: 120, scale: 9, rotation: 90, emoji: '🚀' },
      { id: 'g1', type: 'gif', x: 50, y: 70, gifUrl: 'https://media.giphy.com/media/xyz/giphy.gif' },
      { id: 'w1', type: 'widget', x: 50, y: 20, widgetKind: 'streak', widgetStreak: 753 },
    ],
  })
  assert.ok(sanitized)
  assert.equal(sanitized.items.length, 4)
  assert.equal(sanitized.items[0].text?.length, 600)
  assert.equal(sanitized.items[1].x, 4)
  assert.equal(sanitized.items[1].y, 94)
  assert.equal(sanitized.items[1].scale, 2.6)
  assert.equal(sanitized.items[1].rotation, 90)
  assert.equal(extractPrimaryTextFromCanvas(sanitized).length, 600)

  assert.equal(isStoryEdited('2026-11-28T10:00:00.000Z', '2026-11-28T10:00:01.000Z'), false)
  assert.equal(isStoryEdited('2026-11-28T10:00:00.000Z', '2026-11-28T10:02:00.000Z'), true)
  assert.equal(getRealStoryId({ id: 'local-1', dbId: 'uuid-999' }), 'uuid-999')
  assert.equal(getRealStoryId({ id: 'uuid-111' }), 'uuid-111')
})

test('Clean 1080x1920 SVG export and real story permalink without Telegram', async () => {
  const permalink = buildStoryPermalink('550e8400-e29b-41d4-a716-446655440000')
  assert.equal(permalink, 'https://winlog.life/app?story=550e8400-e29b-41d4-a716-446655440000')

  const tinyAvatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const canvasData = buildCanvasDataFromSlide({
    headline: 'День закрыт на 100%',
    detail: 'Вся гордость без обрезания в 9:16',
    background: 'winlog-terracotta',
    ambientEmojis: ['🔥', '✨'],
  })

  const svg = await generateStoryCardSvgAsync({
    name: 'Никита',
    username: 'nikita',
    verified: true,
    avatarUrl: tinyAvatar,
    avatarColor: '#d76737',
    postedLabel: '5м',
    slide: {
      id: 'story-1',
      emoji: '🔥',
      kicker: 'Гордость',
      headline: 'День закрыт на 100%',
      detail: 'Вся гордость без обрезания в 9:16',
      from: '#261109',
      to: '#08080a',
      accent: '#d76737',
      canvasData,
      background: 'winlog-terracotta',
      ambientEmojis: ['🔥', '✨'],
    },
  })

  assert.ok(svg.includes('width="1080" height="1920"'))
  assert.ok(svg.includes(tinyAvatar), 'embeds real data URI avatar in exported 1080x1920 card')
  assert.ok(svg.includes('#d76737'), 'renders Winlog #d76737 verified badge')
  assert.ok(svg.includes('>Winlog</text>') && svg.includes('>· winlog.life</text>'), 'includes clean Winlog watermark')

  const viewerCode = read('components/ogonek/story-viewer-modal.tsx')
  assert.ok(!viewerCode.includes('t.me/share'), 'Telegram sharing option is removed')
  assert.ok(viewerCode.includes('fill-white text-white'), 'liked heart is crisp pure white')
  assert.ok(viewerCode.includes('Редактировать'), 'author can edit published story')
  assert.ok(viewerCode.includes('buildStoryPermalink'), 'uses real story permalink')
})

test('StoriesBar, All-Grid, AppShell deep-link and globals.css wiring', () => {
  const bar = read('components/ogonek/stories-bar.tsx')
  assert.ok(bar.includes('StoryAllGridModal'), 'All Stories button opens 9:16 mini-preview grid')
  assert.ok(bar.includes('editingStory'), 'StoriesBar wires studio edit flow')
  assert.ok(bar.includes('ogonek:open-story'), 'StoriesBar handles deep-link story events')

  const shell = read('components/ogonek/app-shell.tsx')
  assert.ok(shell.includes("params.get('story')"), 'AppShell parses ?story= deep-link parameter')

  const css = read('app/globals.css')
  assert.ok(css.includes('@keyframes winlogStoryFloat'), 'Ambient floating particle animation defined')
  assert.ok(css.includes('.story-viewer__reply'), 'Reply field styles defined')
  assert.ok(css.includes('font-size: 16px'), 'Mobile reply input uses 16px to prevent iOS zoom')
})
