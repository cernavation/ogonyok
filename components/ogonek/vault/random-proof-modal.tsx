'use client'

import { ChevronRight, RefreshCw, Sparkles, Star } from 'lucide-react'
import { richTextToPlainText } from '@/lib/ogonek/rich-text'
import type { VaultEntry } from '@/lib/ogonek/vault-2'
import { ModalShell } from '../modal-shell'
import { RichTextContent } from '../rich-text-content'
import { VaultPhotoThumb } from './vault-photo-thumb'

type Props = {
  entry: VaultEntry | null
  canReroll: boolean
  onReroll: () => void
  onOpenDay: (dayId: number) => void
  onOpenPhoto: (resolvedUrl: string) => void
  onClose: () => void
}

export function RandomProofModal({
  entry,
  canReroll,
  onReroll,
  onOpenDay,
  onOpenPhoto,
  onClose,
}: Props) {
  if (!entry) return null

  return (
    <ModalShell
      title="Доказательство силы"
      onClose={onClose}
      modalClassName="!bg-[#060608] !border !border-[#d76737]/35 !rounded-2xl max-w-lg"
    >
      <div data-testid="random-proof-modal" className="flex flex-col gap-4 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#d76737]/15 border border-[#d76737]/40 text-[#d76737] text-[13px] font-bold">
            <Sparkles size={13} />
            <span>Напомни, на что ты способен</span>
          </span>

          {entry.score !== null && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] text-white text-[13px] font-bold tabular-nums">
              <Star size={12} className="text-[#d76737] fill-[#d76737]" />
              <span>{entry.score.toFixed(1)}</span>
            </span>
          )}
        </div>

        <div className="rounded-2xl bg-black border border-white/[0.1] p-4 flex flex-col gap-3">
          <div className="text-[16px] sm:text-[17px] font-semibold text-white leading-relaxed break-words">
            <RichTextContent text={entry.text} />
          </div>

          {entry.description && (
            <p className="text-[14px] text-white/65 leading-relaxed break-words">{entry.description}</p>
          )}

          {entry.photos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              {entry.photos.map((photoRef, i) => (
                <VaultPhotoThumb
                  key={`${photoRef}-${i}`}
                  source={photoRef}
                  alt={richTextToPlainText(entry.text)}
                  onOpen={onOpenPhoto}
                  className="aspect-square"
                />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.08] text-[13px] text-white/60">
            <span>{entry.dateLabel}</span>
            {entry.dayId !== null && <span className="font-semibold text-[#d76737]">День #{entry.dayId}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            data-testid="random-proof-reroll-btn"
            disabled={!canReroll}
            onClick={onReroll}
            className="min-h-[40px] px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45"
          >
            <RefreshCw size={14} />
            <span>Другое доказательство</span>
          </button>

          <div className="flex items-center gap-2 ml-auto">
            {entry.dayId !== null && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onOpenDay(entry.dayId!)
                }}
                className="min-h-[40px] px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <span>К дню</span>
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  )
}
