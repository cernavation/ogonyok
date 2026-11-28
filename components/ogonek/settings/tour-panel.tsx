'use client'

import { Compass, RotateCcw, CheckCircle2 } from 'lucide-react'
import { TOUR_STEPS } from '@/lib/ogonek/tour-data'
import { playClick } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'

type Props = {
  tourCompleted?: boolean
  onStartTour?: () => void
  onNotify?: (msg: string) => void
  soundEnabled?: boolean
}

export function TourPanel({ tourCompleted: propTourCompleted, onStartTour, onNotify, soundEnabled = true }: Props) {
  const { state } = useOgonekStore()
  const tourCompleted = propTourCompleted ?? Boolean(state.profile?.tour_completed || state.profile?.onboarding_completed)

  const handleStart = () => {
    playClick(soundEnabled)
    if (onStartTour) {
      onStartTour()
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ogonek:open-tour'))
      onNotify?.('Обучающий гайд запущен')
    }
  }

  return (
    <div className="p-4 sm:p-5 space-y-4">
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Compass size={16} className="text-[#d76737] shrink-0" />
              <span>Короткий гайд по Winlog (4 шага)</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-1 leading-relaxed">
              Запись дня, приватность каждой записи, несгораемый ритм и поддержка в Чатах.
            </p>
          </div>
          {tourCompleted && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full shrink-0">
              <CheckCircle2 size={12} /> Пройден
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleStart}
          className="mt-4 w-full sm:w-auto h-10 px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <RotateCcw size={14} />
          {tourCompleted ? 'Пройти гайд заново' : 'Начать гайд сейчас'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {TOUR_STEPS.map((s) => (
          <div
            key={s.id}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <div className="text-[11px] font-semibold text-[#d76737] mb-0.5">
              Шаг {s.id}
            </div>
            <div className="text-[13px] font-bold text-[var(--text-primary)]">{s.title}</div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
              {s.description}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
