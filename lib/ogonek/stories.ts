/**
 * ЭТАП 7 + СТУДИЯ СТОРИС 9:16 WINLOG.
 *
 * Чистый модуль без DOM-зависимостей:
 *  - палитра из 8 дорогих пресетов фонов + обратная совместимость с bg-0..bg-7;
 *  - умный автоподбор шрифта (60 / 200 / 600 символов) без обрезания слов;
 *  - конструкторы и санитайзеры слоёв canvas_data (текст, эмодзи, GIF, виджеты);
 *  - преобразование личных и дружеских сторис в ViewableStory.
 */

import { FRIEND_PROFILES, type FriendProfile } from './friends.ts'
import { getInitials } from './initials.ts'
import { buildFriendDigest, buildMyDigest, type StoryDayDigest } from './story-digest.ts'
import type {
  Day,
  FriendStory,
  MyStory,
  StoryBackgroundPresetId,
  StoryCanvasData,
  StoryCanvasItem,
  StorySlide,
  VisibilityLevel,
} from './types'
import { normalizeVisibility } from './visibility.ts'

export const MAX_STORY_TEXT_LENGTH = 32768

/** Палитра классических градиентов кадров */
const SLIDE_THEMES: Array<{ from: string; to: string; accent: string }> = [
  { from: '#2a1206', to: '#7a2f0c', accent: '#ffa600' },
  { from: '#0a1420', to: '#123a5a', accent: '#66ffd9' },
  { from: '#1a0f0a', to: '#5a2410', accent: '#ff8a3d' },
  { from: '#240a17', to: '#6b1846', accent: '#f91880' },
  { from: '#120a24', to: '#3d1a6b', accent: '#c4a6ff' },
  { from: '#04121a', to: '#14524f', accent: '#66ffd9' },
  { from: '#1a1405', to: '#6b5210', accent: '#ffd76a' },
  { from: '#0a1a10', to: '#14532d', accent: '#4ade80' },
]

function themeFor(index: number) {
  return SLIDE_THEMES[((index % SLIDE_THEMES.length) + SLIDE_THEMES.length) % SLIDE_THEMES.length]
}

export type StoryBackground = {
  id: string
  label: string
  from: string
  to: string
  accent: string
  isLight?: boolean
}

const BACKGROUND_LABELS = [
  'Тёплый уголь',
  'Глубокий космос',
  'Закатный огонь',
  'Ночной рассвет',
  'Лавандовый сон',
  'Ледяной огонь',
  'Золото пути',
  'Лес силы',
]

export const STORY_BACKGROUNDS: StoryBackground[] = SLIDE_THEMES.map((theme, index) => ({
  id: `bg-${index}`,
  label: BACKGROUND_LABELS[index] ?? `Фон ${index + 1}`,
  ...theme,
}))

/** 8 дорогих фоновых пресетов Студии 9:16 */
export const STORY_STUDIO_BACKGROUNDS: ReadonlyArray<StoryBackground & { id: StoryBackgroundPresetId }> = [
  {
    id: 'pure-black',
    label: 'Pure Black',
    from: '#000000',
    to: '#08080a',
    accent: '#d76737',
  },
  {
    id: 'winlog-terracotta',
    label: 'Winlog Terracotta',
    from: '#261109',
    to: '#08080a',
    accent: '#d76737',
  },
  {
    id: 'graphite',
    label: 'Graphite',
    from: '#1e2026',
    to: '#0a0b0d',
    accent: '#e4e4e7',
  },
  {
    id: 'midnight-blue',
    label: 'Midnight Blue',
    from: '#091529',
    to: '#050811',
    accent: '#60a5fa',
  },
  {
    id: 'deep-forest',
    label: 'Deep Forest',
    from: '#071c13',
    to: '#040a07',
    accent: '#4ade80',
  },
  {
    id: 'obsidian-purple',
    label: 'Obsidian Purple',
    from: '#1c0c30',
    to: '#07050c',
    accent: '#c084fc',
  },
  {
    id: 'warm-sunset',
    label: 'Warm Sunset',
    from: '#3b130d',
    to: '#13080b',
    accent: '#fb923c',
  },
  {
    id: 'soft-paper',
    label: 'Soft Paper Light',
    from: '#f7f3eb',
    to: '#e8e0cf',
    accent: '#b84a1e',
    isLight: true,
  },
]

/** Возвращает фон по id (поддерживает пресеты Студии и классические bg-0..bg-7) */
export function getStoryBackground(id?: string | null): StoryBackground {
  if (id) {
    const studio = STORY_STUDIO_BACKGROUNDS.find((bg) => bg.id === id)
    if (studio) return studio
    const legacy = STORY_BACKGROUNDS.find((bg) => bg.id === id)
    if (legacy) return legacy
  }
  return STORY_STUDIO_BACKGROUNDS[1] // Winlog Terracotta по умолчанию
}

export function isLightStoryBackground(id?: string | null, fromColor?: string | null): boolean {
  if (id === 'soft-paper') return true
  const bg = id ? getStoryBackground(id) : null
  if (bg?.isLight) return true
  const hex = (fromColor || '').trim().toLowerCase()
  return hex === '#f7f3eb' || hex === '#f6f2ea' || hex === '#f5f2eb'
}

/* ────────────────────────────────────────────────────────────────────────
   Умная типографика без обрезаний (до 600 символов)
   ──────────────────────────────────────────────────────────────────────── */

export type SmartTypographyMetrics = {
  tier: 'short' | 'medium' | 'long'
  /** Базовый размер шрифта на виртуальном холсте 360x640 */
  fontSize: number
  lineHeight: number
  recommendGlass: boolean
}

export function getSmartStoryTypography(text: string): SmartTypographyMetrics {
  const len = (text || '').trim().length
  if (len <= 60) {
    return {
      tier: 'short',
      fontSize: 28,
      lineHeight: 1.22,
      recommendGlass: false,
    }
  }
  if (len <= 200) {
    return {
      tier: 'medium',
      fontSize: 20,
      lineHeight: 1.35,
      recommendGlass: false,
    }
  }
  // 200–600 символов: компактный читаемый шрифт, идеально помещающийся в кадр 9:16
  return {
    tier: 'long',
    fontSize: len > 420 ? 14 : 15.5,
    lineHeight: 1.44,
    recommendGlass: true,
  }
}

/* ────────────────────────────────────────────────────────────────────────
   Слои конструктора-пазла 9:16 (canvas_data)
   ──────────────────────────────────────────────────────────────────────── */

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function isSafeMediaRef(url: unknown): url is string {
  if (typeof url !== 'string') return false
  const trimmed = url.trim()
  if (!trimmed || trimmed.length > 1500) return false
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/api/giphy') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/')
  )
}

export function sanitizeCanvasItem(raw: unknown, idx = 0): StoryCanvasItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<StoryCanvasItem>
  const type =
    r.type === 'text' || r.type === 'emoji' || r.type === 'gif' || r.type === 'widget'
      ? r.type
      : null
  if (!type) return null

  const id =
    typeof r.id === 'string' && r.id.trim()
      ? r.id.trim().slice(0, 64)
      : `item-${idx}-${Math.random().toString(36).slice(2, 6)}`

  const base: StoryCanvasItem = {
    id,
    type,
    x: clampNum(r.x, 4, 96, 50),
    y: clampNum(r.y, 6, 94, 50),
    scale: clampNum(r.scale, 0.4, 2.6, 1),
    rotation: clampNum(r.rotation, -180, 180, 0),
    zIndex: Math.round(clampNum(r.zIndex, 1, 100, idx + 1)),
  }

  if (type === 'text') {
    const text = typeof r.text === 'string' ? r.text.slice(0, MAX_STORY_TEXT_LENGTH) : ''
    if (!text.trim()) return null
    base.text = text
    base.textStyle =
      r.textStyle === 'bold' || r.textStyle === 'mono' || r.textStyle === 'quote' || r.textStyle === 'classic'
        ? r.textStyle
        : 'classic'
    base.textAlign =
      r.textAlign === 'left' || r.textAlign === 'right' || r.textAlign === 'center'
        ? r.textAlign
        : 'center'
    base.textColor =
      typeof r.textColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(r.textColor.trim())
        ? r.textColor.trim()
        : '#ffffff'
    base.textBackdrop =
      r.textBackdrop === 'dark-pill' ||
      r.textBackdrop === 'terracotta' ||
      r.textBackdrop === 'glass' ||
      r.textBackdrop === 'none'
        ? r.textBackdrop
        : text.trim().length > 200
          ? 'glass'
          : 'none'
    base.widthPct = clampNum(r.widthPct, 40, 92, 86)
    return base
  }

  if (type === 'emoji') {
    const emoji = typeof r.emoji === 'string' ? r.emoji.trim().slice(0, 16) : ''
    if (!emoji) return null
    base.emoji = emoji
    return base
  }

  if (type === 'gif') {
    if (!isSafeMediaRef(r.gifUrl)) return null
    base.gifUrl = r.gifUrl.trim()
    base.gifAlt = typeof r.gifAlt === 'string' ? r.gifAlt.slice(0, 80) : 'GIF'
    return base
  }

  if (type === 'widget') {
    base.widgetKind =
      r.widgetKind === 'day-badge' || r.widgetKind === 'day-card' || r.widgetKind === 'streak'
        ? r.widgetKind
        : 'streak'
    base.widgetTitle = typeof r.widgetTitle === 'string' ? r.widgetTitle.slice(0, 120) : ''
    base.widgetSubtitle = typeof r.widgetSubtitle === 'string' ? r.widgetSubtitle.slice(0, 200) : ''
    base.widgetDayId = typeof r.widgetDayId === 'number' && Number.isFinite(r.widgetDayId) ? r.widgetDayId : null
    base.widgetStreak = typeof r.widgetStreak === 'number' && Number.isFinite(r.widgetStreak) ? r.widgetStreak : null
    return base
  }

  return null
}

export function sanitizeAmbientEmojis(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const clean = item.trim().slice(0, 16)
    if (!clean || result.includes(clean)) continue
    result.push(clean)
    if (result.length >= 3) break
  }
  return result
}

export function sanitizeStoryCanvasData(raw: unknown): StoryCanvasData | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<StoryCanvasData>
  const rawItems = Array.isArray(r.items) ? r.items : []
  const items: StoryCanvasItem[] = []
  for (let i = 0; i < rawItems.length && items.length < 24; i += 1) {
    const item = sanitizeCanvasItem(rawItems[i], i)
    if (item) items.push(item)
  }

  const ambientEmojis = sanitizeAmbientEmojis(r.ambientEmojis)

  if (items.length === 0 && !r.backgroundId && !r.photoUrl && ambientEmojis.length === 0) {
    return null
  }

  return {
    version: 1,
    items,
    backgroundId: typeof r.backgroundId === 'string' ? r.backgroundId.slice(0, 60) : null,
    backgroundCss: typeof r.backgroundCss === 'string' ? r.backgroundCss.slice(0, 200) : null,
    photoUrl: typeof r.photoUrl === 'string' && r.photoUrl.trim() ? r.photoUrl.trim().slice(0, 2000) : null,
    ambientEmojis,
    isLight: Boolean(r.isLight),
  }
}

/** Преобразует обычный слайд (без canvasData) в эквивалентную сцену 9:16 для Студии/Просмотрщика/Экспорта */
export function buildCanvasDataFromSlide(slide: {
  emoji?: string
  kicker?: string
  headline?: string
  detail?: string
  backgroundId?: string | null
  background?: string | null
  from?: string
  photo?: string | null
  ambientEmojis?: string[]
  canvasData?: StoryCanvasData | null
}): StoryCanvasData {
  const existing = sanitizeStoryCanvasData(slide.canvasData)
  if (existing && existing.items.length > 0) {
    return {
      ...existing,
      backgroundId: existing.backgroundId || slide.background || slide.backgroundId || 'winlog-terracotta',
      photoUrl: existing.photoUrl ?? slide.photo ?? null,
      ambientEmojis: existing.ambientEmojis?.length ? existing.ambientEmojis : sanitizeAmbientEmojis(slide.ambientEmojis),
    }
  }

  const bgId = slide.background || slide.backgroundId || 'winlog-terracotta'
  const isLight = isLightStoryBackground(bgId, slide.from)
  const items: StoryCanvasItem[] = []

  const text = [slide.headline?.trim(), slide.detail?.trim()].filter(Boolean).join('\n').trim()
  if (slide.emoji && (!text || text.length < 180)) {
    items.push({
      id: 'legacy-emoji',
      type: 'emoji',
      x: 50,
      y: text ? 33 : 48,
      scale: 1.15,
      rotation: 0,
      zIndex: 1,
      emoji: slide.emoji,
    })
  }

  if (text) {
    const isLong = text.length > 200
    items.push({
      id: 'legacy-text',
      type: 'text',
      x: 50,
      y: slide.emoji && !isLong ? 54 : 50,
      scale: 1,
      rotation: 0,
      zIndex: 2,
      text: text.slice(0, MAX_STORY_TEXT_LENGTH),
      textStyle: isLong ? 'quote' : 'bold',
      textAlign: 'center',
      textColor: isLight ? '#111113' : '#ffffff',
      textBackdrop: isLong ? 'glass' : 'none',
      widthPct: 86,
    })
  }

  return {
    version: 1,
    items,
    backgroundId: bgId,
    photoUrl: slide.photo ?? null,
    ambientEmojis: sanitizeAmbientEmojis(slide.ambientEmojis),
    isLight,
  }
}

export function extractPrimaryTextFromCanvas(canvasData: StoryCanvasData | null | undefined, fallback = ''): string {
  if (!canvasData?.items?.length) return fallback.slice(0, MAX_STORY_TEXT_LENGTH)
  const textItems = canvasData.items
    .filter((i) => i.type === 'text' && typeof i.text === 'string' && i.text.trim())
    .map((i) => i.text!.trim())
  if (textItems.length > 0) {
    return textItems.join(' · ').slice(0, MAX_STORY_TEXT_LENGTH)
  }
  const widgetItem = canvasData.items.find((i) => i.type === 'widget' && i.widgetTitle)
  if (widgetItem?.widgetTitle) return widgetItem.widgetTitle.slice(0, MAX_STORY_TEXT_LENGTH)
  return fallback.slice(0, MAX_STORY_TEXT_LENGTH)
}

export function isStoryEdited(createdAtISO?: string | null, updatedAtISO?: string | null): boolean {
  if (!createdAtISO || !updatedAtISO) return false
  const c = new Date(createdAtISO).getTime()
  const u = new Date(updatedAtISO).getTime()
  if (!Number.isFinite(c) || !Number.isFinite(u)) return false
  return u - c > 5000
}

export function formatStoryEditedTooltip(updatedAtISO?: string | null): string {
  if (!updatedAtISO) return 'История изменена'
  const d = new Date(updatedAtISO)
  if (!Number.isFinite(d.getTime())) return 'История изменена'
  try {
    return `Изменено ${d.toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })}`
  } catch {
    return 'История изменена'
  }
}

export function getRealStoryId(story: { id: string; dbId?: string | null }): string {
  if (story.dbId && typeof story.dbId === 'string' && story.dbId.trim()) {
    return story.dbId.trim()
  }
  return story.id
}

/* ────────────────────────────────────────────────────────────────────────
   Сторис друзей
   ──────────────────────────────────────────────────────────────────────── */

export function buildFriendSlides(friend: FriendProfile, index = 0): StorySlide[] {
  const t0 = themeFor(index)
  const t1 = themeFor(index + 2)
  const t2 = themeFor(index + 5)

  return [
    {
      id: `${friend.id}-streak`,
      emoji: '🔥',
      kicker: 'СЕРИЯ ДНЕЙ',
      headline: `${friend.streak}`,
      detail: `${friend.name.split(' ')[0]} держит огонь ${friend.streak} дней подряд без пропусков`,
      ...t0,
    },
    {
      id: `${friend.id}-together`,
      emoji: '🤝',
      kicker: 'ПЛЕЧОМ К ПЛЕЧУ',
      headline: `${friend.together}`,
      detail: `Столько дней мы шли рядом по пути силы. ${friend.mutual} общих друзей`,
      ...t1,
    },
    {
      id: `${friend.id}-city`,
      emoji: '📍',
      kicker: friend.city.toUpperCase(),
      headline: 'в огне',
      detail: friend.bio,
      ...t2,
    },
  ]
}

export function buildFriendStories(followingIds?: string[]): FriendStory[] {
  const allowed = followingIds && followingIds.length > 0 ? new Set(followingIds) : null
  return FRIEND_PROFILES.filter((f) => !allowed || allowed.has(f.id)).map((friend, index) => ({
    friendId: friend.id,
    slides: buildFriendSlides(friend, index),
    postedLabel: friend.lastActive,
  }))
}

/* ────────────────────────────────────────────────────────────────────────
   Личная сторис — шаблоны («Моя история +»)
   ──────────────────────────────────────────────────────────────────────── */

export type StoryTemplateContext = {
  displayName: string
  streak: number
  latestTitle: string
  latestDayId: number | null
  totalPrides: number
  totalGratitudes: number
  monthlyGoal: string
}

export type StoryTemplate = {
  id: string
  label: string
  emoji: string
  kicker: string
  from: string
  to: string
  accent: string
  build: (ctx: StoryTemplateContext) => { headline: string; detail: string; sourceDayId: number | null }
}

export const STORY_TEMPLATES: StoryTemplate[] = [
  {
    id: 'today',
    label: 'Сегодняшний день',
    emoji: '✨',
    kicker: 'СЕГОДНЯ',
    from: '#261109',
    to: '#08080a',
    accent: '#d76737',
    build: (ctx) => ({
      headline: ctx.latestTitle || 'Новый день силы',
      detail: `День №${ctx.latestDayId ?? '—'} в летописи Winlog`,
      sourceDayId: ctx.latestDayId,
    }),
  },
  {
    id: 'streak',
    label: 'Моя серия',
    emoji: '🔥',
    kicker: 'СЕРИЯ',
    from: '#000000',
    to: '#08080a',
    accent: '#d76737',
    build: (ctx) => ({
      headline: `${ctx.streak}`,
      detail: 'дней подряд держу огонь без единого пропуска',
      sourceDayId: null,
    }),
  },
  {
    id: 'gratitude',
    label: 'Благодарность',
    emoji: '❤️',
    kicker: 'В СЕРДЦЕ',
    from: '#3b130d',
    to: '#13080b',
    accent: '#fb923c',
    build: (ctx) => ({
      headline: `${ctx.totalGratitudes}`,
      detail: 'благодарностей — язык сердца, на котором я говорю с жизнью',
      sourceDayId: null,
    }),
  },
  {
    id: 'goal',
    label: 'Цель месяца',
    emoji: '🎯',
    kicker: 'ЦЕЛЬ МЕСЯЦА',
    from: '#1c0c30',
    to: '#07050c',
    accent: '#c084fc',
    build: (ctx) => ({
      headline: ctx.monthlyGoal || 'Большая цель впереди',
      detail: 'одна цель, которой подчинён весь месяц',
      sourceDayId: null,
    }),
  },
  {
    id: 'pride',
    label: 'Гордости',
    emoji: '💪',
    kicker: 'ЗАФИКСИРОВАНО',
    from: '#091529',
    to: '#050811',
    accent: '#60a5fa',
    build: (ctx) => ({
      headline: `${ctx.totalPrides}`,
      detail: 'поводов для гордости — маленьких побед над собой',
      sourceDayId: null,
    }),
  },
]

export function getStoryTemplate(id: string): StoryTemplate {
  return STORY_TEMPLATES.find((t) => t.id === id) ?? STORY_TEMPLATES[0]
}

export function createMyStory(
  templateId: string,
  ctx: StoryTemplateContext,
  now: Date = new Date()
): MyStory {
  const template = getStoryTemplate(templateId)
  const { headline, detail, sourceDayId } = template.build(ctx)
  return {
    id: `my-story-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAtISO: now.toISOString(),
    emoji: template.emoji,
    kicker: template.kicker,
    headline: headline.slice(0, MAX_STORY_TEXT_LENGTH),
    detail: detail.slice(0, MAX_STORY_TEXT_LENGTH),
    from: template.from,
    to: template.to,
    accent: template.accent,
    sourceDayId,
    backgroundId: 'winlog-terracotta',
    background: 'winlog-terracotta',
    photo: null,
    visibility: 'public',
  }
}

export type PrideStoryInput = {
  dayId?: number | null
  dayLabel?: string
  prideIndex: number
  prideText: string
  scale?: number
  backgroundId?: string
  photo?: string | null
  visibility?: VisibilityLevel
  headline?: string
  detail?: string
  now?: Date
}

export function createPrideStory(input: PrideStoryInput): MyStory {
  const now = input.now ?? new Date()
  const bg = getStoryBackground(input.backgroundId)

  const fallbackHeadline = input.prideText.trim() || 'Гордость дня'
  const headline = (input.headline?.trim() || fallbackHeadline).slice(0, MAX_STORY_TEXT_LENGTH)

  const scalePart = input.scale ? ` · ${Math.min(10, Math.max(1, Math.round(input.scale)))}/10` : ''
  const dayPart = input.dayLabel ? ` · ${input.dayLabel}` : ''
  const fallbackDetail = `Гордость №${input.prideIndex + 1}${scalePart}${dayPart}`
  const detail = (input.detail?.trim() || fallbackDetail).slice(0, MAX_STORY_TEXT_LENGTH)
  const expiresAt = new Date(now.getTime() + 24 * 3600 * 1000).toISOString()

  const canvasData: StoryCanvasData = {
    version: 1,
    backgroundId: bg.id,
    photoUrl: input.photo ?? null,
    ambientEmojis: [],
    isLight: bg.isLight,
    items: [
      {
        id: 'pride-widget',
        type: 'widget',
        x: 50,
        y: 25,
        scale: 1,
        rotation: 0,
        zIndex: 1,
        widgetKind: 'day-badge',
        widgetTitle: detail,
        widgetDayId: input.dayId ?? null,
      },
      {
        id: 'pride-text',
        type: 'text',
        x: 50,
        y: 52,
        scale: 1,
        rotation: 0,
        zIndex: 2,
        text: headline,
        textStyle: headline.length > 200 ? 'quote' : 'bold',
        textAlign: 'center',
        textColor: bg.isLight ? '#111113' : '#ffffff',
        textBackdrop: headline.length > 200 ? 'glass' : 'none',
        widthPct: 86,
      },
    ],
  }

  return {
    id: `my-story-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAtISO: now.toISOString(),
    expires_at: expiresAt,
    expiresAtISO: expiresAt,
    lifetimeHours: 24,
    emoji: '💪',
    kicker: 'ГОРДОСТЬ ДНЯ',
    headline,
    detail,
    from: bg.from,
    to: bg.to,
    accent: bg.accent,
    sourceDayId: input.dayId ?? null,
    sourcePrideIndex: input.prideIndex,
    backgroundId: bg.id,
    background: bg.id,
    photo: input.photo ?? null,
    canvasData,
    visibility: normalizeVisibility(input.visibility),
  }
}

export function buildDemoMyStories(now: Date = new Date()): MyStory[] {
  return [
    {
      id: 'my-story-demo',
      createdAtISO: new Date(now.getTime() - 45 * 60_000).toISOString(),
      emoji: '🔥',
      kicker: 'СЕРИЯ',
      headline: '719',
      detail: 'дней подряд держу огонь без единого пропуска',
      from: '#261109',
      to: '#08080a',
      accent: '#d76737',
      backgroundId: 'winlog-terracotta',
      background: 'winlog-terracotta',
      sourceDayId: null,
    },
  ]
}

export function formatStoryAge(iso: string, now: Date = new Date()): string {
  const time = new Date(iso).getTime()
  if (!Number.isFinite(time)) return 'только что'
  const diffMin = Math.max(0, Math.round((now.getTime() - time) / 60_000))
  if (diffMin < 1) return 'только что'
  if (diffMin < 60) return `${diffMin} мин назад`
  const hours = Math.round(diffMin / 60)
  if (hours < 24) return `${hours} ч назад`
  const days = Math.round(hours / 24)
  return `${days} дн назад`
}

/* ────────────────────────────────────────────────────────────────────────
   Универсальная модель для просмотрщика и сетки «Все истории»
   ──────────────────────────────────────────────────────────────────────── */

export type ViewableStory = {
  id: string
  kind: 'friend' | 'mine'
  friendId?: string
  name: string
  username: string
  initials: string
  avatarUrl?: string | null
  avatarColor: string
  verified: boolean
  postedLabel: string
  slides: StorySlide[]
  /** id личных кадров (aligned со slides) — для удаления и редактирования из «Моей истории» */
  myStoryIds?: string[]
  /** Полные данные личных кадров (aligned со slides) — для открытия в Студии редактирования */
  myStories?: MyStory[]
  /** Опубликованный день автора: фото-сетка, главная гордость, статистика */
  digest: StoryDayDigest
}

export function friendStoryToViewable(
  friend: FriendProfile & { avatarUrl?: string | null },
  story: FriendStory
): ViewableStory {
  return {
    id: `story-${friend.id}`,
    kind: 'friend',
    friendId: friend.id,
    name: friend.name,
    username: friend.username,
    initials: friend.initials,
    avatarUrl: friend.avatarUrl ?? null,
    avatarColor: friend.avatarColor,
    verified: friend.verified,
    postedLabel: story.postedLabel,
    slides: story.slides,
    digest: buildFriendDigest(friend),
  }
}

export function myStoriesToViewable(
  stories: MyStory[],
  owner: {
    displayName: string
    username: string
    avatarUrl?: string | null
    avatarColor: string
    verified: boolean
    city?: string
    streak?: number
  },
  day?: Day | null
): ViewableStory | null {
  if (!stories || stories.length === 0) return null
  const ordered = [...stories].sort(
    (a, b) => new Date(a.createdAtISO).getTime() - new Date(b.createdAtISO).getTime()
  )
  return {
    id: 'story-mine',
    kind: 'mine',
    name: owner.displayName,
    username: owner.username,
    initials: getInitials(owner.displayName, owner.username),
    avatarUrl: owner.avatarUrl ?? null,
    avatarColor: owner.avatarColor,
    verified: owner.verified,
    postedLabel: formatStoryAge(ordered[ordered.length - 1]?.createdAtISO ?? ''),
    myStoryIds: ordered.map((s) => s.id),
    myStories: ordered,
    slides: ordered.map((s) => ({
      id: s.id,
      dbId: s.dbId ?? null,
      emoji: s.emoji,
      kicker: s.kicker,
      headline: s.headline,
      detail: s.detail,
      from: s.from,
      to: s.to,
      accent: s.accent,
      photo: s.photo ?? null,
      background: s.background ?? s.backgroundId ?? null,
      ambientEmojis: s.ambientEmojis ?? [],
      canvasData: s.canvasData ?? null,
      createdAtISO: s.createdAtISO,
      updatedAtISO: s.updatedAtISO ?? null,
      expiresAtISO: s.expiresAtISO ?? s.expires_at ?? null,
      visibility: s.visibility,
    })),
    digest: buildMyDigest(day, {
      displayName: owner.displayName,
      city: owner.city,
      streak: owner.streak,
    }),
  }
}
