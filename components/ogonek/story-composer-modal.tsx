'use client'

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Film,
  Flame,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  Palette,
  Pencil,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'
import { getInitials } from '@/lib/ogonek/initials'
import { savePhoto, uploadDayPhotoToStorage } from '@/lib/ogonek/photos'
import { compressToWebP } from '@/lib/ogonek/profile-media-service'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import {
  buildCanvasDataFromSlide,
  extractPrimaryTextFromCanvas,
  formatStoryAge,
  getSmartStoryTypography,
  getStoryBackground,
  MAX_STORY_TEXT_LENGTH,
  STORY_STUDIO_BACKGROUNDS,
  type StoryTemplateContext,
} from '@/lib/ogonek/stories'
import {
  getGratitudeText,
  type Day,
  type MyStory,
  type StoryCanvasData,
  type StoryCanvasItem,
  type StoryTextAlign,
  type StoryTextBackdrop,
  type StoryTextStyle,
  type VisibilityLevel,
} from '@/lib/ogonek/types'
import { ChatEmojiPicker } from './messenger/chat-emoji-picker'
import { ChatGifModal } from './messenger/chat-gif-modal'
import { StoryCanvasStage } from './story-canvas-stage'
import { UserAvatar, VerifiedBadge } from './ui'

type Props = {
  context: StoryTemplateContext
  myStories: MyStory[]
  myDays?: Day[]
  editingStory?: MyStory | null
  myAvatarSrc: string | null
  displayName: string
  username: string
  verified?: boolean
  onPublish: (story: MyStory) => void
  onUpdate?: (story: MyStory) => void
  onDelete: (id: string) => void
  onClose: () => void
  onNotify: (message: string) => void
  soundEnabled?: boolean
}

type StudioTab = 'puzzle' | 'backdrop' | 'days' | 'settings'
type MobileSheet = 'none' | 'text' | 'emoji' | 'backdrop' | 'more'

const LIFETIME_OPTIONS: Array<{ hours: 12 | 24 | 48; label: string }> = [
  { hours: 12, label: '12ч' },
  { hours: 24, label: '24ч' },
  { hours: 48, label: '48ч' },
]

const TEXT_COLORS = ['#ffffff', '#000000', '#d76737', '#ffd76a', '#66ffd9', '#c084fc'] as const
const AMBIENT_QUICK_EMOJIS = ['🔥', '✨', '🚀', '💪', '⚡', '❤️', '🎯', '🌙'] as const

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function buildInitialCanvasForNewStory(context: StoryTemplateContext): StoryCanvasData {
  const initialText =
    context.latestTitle && context.latestTitle !== 'Новый день силы'
      ? context.latestTitle.slice(0, MAX_STORY_TEXT_LENGTH)
      : 'Держим огонь в Winlog 🔥'
  const smart = getSmartStoryTypography(initialText)
  return {
    version: 1,
    backgroundId: 'winlog-terracotta',
    photoUrl: null,
    ambientEmojis: [],
    isLight: false,
    items: [
      {
        id: 'init-widget',
        type: 'widget',
        x: 50,
        y: 25,
        scale: 1,
        rotation: 0,
        zIndex: 1,
        widgetKind: 'streak',
        widgetTitle: `🔥 Серия: ${Math.max(context.streak, 1)} дн.`,
        widgetStreak: context.streak,
      },
      {
        id: 'init-text',
        type: 'text',
        x: 50,
        y: 52,
        scale: 1,
        rotation: 0,
        zIndex: 2,
        text: initialText,
        textStyle: smart.tier === 'long' ? 'quote' : 'bold',
        textAlign: 'center',
        textColor: '#ffffff',
        textBackdrop: smart.recommendGlass ? 'glass' : 'none',
        widthPct: 86,
      },
    ],
  }
}

function useAspectFitBox(
  containerRef: React.RefObject<HTMLDivElement | null>,
  deps: unknown[]
) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)

  const measure = () => {
    const el = containerRef.current
    if (!el) return
    const availW = el.clientWidth
    const availH = el.clientHeight
    if (availW <= 0 || availH <= 0) return
    const widthFromHeight = availH * (9 / 16)
    const width = Math.max(120, Math.floor(Math.min(availW, widthFromHeight)))
    const height = Math.max(213, Math.floor(width * (16 / 9)))
    setBox((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height }
    )
  }

  useLayoutEffect(() => {
    measure()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return box
}

export function StoryComposerModal({
  context,
  myStories,
  myDays = [],
  editingStory = null,
  myAvatarSrc,
  displayName,
  username,
  verified = false,
  onPublish,
  onUpdate,
  onDelete,
  onClose,
  onNotify,
  soundEnabled = true,
}: Props) {
  useBodyScrollLock(true)

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  )
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 768px)')
    const sync = () => setIsDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const [activeEditTarget, setActiveEditTarget] = useState<MyStory | null>(editingStory)
  const [studioTab, setStudioTab] = useState<StudioTab>('puzzle')
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>('none')
  const [mobileMoreSection, setMobileMoreSection] = useState<'days' | 'settings'>('days')

  const initialCanvas = useMemo(() => {
    if (activeEditTarget) {
      return buildCanvasDataFromSlide(activeEditTarget)
    }
    return buildInitialCanvasForNewStory(context)
  }, [activeEditTarget, context])

  const [canvasData, setCanvasData] = useState<StoryCanvasData>(initialCanvas)
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialCanvas.items.find((i) => i.type === 'text')?.id ?? initialCanvas.items[0]?.id ?? null
  )
  const [sourceDayId, setSourceDayId] = useState<number | null>(
    activeEditTarget?.sourceDayId ?? context.latestDayId ?? null
  )
  const [lifetimeHours, setLifetimeHours] = useState<12 | 24 | 48>(
    activeEditTarget?.lifetimeHours ?? 24
  )
  const [visibility, setVisibility] = useState<VisibilityLevel>(
    activeEditTarget?.visibility === 'friends' ? 'friends' : 'public'
  )

  const [emojiPickerMode, setEmojiPickerMode] = useState<'none' | 'sticker' | 'ambient'>('none')
  const [gifModalOpen, setGifModalOpen] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const textAreaRef = useRef<HTMLTextAreaElement>(null)
  const canvasSlotRef = useRef<HTMLDivElement>(null)

  const canvasBox = useAspectFitBox(canvasSlotRef, [isDesktop, mobileSheet])

  useEffect(() => {
    if (editingStory) {
      setActiveEditTarget(editingStory)
    }
  }, [editingStory])

  useEffect(() => {
    if (!activeEditTarget) return
    const next = buildCanvasDataFromSlide(activeEditTarget)
    setCanvasData(next)
    setSelectedId(next.items.find((i) => i.type === 'text')?.id ?? next.items[0]?.id ?? null)
    setSourceDayId(activeEditTarget.sourceDayId ?? null)
    setVisibility(activeEditTarget.visibility === 'friends' ? 'friends' : 'public')
    setLifetimeHours(activeEditTarget.lifetimeHours ?? 24)
  }, [activeEditTarget])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (gifModalOpen) {
        setGifModalOpen(false)
      } else if (emojiPickerMode !== 'none') {
        setEmojiPickerMode('none')
      } else if (!isDesktop && mobileSheet !== 'none') {
        setMobileSheet('none')
      } else {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [gifModalOpen, emojiPickerMode, isDesktop, mobileSheet, onClose])

  const selectedItem = useMemo(
    () => canvasData.items.find((i) => i.id === selectedId) ?? null,
    [canvasData.items, selectedId]
  )

  const activeBg = useMemo(
    () => getStoryBackground(canvasData.backgroundId),
    [canvasData.backgroundId]
  )

  const maxZ = useMemo(
    () => canvasData.items.reduce((m, i) => Math.max(m, i.zIndex || 1), 1),
    [canvasData.items]
  )

  const minZ = useMemo(
    () => canvasData.items.reduce((m, i) => Math.min(m, i.zIndex || 1), 1),
    [canvasData.items]
  )

  const updateItem = (id: string, patch: Partial<StoryCanvasItem>) => {
    setCanvasData((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }))
  }

  const moveItemLayer = (id: string, direction: 'up' | 'down') => {
    playClick(soundEnabled)
    setCanvasData((prev) => {
      const sorted = [...prev.items].sort((a, b) => a.zIndex - b.zIndex)
      const idx = sorted.findIndex((i) => i.id === id)
      if (idx === -1) return prev
      const swapIdx = direction === 'up' ? idx + 1 : idx - 1
      if (swapIdx < 0 || swapIdx >= sorted.length) return prev
      const copy = [...sorted]
      const tmp = copy[idx]
      copy[idx] = copy[swapIdx]
      copy[swapIdx] = tmp
      const normalized = copy.map((item, i) => ({ ...item, zIndex: i + 1 }))
      return { ...prev, items: normalized }
    })
  }

  const deleteItem = (id: string) => {
    playClick(soundEnabled)
    setCanvasData((prev) => {
      const remaining = prev.items.filter((i) => i.id !== id)
      return { ...prev, items: remaining }
    })
    setSelectedId((curr) => (curr === id ? null : curr))
  }

  const addTextBlock = (initialText = 'Новая мысль ✨', backdrop?: StoryTextBackdrop) => {
    playClick(soundEnabled)
    const clean = initialText.slice(0, MAX_STORY_TEXT_LENGTH)
    const smart = getSmartStoryTypography(clean)
    const id = newId('txt')
    const item: StoryCanvasItem = {
      id,
      type: 'text',
      x: 50,
      y: 48,
      scale: 1,
      rotation: 0,
      zIndex: maxZ + 1,
      text: clean,
      textStyle: smart.tier === 'long' ? 'quote' : 'bold',
      textAlign: 'center',
      textColor: activeBg.isLight ? '#111113' : '#ffffff',
      textBackdrop: backdrop ?? (smart.recommendGlass ? 'glass' : 'none'),
      widthPct: 86,
    }
    setCanvasData((prev) => ({ ...prev, items: [...prev.items, item] }))
    setSelectedId(id)
    setStudioTab('puzzle')
    if (!isDesktop) setMobileSheet('text')
    setTimeout(() => textAreaRef.current?.focus(), 40)
  }

  const setOrReplacePrimaryText = (newText: string, dayId?: number | null) => {
    playClick(soundEnabled)
    const clean = newText.trim().slice(0, MAX_STORY_TEXT_LENGTH)
    if (!clean) return
    const smart = getSmartStoryTypography(clean)
    if (dayId !== undefined) setSourceDayId(dayId)

    setCanvasData((prev) => {
      const targetTextId =
        (selectedItem?.type === 'text' ? selectedItem.id : null) ??
        prev.items.find((i) => i.type === 'text')?.id ??
        null

      if (targetTextId) {
        setSelectedId(targetTextId)
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.id === targetTextId
              ? {
                  ...item,
                  text: clean,
                  textBackdrop:
                    smart.recommendGlass && item.textBackdrop === 'none'
                      ? 'glass'
                      : item.textBackdrop,
                }
              : item
          ),
        }
      }

      const id = newId('txt')
      setSelectedId(id)
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            id,
            type: 'text',
            x: 50,
            y: 50,
            scale: 1,
            rotation: 0,
            zIndex: maxZ + 1,
            text: clean,
            textStyle: smart.tier === 'long' ? 'quote' : 'bold',
            textAlign: 'center',
            textColor: prev.isLight ? '#111113' : '#ffffff',
            textBackdrop: smart.recommendGlass ? 'glass' : 'none',
            widthPct: 86,
          },
        ],
      }
    })
    onNotify('Текст загружен на холст ✨')
  }

  const addEmojiSticker = (emoji: string) => {
    playClick(soundEnabled)
    const id = newId('emo')
    const offset = (canvasData.items.length % 4) * 5 - 7
    const item: StoryCanvasItem = {
      id,
      type: 'emoji',
      x: Math.min(82, Math.max(18, 50 + offset)),
      y: Math.min(78, Math.max(22, 38 + offset)),
      scale: 1,
      rotation: 0,
      zIndex: maxZ + 1,
      emoji,
    }
    setCanvasData((prev) => ({ ...prev, items: [...prev.items, item] }))
    setSelectedId(id)
    setEmojiPickerMode('none')
    if (!isDesktop) setMobileSheet('none')
  }

  const addGifSticker = (gifUrl: string) => {
    playClick(soundEnabled)
    const id = newId('gif')
    const item: StoryCanvasItem = {
      id,
      type: 'gif',
      x: 50,
      y: 44,
      scale: 1,
      rotation: 0,
      zIndex: maxZ + 1,
      gifUrl,
      gifAlt: 'GIF',
    }
    setCanvasData((prev) => ({ ...prev, items: [...prev.items, item] }))
    setSelectedId(id)
  }

  const addWidget = (kind: 'streak' | 'day-badge' | 'day-card', day?: Day | null) => {
    playClick(soundEnabled)
    const id = newId('wgt')
    const targetDay = day ?? myDays[0] ?? null
    const dayNum = targetDay?.id ?? context.latestDayId ?? Math.max(context.streak, 1)
    const item: StoryCanvasItem =
      kind === 'streak'
        ? {
            id,
            type: 'widget',
            x: 50,
            y: 24,
            scale: 1,
            rotation: 0,
            zIndex: maxZ + 1,
            widgetKind: 'streak',
            widgetTitle: `🔥 Серия: ${Math.max(context.streak, 1)} дн.`,
            widgetStreak: context.streak,
          }
        : kind === 'day-badge'
          ? {
              id,
              type: 'widget',
              x: 50,
              y: 26,
              scale: 1,
              rotation: 0,
              zIndex: maxZ + 1,
              widgetKind: 'day-badge',
              widgetTitle: `🔥 День #${dayNum}`,
              widgetDayId: dayNum,
            }
          : {
              id,
              type: 'widget',
              x: 50,
              y: 72,
              scale: 1,
              rotation: 0,
              zIndex: maxZ + 1,
              widgetKind: 'day-card',
              widgetTitle: `🔥 День #${dayNum}`,
              widgetSubtitle:
                targetDay?.prides?.[0]?.text ||
                context.latestTitle ||
                'День зафиксирован в Winlog',
              widgetDayId: dayNum,
            }

    if (targetDay?.id) setSourceDayId(targetDay.id)
    setCanvasData((prev) => ({ ...prev, items: [...prev.items, item] }))
    setSelectedId(id)
  }

  const toggleAmbientEmoji = (emoji: string) => {
    playClick(soundEnabled)
    setCanvasData((prev) => {
      const current = prev.ambientEmojis ?? []
      if (current.includes(emoji)) {
        return { ...prev, ambientEmojis: current.filter((e) => e !== emoji) }
      }
      if (current.length >= 3) {
        return { ...prev, ambientEmojis: [...current.slice(1), emoji] }
      }
      return { ...prev, ambientEmojis: [...current, emoji] }
    })
  }

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    playClick(soundEnabled)
    setUploadingPhoto(true)
    try {
      const { blob, dataUrl } = await compressToWebP(file, 1_500_000)
      const uploaded = await uploadDayPhotoToStorage(blob, file.name || 'story-bg.webp')
      if (uploaded.ok && uploaded.url) {
        setCanvasData((prev) => ({ ...prev, photoUrl: uploaded.url }))
        onNotify('Фото-фон загружен ✨')
        return
      }
      if (dataUrl && dataUrl.length < 1800) {
        setCanvasData((prev) => ({ ...prev, photoUrl: dataUrl }))
        onNotify('Фото добавлено на фон')
        return
      }
      const localId = await savePhoto(blob)
      setCanvasData((prev) => ({ ...prev, photoUrl: localId }))
      onNotify('Фото добавлено на фон')
    } catch {
      onNotify('Не удалось загрузить фото')
    } finally {
      setUploadingPhoto(false)
    }
  }

  const selectBackgroundPreset = (bgId: string) => {
    playClick(soundEnabled)
    const preset = getStoryBackground(bgId)
    setCanvasData((prev) => ({
      ...prev,
      backgroundId: preset.id,
      isLight: Boolean(preset.isLight),
      items: prev.items.map((item) => {
        if (item.type !== 'text') return item
        if ((item.textBackdrop || 'none') === 'none') {
          return {
            ...item,
            textColor: preset.isLight ? '#111113' : '#ffffff',
          }
        }
        return item
      }),
    }))
  }

  const handleSubmit = () => {
    const primaryText = extractPrimaryTextFromCanvas(canvasData, 'Моя история в Winlog')
    const firstEmoji =
      canvasData.items.find((i) => i.type === 'emoji' && i.emoji)?.emoji ||
      activeEditTarget?.emoji ||
      '🔥'
    const now = new Date()
    const nowISO = now.toISOString()
    const expiresAt = new Date(now.getTime() + lifetimeHours * 3600 * 1000).toISOString()

    const finalCanvas: StoryCanvasData = {
      ...canvasData,
      backgroundId: activeBg.id,
      isLight: Boolean(activeBg.isLight),
    }

    if (activeEditTarget && onUpdate) {
      playSuccess(soundEnabled)
      const updated: MyStory = {
        ...activeEditTarget,
        updatedAtISO: nowISO,
        expires_at: expiresAt,
        expiresAtISO: expiresAt,
        lifetimeHours,
        emoji: firstEmoji,
        kicker: activeEditTarget.kicker || 'WINLOG',
        headline: primaryText,
        detail: '',
        from: activeBg.from,
        to: activeBg.to,
        accent: activeBg.accent,
        sourceDayId,
        backgroundId: activeBg.id,
        background: activeBg.id,
        ambientEmojis: finalCanvas.ambientEmojis ?? [],
        canvasData: finalCanvas,
        photo: finalCanvas.photoUrl ?? null,
        visibility,
      }
      onUpdate(updated)
      onNotify('Сторис обновлена ✨')
      onClose()
      return
    }

    playSuccess(soundEnabled)
    const newStory: MyStory = {
      id: `my-story-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAtISO: nowISO,
      updatedAtISO: nowISO,
      expires_at: expiresAt,
      expiresAtISO: expiresAt,
      lifetimeHours,
      emoji: firstEmoji,
      kicker: 'WINLOG',
      headline: primaryText,
      detail: '',
      from: activeBg.from,
      to: activeBg.to,
      accent: activeBg.accent,
      sourceDayId,
      backgroundId: activeBg.id,
      background: activeBg.id,
      ambientEmojis: finalCanvas.ambientEmojis ?? [],
      canvasData: finalCanvas,
      photo: finalCanvas.photoUrl ?? null,
      visibility,
    }
    onPublish(newStory)
    onNotify('История опубликована ✨')
    onClose()
  }

  const dayPhotos = useMemo(() => {
    const refs: Array<{ ref: string; dayId: number }> = []
    for (const d of myDays.slice(0, 6)) {
      for (const p of d.photos ?? []) {
        if (p) refs.push({ ref: p, dayId: d.id })
      }
    }
    return refs.slice(0, 8)
  }, [myDays])

  const previewHeaderOverlay = (
    <div className="absolute top-3 left-3 right-3 z-20 flex items-center gap-2 pointer-events-none">
      <div className="w-8 h-8 rounded-full overflow-hidden border border-white/30 shrink-0">
        <UserAvatar
          avatarUrl={myAvatarSrc}
          displayName={displayName}
          username={username}
          initials={getInitials(displayName, username)}
          size={32}
          fillContainer
          bordered={false}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={`flex items-center gap-1 text-[12px] font-bold truncate ${
            activeBg.isLight && !canvasData.photoUrl ? 'text-black' : 'text-white'
          }`}
        >
          <span className="truncate">{displayName}</span>
          {verified && <VerifiedBadge size="xs" />}
        </div>
        <div
          className={`text-[10px] truncate ${
            activeBg.isLight && !canvasData.photoUrl ? 'text-black/60' : 'text-white/65'
          }`}
        >
          @{username} · {lifetimeHours}ч
        </div>
      </div>
    </div>
  )

  const renderLayerControls = (compact = false) => {
    if (!selectedItem) {
      return (
        <p className="text-[11px] text-white/45 text-center py-1 truncate">
          Нажми на слой на холсте, чтобы двигать, крутить или менять размер
        </p>
      )
    }

    return (
      <div className={`flex items-center justify-between gap-2 ${compact ? 'flex-wrap' : 'flex-nowrap'}`}>
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              updateItem(selectedItem.id, {
                scale: Math.max(0.5, Math.round((selectedItem.scale - 0.15) * 100) / 100),
              })
            }}
            className="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Уменьшить"
            title="Уменьшить"
          >
            <ZoomOut size={13} />
          </button>
          <input
            type="range"
            min={0.5}
            max={2.4}
            step={0.05}
            value={selectedItem.scale}
            onChange={(e) => updateItem(selectedItem.id, { scale: parseFloat(e.target.value) })}
            className="w-16 lg:w-20 accent-[#d76737] cursor-pointer"
            aria-label="Размер элемента"
          />
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              updateItem(selectedItem.id, {
                scale: Math.min(2.4, Math.round((selectedItem.scale + 0.15) * 100) / 100),
              })
            }}
            className="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Увеличить"
            title="Увеличить"
          >
            <ZoomIn size={13} />
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              updateItem(selectedItem.id, { rotation: Math.round(selectedItem.rotation - 15) })
            }}
            className="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white flex items-center justify-center cursor-pointer"
            aria-label="Повернуть влево"
            title="Повернуть ↺"
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              updateItem(selectedItem.id, { rotation: Math.round(selectedItem.rotation + 15) })
            }}
            className="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white flex items-center justify-center cursor-pointer"
            aria-label="Повернуть вправо"
            title="Повернуть ↻"
          >
            <RotateCw size={13} />
          </button>
          <button
            type="button"
            onClick={() => moveItemLayer(selectedItem.id, 'up')}
            disabled={selectedItem.zIndex >= maxZ && canvasData.items.length > 1}
            className="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 text-white flex items-center justify-center cursor-pointer"
            aria-label="Слой выше"
            title="Слой вверх"
          >
            <ArrowUp size={13} />
          </button>
          <button
            type="button"
            onClick={() => moveItemLayer(selectedItem.id, 'down')}
            disabled={selectedItem.zIndex <= minZ && canvasData.items.length > 1}
            className="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 text-white flex items-center justify-center cursor-pointer"
            aria-label="Слой ниже"
            title="Слой вниз"
          >
            <ArrowDown size={13} />
          </button>
          <button
            type="button"
            onClick={() => deleteItem(selectedItem.id)}
            className="w-7 h-7 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-400 flex items-center justify-center cursor-pointer"
            aria-label="Удалить элемент"
            title="Удалить элемент"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    )
  }

  const renderTextAndLayersPanel = () => (
    <div className="space-y-4">
      {selectedItem?.type === 'text' ? (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white/75">Текст блока</span>
              <span className="text-xs font-mono text-white/50 tabular-nums">
                {(selectedItem.text || '').length}/{MAX_STORY_TEXT_LENGTH}
              </span>
            </div>
            <textarea
              ref={textAreaRef}
              value={selectedItem.text || ''}
              onChange={(e) => {
                const val = e.target.value.slice(0, MAX_STORY_TEXT_LENGTH)
                const smart = getSmartStoryTypography(val)
                updateItem(selectedItem.id, {
                  text: val,
                  textBackdrop:
                    smart.recommendGlass && selectedItem.textBackdrop === 'none'
                      ? 'glass'
                      : selectedItem.textBackdrop,
                })
              }}
              maxLength={MAX_STORY_TEXT_LENGTH}
              rows={isDesktop ? 4 : 3}
              placeholder="Напиши фразу или длинную гордость целиком — шрифт подстроится сам…"
              className="w-full resize-none rounded-2xl border border-white/15 bg-black/60 p-3 text-[16px] md:text-[14px] text-white placeholder:text-white/35 focus:border-[#d76737] focus:outline-none leading-relaxed max-h-[240px] overflow-y-auto"
            />
          </div>

          {/* Стиль шрифта и выравнивание */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'classic', label: 'Классик' },
                  { id: 'bold', label: 'Жирный' },
                  { id: 'mono', label: 'Mono' },
                  { id: 'quote', label: 'Цитата' },
                ] as Array<{ id: StoryTextStyle; label: string }>
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    updateItem(selectedItem.id, { textStyle: st.id })
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    selectedItem.textStyle === st.id
                      ? 'bg-white text-black'
                      : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'left', icon: AlignLeft },
                  { id: 'center', icon: AlignCenter },
                  { id: 'right', icon: AlignRight },
                ] as Array<{ id: StoryTextAlign; icon: any }>
              ).map(({ id, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    updateItem(selectedItem.id, { textAlign: id })
                  }}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    (selectedItem.textAlign || 'center') === id
                      ? 'bg-white text-black'
                      : 'bg-white/[0.07] text-white/70 hover:text-white'
                  }`}
                  aria-label={`Выравнивание ${id}`}
                >
                  <Icon size={14} />
                </button>
              ))}
            </div>
          </div>

          {/* Подложка текста */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-white/50">Подложка:</span>
            {(
              [
                { id: 'none', label: 'Без фона' },
                { id: 'dark-pill', label: 'Тёмная' },
                { id: 'terracotta', label: 'Терракота' },
                { id: 'glass', label: 'Стекло' },
              ] as Array<{ id: StoryTextBackdrop; label: string }>
            ).map((bp) => (
              <button
                key={bp.id}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  updateItem(selectedItem.id, {
                    textBackdrop: bp.id,
                    textColor:
                      bp.id === 'terracotta'
                        ? '#000000'
                        : bp.id === 'none' && activeBg.isLight
                          ? '#111113'
                          : '#ffffff',
                  })
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  (selectedItem.textBackdrop || 'none') === bp.id
                    ? bp.id === 'terracotta'
                      ? 'bg-[#d76737] text-black'
                      : 'bg-white text-black'
                    : 'bg-white/[0.07] text-white/75 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                {bp.label}
              </button>
            ))}
          </div>

          {/* Цвет текста */}
          {selectedItem.textBackdrop !== 'terracotta' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-white/50">Цвет:</span>
              {TEXT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    updateItem(selectedItem.id, { textColor: hex })
                  }}
                  className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                    selectedItem.textColor === hex ? 'border-[#d76737] scale-110' : 'border-white/25'
                  }`}
                  style={{ background: hex }}
                  aria-label={`Цвет текста ${hex}`}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <p className="text-xs text-white/70 leading-relaxed">
            Выбери текстовый блок на холсте для правки или добавь новый слой: текст до 600 символов с автоподбором шрифта, стикеры эмодзи, GIF или виджет дня.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => addTextBlock('Новый текст ✨')}
              className="px-3.5 py-2 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
            >
              + Добавить текстовый блок
            </button>
            <button
              type="button"
              onClick={() => addWidget('day-badge')}
              className="px-3.5 py-2 rounded-full bg-white/[0.08] text-white text-xs font-semibold hover:bg-white/[0.14] cursor-pointer"
            >
              + Пилюля дня
            </button>
            <button
              type="button"
              onClick={() => addWidget('day-card')}
              className="px-3.5 py-2 rounded-full bg-white/[0.08] text-white text-xs font-semibold hover:bg-white/[0.14] cursor-pointer"
            >
              + Карточка дня
            </button>
          </div>
        </div>
      )}

      {/* Быстрые виджеты Winlog */}
      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10">
        <span className="text-[11px] font-semibold text-white/50">Виджеты:</span>
        <button
          type="button"
          onClick={() => addWidget('streak')}
          className="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-xs font-semibold text-white/90 whitespace-nowrap cursor-pointer"
        >
          🔥 Серия {Math.max(context.streak, 1)} дн.
        </button>
        <button
          type="button"
          onClick={() => addWidget('day-badge')}
          className="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-xs font-semibold text-white/90 whitespace-nowrap cursor-pointer"
        >
          ⚡ День #{context.latestDayId ?? Math.max(context.streak, 1)}
        </button>
        <button
          type="button"
          onClick={() => addWidget('day-card')}
          className="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-xs font-semibold text-white/90 whitespace-nowrap cursor-pointer"
        >
          📌 Карточка дня
        </button>
      </div>

      {/* Слои пазла (быстрый выбор на любом экране) */}
      {canvasData.items.length > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2">
          <span className="text-[11px] font-semibold text-white/50 block">Слои на холсте:</span>
          <div className="flex flex-wrap gap-2">
            {[...canvasData.items]
              .sort((a, b) => b.zIndex - a.zIndex)
              .map((item) => {
                const active = selectedId === item.id
                const label =
                  item.type === 'text'
                    ? `T: ${(item.text || 'Текст').slice(0, 18)}`
                    : item.type === 'emoji'
                      ? `${item.emoji || '🔥'} Стикер`
                      : item.type === 'gif'
                        ? '🎬 GIF'
                        : item.widgetTitle || '🔥 Виджет'
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      setSelectedId(item.id)
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors max-w-[180px] truncate cursor-pointer ${
                      active
                        ? 'border-[#d76737] bg-[#d76737]/20 text-white'
                        : 'border-white/10 bg-white/[0.04] text-white/70 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
          </div>
        </div>
      )}
    </div>
  )

  const renderBackdropPanel = () => (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-bold text-white/75 mb-2.5 flex items-center gap-1.5">
          <Palette size={13} className="text-[#d76737]" />
          Палитра фонов (8 пресетов)
        </p>
        <div className="grid grid-cols-4 gap-2">
          {STORY_STUDIO_BACKGROUNDS.map((bg) => {
            const active = activeBg.id === bg.id
            return (
              <button
                key={bg.id}
                type="button"
                onClick={() => selectBackgroundPreset(bg.id)}
                className={`group flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'border-[#d76737] bg-[#d76737]/10'
                    : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                }`}
                title={bg.label}
              >
                <span
                  className="w-full h-9 rounded-lg border border-white/15 block relative"
                  style={{ background: `linear-gradient(145deg, ${bg.from}, ${bg.to})` }}
                >
                  {active && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <Check
                        size={14}
                        className={bg.isLight ? 'text-black' : 'text-white'}
                        strokeWidth={3}
                      />
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-white/75 truncate w-full text-center">
                  {bg.label}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex-1 min-w-[200px] flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] px-3 py-2.5 cursor-pointer transition-colors">
          {uploadingPhoto ? (
            <Loader2 size={16} className="animate-spin text-[#d76737]" />
          ) : (
            <ImagePlus size={16} className="text-[#d76737]" />
          )}
          <span className="text-xs font-semibold text-white">
            {canvasData.photoUrl ? 'Заменить фото на фоне' : 'Загрузить своё фото на фон'}
          </span>
          <input type="file" accept="image/*" onChange={handlePhotoUpload} className="sr-only" />
        </label>
        {canvasData.photoUrl && (
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              setCanvasData((prev) => ({ ...prev, photoUrl: null }))
            }}
            className="h-10 px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 text-xs font-semibold cursor-pointer"
          >
            Убрать
          </button>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold text-white/75 flex items-center gap-1.5">
            <Sparkles size={13} className="text-[#d76737]" />
            Летающие эмодзи фона (до 3)
          </span>
          {(canvasData.ambientEmojis?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setCanvasData((prev) => ({ ...prev, ambientEmojis: [] }))}
              className="text-[11px] text-white/45 hover:text-white cursor-pointer"
            >
              Очистить
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {AMBIENT_QUICK_EMOJIS.map((em) => {
            const active = (canvasData.ambientEmojis ?? []).includes(em)
            return (
              <button
                key={em}
                type="button"
                onClick={() => toggleAmbientEmoji(em)}
                className={`w-9 h-9 rounded-xl border text-lg flex items-center justify-center transition-all cursor-pointer ${
                  active
                    ? 'border-[#d76737] bg-[#d76737]/20 scale-105'
                    : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.1]'
                }`}
              >
                {em}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => {
              if (!isDesktop) {
                setEmojiPickerMode('ambient')
                setMobileSheet('emoji')
              } else {
                setEmojiPickerMode((m) => (m === 'ambient' ? 'none' : 'ambient'))
              }
            }}
            className="h-9 px-3 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-semibold text-white/80 cursor-pointer"
          >
            + Другой
          </button>
        </div>
      </div>
    </div>
  )

  const renderDaysPanel = () => (
    <div className="space-y-3">
      {myDays.length === 0 ? (
        <p className="text-xs text-white/50 py-4 text-center">
          Запиши хотя бы один день в дневнике, чтобы в 1 клик подтягивать гордости, благодарности и фото в Сторис.
        </p>
      ) : (
        <>
          {dayPhotos.length > 0 && (
            <div>
              <p className="text-[11px] font-bold text-white/55 mb-1.5">Фото из моих дней (на фон)</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {dayPhotos.map((item, idx) => (
                  <DayPhotoThumb
                    key={`${item.dayId}-${idx}`}
                    source={item.ref}
                    onPick={() => {
                      playClick(soundEnabled)
                      setSourceDayId(item.dayId)
                      setCanvasData((prev) => ({ ...prev, photoUrl: item.ref }))
                      onNotify(`Фото Дня #${item.dayId} поставлено на фон`)
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {myDays.slice(0, 6).map((day) => (
            <div
              key={day.id}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#d76737]">День #{day.id}</span>
                <button
                  type="button"
                  onClick={() => addWidget('day-card', day)}
                  className="text-[11px] font-semibold text-white/65 hover:text-white cursor-pointer"
                >
                  + Виджет дня
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(day.prides ?? []).map((p, idx) =>
                  p.text?.trim() ? (
                    <button
                      key={`p-${idx}`}
                      type="button"
                      onClick={() => setOrReplacePrimaryText(p.text, day.id)}
                      className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-[#d76737] hover:text-black text-white/85 transition-colors line-clamp-1 max-w-full cursor-pointer"
                      title={p.text}
                    >
                      💪 {p.text}
                    </button>
                  ) : null
                )}
                {(day.gratitudes ?? []).map((g, idx) => {
                  const txt = getGratitudeText(g)
                  return txt?.trim() ? (
                    <button
                      key={`g-${idx}`}
                      type="button"
                      onClick={() => setOrReplacePrimaryText(txt, day.id)}
                      className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-[#d76737] hover:text-black text-white/75 transition-colors line-clamp-1 max-w-full cursor-pointer"
                      title={txt}
                    >
                      ❤️ {txt}
                    </button>
                  ) : null
                })}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  )

  const renderSettingsPanel = () => (
    <div className="space-y-4">
      <div>
        <span className="text-xs font-bold text-white/75 flex items-center gap-1.5 mb-2">
          <Clock size={13} className="text-[#d76737]" /> Время жизни сторис
        </span>
        <div className="grid grid-cols-3 gap-2">
          {LIFETIME_OPTIONS.map((opt) => {
            const active = lifetimeHours === opt.hours
            return (
              <button
                key={opt.hours}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  setLifetimeHours(opt.hours)
                }}
                className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-white/[0.08] text-white/70 hover:bg-white/[0.14] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <span className="text-xs font-bold text-white/75 flex items-center gap-1.5 mb-2">
          <Lock size={13} className="text-[#d76737]" /> Кто увидит сторис
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              setVisibility('friends')
            }}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
              visibility === 'friends'
                ? 'bg-[#d76737] text-black border-[#d76737]'
                : 'bg-white/[0.05] text-white/75 border-white/10 hover:bg-white/[0.1]'
            }`}
          >
            <Users size={14} />
            <span>Друзьям</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              setVisibility('public')
            }}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
              visibility === 'public'
                ? 'bg-[#d76737] text-black border-[#d76737]'
                : 'bg-white/[0.05] text-white/75 border-white/10 hover:bg-white/[0.1]'
            }`}
          >
            <Globe size={14} />
            <span>Всем</span>
          </button>
        </div>
      </div>

      {myStories.length > 0 && (
        <div className="border-t border-white/10 pt-3">
          <p className="text-xs font-bold text-white/60 mb-2 flex items-center gap-1.5">
            <Sparkles size={13} className="text-[#d76737]" />
            Уже в истории ({myStories.length})
          </p>
          <div className="flex flex-col gap-1.5">
            {myStories.map((s) => (
              <div
                key={s.id}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 ${
                  activeEditTarget?.id === s.id
                    ? 'border-[#d76737] bg-[#d76737]/10'
                    : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <span className="text-base" aria-hidden="true">
                  {s.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-white truncate">{s.headline}</div>
                  <div className="text-[11px] text-white/45">{formatStoryAge(s.createdAtISO)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    setActiveEditTarget(s)
                  }}
                  className="w-8 h-8 rounded-lg text-white/65 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  aria-label={`Редактировать кадр «${s.headline}»`}
                  title="Редактировать"
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    onDelete(s.id)
                    if (activeEditTarget?.id === s.id) setActiveEditTarget(null)
                    onNotify('Кадр истории удалён')
                  }}
                  className="w-8 h-8 rounded-lg text-white/50 hover:text-red-400 hover:bg-red-500/15 flex items-center justify-center cursor-pointer"
                  aria-label={`Удалить кадр «${s.headline}»`}
                  title="Удалить"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )

  const renderStageCanvas = (roundedClass: string) => (
    <div
      ref={canvasSlotRef}
      className="flex-1 min-h-0 w-full h-full flex items-center justify-center overflow-hidden"
    >
      <div
        style={
          canvasBox
            ? { width: `${canvasBox.width}px`, height: `${canvasBox.height}px` }
            : undefined
        }
        className={`relative aspect-[9/16] max-h-full max-w-full ${
          canvasBox ? '' : 'h-full w-auto'
        } ${roundedClass} overflow-hidden border border-white/[0.14] shadow-[0_24px_60px_rgba(0,0,0,0.85)]`}
      >
        <StoryCanvasStage
          canvasData={canvasData}
          editable
          selectedId={selectedId}
          onSelectItem={(id) => {
            setSelectedId(id)
          }}
          onChangeItem={updateItem}
          onDeleteItem={deleteItem}
          onEditTextItem={(id) => {
            setSelectedId(id)
            setStudioTab('puzzle')
            if (!isDesktop) setMobileSheet('text')
            setTimeout(() => textAreaRef.current?.focus(), 40)
          }}
          topOverlay={previewHeaderOverlay}
          className="!w-full !h-full"
        />
      </div>
    </div>
  )

  const content = isDesktop ? (
    /* ════════════════════════════════════════════════════════════════════════
       ДЕСКТОПНАЯ СТУДИЯ (>= 768px): ШИРОКОЕ ОКНО БЕЗ ГОРИЗОНТАЛЬНОГО СКРОЛЛА
       ════════════════════════════════════════════════════════════════════════ */
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-6 bg-black/85 backdrop-blur-md overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={activeEditTarget ? 'Редактировать сторис' : 'Студия сторис'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        data-testid="story-studio-desktop"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-[min(1040px,calc(100vw-48px))] h-[min(820px,90vh)] rounded-3xl bg-[#08080a] border border-white/[0.14] overflow-hidden overflow-x-hidden flex flex-col shadow-[0_32px_90px_rgba(0,0,0,0.95)]"
      >
        {/* Шапка: 1 чистая строка */}
        <header className="shrink-0 h-14 px-6 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-full bg-[#d76737]/15 text-[#d76737] flex items-center justify-center shrink-0">
              <Sparkles size={15} />
            </span>
            <h2 className="text-[16px] font-bold text-white tracking-tight truncate">
              {activeEditTarget ? 'Редактировать сторис' : 'Студия сторис'}
            </h2>
            <span className="text-xs font-mono text-white/45 hidden lg:inline">9:16</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть студию сторис"
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </header>

        {/* Тело: 2 колонки, фиксированный левый холст + просторная правая панель */}
        <div className="flex-1 min-h-0 grid grid-cols-[380px_1fr] lg:grid-cols-[420px_1fr] overflow-hidden">
          {/* Левая колонка: фиксирована, БЕЗ скролла */}
          <div className="min-w-0 min-h-0 flex flex-col items-center justify-between p-4 overflow-hidden bg-black/40">
            {renderStageCanvas('rounded-[22px]')}

            <div className="shrink-0 w-full mt-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">
              {renderLayerControls(false)}
            </div>
          </div>

          {/* Правая колонка */}
          <div className="min-w-0 min-h-0 flex flex-col overflow-hidden border-l border-white/[0.08]">
            {/* Быстрые кнопки добавления + 4 вкладки */}
            <div className="shrink-0 px-5 pt-4 pb-3 border-b border-white/[0.08] space-y-3 overflow-x-hidden">
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => addTextBlock('Твой инсайт дня')}
                  className="flex items-center justify-center gap-1.5 h-10 px-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Type size={14} className="text-[#d76737] shrink-0" />
                  <span>+ Текст</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    setEmojiPickerMode((m) => (m === 'sticker' ? 'none' : 'sticker'))
                  }}
                  className={`flex items-center justify-center gap-1.5 h-10 px-2 rounded-xl border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    emojiPickerMode === 'sticker'
                      ? 'bg-[#d76737] text-black border-[#d76737]'
                      : 'bg-white/[0.07] hover:bg-white/[0.13] border-white/10 text-white'
                  }`}
                >
                  <Smile size={14} className="shrink-0" />
                  <span>+ Эмодзи</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    setGifModalOpen(true)
                  }}
                  className="flex items-center justify-center gap-1.5 h-10 px-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Film size={14} className="text-[#d76737] shrink-0" />
                  <span>+ GIF</span>
                </button>
                <button
                  type="button"
                  onClick={() => addWidget('streak')}
                  className="flex items-center justify-center gap-1.5 h-10 px-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs font-semibold text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Flame size={14} className="text-[#d76737] shrink-0" />
                  <span>+ Серия</span>
                </button>
              </div>

              {emojiPickerMode !== 'none' && (
                <div className="relative z-40 flex justify-center max-w-full overflow-hidden">
                  <ChatEmojiPicker
                    floating={false}
                    hideStickers
                    soundEnabled={soundEnabled}
                    onPickEmoji={(char) => {
                      if (emojiPickerMode === 'sticker') {
                        addEmojiSticker(char)
                      } else {
                        toggleAmbientEmoji(char)
                        setEmojiPickerMode('none')
                      }
                    }}
                    onClose={() => setEmojiPickerMode('none')}
                  />
                </div>
              )}

              <div
                className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-white/[0.05] border border-white/10"
                role="tablist"
                aria-label="Разделы студии сторис"
              >
                {(
                  [
                    { id: 'puzzle', label: 'Текст и слои' },
                    { id: 'backdrop', label: 'Фон и эффекты' },
                    { id: 'days', label: 'Мои дни' },
                    { id: 'settings', label: 'Доступ' },
                  ] as const
                ).map((t) => {
                  const active = studioTab === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        playClick(soundEnabled)
                        setStudioTab(t.id)
                      }}
                      className={`py-2 px-2 rounded-xl text-[12px] font-bold transition-colors whitespace-nowrap text-center cursor-pointer ${
                        active ? 'bg-[#d76737] text-black' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Контент активной вкладки */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-5 space-y-4">
              {studioTab === 'puzzle' && renderTextAndLayersPanel()}
              {studioTab === 'backdrop' && renderBackdropPanel()}
              {studioTab === 'days' && renderDaysPanel()}
              {studioTab === 'settings' && renderSettingsPanel()}
            </div>

            {/* Нижний sticky-футер */}
            <footer className="shrink-0 border-t border-white/[0.08] p-4 flex items-center justify-end gap-2.5 bg-[#08080a]">
              {activeEditTarget && (
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    setActiveEditTarget(null)
                    const fresh = buildInitialCanvasForNewStory(context)
                    setCanvasData(fresh)
                    setSelectedId(fresh.items[1]?.id ?? null)
                  }}
                  className="mr-auto h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white cursor-pointer"
                >
                  Новый кадр
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-xl border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.1] text-xs font-semibold text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="h-10 px-5 rounded-xl bg-[#d76737] hover:bg-[#e0784b] text-black text-xs font-bold transition-colors cursor-pointer shadow-[0_6px_20px_rgba(215,103,55,0.28)]"
              >
                {activeEditTarget ? 'Сохранить изменения' : 'Опубликовать сторис'}
              </button>
            </footer>
          </div>
        </div>
      </div>

      {gifModalOpen && (
        <ChatGifModal
          onSelectGif={(gifUrl) => addGifSticker(gifUrl)}
          onClose={() => setGifModalOpen(false)}
          soundEnabled={soundEnabled}
        />
      )}
    </div>
  ) : (
    /* ════════════════════════════════════════════════════════════════════════
       МОБИЛЬНАЯ СТУДИЯ (< 768px): НАТИВНЫЙ INSTAGRAM / TELEGRAM STORIES UI
       ════════════════════════════════════════════════════════════════════════ */
    <div
      data-testid="story-studio-mobile"
      role="dialog"
      aria-modal="true"
      aria-label={activeEditTarget ? 'Редактировать сторис' : 'Студия сторис'}
      className="fixed inset-0 z-[95] h-[100dvh] w-full max-w-[100vw] bg-black overflow-hidden overflow-x-hidden flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      {/* Верхняя панель */}
      <header className="h-12 px-3 shrink-0 flex items-center justify-between gap-2 border-b border-white/[0.08]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть студию"
          className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:bg-white/10 active:scale-95 transition-colors cursor-pointer"
        >
          <X size={20} />
        </button>

        <span className="text-sm font-bold text-white tracking-tight">
          {activeEditTarget ? 'Правка' : 'Студия'}
        </span>

        <button
          type="button"
          onClick={handleSubmit}
          className="bg-[#d76737] hover:bg-[#e0784b] text-black text-xs font-semibold px-3.5 h-8 rounded-full shrink-0 cursor-pointer"
        >
          {activeEditTarget ? 'Сохранить' : 'Опубликовать'}
        </button>
      </header>

      {/* Центральная зона с живым холстом 9:16 */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center p-2 overflow-hidden relative">
        {renderStageCanvas('rounded-2xl')}
      </div>

      {/* Выезжающая нижняя шторка редактирования */}
      {mobileSheet !== 'none' && (
        <div
          data-testid="story-studio-mobile-sheet"
          className="max-h-[44dvh] overflow-y-auto overflow-x-hidden px-4 py-3 border-t border-white/[0.1] bg-[#0a0a0c] shrink-0 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-1 rounded-full bg-white/25 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-white truncate">
                {mobileSheet === 'text'
                  ? 'Текст и слои'
                  : mobileSheet === 'emoji'
                    ? emojiPickerMode === 'ambient'
                      ? 'Фоновые эмодзи'
                      : 'Стикер эмодзи'
                    : mobileSheet === 'backdrop'
                      ? 'Фон и эффекты'
                      : 'Дни и доступ'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setEmojiPickerMode('none')
                setMobileSheet('none')
              }}
              className="h-7 px-3 rounded-full bg-[#d76737] text-black text-xs font-bold shrink-0 cursor-pointer"
            >
              Готово ✓
            </button>
          </div>

          {selectedItem && mobileSheet === 'text' && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
              {renderLayerControls(true)}
            </div>
          )}

          {mobileSheet === 'text' && (
            <>
              {selectedItem?.type !== 'text' && (
                <button
                  type="button"
                  onClick={() => addTextBlock('Новая мысль ✨')}
                  className="w-full h-9 rounded-xl bg-white text-black text-xs font-bold cursor-pointer"
                >
                  + Новый текстовый блок
                </button>
              )}
              {renderTextAndLayersPanel()}
            </>
          )}

          {mobileSheet === 'emoji' && (
            <div className="flex flex-col items-center max-w-full overflow-hidden">
              <ChatEmojiPicker
                floating={false}
                hideStickers
                soundEnabled={soundEnabled}
                onPickEmoji={(char) => {
                  if (emojiPickerMode === 'ambient') {
                    toggleAmbientEmoji(char)
                    setEmojiPickerMode('none')
                    setMobileSheet('backdrop')
                  } else {
                    addEmojiSticker(char)
                  }
                }}
                onClose={() => {
                  setEmojiPickerMode('none')
                  setMobileSheet('none')
                }}
              />
            </div>
          )}

          {mobileSheet === 'backdrop' && renderBackdropPanel()}

          {mobileSheet === 'more' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    setMobileMoreSection('days')
                  }}
                  className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    mobileMoreSection === 'days'
                      ? 'bg-[#d76737] text-black'
                      : 'text-white/70'
                  }`}
                >
                  Мои дни
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    setMobileMoreSection('settings')
                  }}
                  className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    mobileMoreSection === 'settings'
                      ? 'bg-[#d76737] text-black'
                      : 'text-white/70'
                  }`}
                >
                  Доступ и кадры
                </button>
              </div>
              {mobileMoreSection === 'days' ? renderDaysPanel() : renderSettingsPanel()}
            </div>
          )}
        </div>
      )}

      {/* Нижняя панель инструментов: 5 кнопок */}
      <nav
        aria-label="Инструменты мобильной студии"
        className="shrink-0 border-t border-white/[0.1] bg-[#09090b] grid grid-cols-5 h-14"
      >
        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            if (mobileSheet === 'text') {
              setMobileSheet('none')
              return
            }
            if (!canvasData.items.some((i) => i.type === 'text')) {
              addTextBlock('Новая мысль ✨')
            } else {
              if (selectedItem?.type !== 'text') {
                const firstTxt = canvasData.items.find((i) => i.type === 'text')
                if (firstTxt) setSelectedId(firstTxt.id)
              }
              setMobileSheet('text')
            }
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            mobileSheet === 'text' ? 'text-[#d76737]' : 'text-white/75'
          }`}
        >
          <Type size={18} />
          <span>Текст</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            setEmojiPickerMode('sticker')
            setMobileSheet((prev) => (prev === 'emoji' ? 'none' : 'emoji'))
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            mobileSheet === 'emoji' ? 'text-[#d76737]' : 'text-white/75'
          }`}
        >
          <Smile size={18} />
          <span>Эмодзи</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            setMobileSheet('none')
            setGifModalOpen(true)
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-white/75 transition-colors cursor-pointer"
        >
          <Film size={18} />
          <span>GIF</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            setMobileSheet((prev) => (prev === 'backdrop' ? 'none' : 'backdrop'))
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            mobileSheet === 'backdrop' ? 'text-[#d76737]' : 'text-white/75'
          }`}
        >
          <Palette size={18} />
          <span>Фон</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            setMobileSheet((prev) => (prev === 'more' ? 'none' : 'more'))
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            mobileSheet === 'more' ? 'text-[#d76737]' : 'text-white/75'
          }`}
        >
          <SlidersHorizontal size={18} />
          <span>Ещё</span>
        </button>
      </nav>

      {gifModalOpen && (
        <ChatGifModal
          onSelectGif={(gifUrl) => addGifSticker(gifUrl)}
          onClose={() => setGifModalOpen(false)}
          soundEnabled={soundEnabled}
        />
      )}
    </div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body)
  }
  return content
}

function DayPhotoThumb({ source, onPick }: { source: string; onPick: () => void }) {
  const url = usePhotoUrl(source)
  if (!url) return null
  return (
    <button
      type="button"
      onClick={onPick}
      className="w-12 h-16 rounded-lg overflow-hidden border border-white/15 hover:border-[#d76737] shrink-0 transition-colors cursor-pointer"
      title="Поставить на фон"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="w-full h-full object-cover" />
    </button>
  )
}
