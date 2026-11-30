import { NextResponse } from 'next/server'
import { checkRateLimit, getClientIp } from '@/lib/server/rate-limit'
import { GIF_PAGE_SIZE, searchGifsServer } from '@/lib/server/gif-service'

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  '.giphy.com',
  'giphy.com',
  '.tenor.com',
  'tenor.com',
  '.klipy.com',
  'klipy.com',
  '.klipycdn.com',
  'klipycdn.com',
]

function isAllowedGifImageUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return ALLOWED_IMAGE_HOST_SUFFIXES.some(
      (suffix) => (suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix)
    )
  } catch {
    return false
  }
}

const PUBLIC_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
}

async function proxyGifImage(imageUrl: string) {
  if (!isAllowedGifImageUrl(imageUrl)) {
    return NextResponse.json({ error: 'Invalid GIF host' }, { status: 400 })
  }

  try {
    const upstream = await fetch(imageUrl, {
      headers: {
        'User-Agent': PUBLIC_HEADERS['User-Agent'],
        Accept: 'image/gif,image/webp,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    })

    if (!upstream.ok) {
      return NextResponse.json({ error: 'Upstream GIF error' }, { status: 502 })
    }

    const contentType = upstream.headers.get('content-type') || 'image/gif'
    if (!contentType.toLowerCase().startsWith('image/')) {
      return NextResponse.json({ error: 'Upstream returned non-image' }, { status: 502 })
    }

    const body = await upstream.arrayBuffer()
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return NextResponse.json({ error: 'GIF proxy fetch failed' }, { status: 502 })
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const imgUrl = searchParams.get('img')?.trim()
  if (imgUrl) {
    return proxyGifImage(imgUrl)
  }

  const ip = getClientIp(request)
  const rateLimit = await checkRateLimit('giphy', ip, 60, 60_000)
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        keyConfigured: true,
        gifs: [],
        results: [],
        next: null,
        nextCursor: null,
        hasMore: false,
        blocked: false,
        error: 'Слишком много запросов GIF. Подождите минуту.',
      },
      { status: 429 }
    )
  }

  try {
    const q = searchParams.get('q')?.trim() || ''
    const cursor =
      searchParams.get('cursor')?.trim() ||
      searchParams.get('pos')?.trim() ||
      searchParams.get('offset')?.trim() ||
      searchParams.get('page')?.trim() ||
      null
    const rawLimit = Number(searchParams.get('limit') || GIF_PAGE_SIZE)
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 48) : GIF_PAGE_SIZE

    const payload = await searchGifsServer({ query: q, cursor, limit })
    return NextResponse.json(payload)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Ошибка загрузки GIF'
    return NextResponse.json(
      {
        keyConfigured: true,
        gifs: [],
        results: [],
        next: null,
        nextCursor: null,
        hasMore: false,
        blocked: false,
        error: message,
      },
      { status: 500 }
    )
  }
}
