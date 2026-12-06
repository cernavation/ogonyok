'use client'

import { Award, ChevronRight } from 'lucide-react'
import { richTextToPlainText } from '@/lib/ogonek/rich-text'
import type { VaultEntry } from '@/lib/ogonek/vault-2'

type Props = {
  items: VaultEntry[]
  onOpenDay: (dayId: number) => void
}

export function HallOfFame({ items, onOpenDay }: Props) {
  if (items.length === 0) return null

  return (
    <section
      data-testid="vault-hall-of-fame"
      className="flex flex-col gap-2.5 min-w-0 max-w-full"
      aria-labelledby="hall-of-fame-title"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="hall-of-fame-title" className="text-[15px] font-bold text-white flex items-center gap-2">
          <Award size={16} className="text-[#d76737] shrink-0" />
          <span>Зал славы</span>
        </h2>
        <span className="text-[13px] text-white/60">Топ-{items.length} победы</span>
      </div>

      {/* Horizontal snap carousel on mobile (no page overflow), 3 columns on desktop */}
      <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible">
        {items.map((item, idx) => (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            data-testid={`hall-of-fame-card-${idx}`}
            onClick={() => {
              if (item.dayId !== null) onOpenDay(item.dayId)
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && item.dayId !== null) {
                e.preventDefault()
                onOpenDay(item.dayId)
              }
            }}
            className="w-[260px] shrink-0 snap-start sm:w-auto sm:shrink rounded-2xl bg-[#060608] border border-white/[0.11] hover:border-[#d76737]/50 p-3.5 flex flex-col justify-between gap-3 cursor-pointer transition-colors min-w-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#d76737]/15 border border-[#d76737]/35 text-[#d76737] text-[13px] font-bold tabular-nums">
                #{idx + 1}
              </span>
              {item.score !== null && (
                <span className="text-[13px] font-bold text-white tabular-nums">
                  ★ {item.score.toFixed(1)}
                </span>
              )}
            </div>

            <p className="text-[14px] font-semibold text-white leading-snug line-clamp-3 break-words">
              {richTextToPlainText(item.text)}
            </p>

            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-white/[0.08] text-[13px] text-white/60">
              <span className="truncate">
                {item.dayId !== null ? `День #${item.dayId}` : item.dateLabel}
              </span>
              <ChevronRight size={14} className="text-white/45 shrink-0" />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
