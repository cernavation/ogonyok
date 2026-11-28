'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { TOUR_STEPS } from '@/lib/ogonek/tour-data'
import type { ViewId } from '@/lib/ogonek/types'
import { playClick, playSuccess } from '@/lib/ogonek/sound'

type Props = {
  isOpen: boolean
  onClose: () => void
  onComplete: () => void
  soundEnabled?: boolean
  onRequestComposer?: (open: boolean) => void
  onRequestNavigate?: (view: ViewId) => void
  onRequestDrawer?: (open: boolean) => void
}

type Rect = { x: number; y: number; width: number; height: number }

function findVisibleTourElement(target: string, fallbackTarget?: string): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const selectors = [target, ...(fallbackTarget ? [fallbackTarget] : [])]
  for (const attr of selectors) {
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${attr}"]`))
    for (const el of candidates) {
      const style = window.getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue
      const r = el.getBoundingClientRect()
      if (r.width > 2 && r.height > 2) {
        return el
      }
    }
  }
  return null
}

export function OnboardingTour({
  isOpen,
  onClose,
  onComplete,
  soundEnabled = true,
  onRequestComposer,
  onRequestNavigate,
  onRequestDrawer,
}: Props) {
  const [stepIdx, setStepIdx] = useState(0)
  const [rect, setRect] = useState<Rect | null>(null)
  const [vp, setVp] = useState({ width: 1280, height: 800 })
  const [mounted, setMounted] = useState(false)

  const currentStep = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0]
  const totalSteps = TOUR_STEPS.length
  const isFirst = stepIdx === 0
  const isLast = stepIdx === totalSteps - 1

  const reqComposerRef = useRef(onRequestComposer)
  const reqNavRef = useRef(onRequestNavigate)
  const reqDrawerRef = useRef(onRequestDrawer)
  reqComposerRef.current = onRequestComposer
  reqNavRef.current = onRequestNavigate
  reqDrawerRef.current = onRequestDrawer

  useEffect(() => {
    setMounted(true)
  }, [])

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined' || !isOpen) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    setVp({ width: vw, height: vh })

    const el = findVisibleTourElement(currentStep.target, currentStep.fallbackTarget)
    if (!el) {
      setRect(null)
      return
    }

    const r = el.getBoundingClientRect()
    const padX = currentStep.target === 'composer-pride' ? 14 : 10
    const padY = currentStep.target === 'composer-pride' ? 12 : 8
    const left = Math.max(4, r.left - padX)
    const top = Math.max(4, r.top - padY)
    const right = Math.min(vw - 4, r.right + padX)
    const bottom = Math.min(vh - 4, r.bottom + padY)
    const nextWidth = Math.max(0, right - left)
    const nextHeight = Math.max(0, bottom - top)

    if (nextWidth > 4 && nextHeight > 4) {
      setRect({ x: left, y: top, width: nextWidth, height: nextHeight })
    } else {
      setRect(null)
    }
  }, [isOpen, currentStep.target, currentStep.fallbackTarget])

  useEffect(() => {
    if (!isOpen) return

    reqDrawerRef.current?.(false)
    if (currentStep.requiredView) {
      reqNavRef.current?.(currentStep.requiredView)
    }
    reqComposerRef.current?.(Boolean(currentStep.requiresComposer))

    const timers: number[] = []
    ;[50, 180, 380, 650].forEach((ms) => {
      timers.push(
        window.setTimeout(() => {
          const el = findVisibleTourElement(currentStep.target, currentStep.fallbackTarget)
          if (el && ms <= 180) {
            try {
              el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
            } catch {}
          }
          measureTarget()
        }, ms)
      )
    })

    window.addEventListener('resize', measureTarget)
    window.addEventListener('scroll', measureTarget, true)
    return () => {
      timers.forEach((id) => clearTimeout(id))
      window.removeEventListener('resize', measureTarget)
      window.removeEventListener('scroll', measureTarget, true)
    }
  }, [isOpen, stepIdx, currentStep.requiredView, currentStep.requiresComposer, currentStep.target, currentStep.fallbackTarget, measureTarget])

  const handleCloseClean = useCallback(() => {
    playClick(soundEnabled)
    reqDrawerRef.current?.(false)
    reqComposerRef.current?.(false)
    onClose()
  }, [soundEnabled, onClose])

  const handleCompleteClean = useCallback(() => {
    playSuccess(soundEnabled)
    reqDrawerRef.current?.(false)
    reqComposerRef.current?.(false)
    onComplete()
  }, [soundEnabled, onComplete])

  const handleNext = useCallback(() => {
    if (isLast) {
      handleCompleteClean()
    } else {
      playClick(soundEnabled)
      setStepIdx((prev) => Math.min(totalSteps - 1, prev + 1))
    }
  }, [isLast, totalSteps, soundEnabled, handleCompleteClean])

  const handlePrev = useCallback(() => {
    if (!isFirst) {
      playClick(soundEnabled)
      setStepIdx((prev) => Math.max(0, prev - 1))
    }
  }, [isFirst, soundEnabled])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleCloseClean()
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        handleNext()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        handlePrev()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, handleCloseClean, handleNext, handlePrev])

  if (!isOpen || !mounted || typeof document === 'undefined') return null

  const cardWidth = Math.min(372, vp.width - 24)
  const estCardHeight = currentStep.previewPills ? 228 : 188

  let cardLeft = (vp.width - cardWidth) / 2
  let cardTop = (vp.height - estCardHeight) / 2

  if (rect) {
    const spaceBelow = vp.height - (rect.y + rect.height)
    const spaceAbove = rect.y
    const spaceRight = vp.width - (rect.x + rect.width)
    const spaceLeft = rect.x

    if (spaceBelow >= estCardHeight + 24) {
      cardTop = rect.y + rect.height + 16
      cardLeft = rect.x + rect.width / 2 - cardWidth / 2
    } else if (spaceAbove >= estCardHeight + 24) {
      cardTop = rect.y - estCardHeight - 16
      cardLeft = rect.x + rect.width / 2 - cardWidth / 2
    } else if (spaceRight >= cardWidth + 24) {
      cardLeft = rect.x + rect.width + 16
      cardTop = rect.y + rect.height / 2 - estCardHeight / 2
    } else if (spaceLeft >= cardWidth + 24) {
      cardLeft = rect.x - cardWidth - 16
      cardTop = rect.y + rect.height / 2 - estCardHeight / 2
    } else {
      cardLeft = (vp.width - cardWidth) / 2
      cardTop = Math.max(16, vp.height - estCardHeight - 20)
    }

    cardLeft = Math.max(12, Math.min(vp.width - cardWidth - 12, cardLeft))
    cardTop = Math.max(12, Math.min(vp.height - estCardHeight - 12, cardTop))
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] select-none pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Знакомство с Winlog — шаг ${stepIdx + 1} из ${totalSteps}`}
    >
      {/* Затемнение фона вокруг выделенного элемента */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-none transition-all duration-300"
        aria-hidden="true"
      >
        <defs>
          <mask id="winlog-tour-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.height}
                rx="14"
                ry="14"
                fill="black"
                className="transition-all duration-300 ease-out"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0, 0, 0, 0.78)"
          mask="url(#winlog-tour-mask)"
        />
      </svg>

      {/* Подсветка выделенного элемента фирменным #d76737 без обрезания */}
      {rect && (
        <div
          className="fixed pointer-events-none rounded-[14px] border-2 border-[#d76737] shadow-[0_0_24px_rgba(215,103,55,0.28)] transition-all duration-300 ease-out"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      {/* Перехватчик клика по фону */}
      <div className="fixed inset-0" onClick={handleCloseClean} aria-hidden="true" />

      {/* Чистая карточка гайда: pure black #08080a + border-white/[0.14] */}
      <div
        data-tour-bubble="true"
        data-keep-dark="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          left: cardLeft,
          top: cardTop,
          width: cardWidth,
        }}
        className="fixed z-[9995] rounded-2xl bg-[#08080a] border border-white/[0.14] shadow-[0_24px_80px_rgba(0,0,0,0.95)] p-5 text-white transition-all duration-300 ease-out"
      >
        {/* Верхняя строка: индикатор шага и кнопка закрытия */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
              Шаг {stepIdx + 1} из {totalSteps}
            </span>
            <div className="flex items-center gap-1" aria-hidden="true">
              {TOUR_STEPS.map((s, idx) => (
                <span
                  key={s.id}
                  className={`h-1 rounded-full transition-all ${
                    idx === stepIdx
                      ? 'w-5 bg-[#d76737]'
                      : idx < stepIdx
                      ? 'w-2 bg-white/40'
                      : 'w-2 bg-white/15'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseClean}
            className="w-7 h-7 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            title="Закрыть гайд"
            aria-label="Закрыть гайд"
          >
            <X size={15} />
          </button>
        </div>

        <h3 className="text-[16px] font-bold text-white leading-snug mb-1.5">
          {currentStep.title}
        </h3>
        <p className="text-[13px] text-white/70 leading-relaxed">
          {currentStep.description}
        </p>

        {/* Наглядный переключатель аудитории для шага приватности */}
        {currentStep.previewPills && currentStep.previewPills.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {currentStep.previewPills.map((pill, i) => (
              <span
                key={pill}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  i === 0
                    ? 'bg-[#d76737] text-black border-[#d76737]'
                    : 'bg-white/[0.05] text-white/75 border-white/[0.12]'
                }`}
              >
                {pill}
              </span>
            ))}
          </div>
        )}

        {/* Навигация */}
        <div className="mt-5 flex items-center justify-between gap-2 pt-3 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={handleCloseClean}
            className="text-[12px] font-medium text-white/45 hover:text-white/80 transition-colors px-1 py-1 cursor-pointer"
          >
            Пропустить
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={handlePrev}
                className="h-9 px-3.5 rounded-full border border-white/[0.14] text-white/80 hover:text-white hover:bg-white/[0.06] text-[12px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <ArrowLeft size={13} /> Назад
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={handleCompleteClean}
                className="h-9 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                Начать путь →
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNext}
                className="h-9 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Далее</span>
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
