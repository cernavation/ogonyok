'use client'

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  getSmartStoryTypography,
  getStoryBackground,
  isLightStoryBackground,
} from '@/lib/ogonek/stories'
import type { StoryCanvasData, StoryCanvasItem } from '@/lib/ogonek/types'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'

const VIRTUAL_W = 360
const VIRTUAL_H = 640

const AMBIENT_PARTICLES: ReadonlyArray<{
  x: number
  y: number
  size: number
  duration: number
  delay: number
  dx: number
  dy: number
}> = [
  { x: 14, y: 20, size: 24, duration: 7.5, delay: 0, dx: 8, dy: -16 },
  { x: 82, y: 25, size: 22, duration: 8.8, delay: -2.1, dx: -10, dy: -14 },
  { x: 22, y: 46, size: 19, duration: 9.2, delay: -4.2, dx: 9, dy: -18 },
  { x: 86, y: 52, size: 26, duration: 7.8, delay: -1.3, dx: -8, dy: -15 },
  { x: 16, y: 74, size: 23, duration: 8.4, delay: -3.5, dx: 10, dy: -14 },
  { x: 78, y: 78, size: 20, duration: 9.5, delay: -5.0, dx: -9, dy: -17 },
  { x: 48, y: 18, size: 18, duration: 8.1, delay: -2.8, dx: 6, dy: -12 },
  { x: 52, y: 82, size: 21, duration: 8.9, delay: -1.7, dx: -6, dy: -15 },
]

function StoryGifCard({ url, alt }: { url: string; alt?: string }) {
  const [useProxy, setUseProxy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setUseProxy(false)
    setFailed(false)
  }, [url])

  const src =
    useProxy && url.startsWith('https://')
      ? `/api/giphy?img=${encodeURIComponent(url)}`
      : url

  if (failed) {
    return (
      <div className="w-[170px] h-[126px] rounded-2xl border border-white/20 bg-black/50 flex items-center justify-center text-xs font-bold text-white/70">
        GIF
      </div>
    )
  }

  return (
    <div className="w-[172px] max-w-[210px] rounded-2xl overflow-hidden border border-white/20 bg-black/40 shadow-[0_14px_34px_rgba(0,0,0,0.65)]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt || 'GIF'}
        referrerPolicy="no-referrer"
        draggable={false}
        className="w-full h-auto max-h-[180px] object-cover block select-none pointer-events-none"
        onError={() => {
          if (!useProxy && url.startsWith('https://')) {
            setUseProxy(true)
          } else {
            setFailed(true)
          }
        }}
      />
    </div>
  )
}

function StoryPhotoLayer({ source }: { source: string }) {
  const resolved = usePhotoUrl(source)
  if (!resolved) return null
  return (
    <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={resolved}
        alt=""
        draggable={false}
        className="w-full h-full object-cover opacity-80"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.16) 44%, rgba(0,0,0,0.74) 100%)',
        }}
      />
    </div>
  )
}

type Props = {
  canvasData: StoryCanvasData
  /** Переопределённые цвета (например, для legacy-слайдов) */
  fromColor?: string
  toColor?: string
  accentColor?: string
  /** Интерактивный режим Студии: drag & drop, магнитная сетка, выделение */
  editable?: boolean
  selectedId?: string | null
  onSelectItem?: (id: string | null) => void
  onChangeItem?: (id: string, patch: Partial<StoryCanvasItem>) => void
  onDeleteItem?: (id: string) => void
  onEditTextItem?: (id: string) => void
  /** Свободное место сверху/снизу внутри виртуального холста */
  topOverlay?: React.ReactNode
  bottomOverlay?: React.ReactNode
  className?: string
}

export function StoryCanvasStage({
  canvasData,
  fromColor,
  toColor,
  accentColor,
  editable = false,
  selectedId = null,
  onSelectItem,
  onChangeItem,
  onDeleteItem,
  onEditTextItem,
  topOverlay,
  bottomOverlay,
  className = '',
}: Props) {
  const outerRef = useRef<HTMLDivElement>(null)
  const [stageScale, setStageScale] = useState(1)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [snapX, setSnapX] = useState(false)
  const [snapY, setSnapY] = useState(false)

  const dragRef = useRef<{
    id: string
    pointerId: number
    startClientX: number
    startClientY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  const updateScale = () => {
    const el = outerRef.current
    if (!el) return
    const w = el.clientWidth
    if (w > 0) {
      setStageScale(w / VIRTUAL_W)
    }
  }

  useLayoutEffect(() => {
    updateScale()
  }, [])

  useEffect(() => {
    const el = outerRef.current
    if (!el) return
    updateScale()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateScale)
      return () => window.removeEventListener('resize', updateScale)
    }
    const ro = new ResizeObserver(updateScale)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const bg = getStoryBackground(canvasData.backgroundId)
  const from = fromColor || bg.from
  const to = toColor || bg.to
  const accent = accentColor || bg.accent
  const isLight = Boolean(canvasData.isLight ?? isLightStoryBackground(canvasData.backgroundId, from))
  const ambientEmojis = canvasData.ambientEmojis ?? []
  const items = [...(canvasData.items ?? [])].sort((a, b) => a.zIndex - b.zIndex)

  const handleItemPointerDown = (e: React.PointerEvent<HTMLDivElement>, item: StoryCanvasItem) => {
    if (!editable) return
    e.stopPropagation()
    onSelectItem?.(item.id)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {}
    dragRef.current = {
      id: item.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.x,
      origY: item.y,
      moved: false,
    }
    setDraggingId(item.id)
  }

  const handleItemPointerMove = (e: React.PointerEvent<HTMLDivElement>, item: StoryCanvasItem) => {
    if (!editable) return
    const d = dragRef.current
    if (!d || d.id !== item.id || d.pointerId !== e.pointerId) return
    e.stopPropagation()

    const dxPx = e.clientX - d.startClientX
    const dyPx = e.clientY - d.startClientY
    if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) {
      d.moved = true
    }

    const effectiveScale = stageScale > 0 ? stageScale : 1
    const rawX = Math.min(94, Math.max(6, d.origX + (dxPx / (VIRTUAL_W * effectiveScale)) * 100))
    const rawY = Math.min(90, Math.max(10, d.origY + (dyPx / (VIRTUAL_H * effectiveScale)) * 100))

    // Магнитная сетка по центру X и Y
    const nearCenterX = Math.abs(rawX - 50) <= 2.4
    const nearCenterY = Math.abs(rawY - 50) <= 2.4
    setSnapX(nearCenterX)
    setSnapY(nearCenterY)

    onChangeItem?.(item.id, {
      x: nearCenterX ? 50 : Math.round(rawX * 10) / 10,
      y: nearCenterY ? 50 : Math.round(rawY * 10) / 10,
    })
  }

  const handleItemPointerUp = (e: React.PointerEvent<HTMLDivElement>, item: StoryCanvasItem) => {
    const d = dragRef.current
    if (!d || d.id !== item.id) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {}
    dragRef.current = null
    setDraggingId(null)
    setSnapX(false)
    setSnapY(false)
  }

  const renderItemContent = (item: StoryCanvasItem) => {
    if (item.type === 'emoji') {
      return (
        <span className="block text-[54px] leading-none select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]">
          {item.emoji || '🔥'}
        </span>
      )
    }

    if (item.type === 'gif' && item.gifUrl) {
      return <StoryGifCard url={item.gifUrl} alt={item.gifAlt} />
    }

    if (item.type === 'widget') {
      if (item.widgetKind === 'day-card') {
        return (
          <div className="w-[272px] rounded-2xl bg-black/70 backdrop-blur-md border border-white/15 px-4 py-3 text-left shadow-xl select-none">
            <div className="text-[12px] font-extrabold text-[#d76737] tracking-wide uppercase">
              {item.widgetTitle || `🔥 День #${item.widgetDayId ?? 1}`}
            </div>
            {item.widgetSubtitle && (
              <div className="mt-1 text-[13px] font-medium text-white/90 leading-snug line-clamp-3">
                {item.widgetSubtitle}
              </div>
            )}
          </div>
        )
      }
      return (
        <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-black/70 backdrop-blur-md border border-[#d76737]/55 px-4 py-2 text-[13.5px] font-extrabold text-white shadow-[0_8px_24px_rgba(0,0,0,0.5)] select-none">
          <span>
            {item.widgetTitle ||
              (item.widgetStreak
                ? `🔥 Серия: ${item.widgetStreak} дн.`
                : `🔥 День #${item.widgetDayId ?? 1}`)}
          </span>
        </div>
      )
    }

    if (item.type === 'text') {
      const text = item.text || ''
      const smart = getSmartStoryTypography(text)
      const backdrop = item.textBackdrop || (smart.recommendGlass ? 'glass' : 'none')
      const styleMode = item.textStyle || 'classic'
      const align = item.textAlign || 'center'

      const isTerracotta = backdrop === 'terracotta'
      const isDarkPill = backdrop === 'dark-pill'
      const isGlass = backdrop === 'glass' || styleMode === 'quote'

      const resolvedColor = isTerracotta
        ? '#000000'
        : item.textColor || (isLight && !isDarkPill && !isGlass ? '#111113' : '#ffffff')

      const backdropClass = isTerracotta
        ? 'bg-[#d76737] text-black rounded-2xl px-4 py-3 shadow-[0_12px_30px_rgba(0,0,0,0.4)]'
        : isDarkPill
          ? 'bg-black/78 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-3 shadow-xl'
          : isGlass
            ? 'bg-black/45 backdrop-blur-md border border-white/15 rounded-2xl p-4 shadow-xl'
            : 'px-2 py-1'

      const fontClass =
        styleMode === 'bold'
          ? 'font-extrabold tracking-tight'
          : styleMode === 'mono'
            ? 'font-mono font-semibold tracking-tight'
            : styleMode === 'quote'
              ? 'font-medium italic'
              : 'font-semibold'

      const alignClass =
        align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center'

      return (
        <div
          className={`${backdropClass} ${fontClass} ${alignClass} whitespace-pre-wrap break-words select-none`}
          style={{
            width: Math.round(((item.widthPct ?? 86) / 100) * VIRTUAL_W),
            fontSize: `${smart.fontSize}px`,
            lineHeight: smart.lineHeight,
            color: resolvedColor,
            textShadow:
              backdrop === 'none' && !isLight ? '0 2px 12px rgba(0,0,0,0.65)' : undefined,
          }}
        >
          {text}
        </div>
      )
    }

    return null
  }

  return (
    <div
      ref={outerRef}
      className={`relative aspect-[9/16] w-full overflow-hidden select-none ${className}`}
      style={{
        background: `linear-gradient(155deg, ${from}, ${to})`,
      }}
      onClick={() => {
        if (editable) onSelectItem?.(null)
      }}
    >
      {/* Виртуальный холст 360x640, масштабируемый 1:1 под любую ширину */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: VIRTUAL_W,
          height: VIRTUAL_H,
          transform: `scale(${stageScale})`,
        }}
      >
        {/* Фото-фон или акцентное свечение */}
        {canvasData.photoUrl ? (
          <StoryPhotoLayer source={canvasData.photoUrl} />
        ) : (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at 76% 8%, ${accent}, transparent 60%)`,
              opacity: isLight ? 0.16 : 0.3,
            }}
          />
        )}

        {/* Летающие эмодзи заднего плана */}
        {ambientEmojis.length > 0 && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
            {AMBIENT_PARTICLES.map((p, idx) => {
              const char = ambientEmojis[idx % ambientEmojis.length]
              return (
                <span
                  key={`${char}-${idx}`}
                  className="story-ambient-particle absolute opacity-[0.24] select-none"
                  style={
                    {
                      left: `${p.x}%`,
                      top: `${p.y}%`,
                      fontSize: `${p.size}px`,
                      animationDuration: `${p.duration}s`,
                      animationDelay: `${p.delay}s`,
                      '--float-dx': `${p.dx}px`,
                      '--float-dy': `${p.dy}px`,
                    } as React.CSSProperties
                  }
                >
                  {char}
                </span>
              )
            })}
          </div>
        )}

        {/* Магнитные направляющие сетки (только при перетаскивании в Студии) */}
        {editable && draggingId && (
          <div className="absolute inset-0 pointer-events-none z-40" aria-hidden="true">
            {snapX && (
              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#d76737] shadow-[0_0_8px_#d76737]" />
            )}
            {snapY && (
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-[#d76737] shadow-[0_0_8px_#d76737]" />
            )}
          </div>
        )}

        {/* Слои конструктора-пазла */}
        <div className="absolute inset-0 z-10">
          {items.map((item) => {
            const isSelected = editable && selectedId === item.id
            return (
              <div
                key={item.id}
                onPointerDown={(e) => handleItemPointerDown(e, item)}
                onPointerMove={(e) => handleItemPointerMove(e, item)}
                onPointerUp={(e) => handleItemPointerUp(e, item)}
                onPointerCancel={(e) => handleItemPointerUp(e, item)}
                onClick={(e) => {
                  if (editable) {
                    e.stopPropagation()
                    onSelectItem?.(item.id)
                  }
                }}
                onDoubleClick={(e) => {
                  if (editable && item.type === 'text') {
                    e.stopPropagation()
                    onEditTextItem?.(item.id)
                  }
                }}
                style={{
                  position: 'absolute',
                  left: `${item.x}%`,
                  top: `${item.y}%`,
                  zIndex: item.zIndex,
                  touchAction: editable ? 'none' : 'auto',
                  transform: `translate(-50%, -50%) rotate(${item.rotation}deg) scale(${item.scale})`,
                }}
                className={`${
                  editable ? 'cursor-grab active:cursor-grabbing pointer-events-auto' : 'pointer-events-none'
                } ${
                  isSelected
                    ? 'ring-2 ring-[#d76737] ring-offset-2 ring-offset-transparent rounded-2xl'
                    : ''
                }`}
              >
                {renderItemContent(item)}

                {isSelected && onDeleteItem && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      onDeleteItem(item.id)
                    }}
                    className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-[#d76737] text-black flex items-center justify-center shadow-lg hover:scale-110 transition-transform z-50 cursor-pointer"
                    aria-label="Удалить элемент"
                  >
                    <X size={13} strokeWidth={3} />
                  </button>
                )}
              </div>
            )
          })}
        </div>

        {/* Опциональные верхний и нижний оверлеи в масштабе 360x640 */}
        {topOverlay}
        {bottomOverlay}
      </div>
    </div>
  )
}
