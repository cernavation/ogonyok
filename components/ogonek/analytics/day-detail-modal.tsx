'use client'

import { ArrowUpRight, Flame, Heart, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { resolvePhotoUrl } from '@/lib/ogonek/photos'
import { formatDateRu, resolveDayScore } from '@/lib/ogonek/stats-2'
import { isRichTextEmpty } from '@/lib/ogonek/rich-text'
import type { Day } from '@/lib/ogonek/types'
import { RichTextContent } from '../rich-text-content'
import { ModalShell } from '../modal-shell'

type Props = {
  day: Day | null
  onClose: () => void
  onOpenPhoto?: (src: string, day: Day) => void
  onOpenInFeed?: (dayId: number) => void
}

export function DayDetailModal({ day, onClose, onOpenPhoto, onOpenInFeed }: Props) {
  const [resolvedPhotos, setResolvedPhotos] = useState<string[]>([])

  const rawPhotos = useMemo(() => {
    if (!day) return []
    const set = new Set<string>()
    if (Array.isArray(day.photos)) {
      day.photos.forEach((p) => {
        if (typeof p === 'string' && p.trim()) set.add(p.trim())
      })
    }
    if (typeof day.media_url === 'string' && day.media_url.trim()) {
      set.add(day.media_url.trim())
    }
    return Array.from(set)
  }, [day])

  useEffect(() => {
    if (rawPhotos.length === 0) {
      setResolvedPhotos([])
      return
    }
    let cancelled = false
    Promise.all(rawPhotos.map((p) => resolvePhotoUrl(p)))
      .then((urls) => {
        if (!cancelled) setResolvedPhotos(urls.filter(Boolean))
      })
      .catch(() => {
        if (!cancelled) setResolvedPhotos([])
      })
    return () => {
      cancelled = true
    }
  }, [rawPhotos])

  if (!day) return null

  const dayScore = resolveDayScore(day)
  const dateLabel = day.dateISO ? formatDateRu(day.dateISO) : `День #${day.id}`
  const prides = (day.prides || []).filter((p) => p?.text && !isRichTextEmpty(p.text) && p.text.trim() !== '—')
  const gratitudes = (day.gratitudes || [])
    .map((g) => (typeof g === 'string' ? g : g?.text || ''))
    .map((t) => t.trim())
    .filter((t) => !isRichTextEmpty(t) && t !== '—')

  return (
    <ModalShell
      title={`День #${day.id}`}
      onClose={onClose}
      modalClassName="!bg-[#060608] !border !border-white/[0.14] !rounded-2xl max-w-lg"
    >
      <div className="flex flex-col gap-4 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <span className="text-[13px] font-medium text-white/60">{dateLabel}</span>
          {dayScore !== null && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#d76737]/15 border border-[#d76737]/40 text-[#d76737] text-[13px] font-bold tabular-nums">
              <Star size={12} className="fill-[#d76737]" />
              {dayScore.toFixed(1)} / 10
            </span>
          )}
        </div>

        {prides.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-[13px] font-bold text-[#d76737] flex items-center gap-1.5">
              <Flame size={14} />
              Гордости дня
            </h4>
            <div className="divide-y divide-white/[0.08] rounded-xl border border-white/[0.1] bg-black">
              {prides.map((p, idx) => {
                const sc = typeof p.score === 'number' && p.score > 0 ? p.score : p.scale
                return (
                  <div key={idx} className="px-3.5 py-3 flex flex-col gap-1.5 w-full min-w-0">
                    <div className="flex items-center justify-between gap-2 w-full min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-white/55 font-mono text-xs font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#d76737]" />
                        <span>#{String(idx + 1).padStart(2, '0')}</span>
                      </span>
                      {typeof sc === 'number' && sc > 0 && (
                        <span className="text-[12px] font-bold text-[#d76737] tabular-nums shrink-0">
                          ★ {sc.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <div className="text-[14px] leading-relaxed text-white w-full min-w-0 break-words">
                      <RichTextContent
                        text={p.text}
                        onImageClick={(src) => onOpenPhoto?.(src, day)}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {gratitudes.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-[13px] font-bold text-rose-400 flex items-center gap-1.5">
              <Heart size={14} className="fill-rose-400" />
              Благодарности
            </h4>
            <div className="divide-y divide-white/[0.08] rounded-xl border border-white/[0.1] bg-black">
              {gratitudes.map((text, idx) => (
                <div key={idx} className="px-3.5 py-3 flex flex-col gap-1.5 w-full min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-white/50 font-mono text-xs font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                    <span>#{String(idx + 1).padStart(2, '0')}</span>
                  </span>
                  <div className="text-[14px] leading-relaxed text-white/90 w-full min-w-0 break-words">
                    <RichTextContent
                      text={text}
                      onImageClick={(src) => onOpenPhoto?.(src, day)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {resolvedPhotos.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-[13px] font-bold text-white/75">Фото дня</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {resolvedPhotos.map((src, idx) => (
                <button
                  key={`${src}-${idx}`}
                  type="button"
                  onClick={() => onOpenPhoto?.(src, day)}
                  className="group relative aspect-square rounded-xl overflow-hidden border border-white/[0.12] bg-black focus:outline-none"
                  aria-label={`Открыть фото ${idx + 1}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={`Фото дня #${day.id}`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
          {onOpenInFeed && (
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenInFeed(day.id)
              }}
              className="min-h-[38px] px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.12] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Показать в ленте</span>
              <ArrowUpRight size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-semibold transition-colors"
          >
            Закрыть
          </button>
        </div>
      </div>
    </ModalShell>
  )
}
