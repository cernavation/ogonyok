import { enhanceGifSearchQuery } from '../ogonek/gif-query-enhancer.ts'
import {
  GIF_SAFETY_MESSAGE,
  filterSafeGifs,
  isBlockedGifQuery,
  type FilterableGifItem,
} from '../ogonek/gif-safety.ts'

export type GifResult = FilterableGifItem & {
  id: string
  title: string
  url: string
  previewUrl: string
  width?: number
  height?: number
}

export type GifSearchResponse = {
  keyConfigured: boolean
  gifs: GifResult[]
  results: GifResult[]
  next: string | null
  nextCursor: string | null
  hasMore: boolean
  blocked: boolean
  message?: string
  query?: string
  effectiveQuery?: string
}

export const GIF_PAGE_SIZE = 24

const PUBLIC_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
}

const CURATED_TRENDING_GIFS: GifResult[] = [
  { id: '3o7abB06u9bNzA8lu8', title: 'Celebrate GIF', previewUrl: 'https://i.giphy.com/media/3o7abB06u9bNzA8lu8/200w.gif', url: 'https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif', rating: 'g' },
  { id: 'l0MYt5jPR6QX5pnqM', title: 'Cheers GIF', previewUrl: 'https://i.giphy.com/media/l0MYt5jPR6QX5pnqM/200w.gif', url: 'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif', rating: 'g' },
  { id: 'Is1O1TWV0LEJi', title: 'Party GIF', previewUrl: 'https://i.giphy.com/media/Is1O1TWV0LEJi/200w.gif', url: 'https://media.giphy.com/media/Is1O1TWV0LEJi/giphy.gif', rating: 'g' },
  { id: 'BPJmthQ3YRwD6QqcVD', title: 'Great Job GIF', previewUrl: 'https://i.giphy.com/media/BPJmthQ3YRwD6QqcVD/200w.gif', url: 'https://media.giphy.com/media/BPJmthQ3YRwD6QqcVD/giphy.gif', rating: 'g' },
  { id: 'artj92V8o75VPL7AeQ', title: 'Happy GIF', previewUrl: 'https://i.giphy.com/media/artj92V8o75VPL7AeQ/200w.gif', url: 'https://media.giphy.com/media/artj92V8o75VPL7AeQ/giphy.gif', rating: 'g' },
  { id: 'nXxOjZrbnbRxS', title: 'Yes GIF', previewUrl: 'https://i.giphy.com/media/nXxOjZrbnbRxS/200w.gif', url: 'https://media.giphy.com/media/nXxOjZrbnbRxS/giphy.gif', rating: 'g' },
  { id: 'iH2IldVkqeLuJ7eJ0L', title: 'Fire GIF', previewUrl: 'https://i.giphy.com/media/iH2IldVkqeLuJ7eJ0L/200w.gif', url: 'https://media.giphy.com/media/iH2IldVkqeLuJ7eJ0L/giphy.gif', rating: 'g' },
  { id: '26u4cqiYI30juCOGY', title: 'Success GIF', previewUrl: 'https://i.giphy.com/media/26u4cqiYI30juCOGY/200w.gif', url: 'https://media.giphy.com/media/26u4cqiYI30juCOGY/giphy.gif', rating: 'g' },
  { id: 'xT5LMQ8rHYTDGFG07e', title: 'Awesome GIF', previewUrl: 'https://i.giphy.com/media/xT5LMQ8rHYTDGFG07e/200w.gif', url: 'https://media.giphy.com/media/xT5LMQ8rHYTDGFG07e/giphy.gif', rating: 'g' },
  { id: '3oEjHV0z8S7WM4MwnK', title: 'High Five GIF', previewUrl: 'https://i.giphy.com/media/3oEjHV0z8S7WM4MwnK/200w.gif', url: 'https://media.giphy.com/media/3oEjHV0z8S7WM4MwnK/giphy.gif', rating: 'g' },
  { id: 'xT0xeJpnrWC4XWblEk', title: 'Mind Blown GIF', previewUrl: 'https://i.giphy.com/media/xT0xeJpnrWC4XWblEk/200w.gif', url: 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif', rating: 'g' },
  { id: '11sBLVxNs7v6WA', title: 'Applause GIF', previewUrl: 'https://i.giphy.com/media/11sBLVxNs7v6WA/200w.gif', url: 'https://media.giphy.com/media/11sBLVxNs7v6WA/giphy.gif', rating: 'g' },
]

export function deduplicateGifs(items: readonly GifResult[]): GifResult[] {
  const seen = new Set<string>()
  const out: GifResult[] = []
  for (const item of items) {
    if (!item || !item.id || !item.url) continue
    if (seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

export function mergeGifPages(existing: readonly GifResult[], incoming: readonly GifResult[]): GifResult[] {
  return deduplicateGifs([...existing, ...incoming])
}

export function buildProviderEndpoints(params: {
  provider: 'klipy' | 'giphy' | 'tenor'
  apiKey: string
  query: string
  cursor?: string | null
  limit?: number
  isCyrillic?: boolean
}): string {
  const limit = Math.min(Math.max(params.limit ?? GIF_PAGE_SIZE, 1), 48)
  const q = params.query.trim()
  const cursor = (params.cursor || '').trim()
  const locale = params.isCyrillic ? 'ru_RU' : 'en_US'

  if (params.provider === 'klipy') {
    const posParam = cursor ? `&pos=${encodeURIComponent(cursor)}` : ''
    return q
      ? `https://api.klipy.com/v2/search?key=${encodeURIComponent(params.apiKey)}&q=${encodeURIComponent(q)}&limit=${limit}&locale=${locale}&media_filter=gif,tinygif&contentfilter=high${posParam}`
      : `https://api.klipy.com/v2/featured?key=${encodeURIComponent(params.apiKey)}&limit=${limit}&locale=ru_RU&media_filter=gif,tinygif&contentfilter=high${posParam}`
  }

  if (params.provider === 'tenor') {
    const posParam = cursor ? `&pos=${encodeURIComponent(cursor)}` : ''
    return q
      ? `https://tenor.googleapis.com/v2/search?key=${encodeURIComponent(params.apiKey)}&q=${encodeURIComponent(q)}&limit=${limit}&locale=${locale}&media_filter=gif,tinygif&contentfilter=high${posParam}`
      : `https://tenor.googleapis.com/v2/featured?key=${encodeURIComponent(params.apiKey)}&limit=${limit}&locale=ru_RU&media_filter=gif,tinygif&contentfilter=high${posParam}`
  }

  // GIPHY: строго rating=g (семейный рейтинг G)
  const offset = Math.max(0, Number.parseInt(cursor || '0', 10) || 0)
  const lang = params.isCyrillic ? 'ru' : 'en'
  return q
    ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(params.apiKey)}&q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}&rating=g&lang=${lang}`
    : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(params.apiKey)}&limit=${limit}&offset=${offset}&rating=g`
}

export function parseKlipyOrTenorResults(json: any): { items: GifResult[]; nextCursor: string | null } {
  const rows = Array.isArray(json?.results)
    ? json.results
    : Array.isArray(json?.data?.data)
      ? json.data.data
      : Array.isArray(json?.data)
        ? json.data
        : []

  const gifs: GifResult[] = []
  for (const item of rows) {
    if (!item) continue
    const mf = item.media_formats || item.file || {}
    const gifUrl =
      mf?.gif?.url ||
      mf?.hd?.gif?.url ||
      mf?.md?.gif?.url ||
      item?.images?.fixed_height?.url ||
      item?.images?.original?.url ||
      item?.url
    const previewUrl =
      mf?.tinygif?.url ||
      mf?.nanogif?.url ||
      mf?.sm?.gif?.url ||
      item?.images?.fixed_height_small?.url ||
      gifUrl

    if (!gifUrl) continue
    gifs.push({
      id: String(item.id || gifs.length),
      title: String(item.content_description || item.title || 'GIF'),
      content_description: typeof item.content_description === 'string' ? item.content_description : undefined,
      tags: Array.isArray(item.tags) ? item.tags : undefined,
      slug: typeof item.slug === 'string' ? item.slug : undefined,
      itemurl: typeof item.itemurl === 'string' ? item.itemurl : undefined,
      rating: typeof item.rating === 'string' ? item.rating : undefined,
      hasaudio: Boolean(item.hasaudio),
      url: gifUrl,
      previewUrl: previewUrl || gifUrl,
      width: mf?.gif?.dims?.[0],
      height: mf?.gif?.dims?.[1],
    })
  }

  const rawNext = json?.next ?? json?.data?.next ?? null
  const nextCursor =
    rawNext !== null && rawNext !== undefined && String(rawNext).trim() !== '' && String(rawNext) !== '0'
      ? String(rawNext)
      : null

  return {
    items: filterSafeGifs(gifs),
    nextCursor,
  }
}

export function parseGiphyApiResults(
  json: any,
  offset: number
): { items: GifResult[]; nextCursor: string | null } {
  const rawList = Array.isArray(json?.data) ? json.data : []
  const gifs: GifResult[] = rawList
    .map((item: any) => ({
      id: String(item.id),
      title: String(item.title || 'GIF'),
      slug: typeof item.slug === 'string' ? item.slug : undefined,
      itemurl: typeof item.url === 'string' ? item.url : undefined,
      rating: typeof item.rating === 'string' ? item.rating : undefined,
      url: item.images?.fixed_height?.url || item.images?.original?.url || '',
      previewUrl:
        item.images?.fixed_height_small?.url ||
        item.images?.fixed_height?.url ||
        item.images?.preview_gif?.url ||
        '',
      width: item.images?.fixed_height?.width ? Number(item.images.fixed_height.width) : undefined,
      height: item.images?.fixed_height?.height ? Number(item.images.fixed_height.height) : undefined,
    }))
    .filter((g: GifResult) => Boolean(g.url))

  const totalCount = Number(json?.pagination?.total_count ?? 0)
  const count = Number(json?.pagination?.count ?? rawList.length)
  const nextOffset = offset + count
  const hasMore = count > 0 && (totalCount > nextOffset || rawList.length >= GIF_PAGE_SIZE)

  return {
    items: filterSafeGifs(gifs),
    nextCursor: hasMore ? String(nextOffset) : null,
  }
}

async function fetchPublicTenorPage(query: string): Promise<GifResult[]> {
  try {
    const slug = encodeURIComponent(query.trim().toLowerCase().replace(/\s+/g, '-'))
    const url = `https://tenor.com/search/${slug}-gifs`
    const res = await fetch(url, { headers: PUBLIC_HEADERS, signal: AbortSignal.timeout(5500) })
    if (!res.ok) return []
    const html = await res.text()
    const seen = new Set<string>()
    const results: GifResult[] = []

    const matches = html.matchAll(
      /https:\/\/media\.tenor\.com\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+\.gif)/g
    )
    for (const m of matches) {
      const id = m[1]
      const file = m[2]
      if (!id || seen.has(id)) continue
      seen.add(id)
      const slugText = file.replace(/\.gif$/i, '').replace(/[-_]+/g, ' ').trim()
      const gifUrl = m[0]
      results.push({
        id: `tn-${id}`,
        title: slugText || query || 'GIF',
        slug: slugText,
        url: gifUrl,
        previewUrl: gifUrl,
      })
      if (results.length >= 48) break
    }
    return filterSafeGifs(results)
  } catch {
    return []
  }
}

async function fetchPublicGiphyPage(url: string, label: string, maxItems: number): Promise<GifResult[]> {
  try {
    const res = await fetch(url, { headers: PUBLIC_HEADERS, signal: AbortSignal.timeout(5500) })
    if (!res.ok) return []
    const html = await res.text()

    const slugById = new Map<string, string>()
    for (const m of html.matchAll(/https:\/\/giphy\.com\/gifs\/([a-z0-9-]+)-([A-Za-z0-9]{6,32})/gi)) {
      slugById.set(m[2], m[1].replace(/-/g, ' '))
    }

    const matches = html.matchAll(
      /https:\/\/media[0-9]*\.giphy\.com\/media\/(?:v1\.[^/"'\\]+\/)?([A-Za-z0-9]{6,32})\//g
    )
    const seen = new Set<string>()
    const results: GifResult[] = []
    for (const m of matches) {
      const id = m[1]
      if (!id || id === 'v1' || seen.has(id)) continue
      seen.add(id)
      const slug = slugById.get(id) || ''
      results.push({
        id,
        title: slug || label || 'GIF',
        slug,
        previewUrl: `https://i.giphy.com/media/${id}/200w.gif`,
        url: `https://media.giphy.com/media/${id}/giphy.gif`,
      })
      if (results.length >= maxItems) break
    }
    return filterSafeGifs(results)
  } catch {
    return []
  }
}

type CacheEntry = { items: GifResult[]; expiresAt: number }
const PUBLIC_POOL_CACHE = new Map<string, CacheEntry>()
const POOL_TTL_MS = 3 * 60 * 1000

function setPoolCache(key: string, items: GifResult[]) {
  if (PUBLIC_POOL_CACHE.size > 120) {
    const firstKey = PUBLIC_POOL_CACHE.keys().next().value
    if (firstKey) PUBLIC_POOL_CACHE.delete(firstKey)
  }
  PUBLIC_POOL_CACHE.set(key, { items, expiresAt: Date.now() + POOL_TTL_MS })
}

async function buildPublicGifPool(query: string): Promise<GifResult[]> {
  const enhanced = enhanceGifSearchQuery(query)
  const cacheKey = enhanced.primaryQuery ? `q:${enhanced.primaryQuery.toLowerCase()}` : 'trending'
  const cached = PUBLIC_POOL_CACHE.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items
  }

  let pool: GifResult[] = []

  if (enhanced.primaryQuery) {
    const queries = Array.from(
      new Set([enhanced.primaryQuery, ...enhanced.secondaryQueries].filter(Boolean))
    ).slice(0, 4)

    // Если запрос был безопасен на входе, но какой-то авто-вариант подозрителен — отфильтровываем
    const safeQueries = queries.filter((item) => !isBlockedGifQuery(item))

    const batches = await Promise.all([
      ...safeQueries.map((item) => fetchPublicTenorPage(item)),
      ...safeQueries.slice(0, 2).map((item) =>
        fetchPublicGiphyPage(
          `https://giphy.com/search/${encodeURIComponent(item)}`,
          item,
          40
        )
      ),
      fetchPublicGiphyPage(
        `https://giphy.com/explore/${encodeURIComponent(safeQueries[0] || enhanced.primaryQuery)}`,
        enhanced.primaryQuery,
        32
      ),
    ])

    // Чередуем первые позиции каждого источника/запроса и удаляем дубли
    const merged: GifResult[] = []
    for (const batch of batches) {
      merged.push(...batch)
    }
    pool = filterSafeGifs(deduplicateGifs(merged))
  } else {
    const [
      tenorTrending,
      tenorCelebration,
      tenorReaction,
      giphyReaction,
      giphyTrending,
    ] = await Promise.all([
      fetchPublicTenorPage('trending'),
      fetchPublicTenorPage('celebration fire'),
      fetchPublicTenorPage('reaction funny'),
      fetchPublicGiphyPage('https://giphy.com/explore/reaction', 'Trending GIF', 40),
      fetchPublicGiphyPage('https://giphy.com/trending-gifs', 'Trending GIF', 36),
    ])

    pool = filterSafeGifs(
      deduplicateGifs([
        ...tenorTrending,
        ...giphyTrending,
        ...tenorCelebration,
        ...giphyReaction,
        ...tenorReaction,
        ...CURATED_TRENDING_GIFS,
      ])
    )
  }

  setPoolCache(cacheKey, pool)
  return pool
}

export async function searchGifsServer(params: {
  query: string
  cursor?: string | null
  limit?: number
}): Promise<GifSearchResponse> {
  const rawQuery = (params.query || '').trim()
  const limit = Math.min(Math.max(params.limit ?? GIF_PAGE_SIZE, 1), 48)
  const cursor = (params.cursor || '').trim() || null

  // 1. Жёсткая проверка 18+ ДО обращения ко внешним API
  if (isBlockedGifQuery(rawQuery)) {
    return {
      keyConfigured: true,
      gifs: [],
      results: [],
      next: null,
      nextCursor: null,
      hasMore: false,
      blocked: true,
      message: GIF_SAFETY_MESSAGE,
      query: rawQuery,
    }
  }

  // 2. Умный RU → EN перевод и расширение запроса
  const enhanced = enhanceGifSearchQuery(rawQuery)
  const effectiveQuery = enhanced.primaryQuery
  if (effectiveQuery && isBlockedGifQuery(effectiveQuery)) {
    return {
      keyConfigured: true,
      gifs: [],
      results: [],
      next: null,
      nextCursor: null,
      hasMore: false,
      blocked: true,
      message: GIF_SAFETY_MESSAGE,
      query: rawQuery,
    }
  }

  const klipyKey = process.env.KLIPY_API_KEY?.trim()
  const giphyKey = process.env.GIPHY_API_KEY?.trim()
  const tenorKey = process.env.TENOR_API_KEY?.trim()

  // 3. Официальные провайдеры со строгим contentfilter=high / rating=g и пагинацией
  if (klipyKey) {
    const endpoint = buildProviderEndpoints({
      provider: 'klipy',
      apiKey: klipyKey,
      query: effectiveQuery,
      cursor,
      limit,
      isCyrillic: false,
    })
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(5500) }).catch(() => null)
    if (res?.ok) {
      const json = await res.json()
      const parsed = parseKlipyOrTenorResults(json)
      if (parsed.items.length > 0 || cursor) {
        return {
          keyConfigured: true,
          gifs: parsed.items,
          results: parsed.items,
          next: parsed.nextCursor,
          nextCursor: parsed.nextCursor,
          hasMore: Boolean(parsed.nextCursor),
          blocked: false,
          query: rawQuery,
          effectiveQuery,
        }
      }
    }
  }

  if (giphyKey) {
    const offset = Math.max(0, Number.parseInt(cursor || '0', 10) || 0)
    const endpoint = buildProviderEndpoints({
      provider: 'giphy',
      apiKey: giphyKey,
      query: effectiveQuery,
      cursor: String(offset),
      limit,
      isCyrillic: false,
    })
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(5500) }).catch(() => null)
    if (res?.ok) {
      const json = await res.json()
      const parsed = parseGiphyApiResults(json, offset)
      if (parsed.items.length > 0 || offset > 0) {
        return {
          keyConfigured: true,
          gifs: parsed.items,
          results: parsed.items,
          next: parsed.nextCursor,
          nextCursor: parsed.nextCursor,
          hasMore: Boolean(parsed.nextCursor),
          blocked: false,
          query: rawQuery,
          effectiveQuery,
        }
      }
    }
  }

  if (tenorKey) {
    const endpoint = buildProviderEndpoints({
      provider: 'tenor',
      apiKey: tenorKey,
      query: effectiveQuery,
      cursor,
      limit,
      isCyrillic: false,
    })
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(5500) }).catch(() => null)
    if (res?.ok) {
      const json = await res.json()
      const parsed = parseKlipyOrTenorResults(json)
      if (parsed.items.length > 0 || cursor) {
        return {
          keyConfigured: true,
          gifs: parsed.items,
          results: parsed.items,
          next: parsed.nextCursor,
          nextCursor: parsed.nextCursor,
          hasMore: Boolean(parsed.nextCursor),
          blocked: false,
          query: rawQuery,
          effectiveQuery,
        }
      }
    }
  }

  // 4. Out-of-the-box публичный поиск и тренды (>24 гифок с честной пагинацией по cursor)
  const pool = await buildPublicGifPool(rawQuery)
  const offset = Math.max(0, Number.parseInt(cursor || '0', 10) || 0)
  const pageItems = pool.slice(offset, offset + limit)
  const nextOffset = offset + pageItems.length
  const hasMore = nextOffset < pool.length
  const nextCursor = hasMore ? String(nextOffset) : null

  return {
    keyConfigured: true,
    gifs: pageItems,
    results: pageItems,
    next: nextCursor,
    nextCursor,
    hasMore,
    blocked: false,
    query: rawQuery,
    effectiveQuery,
  }
}
