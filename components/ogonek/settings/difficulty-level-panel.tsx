'use client'

import React from 'react'
import { Check, Flame, Lock, Sparkles } from 'lucide-react'
import {
  canChangeLevel,
  LEVEL_COOLDOWN_DAYS,
  LEVEL_EARLY_CHANGES_LIMIT,
} from '@/lib/ogonek/diary-engine'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'

const LEVELS = [
  { level: 1, label: '1 · Легко', hint: '1 гордость и 1 благодарность' },
  { level: 2, label: '2 · Уверенно', hint: '2 гордости и 2 благодарности' },
  { level: 3, label: '3 · Баланс', hint: '3 гордости и 3 благодарности' },
  { level: 4, label: '4 · Профи', hint: '4 гордости и 4 благодарности' },
  { level: 5, label: '5 · Максимум', hint: '5 гордостей и 5 благодарностей' },
]

type Props = {
  currentLevel: number
  levelChangedAtISO?: string | null
  levelChangesUsed?: number
  soundEnabled?: boolean
  onNotify: (message: string) => void
}

export function DifficultyLevelPanel({
  currentLevel,
  levelChangedAtISO,
  levelChangesUsed = 0,
  soundEnabled = true,
  onNotify,
}: Props) {
  const { setDifficultyLevel } = useOgonekStore()
  const check = canChangeLevel(levelChangedAtISO, levelChangesUsed)

  const handleSelect = (lvl: number) => {
    if (lvl === currentLevel) return
    if (!check.allowed) {
      playClick(soundEnabled)
      onNotify(`Досрочные смены использованы. Новая смена доступна через ${check.daysLeft} дн.`)
      return
    }
    playSuccess(soundEnabled)
    setDifficultyLevel(lvl)
    onNotify(`Дневной темп обновлён: ${lvl} ${lvl === 1 ? 'запись' : lvl < 5 ? 'записи' : 'записей'} в день`)
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Flame size={15} className="text-[#d76737]" />
            <span>Дневной темп (1–5)</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
            Сколько гордостей и благодарностей в день закрывают твои сутки.
          </p>
        </div>

        {check.isEarlyWindow ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#d76737]/15 text-[#d76737] border border-[#d76737]/30 shrink-0">
            <Sparkles size={11} />
            Досрочных смен осталось: {check.earlyChangesLeft} из {LEVEL_EARLY_CHANGES_LIMIT}
          </span>
        ) : check.allowed ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/25 shrink-0">
            Смена раз в {LEVEL_COOLDOWN_DAYS} дней · доступна
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)] shrink-0">
            <Lock size={11} />
            Доступно через {check.daysLeft} дн.
          </span>
        )}
      </div>

      {!check.isEarlyWindow && (
        <p className="text-[11px] text-[var(--text-secondary)]">
          {check.allowed
            ? `Первые ${LEVEL_EARLY_CHANGES_LIMIT} смены использованы. Далее смена темпа доступна раз в ${LEVEL_COOLDOWN_DAYS} дней.`
            : `Первые ${LEVEL_EARLY_CHANGES_LIMIT} досрочных смен использованы. Следующее изменение темпа откроется через ${check.daysLeft} дн.`}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {LEVELS.map((item) => {
          const isCurrent = currentLevel === item.level
          const disabled = !check.allowed && !isCurrent
          return (
            <button
              key={item.level}
              type="button"
              disabled={disabled}
              onClick={() => handleSelect(item.level)}
              className={`flex flex-col items-start gap-1 p-3 rounded-xl border text-left transition-all ${
                isCurrent
                  ? 'bg-[#d76737] border-[#d76737] text-black shadow-sm cursor-default'
                  : disabled
                  ? 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)] opacity-55 cursor-not-allowed'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer'
              }`}
            >
              <div className="w-full flex items-center justify-between gap-1">
                <span className="text-[13px] font-bold">{item.label}</span>
                {isCurrent && <Check size={14} className="shrink-0 text-black" strokeWidth={2.6} />}
              </div>
              <span
                className={`text-[11px] leading-snug ${
                  isCurrent ? 'text-black/80 font-medium' : 'text-[var(--text-secondary)]'
                }`}
              >
                {item.hint}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
