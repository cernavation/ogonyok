'use client'

import { Download, Loader2, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { savePhoto, uploadDayPhotoToStorage } from '@/lib/ogonek/photos'
import {
  downloadRecapCard,
  exportRecapCardBlob,
  renderRecapCanvas,
  type RecapFormatId,
} from '@/lib/ogonek/recap-export'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { buildRecapSummary, type RecapPeriodId } from '@/lib/ogonek/stats-2'
import type { Day, MyStory } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { ModalShell } from '../modal-shell'

type Props = {
  days: Day[]
  streak: number
  onClose: () => void
  onNotify?: (message: string) => void
  soundEnabled?: boolean
}

const FORMAT_OPTIONS: Array<{ id: RecapFormatId; label: string }> = [
  { id: '9:16', label: '9:16 для Сторис' },
  { id: '4:5', label: '4:5 для поста' },
]

const PERIOD_OPTIONS: Array<{ id: RecapPeriodId; label: string }> = [
  { id: 'week', label: 'Эта неделя' },
  { id: 'month', label: 'Этот месяц' },
  { id: 'all', label: 'Всё время' },
]

export function RecapModal({ days, streak, onClose, onNotify, soundEnabled = true }: Props) {
  const { state, currentUser, postMyStory } = useOgonekStore()
  const [format, setFormat] = useState<RecapFormatId>('9:16')
  const [recapPeriod, setRecapPeriod] = useState<RecapPeriodId>('week')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [rendering, setRendering] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [publishing, setPublishing] = useState(false)

  const displayName =
    currentUser?.displayName || state.profile?.displayName || state.profile?.username || 'Участник Winlog'
  const username = currentUser?.username || state.profile?.username || 'winlog'
  const avatarUrl = currentUser?.avatarImage || state.profile?.avatarImage || null
  const avatarColor = state.profile?.avatarColor || '#d76737'
  const verified = state.profile?.verified === true

  const recap = useMemo(() => buildRecapSummary(days, streak, recapPeriod), [days, streak, recapPeriod])

  useEffect(() => {
    let cancelled = false
    setRendering(true)

    renderRecapCanvas({
      displayName,
      username,
      avatarUrl,
      avatarColor,
      verified,
      recap,
      format,
    })
      .then((canvas) => {
        if (cancelled) return
        setPreviewUrl(canvas.toDataURL('image/png'))
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null)
      })
      .finally(() => {
        if (!cancelled) setRendering(false)
      })

    return () => {
      cancelled = true
    }
  }, [displayName, username, avatarUrl, avatarColor, verified, recap, format])

  const handleDownload = async () => {
    playClick(soundEnabled)
    setDownloading(true)
    try {
      await downloadRecapCard({
        displayName,
        username,
        avatarUrl,
        avatarColor,
        verified,
        recap,
        format,
      })
      playSuccess(soundEnabled)
      onNotify?.('Карточка итогов скачана в PNG 📸')
    } catch {
      onNotify?.('Не удалось экспортировать карточку')
    } finally {
      setDownloading(false)
    }
  }

  const handlePublishStory = async () => {
    playClick(soundEnabled)
    setPublishing(true)
    try {
      // Story frame uses 9:16 card image as backdrop
      const blob = await exportRecapCardBlob({
        displayName,
        username,
        avatarUrl,
        avatarColor,
        verified,
        recap,
        format: '9:16',
      })

      let photoRef: string | null = null
      const activeId = state.auth?.activeAccountId
      if (activeId && !activeId.startsWith('anon-') && !activeId.startsWith('acct-guest')) {
        const uploaded = await uploadDayPhotoToStorage(blob, `winlog-recap-${Date.now()}.png`).catch(() => ({
          ok: false as const,
          url: undefined,
        }))
        if (uploaded.ok && uploaded.url) {
          photoRef = uploaded.url
        }
      }
      if (!photoRef) {
        photoRef = await savePhoto(blob)
      }

      const now = new Date()
      const expiresAt = new Date(now.getTime() + 24 * 3600 * 1000).toISOString()
      const avgPart = recap.avgScore !== null ? ` · ★ ${recap.avgScore.toFixed(1)}` : ''
      const story: MyStory = {
        id: `my-story-recap-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        createdAtISO: now.toISOString(),
        expires_at: expiresAt,
        expiresAtISO: expiresAt,
        emoji: '🔥',
        kicker: recap.kicker,
        headline: `${recap.closedDaysLabel}${avgPart}`,
        detail: recap.topPride?.text
          ? recap.topPride.text.slice(0, 180)
          : `${recap.rangeLabel} · Стрик ${recap.streak} дн.`,
        from: '#060608',
        to: '#120a07',
        accent: '#d76737',
        sourceDayId: recap.topPride?.dayId ?? null,
        photo: photoRef,
        visibility: 'public',
      }

      postMyStory(story)
      playSuccess(soundEnabled)
      onNotify?.('Итоги опубликованы в Сторис Winlog ✨')
      onClose()
    } catch {
      onNotify?.('Не удалось опубликовать итоги в Сторис')
    } finally {
      setPublishing(false)
    }
  }

  return (
    <ModalShell
      title="Карточка итогов Winlog"
      onClose={onClose}
      modalClassName="!bg-[#060608] !border !border-white/[0.14] !rounded-2xl max-w-xl"
    >
      <div data-testid="recap-modal-content" className="flex flex-col gap-4 pt-1">
        {/* Format & Period controls */}
        <div className="flex flex-col gap-2">
          <div
            className="w-full flex rounded-full bg-[#0a0a0c] border border-white/[0.12] p-1 gap-1"
            role="tablist"
            aria-label="Формат карточки"
          >
            {FORMAT_OPTIONS.map((opt) => {
              const active = format === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    playClick(soundEnabled)
                    setFormat(opt.id)
                  }}
                  className={`flex-1 min-h-[34px] px-3 rounded-full text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    active ? 'bg-[#d76737] text-black' : 'text-white/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <div
            className="w-full flex rounded-full bg-[#0a0a0c] border border-white/[0.12] p-1 gap-1"
            role="tablist"
            aria-label="Период итогов"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = recapPeriod === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    playClick(soundEnabled)
                    setRecapPeriod(opt.id)
                  }}
                  className={`flex-1 min-h-[34px] px-2.5 rounded-full text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    active ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Live Canvas PNG Preview */}
        <div className="flex items-center justify-center rounded-2xl bg-black border border-white/[0.08] p-3 sm:p-4">
          <div
            className={`relative w-full overflow-hidden rounded-2xl border border-white/[0.12] bg-[#060608] flex items-center justify-center ${
              format === '9:16'
                ? 'aspect-[9/16] max-h-[420px] max-w-[236px]'
                : 'aspect-[4/5] max-h-[400px] max-w-[320px]'
            }`}
          >
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="Предпросмотр карточки итогов Winlog"
                data-testid="recap-preview-image"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-white/60 text-[13px]">
                <Loader2 size={20} className="animate-spin text-[#d76737]" />
                <span>Собираю карточку…</span>
              </div>
            )}

            {rendering && previewUrl && (
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                <Loader2 size={20} className="animate-spin text-[#d76737]" />
              </div>
            )}
          </div>
        </div>

        {/* Primary Export Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="recap-download-png-btn"
            disabled={downloading || publishing}
            onClick={handleDownload}
            className="min-h-[44px] px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span>Скачать PNG</span>
          </button>

          <button
            type="button"
            data-testid="recap-publish-story-btn"
            disabled={publishing || downloading}
            onClick={handlePublishStory}
            className="min-h-[44px] px-4 py-2 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {publishing ? <Loader2 size={16} className="animate-spin shrink-0" /> : <Sparkles size={16} className="shrink-0" />}
            <span>Опубликовать в Сторис Winlog</span>
          </button>
        </div>
      </div>
    </ModalShell>
  )
}
