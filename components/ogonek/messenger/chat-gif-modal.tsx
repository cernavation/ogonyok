'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Loader2, Search, ShieldAlert, Sparkles, X } from 'lucide-react'
import { playClick } from '@/lib/ogonek/sound'
import { GIF_CATEGORIES } from '@/lib/ogonek/gif-query-enhancer'
import { GIF_SAFETY_MESSAGE, isBlockedGifQuery } from '@/lib/ogonek/gif-safety'

type GifItem = {
  id: string
  title: string
  url: string
  previewUrl: string
}

type GifTileStage = 'preview' | 'full' | 'proxy' | 'broken'

function GifTile({
  gif,
  onSelect,
}: {
  gif: GifItem
  onSelect: () => void
}) {
  const [stage, setStage] = useState<GifTileStage>('preview')
  const [loaded, setLoaded] = useState(false)

  if (stage === 'broken') return null

  const primary = gif.previewUrl || gif.url
  const src =
    stage === 'preview'
      ? primary
      : stage === 'full'
        ? gif.url || primary
        : `/api/giphy?img=${encodeURIComponent(primary)}`

  return (
    <button
      type="button"
      onClick={onSelect}
      className="relative aspect-square rounded-xl overflow-hidden bg-[#0a0a0d] border border-white/[0.08] hover:border-[#d76737]/60 hover:scale-[1.02] transition-all group cursor-pointer"
      aria-label={gif.title || 'Выбрать GIF'}
    >
      {!loaded && <div className="absolute inset-0 animate-pulse bg-white/[0.05]" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={gif.title}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`w-full h-full object-cover transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false)
          setStage((prev) => {
            if (prev === 'preview' && gif.url && gif.url !== primary) return 'full'
            if (prev === 'preview' || prev === 'full') return 'proxy'
            return 'broken'
          })
        }}
      />
    </button>
  )
}

type Props = {
  onSelectGif: (gifUrl: string) => void
  onClose: () => void
  soundEnabled?: boolean
}

export function ChatGifModal({ onSelectGif, onClose, soundEnabled = true }: Props) {
  const [query, setQuery] = useState('')
  const [activeCategoryId, setActiveCategoryId] = useState<string>('trending')
  const [gifs, setGifs] = useState<GifItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [safetyMessage, setSafetyMessage] = useState<string>(GIF_SAFETY_MESSAGE)
  const [keyConfigured, setKeyConfigured] = useState(true)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const requestSeqRef = useRef(0)

  // Активный поисковый запрос: ручной ввод имеет приоритет над выбранной категорией
  const trimmedInput = query.trim()
  const activeCategory = GIF_CATEGORIES.find((c) => c.id === activeCategoryId)
  const effectiveSearchQuery = trimmedInput || activeCategory?.query || ''

  const fetchPage = useCallback(
    async (searchQuery: string, cursor: string | null, append: boolean) => {
      const seq = ++requestSeqRef.current

      if (searchQuery && isBlockedGifQuery(searchQuery)) {
        setBlocked(true)
        setSafetyMessage(GIF_SAFETY_MESSAGE)
        setGifs([])
        setNextCursor(null)
        setHasMore(false)
        setLoading(false)
        setLoadingMore(false)
        return
      }

      if (append) {
        setLoadingMore(true)
      } else {
        setLoading(true)
        setBlocked(false)
      }

      try {
        const params = new URLSearchParams()
        if (searchQuery) params.set('q', searchQuery)
        if (cursor) params.set('cursor', cursor)
        params.set('limit', '24')

        const res = await fetch(`/api/giphy?${params.toString()}`)
        const data = await res.json()
        if (requestSeqRef.current !== seq) return

        setKeyConfigured(data.keyConfigured !== false)

        if (data.blocked) {
          setBlocked(true)
          setSafetyMessage(data.message || GIF_SAFETY_MESSAGE)
          setGifs([])
          setNextCursor(null)
          setHasMore(false)
          return
        }

        const incoming: GifItem[] = Array.isArray(data.gifs)
          ? data.gifs
          : Array.isArray(data.results)
            ? data.results
            : []

        setBlocked(false)
        setGifs((prev) => {
          if (!append) return incoming
          const seen = new Set(prev.map((item) => item.id))
          return [...prev, ...incoming.filter((item) => item?.id && !seen.has(item.id))]
        })

        const resolvedNext = data.nextCursor ?? data.next ?? null
        setNextCursor(resolvedNext ? String(resolvedNext) : null)
        setHasMore(Boolean(data.hasMore && resolvedNext))
      } catch {
        if (requestSeqRef.current !== seq) return
        if (!append) {
          setKeyConfigured(false)
          setGifs([])
          setNextCursor(null)
          setHasMore(false)
        }
      } finally {
        if (requestSeqRef.current === seq) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    []
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPage(effectiveSearchQuery, null, false)
    }, trimmedInput ? 300 : 0)

    return () => clearTimeout(timer)
  }, [effectiveSearchQuery, trimmedInput, fetchPage])

  const handleLoadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore || !nextCursor || blocked) return
    void fetchPage(effectiveSearchQuery, nextCursor, true)
  }, [loading, loadingMore, hasMore, nextCursor, blocked, fetchPage, effectiveSearchQuery])

  // Бесконечная автодогрузка при прокрутке к нижней границе сетки
  useEffect(() => {
    const root = scrollContainerRef.current
    const target = sentinelRef.current
    if (!root || !target || !hasMore || loading || loadingMore || blocked) return
    if (typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          handleLoadMore()
        }
      },
      { root, rootMargin: '120px' }
    )

    observer.observe(target)
    return () => observer.disconnect()
  }, [hasMore, loading, loadingMore, blocked, handleLoadMore])

  const handlePickCategory = (catId: string) => {
    playClick(soundEnabled)
    setActiveCategoryId(catId)
    if (trimmedInput) {
      setQuery('')
    }
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0
    }
  }

  return (
    <div
      data-testid="gif-picker-modal"
      className="fixed inset-0 z-[140] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.15 }}
        className="relative w-full max-w-lg rounded-3xl border border-white/[0.08] bg-[#060608] p-4 shadow-2xl flex flex-col h-[560px] max-h-[88vh]"
      >
        {/* Шапка модалки */}
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xl" aria-hidden="true">🎬</span>
            <h3 className="text-base font-bold text-white truncate">Поиск GIF-анимаций</h3>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0a0a0d] border border-white/[0.08] text-white/60">
              Safe G
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        {/* Строка поиска */}
        <div className="relative mt-3 mb-2.5">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/45" />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск GIF (мемы, бег, победа, огонь)..."
            aria-label="Поиск GIF-анимаций"
            className={`w-full h-10 rounded-full border border-white/[0.08] bg-[#0a0a0d] pl-10 ${
              query ? 'pr-9' : 'pr-4'
            } text-xs text-white placeholder:text-white/40 outline-none focus:border-[#d76737]`}
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Очистить поиск GIF"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Быстрые категории-чипы */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5 shrink-0"
          role="tablist"
          aria-label="Категории GIF"
        >
          {GIF_CATEGORIES.map((cat) => {
            const isActive = !trimmedInput && activeCategoryId === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handlePickCategory(cat.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all shrink-0 cursor-pointer border ${
                  isActive
                    ? 'bg-[#d76737] text-black border-[#d76737]'
                    : 'bg-[#0a0a0d] text-white/75 border-white/[0.08] hover:text-white hover:border-white/20'
                }`}
              >
                {cat.label}
              </button>
            )
          })}
        </div>

        {/* Сетка GIF */}
        <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
          {blocked ? (
            <div
              data-testid="gif-safety-blocked"
              className="h-full flex items-center justify-center p-4"
            >
              <div className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#0a0a0d] p-6 text-center">
                <div className="w-11 h-11 rounded-full bg-[#d76737]/15 border border-[#d76737]/30 flex items-center justify-center mx-auto mb-3">
                  <ShieldAlert size={20} className="text-[#d76737]" />
                </div>
                <p className="text-sm font-bold text-white leading-snug">
                  {safetyMessage}
                </p>
                <p className="text-xs text-white/50 mt-1.5">
                  Попробуй поиск по спорту, победам, эмоциям или мемам
                </p>
              </div>
            </div>
          ) : !keyConfigured ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center text-white/60">
              <Sparkles size={36} className="text-[#d76737] mb-2" />
              <p className="text-sm font-bold text-white mb-1">Поиск GIF временно недоступен</p>
              <p className="text-xs text-white/55 max-w-xs leading-relaxed">
                Проверьте подключение к сети или настройки{' '}
                <code className="bg-white/10 px-1.5 py-0.5 rounded text-white">GIPHY_API_KEY</code> /{' '}
                <code className="bg-white/10 px-1.5 py-0.5 rounded text-white">KLIPY_API_KEY</code>.
              </p>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-1">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-square rounded-xl bg-[#0a0a0d] border border-white/[0.08] animate-pulse"
                />
              ))}
            </div>
          ) : gifs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-white/55 p-6 text-center">
              Ничего не найдено по запросу «{trimmedInput || activeCategory?.label}»
            </div>
          ) : (
            <div className="flex flex-col gap-3 pb-2">
              <div data-testid="gif-results-grid" className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-1">
                {gifs.map((g) => (
                  <GifTile
                    key={g.id}
                    gif={g}
                    onSelect={() => {
                      playClick(soundEnabled)
                      onSelectGif(g.url)
                      onClose()
                    }}
                  />
                ))}
              </div>

              {/* Сентинел бесконечной прокрутки + кнопка «Загрузить ещё» */}
              <div ref={sentinelRef} className="flex items-center justify-center pt-1 pb-2">
                {loadingMore ? (
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0a0a0d] border border-white/[0.08] text-xs font-medium text-white/75">
                    <Loader2 size={14} className="animate-spin text-[#d76737]" />
                    <span>Загрузка ещё GIF...</span>
                  </div>
                ) : hasMore ? (
                  <button
                    type="button"
                    data-testid="gif-load-more-btn"
                    onClick={handleLoadMore}
                    className="min-h-[36px] px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-xs font-bold transition-colors cursor-pointer"
                  >
                    Загрузить ещё
                  </button>
                ) : (
                  <span className="text-[11px] text-white/40">Показаны все найденные GIF</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Нижняя строка */}
        <div className="pt-2.5 pb-0.5 border-t border-white/[0.08] flex items-center justify-between text-[11px] text-white/55 shrink-0">
          <span className="flex items-center gap-1.5 font-medium truncate">
            <span className="inline-block w-2 h-2 rounded-full bg-[#d76737] shrink-0" />
            <span className="truncate">
              {blocked
                ? 'Фильтр безопасности 18+'
                : trimmedInput
                  ? `Результаты: «${trimmedInput}»`
                  : activeCategory?.label || 'Популярные GIF'}
            </span>
          </span>
          {!blocked && gifs.length > 0 && (
            <span data-testid="gif-count-badge" className="text-[11px] text-white/60 tabular-nums shrink-0">
              Найдено: {gifs.length}
            </span>
          )}
        </div>
      </motion.div>
    </div>
  )
}
