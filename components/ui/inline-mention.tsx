'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRight, ExternalLink, Lock, MapPin, MessageCircle, Sparkles } from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { VerifiedBadge } from '@/components/ogonek/ui/verified-badge'
import { getInitials } from '@/lib/ogonek/initials'
import { safeHref } from '@/lib/ogonek/safe-url'
import type { WinlogTag } from '@/lib/ogonek/tags'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'
import type { InlineSegment, MentionProfile } from '@/lib/ogonek/mentions'
import { cn } from '@/lib/utils'

const DEFAULT_AVATAR_SIZE = 19
const CARD_WIDTH_PX = 296
const EDGE_PADDING_PX = 8
const CARD_GAP_PX = 8
const ENTER_OFFSET_PX = 4
const CLOSE_DELAY_MS = 140
const EASE_OUT = [0.23, 1, 0.32, 1] as const
const SPRING = { bounce: 0.1, duration: 0.25, type: 'spring' } as const
const EXIT_TRANSITION = { duration: 0.15, ease: EASE_OUT } as const
const INSTANT = { duration: 0 } as const
const MENTION_OPEN_EVENT = 'winlog:mention-popover-open'

type CardPosition = {
  left: number
  originX: number
  spaceAbove: number
  spaceBelow: number
  triggerBottom: number
  triggerTop: number
  viewportHeight: number
  width: number
}

type ActiveEntry = {
  triggerKey: string
  kind: 'mention' | 'tag'
  key: string
}

export type InlineMentionProps = {
  segments: InlineSegment[]
  profilesByKey: Record<string, MentionProfile>
  tagsByKey?: Record<string, WinlogTag | null | undefined>
  currentUserId?: string | null
  currentUsername?: string | null
  avatarSize?: number
  className?: string
  highlightQuery?: string
  onOpenProfile?: (profile: MentionProfile) => void
  onMessage?: (profile: MentionProfile) => void
  onOpenTagExplore?: (slug: string, tag?: WinlogTag | null) => void
  onOpenChange?: (key: string | null) => void
}

function useHoverDevice() {
  const [isHoverDevice, setIsHoverDevice] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mediaQuery = window.matchMedia('(hover: hover) and (pointer: fine)')
    setIsHoverDevice(mediaQuery.matches)
    const handleChange = (event: MediaQueryListEvent) => {
      setIsHoverDevice(event.matches)
    }
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  return isHoverDevice
}

function renderHighlightedText(text: string, highlightQuery?: string): ReactNode {
  const cleanQuery = (highlightQuery || '').trim()
  if (!cleanQuery || !text) return text

  const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  const parts = text.split(regex)
  if (parts.length <= 1) return text

  const lowerQ = cleanQuery.toLowerCase()
  return parts.map((part, i) =>
    part.toLowerCase() === lowerQ ? (
      <mark
        key={`hl-${i}`}
        className="rounded bg-[#d76737]/25 px-0.5 text-white"
      >
        {part}
      </mark>
    ) : (
      <Fragment key={`tx-${i}`}>{part}</Fragment>
    )
  )
}

function MentionAvatar({
  src,
  name,
  username,
  size,
  className = '',
}: {
  src: string | null
  name: string
  username: string
  size: number
  className?: string
}) {
  const resolved = usePhotoUrl(src)
  const effectiveSrc =
    resolved ||
    (src &&
    (src.startsWith('http://') ||
      src.startsWith('https://') ||
      src.startsWith('data:') ||
      src.startsWith('blob:') ||
      src.startsWith('/'))
      ? src
      : null)

  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [effectiveSrc])

  const initials = getInitials(name, username)
  const fontSize = Math.max(9, Math.round(size * 0.42))

  if (effectiveSrc && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt=""
        src={effectiveSrc}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className={cn('shrink-0 rounded-full object-cover bg-[#18181f]', className)}
        style={{ width: size, height: size }}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-[#18181f] font-semibold text-white/85 select-none',
        className
      )}
      style={{ width: size, height: size, fontSize }}
    >
      {initials}
    </span>
  )
}

function MentionProfileCard({
  cardId,
  profile,
  isSelf,
  onOpenProfile,
  onMessage,
}: {
  cardId: string
  profile: MentionProfile
  isSelf: boolean
  onOpenProfile?: (profile: MentionProfile) => void
  onMessage?: (profile: MentionProfile) => void
}) {
  const displayName = profile.name?.trim() || `@${profile.username}`
  const pride = profile.latestVisiblePride
  const canMessage = !isSelf && profile.canMessage !== false && !profile.isBlocked

  return (
    <div
      id={cardId}
      role="dialog"
      aria-label={`Профиль ${displayName}`}
      data-testid="mention-profile-card"
      className="rounded-2xl border border-white/[0.14] bg-[#0d0d11] p-4 text-left text-white shadow-[0_2px_6px_rgba(0,0,0,0.5),0_20px_48px_-12px_rgba(0,0,0,0.92)]"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Шапка: аватар 44px, имя + галочка, @username, стрик-бейдж */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <MentionAvatar
            src={profile.avatar}
            name={displayName}
            username={profile.username}
            size={44}
            className="ring-1 ring-white/15"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="truncate font-semibold text-[15px] leading-tight text-white">
                {displayName}
              </p>
              {profile.verified === true && <VerifiedBadge size="sm" />}
            </div>
            <p className="truncate text-[13px] text-white/50 mt-0.5">
              @{profile.username}
            </p>
          </div>
        </div>

        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.06] px-2.5 py-1 text-[13px] font-semibold text-white/90 tabular-nums"
          title={`Стрик: ${profile.streak} дней`}
        >
          <span aria-hidden="true">🔥</span>
          <span>{profile.streak} дн.</span>
        </span>
      </div>

      {/* Живой контент: последняя видимая гордость или bio/статус (строго <= 2 строк) */}
      {pride ? (
        <blockquote className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[13px] leading-[1.45] text-white/85">
          <span className="line-clamp-2">
            <span className="font-medium text-[#d76737] mr-1">
              {pride.isToday ? 'Сегодня:' : 'Последняя победа:'}
            </span>
            «{pride.text}»
          </span>
        </blockquote>
      ) : profile.bio?.trim() ? (
        <p className="mt-3 text-[13px] leading-[1.45] text-white/75 line-clamp-2">
          {profile.bio.trim()}
        </p>
      ) : (
        <p className="mt-3 text-[13px] leading-[1.45] text-white/50 line-clamp-2">
          {profile.streak > 0
            ? `В Winlog · ${profile.streak} дней закрыто`
            : 'Участник Winlog'}
        </p>
      )}

      {/* Чистая строка действий */}
      <div className="mt-3.5 flex items-center gap-2">
        <button
          type="button"
          data-testid="mention-card-open-profile"
          onClick={(e) => {
            e.stopPropagation()
            onOpenProfile?.(profile)
          }}
          className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black font-medium text-[13px] px-3.5 py-2 min-h-[36px] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>Открыть профиль</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>

        {!isSelf && (
          <button
            type="button"
            data-testid="mention-card-message"
            disabled={!canMessage}
            onClick={(e) => {
              e.stopPropagation()
              if (canMessage) {
                onMessage?.(profile)
              }
            }}
            title={
              canMessage
                ? `Написать @${profile.username}`
                : 'Пользователь ограничил входящие сообщения'
            }
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.12] text-white font-medium text-[13px] px-3.5 py-2 min-h-[36px] transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <MessageCircle size={14} aria-hidden="true" />
            <span>Написать</span>
          </button>
        )}
      </div>
    </div>
  )
}

export function TagAvatar({
  src,
  displayName,
  size,
  className = '',
}: {
  src: string | null
  displayName?: string
  size: number
  className?: string
}) {
  const resolved = usePhotoUrl(src)
  const effectiveSrc =
    resolved ||
    (src &&
    (src.startsWith('http://') ||
      src.startsWith('https://') ||
      src.startsWith('data:') ||
      src.startsWith('blob:') ||
      src.startsWith('/'))
      ? src
      : null)

  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [effectiveSrc])

  const fontSize = Math.max(10, Math.round(size * 0.56))

  if (effectiveSrc && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt={displayName || ''}
        src={effectiveSrc}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className={cn('shrink-0 rounded-full object-cover bg-[#18181f]', className)}
        style={{ width: size, height: size }}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-[#18181f] font-bold text-[#d76737] select-none',
        className
      )}
      style={{ width: size, height: size, fontSize }}
    >
      #
    </span>
  )
}

export function TagProjectCard({
  cardId,
  tag,
  onOpenExplore,
}: {
  cardId: string
  tag: WinlogTag
  onOpenExplore?: (tag: WinlogTag) => void
}) {
  const safeLinks = (tag.links || [])
    .map((l) => ({
      label: l.label,
      href: safeHref(l.url),
    }))
    .filter((l): l is { label: string; href: string } => Boolean(l.href))

  const badgeLabel = !tag.isPublic
    ? 'Личный'
    : tag.usageScope === 'everyone'
      ? 'Общий тег'
      : tag.ownerUsername
        ? `@${tag.ownerUsername}`
        : 'Проект'

  return (
    <div
      id={cardId}
      role="dialog"
      aria-label={`Тег ${tag.displayName}`}
      data-testid="tag-project-card"
      className="rounded-2xl border border-white/[0.14] bg-[#0d0d11] p-4 text-left text-white shadow-[0_2px_6px_rgba(0,0,0,0.5),0_20px_48px_-12px_rgba(0,0,0,0.92)]"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-3 min-w-0">
        <TagAvatar
          src={tag.avatarUrl}
          displayName={tag.displayName}
          size={42}
          className="ring-1 ring-white/15 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <p className="truncate font-semibold text-[15px] leading-tight text-white">
              {tag.displayName}
            </p>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-white/75">
              {!tag.isPublic ? (
                <Lock size={10} className="text-white/55" aria-hidden="true" />
              ) : (
                <Sparkles size={10} className="text-[#d76737]" aria-hidden="true" />
              )}
              <span className="truncate max-w-[92px]">{badgeLabel}</span>
            </span>
          </div>
          <p className="truncate text-[13px] text-white/50 mt-0.5">
            #{tag.slug}
          </p>
        </div>
      </div>

      {tag.location?.trim() && (
        <div className="mt-2.5 flex items-center gap-1.5 text-[12px] text-white/55">
          <MapPin size={12} className="shrink-0 text-white/45" aria-hidden="true" />
          <span className="truncate">{tag.location.trim()}</span>
        </div>
      )}

      {tag.description?.trim() && (
        <p className="mt-2.5 text-[13px] leading-[1.45] text-white/80 line-clamp-3 break-words">
          {tag.description.trim()}
        </p>
      )}

      {safeLinks.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {safeLinks.map((link, idx) => (
            <a
              key={`${link.href}-${idx}`}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] hover:border-[#d76737]/50 px-2.5 py-1 text-[12px] font-medium text-white/85 transition-colors"
            >
              <span className="truncate max-w-[140px]">{link.label}</span>
              <ExternalLink size={11} className="shrink-0 text-white/50" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}

      <div className="mt-3.5 flex items-center">
        <button
          type="button"
          data-testid="tag-card-explore"
          onClick={(e) => {
            e.stopPropagation()
            onOpenExplore?.(tag)
          }}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black font-medium text-[13px] px-3.5 py-2 min-h-[36px] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>
            Записи по #{tag.slug}
            {typeof tag.postsCount === 'number' && tag.postsCount > 0
              ? ` · ${tag.postsCount}`
              : ''}
          </span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

export function InlineMention({
  segments,
  profilesByKey,
  tagsByKey = {},
  currentUserId = null,
  currentUsername = null,
  avatarSize = DEFAULT_AVATAR_SIZE,
  className,
  highlightQuery,
  onOpenProfile,
  onMessage,
  onOpenTagExplore,
  onOpenChange,
}: InlineMentionProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const isHoverDevice = useHoverDevice()
  const instanceId = useId()
  const [activeEntry, setActiveEntry] = useState<ActiveEntry | null>(null)
  const [position, setPosition] = useState<CardPosition | null>(null)
  const [cardHeight, setCardHeight] = useState(0)
  const [mounted, setMounted] = useState(false)

  const containerRef = useRef<HTMLSpanElement | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>())
  const closeTimerRef = useRef<number | null>(null)
  const openedByHoverAtRef = useRef<number>(0)
  const lastPointerTypeRef = useRef<string>('mouse')
  const suppressFocusOpenRef = useRef<boolean>(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(() => clearCloseTimer, [clearCloseTimer])

  const commitActive = useCallback(
    (next: ActiveEntry | null) => {
      setActiveEntry(next)
      onOpenChange?.(next?.key ?? null)
    },
    [onOpenChange]
  )

  const open = useCallback(
    (entry: ActiveEntry, viaHover = false) => {
      clearCloseTimer()
      openedByHoverAtRef.current = viaHover ? Date.now() : 0
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(MENTION_OPEN_EVENT, { detail: { instanceId } })
        )
      }
      commitActive(entry)
    },
    [clearCloseTimer, commitActive, instanceId]
  )

  const close = useCallback(() => {
    clearCloseTimer()
    openedByHoverAtRef.current = 0
    commitActive(null)
  }, [clearCloseTimer, commitActive])

  const scheduleClose = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      openedByHoverAtRef.current = 0
      commitActive(null)
    }, CLOSE_DELAY_MS)
  }, [clearCloseTimer, commitActive])

  // Закрываем открытую карточку, если пользователь открыл другое упоминание на странице
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOtherOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ instanceId?: string }>).detail
      if (detail?.instanceId && detail.instanceId !== instanceId) {
        clearCloseTimer()
        commitActive(null)
      }
    }
    window.addEventListener(MENTION_OPEN_EVENT, onOtherOpen)
    return () => window.removeEventListener(MENTION_OPEN_EVENT, onOtherOpen)
  }, [clearCloseTimer, commitActive, instanceId])

  const measure = useCallback(
    (triggerKey: string) => {
      if (typeof window === 'undefined') return
      const trigger = triggerRefs.current.get(triggerKey)
      if (!trigger) return

      const triggerRect = trigger.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight

      // Если триггер ушёл далеко за пределы экрана при скролле — закрываем поповер
      if (triggerRect.bottom < -24 || triggerRect.top > viewportHeight + 24) {
        close()
        return
      }

      const width = Math.min(
        CARD_WIDTH_PX,
        Math.max(viewportWidth - EDGE_PADDING_PX * 2, 0)
      )
      const center = triggerRect.left + triggerRect.width / 2
      const maxLeft = Math.max(viewportWidth - width - EDGE_PADDING_PX, EDGE_PADDING_PX)
      const left = Math.min(Math.max(center - width / 2, EDGE_PADDING_PX), maxLeft)

      setPosition({
        left,
        originX: center - left,
        spaceAbove: triggerRect.top,
        spaceBelow: viewportHeight - triggerRect.bottom,
        triggerBottom: triggerRect.bottom,
        triggerTop: triggerRect.top,
        viewportHeight,
        width,
      })
    },
    [close]
  )

  useLayoutEffect(() => {
    if (!activeEntry) {
      setPosition(null)
      return
    }
    measure(activeEntry.triggerKey)
    const remeasure = () => measure(activeEntry.triggerKey)
    window.addEventListener('resize', remeasure)
    window.addEventListener('scroll', remeasure, true)
    return () => {
      window.removeEventListener('resize', remeasure)
      window.removeEventListener('scroll', remeasure, true)
    }
  }, [activeEntry, measure])

  useLayoutEffect(() => {
    const node = cardRef.current
    if (node) {
      setCardHeight(node.offsetHeight)
    }
  }, [activeEntry, position])

  useEffect(() => {
    if (!activeEntry) return

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      const trigger = triggerRefs.current.get(activeEntry.triggerKey)
      const shouldRestoreFocus = Boolean(
        document.activeElement && cardRef.current?.contains(document.activeElement)
      )
      close()
      if (shouldRestoreFocus && trigger) {
        suppressFocusOpenRef.current = true
        trigger.focus({ preventScroll: true })
        suppressFocusOpenRef.current = false
      }
    }

    const handleOutsidePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null
      if (!target) return
      const trigger = triggerRefs.current.get(activeEntry.triggerKey)
      if (trigger?.contains(target)) return
      if (cardRef.current?.contains(target)) return
      close()
    }

    document.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('mousedown', handleOutsidePointerDown)
    document.addEventListener('touchstart', handleOutsidePointerDown, { passive: true })
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('mousedown', handleOutsidePointerDown)
      document.removeEventListener('touchstart', handleOutsidePointerDown)
    }
  }, [activeEntry, close])

  const handleContainerBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null
    if (!next) return
    if (containerRef.current?.contains(next) || cardRef.current?.contains(next)) {
      return
    }
    close()
  }

  const handleTriggerFocus = (
    event: FocusEvent<HTMLButtonElement>,
    entry: ActiveEntry
  ) => {
    if (suppressFocusOpenRef.current) return
    if (event.currentTarget.matches(':focus-visible')) {
      open(entry, false)
    }
  }

  const activeProfile =
    activeEntry?.kind === 'mention' ? profilesByKey[activeEntry.key] : undefined
  const activeTag =
    activeEntry?.kind === 'tag' ? tagsByKey?.[activeEntry.key] ?? undefined : undefined
  const hasPopoverTarget = Boolean(activeProfile || activeTag)
  const estimatedHeight = cardHeight > 0 ? cardHeight : 210
  const requiredSpace = estimatedHeight + EDGE_PADDING_PX
  const flipUp = Boolean(
    position &&
      position.spaceBelow < requiredSpace &&
      position.spaceAbove >= requiredSpace
  )
  const enterOffset = flipUp ? ENTER_OFFSET_PX : -ENTER_OFFSET_PX

  const isActiveSelf = Boolean(
    activeProfile &&
      ((currentUserId && activeProfile.id === currentUserId) ||
        (currentUsername &&
          activeProfile.username.toLowerCase() === currentUsername.replace(/^@+/, '').toLowerCase()))
  )

  return (
    <span
      ref={containerRef}
      className={cn('inline', className)}
      onBlur={handleContainerBlur}
    >
      {segments.map((segment, index) => {
        if (segment.type === 'text') {
          return (
            <Fragment key={`seg-t-${index}`}>
              {renderHighlightedText(segment.value, highlightQuery)}
            </Fragment>
          )
        }

        if (segment.type === 'tag') {
          const tag = tagsByKey?.[segment.key]
          if (!tag) {
            // Unregistered or invisible #word -> clean muted accent button linking to Explore #word
            return (
              <button
                key={`seg-tag-raw-${index}-${segment.key}`}
                type="button"
                data-testid={`tag-unregistered-${segment.key}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenTagExplore?.(segment.slug, null)
                }}
                className="inline cursor-pointer font-medium text-[#d76737]/90 hover:text-[#d76737] hover:underline decoration-[#d76737]/50 underline-offset-2 transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d76737]"
              >
                {renderHighlightedText(segment.raw, highlightQuery)}
              </button>
            )
          }

          const triggerKey = `${instanceId}-tag-${index}-${segment.key}`
          const isOpen =
            activeEntry?.triggerKey === triggerKey && activeEntry.kind === 'tag'
          const cardId = `inline-tag-${triggerKey}`

          return (
            <button
              key={triggerKey}
              type="button"
              aria-controls={cardId}
              aria-expanded={isOpen}
              data-testid={`tag-trigger-${segment.key}`}
              data-tag-open={isOpen ? 'true' : 'false'}
              className={cn(
                'group mx-[0.12em] inline-flex cursor-pointer items-center gap-[0.32em] rounded-[0.3em] align-middle font-medium text-inherit outline-none',
                'focus-visible:ring-2 focus-visible:ring-[#d76737] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060608]'
              )}
              onPointerDown={(e) => {
                lastPointerTypeRef.current = e.pointerType || 'mouse'
              }}
              onClick={(e) => {
                e.stopPropagation()
                if (!isOpen) {
                  open({ triggerKey, kind: 'tag', key: segment.key }, false)
                  return
                }
                if (
                  openedByHoverAtRef.current > 0 &&
                  Date.now() - openedByHoverAtRef.current < 350
                ) {
                  openedByHoverAtRef.current = 0
                  return
                }
                close()
              }}
              onFocus={(event) =>
                handleTriggerFocus(event, { triggerKey, kind: 'tag', key: segment.key })
              }
              onMouseEnter={() => {
                if (isHoverDevice && lastPointerTypeRef.current !== 'touch') {
                  open({ triggerKey, kind: 'tag', key: segment.key }, true)
                }
              }}
              onMouseLeave={() => {
                if (isHoverDevice && lastPointerTypeRef.current !== 'touch') {
                  scheduleClose()
                }
              }}
              ref={(node) => {
                if (node) {
                  triggerRefs.current.set(triggerKey, node)
                } else {
                  triggerRefs.current.delete(triggerKey)
                }
              }}
            >
              <TagAvatar
                src={tag.avatarUrl}
                displayName={tag.displayName}
                size={avatarSize}
                className={cn(
                  'ring-1 transition-[box-shadow] duration-150 ease-out',
                  isOpen
                    ? 'ring-[#d76737]/70'
                    : 'ring-white/15 group-hover:ring-[#d76737]/70'
                )}
              />
              <span
                className={cn(
                  'border-b-[1.5px] pb-[0.06em] leading-none transition-colors duration-150 ease-out',
                  isOpen
                    ? 'border-[#d76737]'
                    : 'border-white/25 group-hover:border-[#d76737]/80'
                )}
              >
                {tag.displayName}
              </span>
            </button>
          )
        }

        const profile = profilesByKey[segment.key]
        if (!profile) {
          return (
            <Fragment key={`seg-u-${index}`}>
              {renderHighlightedText(segment.raw, highlightQuery)}
            </Fragment>
          )
        }

        const triggerKey = `${instanceId}-${index}-${segment.key}`
        const isOpen =
          activeEntry?.triggerKey === triggerKey && activeEntry.kind === 'mention'
        const cardId = `inline-mention-${triggerKey}`
        const displayName = profile.name?.trim() || `@${profile.username}`

        return (
          <button
            key={triggerKey}
            type="button"
            aria-controls={cardId}
            aria-expanded={isOpen}
            data-testid={`mention-trigger-${segment.key}`}
            data-mention-open={isOpen ? 'true' : 'false'}
            className={cn(
              'group mx-[0.12em] inline-flex cursor-pointer items-center gap-[0.32em] rounded-[0.3em] align-middle font-medium text-inherit outline-none',
              'focus-visible:ring-2 focus-visible:ring-[#d76737] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060608]'
            )}
            onPointerDown={(e) => {
              lastPointerTypeRef.current = e.pointerType || 'mouse'
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (!isOpen) {
                open({ triggerKey, kind: 'mention', key: segment.key }, false)
                return
              }
              // Если наведение только что открыло карточку (< 350мс назад), не схлопываем её первым кликом
              if (
                openedByHoverAtRef.current > 0 &&
                Date.now() - openedByHoverAtRef.current < 350
              ) {
                openedByHoverAtRef.current = 0
                return
              }
              close()
            }}
            onFocus={(event) =>
              handleTriggerFocus(event, { triggerKey, kind: 'mention', key: segment.key })
            }
            onMouseEnter={() => {
              if (isHoverDevice && lastPointerTypeRef.current !== 'touch') {
                open({ triggerKey, kind: 'mention', key: segment.key }, true)
              }
            }}
            onMouseLeave={() => {
              if (isHoverDevice && lastPointerTypeRef.current !== 'touch') {
                scheduleClose()
              }
            }}
            ref={(node) => {
              if (node) {
                triggerRefs.current.set(triggerKey, node)
              } else {
                triggerRefs.current.delete(triggerKey)
              }
            }}
          >
            <MentionAvatar
              src={profile.avatar}
              name={displayName}
              username={profile.username}
              size={avatarSize}
              className={cn(
                'ring-1 transition-[box-shadow] duration-150 ease-out',
                isOpen
                  ? 'ring-[#d76737]/70'
                  : 'ring-white/15 group-hover:ring-[#d76737]/70'
              )}
            />
            <span
              className={cn(
                'border-b-[1.5px] pb-[0.06em] leading-none transition-colors duration-150 ease-out',
                isOpen
                  ? 'border-[#d76737]'
                  : 'border-white/25 group-hover:border-white/55'
              )}
            >
              {displayName}
            </span>
          </button>
        )
      })}

      {mounted &&
        createPortal(
          <AnimatePresence>
            {hasPopoverTarget && activeEntry && position ? (
              <motion.div
                key={`mention-popover-${activeEntry.triggerKey}`}
                ref={cardRef}
                initial={
                  shouldReduceMotion
                    ? { opacity: 1 }
                    : { opacity: 0, scale: 0.97, y: enterOffset }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  shouldReduceMotion
                    ? { opacity: 0, transition: INSTANT }
                    : {
                        opacity: 0,
                        scale: 0.97,
                        transition: EXIT_TRANSITION,
                        y: enterOffset,
                      }
                }
                transition={shouldReduceMotion ? INSTANT : SPRING}
                className={cn('fixed z-[9990]', flipUp ? 'pb-2' : 'pt-2')}
                onMouseEnter={clearCloseTimer}
                onMouseLeave={() => {
                  if (isHoverDevice && lastPointerTypeRef.current !== 'touch') {
                    scheduleClose()
                  }
                }}
                onBlur={handleContainerBlur}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  left: position.left,
                  width: position.width,
                  ...(flipUp
                    ? { bottom: position.viewportHeight - position.triggerTop }
                    : { top: position.triggerBottom }),
                  transformOrigin: `${position.originX}px ${
                    flipUp ? `calc(100% - ${CARD_GAP_PX}px)` : `${CARD_GAP_PX}px`
                  }`,
                }}
              >
                {activeTag ? (
                  <TagProjectCard
                    cardId={`inline-tag-${activeEntry.triggerKey}`}
                    tag={activeTag}
                    onOpenExplore={(tagObj) => {
                      close()
                      onOpenTagExplore?.(tagObj.slug, tagObj)
                    }}
                  />
                ) : activeProfile ? (
                  <MentionProfileCard
                    cardId={`inline-mention-${activeEntry.triggerKey}`}
                    profile={activeProfile}
                    isSelf={isActiveSelf}
                    onOpenProfile={(prof) => {
                      close()
                      onOpenProfile?.(prof)
                    }}
                    onMessage={(prof) => {
                      close()
                      onMessage?.(prof)
                    }}
                  />
                ) : null}
              </motion.div>
            ) : null}
          </AnimatePresence>,
          document.body
        )}
    </span>
  )
}
