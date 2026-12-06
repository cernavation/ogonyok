/**
 * lib/ogonek/rich-text.ts
 * Pure-JS Rich Text HTML sanitizer, plain-text converter & validation helpers.
 * Safe for client components, Next.js server routes, and Node test runner (no DOM/JSDOM required).
 */

export const MAX_INLINE_IMAGES_PER_ENTRY = 6

const RICH_TEXT_TAG_DETECT_RE =
  /<\/?(?:p|div|br|h[1-6]|strong|b|em|i|u|s|del|code|pre|mark|blockquote|hr|ul|ol|li|a|img|span|script|iframe|style|object|embed|svg)\b[^>]*>/i

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'code',
  'pre',
  'mark',
  'blockquote',
  'hr',
  'ul',
  'ol',
  'li',
  'a',
  'img',
])

const SELF_CLOSING_TAGS = new Set(['br', 'hr', 'img'])

const STRIP_WITH_CONTENT_RE =
  /<(script|style|iframe|object|embed|svg|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi

const ALLOWED_TEXT_ALIGN = new Set(['left', 'center', 'right', 'justify'])

export function isRichTextHtml(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false
  return RICH_TEXT_TAG_DETECT_RE.test(value)
}

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&#x0*27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
}

export function escapeHtmlAttribute(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Strictly validates URLs for links (<a href>) and images (<img src>).
 * Rejects javascript:, vbscript:, data:text/html, protocol-relative // unless https/http.
 */
export function sanitizeRichTextUrl(
  rawUrl: string | null | undefined,
  options?: { allowDataImage?: boolean },
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  const decoded = decodeHtmlEntities(rawUrl).replace(/[\u0000-\u001F\u007F]+/g, '').trim()
  if (!decoded) return null

  if (/^https?:\/\//i.test(decoded)) {
    try {
      const parsed = new URL(decoded)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString()
      }
      return null
    } catch {
      return null
    }
  }

  if (options?.allowDataImage && /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(decoded)) {
    return decoded
  }

  return null
}

function readAttributeValue(rawAttrs: string, attrName: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`]+))',
    'i',
  )
  const m = re.exec(rawAttrs)
  if (!m) return null
  return m[1] ?? m[2] ?? m[3] ?? ''
}

function extractSafeTextAlign(rawAttrs: string): string | null {
  const styleVal = readAttributeValue(rawAttrs, 'style')
  if (!styleVal) return null
  const m = /(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\s*(?:;|$)/i.exec(styleVal)
  if (!m) return null
  const align = m[1].toLowerCase()
  return ALLOWED_TEXT_ALIGN.has(align) ? align : null
}

/**
 * Strict allowlist HTML sanitizer preserving safe Rich Text formatting, blue links,
 * highlight marks, alignments, and HTTPS inline images while stripping all XSS vectors.
 */
export function sanitizeRichTextHtml(html: string | null | undefined): string {
  if (!html || typeof html !== 'string') return ''
  let cleaned = html
    .replace(/\u0000/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(STRIP_WITH_CONTENT_RE, '')

  // Rewrite tags token-by-token through strict allowlist
  cleaned = cleaned.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_full, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase()
    const isClosing = slash === '/'

    if (!ALLOWED_TAGS.has(tag)) {
      return ''
    }

    if (isClosing) {
      return SELF_CLOSING_TAGS.has(tag) ? '' : `</${tag}>`
    }

    if (tag === 'br') return '<br>'
    if (tag === 'hr') return '<hr>'

    if (tag === 'img') {
      const srcRaw = readAttributeValue(rawAttrs, 'src')
      const safeSrc = sanitizeRichTextUrl(srcRaw)
      if (!safeSrc) return ''
      const altRaw = readAttributeValue(rawAttrs, 'alt')
      const safeAlt = altRaw ? escapeHtmlAttribute(decodeHtmlEntities(altRaw).slice(0, 200)) : ''
      return `<img src="${escapeHtmlAttribute(safeSrc)}" alt="${safeAlt}">`
    }

    if (tag === 'a') {
      const hrefRaw = readAttributeValue(rawAttrs, 'href')
      const safeHref = sanitizeRichTextUrl(hrefRaw)
      if (!safeHref) return ''
      return `<a href="${escapeHtmlAttribute(safeHref)}" target="_blank" rel="noopener noreferrer">`
    }

    if (tag === 'p' || tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const align = extractSafeTextAlign(rawAttrs)
      return align ? `<${tag} style="text-align: ${align}">` : `<${tag}>`
    }

    return `<${tag}>`
  })

  // Unwrap empty/orphan closing </a> if opening <a> was stripped because href was javascript:
  cleaned = cleaned.replace(/<\/a>/gi, (closing, offset: number, fullStr: string) => {
    const before = fullStr.slice(0, offset)
    const lastOpen = before.lastIndexOf('<a ')
    const lastClose = before.lastIndexOf('</a>')
    return lastOpen > lastClose ? closing : ''
  })

  return cleaned.trim()
}

export function extractRichTextImageUrls(html: string | null | undefined): string[] {
  if (!html || typeof html !== 'string') return []
  const urls: string[] = []
  const imgRe = /<img\b([^>]*)>/gi
  let match: RegExpExecArray | null
  while ((match = imgRe.exec(html)) !== null) {
    const safe = sanitizeRichTextUrl(readAttributeValue(match[1], 'src'))
    if (safe) urls.push(safe)
  }
  return urls
}

export function countRichTextImages(html: string | null | undefined): number {
  return extractRichTextImageUrls(html).length
}

/**
 * Подсчитывает общее количество валидных inline-изображений во всех гордостях и благодарностях дня.
 */
export function countRichTextImagesInEntries(
  prides: Array<string | { text?: string | null } | null | undefined>,
  gratitudes: Array<string | { text?: string | null } | null | undefined>,
): number {
  let total = 0
  for (const p of prides || []) {
    const raw = typeof p === 'string' ? p : p?.text
    if (raw) total += countRichTextImages(raw)
  }
  for (const g of gratitudes || []) {
    const raw = typeof g === 'string' ? g : g?.text
    if (raw) total += countRichTextImages(raw)
  }
  return total
}

/**
 * Удаляет все <img> (и пустые абзацы-обёртки из них), сохраняя остальной текст и форматирование.
 * Используется при блокировке вставки фото и на сервере/при сохранении для тарифов без фото.
 */
export function stripImagesFromRichTextHtml(value: string | null | undefined): string {
  if (!value || typeof value !== 'string') return ''
  if (!isRichTextHtml(value)) return value
  const sanitized = sanitizeRichTextHtml(value)
  const withoutImgs = sanitized
    .replace(/<p(?:\s+style="[^"]*")?>\s*<img\b[^>]*>\s*<\/p>/gi, '')
    .replace(/<img\b[^>]*>/gi, '')
    .trim()
  return withoutImgs
}

/**
 * Очищает сохранённую ссылку на фото дня / черновик от протухших blob: URL, пустот и мусора.
 * Возвращает валидную ссылку/ключ хранилища (http/https, data:image/*, /..., photo_...) либо null.
 */
export function sanitizePersistedPhotoRef(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null
  // blob: URLs протухают после перезагрузки вкладки и вызывают битое превью «Фото дня»
  if (/^blob:/i.test(trimmed)) return null
  if (/^(?:javascript|vbscript):/i.test(trimmed)) return null
  if (/^https?:\/\//i.test(trimmed)) {
    return sanitizeRichTextUrl(trimmed)
  }
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed
  }
  // Относительные пути или ключи IndexedDB / Storage (например photo_170000_abc или photos/u1/img.webp)
  if (trimmed.startsWith('/') || /^(?:photo_|photos\/)/i.test(trimmed)) {
    return trimmed
  }
  return null
}

/**
 * Converts HTML (or passes through plain text cleanly) into readable plain text
 * for previews, AI evaluation, notification snippets, search indexing, and titles.
 */
export function richTextToPlainText(value: string | null | undefined): string {
  if (!value || typeof value !== 'string') return ''
  if (!isRichTextHtml(value)) {
    return decodeHtmlEntities(value).replace(/\r\n/g, '\n').trim()
  }

  let text = value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(STRIP_WITH_CONTENT_RE, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div)\s*>\s*<\/li\s*>/gi, '\n')
    .replace(/<\/(?:p|h[1-6]|li|blockquote|pre|div)\s*>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')

  text = decodeHtmlEntities(text)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return text
}

/**
 * Returns true if slot value has neither meaningful text nor valid inline images.
 */
export function isRichTextEmpty(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return true
  const trimmed = value.trim()
  if (!trimmed) return true
  if (countRichTextImages(trimmed) > 0) return false
  return richTextToPlainText(trimmed).trim().length === 0
}

export type RichTextAstNode =
  | { type: 'text'; text: string }
  | {
      type: 'element'
      tag: string
      attrs: {
        href?: string
        src?: string
        alt?: string
        textAlign?: 'left' | 'center' | 'right' | 'justify'
      }
      children: RichTextAstNode[]
    }

/**
 * Deterministic isomorphic parser from sanitized HTML string into a clean React-ready AST.
 * Ensures SSR/client parity without dangerouslySetInnerHTML and enables React components
 * (InlineMentionText, Lightbox images, stopPropagation links) inside formatted blocks.
 */
export function parseRichTextAst(rawHtml: string | null | undefined): RichTextAstNode[] {
  const safeHtml = sanitizeRichTextHtml(rawHtml)
  if (!safeHtml) return []

  type ContainerNode = Extract<RichTextAstNode, { type: 'element' }>
  const root: RichTextAstNode[] = []
  const stack: ContainerNode[] = []

  const pushNode = (node: RichTextAstNode) => {
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node)
    } else {
      root.push(node)
    }
  }

  const tokenRe = /<(\/?)([a-z0-9-]+)([^>]*)>|([^<]+)/gi
  let match: RegExpExecArray | null

  while ((match = tokenRe.exec(safeHtml)) !== null) {
    if (match[4] !== undefined) {
      const decoded = decodeHtmlEntities(match[4])
      if (decoded) pushNode({ type: 'text', text: decoded })
      continue
    }

    const isClosing = match[1] === '/'
    const tag = match[2].toLowerCase()
    const rawAttrs = match[3] || ''

    if (!ALLOWED_TAGS.has(tag)) continue

    if (isClosing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i
          break
        }
      }
      continue
    }

    const attrs: ContainerNode['attrs'] = {}
    if (tag === 'a') {
      const href = sanitizeRichTextUrl(readAttributeValue(rawAttrs, 'href'))
      if (href) attrs.href = href
    } else if (tag === 'img') {
      const src = sanitizeRichTextUrl(readAttributeValue(rawAttrs, 'src'))
      if (!src) continue
      attrs.src = src
      attrs.alt = decodeHtmlEntities(readAttributeValue(rawAttrs, 'alt') || '')
    } else if (tag === 'p' || tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const align = extractSafeTextAlign(rawAttrs)
      if (align) attrs.textAlign = align as ContainerNode['attrs']['textAlign']
    }

    const el: ContainerNode = { type: 'element', tag, attrs, children: [] }
    pushNode(el)
    if (!SELF_CLOSING_TAGS.has(tag)) {
      stack.push(el)
    }
  }

  return root
}
