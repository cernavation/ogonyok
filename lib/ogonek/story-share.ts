/**
 * ЭТАП 8 + СТУДИЯ 9:16 — ЧИСТЫЙ ЭКСПОРТ СТОРИС (1080×1920 SVG / PNG) И ШЕРИНГ.
 *
 * Особенности экспорта 1080×1920:
 *  - реальная аватарка автора (инлайнится в data: URL без CORS taint), инициалы только при отсутствии фото;
 *  - ровный фирменный <VerifiedBadge /> (#d76737 с чёрной галочкой #000000) сразу после имени;
 *  - реальный фон студии (8 пресетов + фото-фон + парящие эмодзи);
 *  - точный 3× перенос виртуального холста 360×640 (текст, эмодзи, GIF, виджеты) без обрезаний;
 *  - чистый водяной знак «Winlog · winlog.life» внизу.
 */

import { downloadBlob } from './card-export.ts'
import { getInitials } from './initials.ts'
import { resolvePhotoUrl } from './photos.ts'
import {
  buildCanvasDataFromSlide,
  getSmartStoryTypography,
  getStoryBackground,
  isLightStoryBackground,
} from './stories.ts'
import type { StoryDayDigest } from './story-digest'
import type { StoryCanvasItem, StorySlide } from './types'

const CARD_W = 1080
const CARD_H = 1920
const EXPORT_SCALE = 3 // 360*3 = 1080, 640*3 = 1920
const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const MONO_FAMILY = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

function escapeXml(unsafe: string): string {
  return (unsafe || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Оценка ширины строки в px (с точным measureText в браузере и безопасным фолбэком в Node) */
function measureTextWidthPx(text: string, fontSize: number, fontWeight = 700, fontFamily = FONT_FAMILY): number {
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas')
      const ctx = c.getContext('2d')
      if (ctx) {
        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`
        return ctx.measureText(text).width
      }
    } catch {}
  }
  return text.length * fontSize * 0.56
}

/** Разбивает многострочный текст по словам с учётом переносов \n и максимальной ширины */
function wrapParagraphs(
  text: string,
  maxWidthPx: number,
  fontSize: number,
  fontWeight: number,
  fontFamily: string
): string[] {
  const paragraphs = (text || '').replace(/\r\n/g, '\n').split('\n')
  const lines: string[] = []

  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) {
      lines.push('')
      continue
    }
    const words = trimmed.split(/\s+/)
    let current = ''
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (measureTextWidthPx(candidate, fontSize, fontWeight, fontFamily) <= maxWidthPx) {
        current = candidate
      } else {
        if (current) {
          lines.push(current)
          current = word
        } else {
          // Слишком длинное слово — аккуратно делим по символам
          let chunk = ''
          for (const ch of word) {
            if (measureTextWidthPx(chunk + ch, fontSize, fontWeight, fontFamily) > maxWidthPx && chunk) {
              lines.push(chunk)
              chunk = ch
            } else {
              chunk += ch
            }
          }
          current = chunk
        }
      }
    }
    if (current) lines.push(current)
  }

  return lines.length > 0 ? lines : ['']
}

/** Конвертирует изображение (IndexedDB id, blob:, http(s):, /api/giphy) в base64 data URL без CORS taint */
async function resolveImageAsDataUrl(rawSource: string | null | undefined): Promise<string | null> {
  if (!rawSource || typeof rawSource !== 'string') return null
  const trimmed = rawSource.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('data:image/')) return trimmed

  try {
    const resolved = await resolvePhotoUrl(trimmed)
    if (!resolved) return null
    if (resolved.startsWith('data:image/')) return resolved

    const fetchUrl =
      resolved.startsWith('https://') &&
      (resolved.includes('giphy.com') || resolved.includes('tenor.com') || resolved.includes('klipy'))
        ? `/api/giphy?img=${encodeURIComponent(resolved)}`
        : resolved

    const res = await fetch(fetchUrl)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export type StoryShareCardInput = {
  name: string
  username: string
  verified?: boolean
  initials?: string
  avatarUrl?: string | null
  avatarColor?: string | null
  slide: StorySlide
  digest?: StoryDayDigest | null
  postedLabel?: string | null
}

/** Строит прямую ссылку на конкретную сторис в приложении */
export function buildStoryPermalink(realStoryId: string): string {
  const cleanId = encodeURIComponent((realStoryId || '').trim())
  return `https://winlog.life/feed?story=${cleanId}`
}

/** Шаблон текста для шаринга сторис */
export function buildStoryShareText(
  name: string,
  username: string,
  slide: StorySlide,
  digest?: StoryDayDigest | null
): string {
  const canvas = buildCanvasDataFromSlide(slide)
  const textBlocks = canvas.items
    .filter((i) => i.type === 'text' && i.text?.trim())
    .map((i) => i.text!.trim())
  const primaryText = textBlocks.join('\n') || [slide.headline, slide.detail].filter(Boolean).join(' — ')
  const lines: string[] = [primaryText || 'Моя история в Winlog']
  if (digest?.streak) lines.push(`🔥 Серия: ${digest.streak} дней подряд`)
  lines.push('')
  lines.push(`${name} (@${username}) · Winlog`)
  return lines.join('\n')
}

function renderCanvasItemSvg(
  item: StoryCanvasItem,
  isLightBg: boolean,
  gifDataUrlMap: Map<string, string>,
  clipCounter: { n: number }
): string {
  const cx = Math.round((item.x / 100) * CARD_W)
  const cy = Math.round((item.y / 100) * CARD_H)
  const rot = Number.isFinite(item.rotation) ? item.rotation : 0
  const scale = Number.isFinite(item.scale) ? item.scale : 1

  if (item.type === 'emoji' && item.emoji) {
    const fontSize = Math.round(52 * EXPORT_SCALE * scale)
    return `
      <g transform="translate(${cx}, ${cy}) rotate(${rot})">
        <text x="0" y="${Math.round(fontSize * 0.34)}" text-anchor="middle" font-size="${fontSize}">${escapeXml(
      item.emoji
    )}</text>
      </g>`
  }

  if (item.type === 'gif' && item.gifUrl) {
    const dataUrl = gifDataUrlMap.get(item.gifUrl)
    const boxW = Math.round(170 * EXPORT_SCALE * scale)
    const boxH = Math.round(132 * EXPORT_SCALE * scale)
    const rx = Math.round(18 * EXPORT_SCALE)
    clipCounter.n += 1
    const clipId = `gifClip${clipCounter.n}`
    if (!dataUrl) {
      return `
        <g transform="translate(${cx}, ${cy}) rotate(${rot})">
          <rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="${rx}" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.18)" stroke-width="3" />
          <text x="0" y="16" text-anchor="middle" fill="rgba(255,255,255,0.75)" font-family="${FONT_FAMILY}" font-size="34" font-weight="700">GIF</text>
        </g>`
    }
    return `
      <defs>
        <clipPath id="${clipId}">
          <rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="${rx}" />
        </clipPath>
      </defs>
      <g transform="translate(${cx}, ${cy}) rotate(${rot})">
        <image href="${dataUrl}" x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" />
        <rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="${rx}" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="3" />
      </g>`
  }

  if (item.type === 'widget') {
    const title = item.widgetTitle || (item.widgetStreak ? `🔥 Серия: ${item.widgetStreak} дн.` : `🔥 День #${item.widgetDayId ?? 1}`)
    const subtitle = item.widgetSubtitle || ''
    const isCard = item.widgetKind === 'day-card'
    if (isCard) {
      const boxW = Math.round(280 * EXPORT_SCALE * scale)
      const boxH = Math.round((subtitle ? 92 : 66) * EXPORT_SCALE * scale)
      const titleSize = Math.round(14 * EXPORT_SCALE * scale)
      const subSize = Math.round(12 * EXPORT_SCALE * scale)
      return `
        <g transform="translate(${cx}, ${cy}) rotate(${rot})">
          <rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="42" fill="rgba(8,8,10,0.76)" stroke="rgba(255,255,255,0.16)" stroke-width="3" />
          <text x="${-boxW / 2 + 42}" y="${subtitle ? -12 : 12}" fill="#d76737" font-family="${FONT_FAMILY}" font-size="${titleSize}" font-weight="800">${escapeXml(
        title.slice(0, 40)
      )}</text>
          ${
            subtitle
              ? `<text x="${-boxW / 2 + 42}" y="${Math.round(subSize * 1.4)}" fill="rgba(255,255,255,0.88)" font-family="${FONT_FAMILY}" font-size="${subSize}" font-weight="500">${escapeXml(
                  subtitle.slice(0, 44)
                )}</text>`
              : ''
          }
        </g>`
    }
    const fontSize = Math.round(13.5 * EXPORT_SCALE * scale)
    const textW = measureTextWidthPx(title, fontSize, 800, FONT_FAMILY)
    const pillW = Math.min(CARD_W - 120, Math.round(textW + 76 * scale))
    const pillH = Math.round(38 * EXPORT_SCALE * scale)
    return `
      <g transform="translate(${cx}, ${cy}) rotate(${rot})">
        <rect x="${-pillW / 2}" y="${-pillH / 2}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="rgba(0,0,0,0.68)" stroke="rgba(215,103,55,0.65)" stroke-width="3" />
        <text x="0" y="${Math.round(fontSize * 0.34)}" text-anchor="middle" fill="#ffffff" font-family="${FONT_FAMILY}" font-size="${fontSize}" font-weight="800">${escapeXml(
      title
    )}</text>
      </g>`
  }

  if (item.type === 'text' && item.text) {
    const rawText = item.text.trim()
    const smart = getSmartStoryTypography(rawText)
    const fontSize = Math.round(smart.fontSize * EXPORT_SCALE * scale)
    const lineHeightPx = Math.round(fontSize * smart.lineHeight)
    const fontWeight = item.textStyle === 'bold' ? 800 : item.textStyle === 'classic' ? 600 : 500
    const fontFamily = item.textStyle === 'mono' ? MONO_FAMILY : FONT_FAMILY
    const widthPct = item.widthPct ?? 86
    const maxBoxW = Math.round((widthPct / 100) * CARD_W)
    const padX = item.textBackdrop && item.textBackdrop !== 'none' ? Math.round(20 * EXPORT_SCALE) : 12
    const padY = item.textBackdrop && item.textBackdrop !== 'none' ? Math.round(16 * EXPORT_SCALE) : 8
    const innerMaxW = Math.max(220, maxBoxW - padX * 2)

    const lines = wrapParagraphs(rawText, innerMaxW, fontSize, fontWeight, fontFamily)
    const totalTextH = lines.length * lineHeightPx
    const boxW = maxBoxW
    const boxH = totalTextH + padY * 2

    const isTerracotta = item.textBackdrop === 'terracotta'
    const isDarkPill = item.textBackdrop === 'dark-pill'
    const isGlass = item.textBackdrop === 'glass' || item.textStyle === 'quote'
    const textColor = isTerracotta
      ? '#000000'
      : item.textColor || (isLightBg && !isDarkPill && !isGlass ? '#111113' : '#ffffff')

    let backdropMarkup = ''
    if (isTerracotta) {
      backdropMarkup = `<rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="42" fill="#d76737" />`
    } else if (isDarkPill) {
      backdropMarkup = `<rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="42" fill="rgba(0,0,0,0.78)" stroke="rgba(255,255,255,0.14)" stroke-width="2" />`
    } else if (isGlass) {
      backdropMarkup = `<rect x="${-boxW / 2}" y="${-boxH / 2}" width="${boxW}" height="${boxH}" rx="48" fill="rgba(0,0,0,0.52)" stroke="rgba(255,255,255,0.18)" stroke-width="3" />`
    }

    const align = item.textAlign || 'center'
    const textAnchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
    const textX = align === 'left' ? -boxW / 2 + padX : align === 'right' ? boxW / 2 - padX : 0
    const startY = -totalTextH / 2 + fontSize * 0.85

    const linesSvg = lines
      .map((line, idx) => {
        const y = Math.round(startY + idx * lineHeightPx)
        return `<text x="${textX}" y="${y}" text-anchor="${textAnchor}" fill="${escapeXml(
          textColor
        )}" font-family="${fontFamily}" font-size="${fontSize}" font-weight="${fontWeight}">${escapeXml(line)}</text>`
      })
      .join('')

    return `
      <g transform="translate(${cx}, ${cy}) rotate(${rot})">
        ${backdropMarkup}
        ${linesSvg}
      </g>`
  }

  return ''
}

const AMBIENT_POSITIONS: ReadonlyArray<{ x: number; y: number; size: number; rot: number }> = [
  { x: 140, y: 360, size: 78, rot: -14 },
  { x: 920, y: 460, size: 68, rot: 18 },
  { x: 210, y: 820, size: 62, rot: 12 },
  { x: 890, y: 980, size: 84, rot: -16 },
  { x: 160, y: 1380, size: 74, rot: 9 },
  { x: 900, y: 1490, size: 66, rot: -10 },
]

/** Собирает чистую SVG-карточку сторис 1080×1920 с реальными ассетами */
export async function generateStoryCardSvgAsync(input: StoryShareCardInput): Promise<string> {
  const { slide } = input
  const canvas = buildCanvasDataFromSlide(slide)
  const bg = getStoryBackground(canvas.backgroundId || slide.background)
  const fromColor = slide.from || bg.from
  const toColor = slide.to || bg.to
  const accentColor = slide.accent || bg.accent || '#d76737'
  const isLight = Boolean(canvas.isLight ?? isLightStoryBackground(canvas.backgroundId, fromColor))

  const [avatarDataUrl, bgPhotoDataUrl, gifEntries] = await Promise.all([
    resolveImageAsDataUrl(input.avatarUrl),
    resolveImageAsDataUrl(canvas.photoUrl || slide.photo),
    Promise.all(
      canvas.items
        .filter((i) => i.type === 'gif' && i.gifUrl)
        .map(async (i) => [i.gifUrl!, await resolveImageAsDataUrl(i.gifUrl)] as const)
    ),
  ])

  const gifMap = new Map<string, string>()
  for (const [url, data] of gifEntries) {
    if (data) gifMap.set(url, data)
  }

  const headerTextColor = isLight ? '#111113' : '#ffffff'
  const headerMutedColor = isLight ? 'rgba(17,17,19,0.62)' : 'rgba(255,255,255,0.65)'
  const initials = input.initials || getInitials(input.name, input.username)
  const avatarBg = input.avatarColor || '#d76737'

  const nameFontSize = 36
  const nameWidth = measureTextWidthPx(input.name || 'Пользователь', nameFontSize, 800, FONT_FAMILY)
  const badgeX = Math.min(CARD_W - 100, Math.round(182 + nameWidth + 18))
  const badgeY = 122

  const verifiedSvg = input.verified
    ? `<g transform="translate(${badgeX}, ${badgeY})">
        <circle cx="0" cy="0" r="15" fill="#d76737" />
        <path d="M-6 0.5 L-1.5 5 L6.5 -4.5" stroke="#000000" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      </g>`
    : ''

  const ambientList = canvas.ambientEmojis ?? slide.ambientEmojis ?? []
  const ambientSvg =
    ambientList.length > 0
      ? AMBIENT_POSITIONS.map((pos, idx) => {
          const emoji = ambientList[idx % ambientList.length]
          return `<text x="${pos.x}" y="${pos.y}" font-size="${pos.size}" opacity="0.22" transform="rotate(${pos.rot} ${pos.x} ${pos.y})">${escapeXml(
            emoji
          )}</text>`
        }).join('')
      : ''

  const clipCounter = { n: 0 }
  const sortedItems = [...canvas.items].sort((a, b) => a.zIndex - b.zIndex)
  const itemsSvg = sortedItems
    .map((item) => renderCanvasItemSvg(item, isLight, gifMap, clipCounter))
    .join('\n')

  const subMeta = `@${input.username}${input.postedLabel ? ` · ${input.postedLabel}` : ''}`

  return `
<svg width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="storyBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${escapeXml(fromColor)}" />
      <stop offset="100%" stop-color="${escapeXml(toColor)}" />
    </linearGradient>
    <radialGradient id="storyGlow" cx="76%" cy="10%" r="60%">
      <stop offset="0%" stop-color="${escapeXml(accentColor)}" stop-opacity="0.32" />
      <stop offset="100%" stop-color="${escapeXml(accentColor)}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="photoScrim" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.52" />
      <stop offset="45%" stop-color="#000000" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0.72" />
    </linearGradient>
    <clipPath id="avatarClip">
      <circle cx="116" cy="134" r="44" />
    </clipPath>
  </defs>

  <!-- Фон -->
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#storyBg)" />
  ${
    bgPhotoDataUrl
      ? `<image href="${bgPhotoDataUrl}" x="0" y="0" width="${CARD_W}" height="${CARD_H}" preserveAspectRatio="xMidYMid slice" />
         <rect width="${CARD_W}" height="${CARD_H}" fill="url(#photoScrim)" />`
      : `<rect width="${CARD_W}" height="${CARD_H}" fill="url(#storyGlow)" />`
  }

  <!-- Летающие эмодзи фона -->
  ${ambientSvg}

  <!-- Шапка автора -->
  <g>
    ${
      avatarDataUrl
        ? `<image href="${avatarDataUrl}" x="72" y="90" width="88" height="88" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)" />
           <circle cx="116" cy="134" r="44" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2.5" />`
        : `<circle cx="116" cy="134" r="44" fill="${escapeXml(avatarBg)}" />
           <text x="116" y="148" text-anchor="middle" fill="#ffffff" font-family="${FONT_FAMILY}" font-size="34" font-weight="800">${escapeXml(
             initials
           )}</text>`
    }
    <text x="182" y="132" fill="${headerTextColor}" font-family="${FONT_FAMILY}" font-size="${nameFontSize}" font-weight="800">${escapeXml(
    input.name
  )}</text>
    ${verifiedSvg}
    <text x="182" y="168" fill="${headerMutedColor}" font-family="${FONT_FAMILY}" font-size="25" font-weight="500">${escapeXml(
    subMeta
  )}</text>
  </g>

  <!-- Слои конструктора 9:16 -->
  ${itemsSvg}

  <!-- Чистый водяной знак Winlog внизу -->
  <g transform="translate(72, ${CARD_H - 96})">
    <g transform="translate(0, 0) scale(1.45)">
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" fill="#d76737" />
    </g>
    <text x="46" y="25" fill="${headerTextColor}" font-family="${FONT_FAMILY}" font-size="26" font-weight="800" letter-spacing="0.4">Winlog</text>
    <text x="148" y="25" fill="${headerMutedColor}" font-family="${FONT_FAMILY}" font-size="24" font-weight="500">· winlog.life</text>
    <text x="${CARD_W - 144}" y="25" text-anchor="end" fill="${headerMutedColor}" font-family="${FONT_FAMILY}" font-size="24" font-weight="600">@${escapeXml(
    input.username
  )}</text>
  </g>
</svg>`.trim()
}

function slugify(input: string): string {
  return (
    (input || 'winlog')
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'winlog'
  )
}

/** Рендерит SVG-карточку сторис в PNG 1080×1920 */
export async function exportStoryCardAsPng(input: StoryShareCardInput): Promise<Blob> {
  const svgString = await generateStoryCardSvgAsync(input)
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)

  return new Promise<Blob>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = CARD_W
        canvas.height = CARD_H
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          URL.revokeObjectURL(url)
          reject(new Error('Canvas 2D context not available'))
          return
        }
        ctx.drawImage(img, 0, 0, CARD_W, CARD_H)
        URL.revokeObjectURL(url)
        canvas.toBlob((blob) => {
          if (blob) resolve(blob)
          else reject(new Error('Failed to create PNG blob from canvas'))
        }, 'image/png')
      } catch (err) {
        URL.revokeObjectURL(url)
        reject(err)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Failed to render story card SVG'))
    }
    img.src = url
  })
}

export async function downloadStoryCard(input: StoryShareCardInput): Promise<void> {
  const blob = await exportStoryCardAsPng(input)
  downloadBlob(blob, `winlog-story-${slugify(input.username || input.name)}.png`)
}

export async function downloadStoryCardSvg(input: StoryShareCardInput): Promise<void> {
  const svgString = await generateStoryCardSvgAsync(input)
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
  downloadBlob(blob, `winlog-story-${slugify(input.username || input.name)}.svg`)
}
