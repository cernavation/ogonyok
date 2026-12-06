'use client'

import { useEffect, useState } from 'react'
import { getSupabase } from '@/lib/supabase/client'
import { BUCKET_OGONYOK_MEDIA, BUCKET_TAG_AVATARS } from '@/lib/supabase/buckets'
import { extractTagSlugsFromTexts } from '@/lib/ogonek/mentions'
import {
  normalizeTagSlug,
  type TagAutocompleteResult,
  type TagUsageScope,
  type WinlogTag,
  type WinlogTagLink,
} from '@/lib/ogonek/tags'

const BATCH_WINDOW_MS = 16
const MAX_BATCH_SIZE = 24
const CACHE_TTL_MS = 3 * 60 * 1000
const UNREGISTERED_TTL_MS = 45 * 1000

type CacheEntry = {
  value: WinlogTag | null
  expiresAt: number
}

const resolvedCache = new Map<string, CacheEntry>()
const inFlightKeys = new Set<string>()
const pendingQueue = new Map<string, { scope: string; slug: string }>()
let flushTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

export const TAGS_UPDATED_EVENT = 'winlog:tags-updated'

function makeCacheKey(scope: string, slug: string): string {
  return `${scope}:${normalizeTagSlug(slug)}`
}

function getFreshEntry(scope: string, slug: string): CacheEntry | undefined {
  const key = makeCacheKey(scope, slug)
  const entry = resolvedCache.get(key)
  if (!entry) return undefined
  if (Date.now() > entry.expiresAt) {
    resolvedCache.delete(key)
    return undefined
  }
  return entry
}

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // ignore listener errors
    }
  }
}

export async function getClientAuthHeaders(): Promise<Record<string, string>> {
  try {
    const supabase = getSupabase()
    if (!supabase) return {}
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

export function seedResolvedTag(tag: WinlogTag, viewerId?: string | null) {
  if (!tag || !tag.slugNormalized) return
  const scope = viewerId || 'anon'
  const key = makeCacheKey(scope, tag.slugNormalized)
  resolvedCache.set(key, {
    value: tag,
    expiresAt: Date.now() + CACHE_TTL_MS,
  })
  // Also seed anon cache when tag is public so immediate renders match
  if (tag.isPublic && scope !== 'anon') {
    resolvedCache.set(makeCacheKey('anon', tag.slugNormalized), {
      value: tag,
      expiresAt: Date.now() + CACHE_TTL_MS,
    })
  }
  notifyListeners()
}

export function invalidateResolvedTag(slug: string, viewerId?: string | null) {
  const clean = normalizeTagSlug(slug)
  if (!clean) return
  if (viewerId) {
    resolvedCache.delete(makeCacheKey(viewerId, clean))
  } else {
    for (const key of resolvedCache.keys()) {
      if (key.endsWith(`:${clean}`)) {
        resolvedCache.delete(key)
      }
    }
  }
  resolvedCache.delete(makeCacheKey('anon', clean))
  notifyListeners()
}

export function invalidateAllResolvedTags() {
  resolvedCache.clear()
  notifyListeners()
}

async function flushBatch() {
  flushTimer = null
  if (pendingQueue.size === 0) return

  const byScope = new Map<string, string[]>()
  for (const [, item] of pendingQueue) {
    const list = byScope.get(item.scope) || []
    list.push(item.slug)
    byScope.set(item.scope, list)
  }
  pendingQueue.clear()

  const authHeaders = await getClientAuthHeaders()

  await Promise.all(
    Array.from(byScope.entries()).map(async ([scope, allSlugs]) => {
      for (let i = 0; i < allSlugs.length; i += MAX_BATCH_SIZE) {
        const chunk = allSlugs.slice(i, i + MAX_BATCH_SIZE)
        try {
          const params = new URLSearchParams({ slugs: chunk.join(',') })
          const res = await fetch(`/api/tags/resolve?${params.toString()}`, {
            method: 'GET',
            headers: authHeaders,
            cache: 'no-store',
          })

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`)
          }

          const payload = (await res.json()) as {
            tags?: Record<string, WinlogTag | null>
          }
          const map = payload?.tags || {}
          for (const slug of chunk) {
            const tag = map[slug] ?? null
            resolvedCache.set(makeCacheKey(scope, slug), {
              value: tag,
              expiresAt: Date.now() + (tag ? CACHE_TTL_MS : UNREGISTERED_TTL_MS),
            })
          }
        } catch {
          for (const slug of chunk) {
            // Do not cache failures permanently
            resolvedCache.set(makeCacheKey(scope, slug), {
              value: null,
              expiresAt: Date.now() + 8_000,
            })
          }
        } finally {
          for (const slug of chunk) {
            inFlightKeys.delete(makeCacheKey(scope, slug))
          }
        }
      }
    }),
  )

  notifyListeners()
}

function enqueueTagLookup(scope: string, slugs: string[]) {
  let added = false
  for (const rawSlug of slugs) {
    const clean = normalizeTagSlug(rawSlug)
    if (!clean) continue
    if (getFreshEntry(scope, clean) !== undefined) continue
    const key = makeCacheKey(scope, clean)
    if (inFlightKeys.has(key) || pendingQueue.has(key)) continue
    inFlightKeys.add(key)
    pendingQueue.set(key, { scope, slug: clean })
    added = true
  }

  if (added && !flushTimer) {
    flushTimer = setTimeout(() => {
      void flushBatch()
    }, BATCH_WINDOW_MS)
  }
}

export function useResolvedTags(
  slugs: string[],
  viewerId?: string | null,
): Record<string, WinlogTag | null | undefined> {
  const scope = viewerId || 'anon'
  const normalizedSlugs = Array.from(
    new Set(slugs.map((s) => normalizeTagSlug(s)).filter(Boolean)),
  )
  const slugsKey = normalizedSlugs.join(',')
  const [, setVersion] = useState(0)

  useEffect(() => {
    const onUpdate = () => setVersion((v) => v + 1)
    listeners.add(onUpdate)
    const onGlobalEvent = () => setVersion((v) => v + 1)
    if (typeof window !== 'undefined') {
      window.addEventListener(TAGS_UPDATED_EVENT, onGlobalEvent)
    }
    return () => {
      listeners.delete(onUpdate)
      if (typeof window !== 'undefined') {
        window.removeEventListener(TAGS_UPDATED_EVENT, onGlobalEvent)
      }
    }
  }, [])

  useEffect(() => {
    if (normalizedSlugs.length === 0) return
    enqueueTagLookup(scope, normalizedSlugs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, slugsKey])

  const out: Record<string, WinlogTag | null | undefined> = {}
  for (const slug of normalizedSlugs) {
    const entry = getFreshEntry(scope, slug)
    if (entry !== undefined) {
      out[slug] = entry.value
    }
  }
  return out
}

export function emitTagsUpdatedEvent() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TAGS_UPDATED_EVENT))
  }
}

export async function fetchTagsAutocomplete(
  query = '',
  signal?: AbortSignal,
): Promise<TagAutocompleteResult> {
  const authHeaders = await getClientAuthHeaders()
  const params = new URLSearchParams()
  if (query.trim()) params.set('q', query.trim())
  const res = await fetch(`/api/tags?${params.toString()}`, {
    method: 'GET',
    headers: authHeaders,
    cache: 'no-store',
    signal,
  })
  if (!res.ok) {
    return { myTags: [], recentTags: [], publicTags: [] }
  }
  const data = (await res.json()) as Partial<TagAutocompleteResult>
  return {
    myTags: Array.isArray(data.myTags) ? data.myTags : [],
    recentTags: Array.isArray(data.recentTags) ? data.recentTags : [],
    publicTags: Array.isArray(data.publicTags) ? data.publicTags : [],
  }
}

export async function checkTagSlugAvailability(
  slug: string,
  excludeId?: string,
  signal?: AbortSignal,
): Promise<{
  available: boolean
  valid: boolean
  reason?: string
  existingOwnerUsername?: string | null
}> {
  const clean = normalizeTagSlug(slug)
  if (!clean) {
    return { available: false, valid: false, reason: 'empty' }
  }
  const authHeaders = await getClientAuthHeaders()
  const params = new URLSearchParams({ slug: clean })
  if (excludeId) params.set('excludeId', excludeId)
  const res = await fetch(`/api/tags/check?${params.toString()}`, {
    method: 'GET',
    headers: authHeaders,
    cache: 'no-store',
    signal,
  })
  if (!res.ok) {
    return { available: false, valid: false, reason: 'error' }
  }
  return (await res.json()) as {
    available: boolean
    valid: boolean
    reason?: string
    existingOwnerUsername?: string | null
  }
}

export type SaveTagPayload = {
  slug: string
  displayName: string
  avatarUrl?: string | null
  description?: string
  location?: string
  links?: WinlogTagLink[]
  isPublic?: boolean
  usageScope?: TagUsageScope
}

export async function createTagClient(
  payload: SaveTagPayload,
  viewerId?: string | null,
): Promise<{ tag: WinlogTag | null; error: string | null }> {
  const authHeaders = await getClientAuthHeaders()
  const res = await fetch('/api/tags', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
  })
  const data = (await res.json().catch(() => ({}))) as { tag?: WinlogTag; error?: string }
  if (!res.ok || !data.tag) {
    return { tag: null, error: data.error || 'Не удалось создать тег' }
  }
  seedResolvedTag(data.tag, viewerId)
  emitTagsUpdatedEvent()
  return { tag: data.tag, error: null }
}

export async function updateTagClient(
  id: string,
  payload: Partial<SaveTagPayload>,
  previousSlug?: string,
  viewerId?: string | null,
): Promise<{ tag: WinlogTag | null; error: string | null }> {
  const authHeaders = await getClientAuthHeaders()
  const res = await fetch(`/api/tags/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
  })
  const data = (await res.json().catch(() => ({}))) as { tag?: WinlogTag; error?: string }
  if (!res.ok || !data.tag) {
    return { tag: null, error: data.error || 'Не удалось обновить тег' }
  }
  if (previousSlug && normalizeTagSlug(previousSlug) !== data.tag.slugNormalized) {
    invalidateResolvedTag(previousSlug, viewerId)
  }
  seedResolvedTag(data.tag, viewerId)
  emitTagsUpdatedEvent()
  return { tag: data.tag, error: null }
}

export async function deleteTagClient(
  id: string,
  slug: string,
  viewerId?: string | null,
): Promise<{ ok: boolean; error: string | null }> {
  const authHeaders = await getClientAuthHeaders()
  const res = await fetch(`/api/tags/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (!res.ok) {
    return { ok: false, error: data.error || 'Не удалось удалить тег' }
  }
  invalidateResolvedTag(slug, viewerId)
  emitTagsUpdatedEvent()
  return { ok: true, error: null }
}

export async function touchTagsInPublishedDay(day: {
  title?: string
  visibility?: string
  groupId?: string | null
  prides?: Array<{ text?: string; visibility?: string } | null | undefined>
  gratitudes?: Array<string | { text?: string; visibility?: string } | null | undefined>
  tags?: string[]
  completed?: string[]
  pride?: string
  note?: string
}): Promise<void> {
  const texts: string[] = []
  const accessibleTexts: string[] = []
  const dayVis = (day.visibility || 'public').toLowerCase()
  const isDayPrivate = dayVis === 'private'

  if (typeof day.title === 'string' && day.title) {
    texts.push(day.title)
    if (!isDayPrivate) accessibleTexts.push(day.title)
  }
  if (Array.isArray(day.prides)) {
    for (const p of day.prides) {
      if (p && typeof p.text === 'string' && p.text) {
        texts.push(p.text)
        const pVis = (p.visibility || dayVis).toLowerCase()
        if (!isDayPrivate && pVis !== 'private') accessibleTexts.push(p.text)
      }
    }
  }
  if (Array.isArray(day.gratitudes)) {
    for (const g of day.gratitudes) {
      if (typeof g === 'string' && g) {
        texts.push(g)
        if (!isDayPrivate) accessibleTexts.push(g)
      } else if (g && typeof g === 'object' && typeof g.text === 'string' && g.text) {
        texts.push(g.text)
        const gVis = (g.visibility || dayVis).toLowerCase()
        if (!isDayPrivate && gVis !== 'private') accessibleTexts.push(g.text)
      }
    }
  }
  if (Array.isArray(day.completed)) texts.push(...day.completed)
  if (typeof day.pride === 'string' && day.pride) texts.push(day.pride)
  if (typeof day.note === 'string' && day.note) texts.push(day.note)

  const slugs = extractTagSlugsFromTexts(texts)
  if (slugs.length === 0) return

  const notifiableSlugs = extractTagSlugsFromTexts(accessibleTexts)

  try {
    const authHeaders = await getClientAuthHeaders()
    if (!authHeaders.Authorization) return
    await fetch('/api/tags/touch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        slugs,
        notifiableSlugs,
        visibility: dayVis,
        groupId: day.groupId || null,
      }),
    })
    emitTagsUpdatedEvent()
  } catch {
    // Non-critical usage tracking
  }
}

async function compressAvatarFile(file: File): Promise<{ blob: Blob; ext: string; mime: string }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { blob: file, ext: 'png', mime: file.type || 'image/png' }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl)
        const targetSize = 256
        const canvas = document.createElement('canvas')
        canvas.width = targetSize
        canvas.height = targetSize
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve({ blob: file, ext: 'png', mime: file.type || 'image/png' })
          return
        }

        // Center-crop square for balanced circle/rounded-square tag avatar
        const minSide = Math.min(img.width, img.height)
        const sx = Math.max(0, (img.width - minSide) / 2)
        const sy = Math.max(0, (img.height - minSide) / 2)
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize)

        canvas.toBlob(
          (webpBlob) => {
            if (webpBlob && webpBlob.size > 0) {
              resolve({ blob: webpBlob, ext: 'webp', mime: 'image/webp' })
              return
            }
            canvas.toBlob(
              (pngBlob) => {
                if (pngBlob && pngBlob.size > 0) {
                  resolve({ blob: pngBlob, ext: 'png', mime: 'image/png' })
                } else {
                  resolve({ blob: file, ext: 'png', mime: file.type || 'image/png' })
                }
              },
              'image/png',
              0.92,
            )
          },
          'image/webp',
          0.9,
        )
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Не удалось прочитать изображение'))
    }
    img.src = objectUrl
  })
}

export async function uploadTagAvatarClient(
  file: File,
  viewerId?: string | null,
): Promise<{ url: string | null; error: string | null }> {
  if (!file || !file.type.startsWith('image/')) {
    return { url: null, error: 'Выбери изображение (PNG, JPG, WebP или GIF)' }
  }
  if (file.size > 10 * 1024 * 1024) {
    return { url: null, error: 'Размер файла не должен превышать 10 МБ' }
  }

  const supabase = getSupabase()
  if (!supabase) {
    return { url: null, error: 'Supabase клиент не инициализирован' }
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession()
    const uid = viewerId || sessionData?.session?.user?.id
    if (!uid) {
      return { url: null, error: 'Нужно войти в аккаунт для загрузки логотипа' }
    }

    const isGif = file.type === 'image/gif'
    const prepared = isGif
      ? { blob: file, ext: 'gif', mime: 'image/gif' }
      : await compressAvatarFile(file)

    const fileName = `tag-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${prepared.ext}`
    const primaryPath = `${uid}/${fileName}`

    const { error: uploadErr } = await supabase.storage
      .from(BUCKET_TAG_AVATARS)
      .upload(primaryPath, prepared.blob, {
        contentType: prepared.mime,
        upsert: true,
        cacheControl: '31536000',
      })

    if (!uploadErr) {
      const { data: pub } = supabase.storage.from(BUCKET_TAG_AVATARS).getPublicUrl(primaryPath)
      if (pub?.publicUrl) {
        return { url: pub.publicUrl, error: null }
      }
    }

    // Fallback to ogonyok-media if tag-avatars upload failed
    const fallbackPath = `tag-avatars/${uid}/${fileName}`
    const { error: fallbackErr } = await supabase.storage
      .from(BUCKET_OGONYOK_MEDIA)
      .upload(fallbackPath, prepared.blob, {
        contentType: prepared.mime,
        upsert: true,
        cacheControl: '31536000',
      })

    if (fallbackErr) {
      return { url: null, error: fallbackErr.message || 'Ошибка загрузки изображения' }
    }

    const { data: pubFallback } = supabase.storage
      .from(BUCKET_OGONYOK_MEDIA)
      .getPublicUrl(fallbackPath)
    return { url: pubFallback?.publicUrl || null, error: null }
  } catch (err) {
    return {
      url: null,
      error: err instanceof Error ? err.message : 'Ошибка загрузки изображения',
    }
  }
}
