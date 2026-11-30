'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { VerifiedBadge } from '@/components/ogonek/ui/verified-badge'
import { getInitials } from '@/lib/ogonek/initials'
import type { MentionCandidate } from '@/lib/ogonek/mentions'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'

type Props = {
  isOpen: boolean
  anchorRef: React.RefObject<HTMLTextAreaElement | null>
  candidates: MentionCandidate[]
  highlightedIndex: number
  loading?: boolean
  query: string
  onHighlight: (index: number) => void
  onSelect: (candidate: MentionCandidate) => void
  onClose: () => void
}

function CandidateAvatar({ candidate }: { candidate: MentionCandidate }) {
  const resolved = usePhotoUrl(candidate.avatar)
  const effectiveSrc =
    resolved ||
    (candidate.avatar &&
    (candidate.avatar.startsWith('http://') ||
      candidate.avatar.startsWith('https://') ||
      candidate.avatar.startsWith('data:') ||
      candidate.avatar.startsWith('blob:') ||
      candidate.avatar.startsWith('/'))
      ? candidate.avatar
      : null)

  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [effectiveSrc])

  if (effectiveSrc && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={effectiveSrc}
        alt=""
        onError={() => setFailed(true)}
        className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-white/15 bg-[#18181f]"
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className="w-8 h-8 rounded-full bg-[#18181f] ring-1 ring-white/15 flex items-center justify-center text-[13px] font-semibold text-white/85 shrink-0 select-none"
    >
      {getInitials(candidate.name, candidate.username)}
    </span>
  )
}

export function ComposerMentionMenu({
  isOpen,
  anchorRef,
  candidates,
  highlightedIndex,
  loading = false,
  query,
  onHighlight,
  onSelect,
  onClose,
}: Props) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [pos, setPos] = useState<{
    left: number
    width: number
    top?: number
    bottom?: number
  } | null>(null)

  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      setPos(null)
      return
    }

    const update = () => {
      const el = anchorRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const width = Math.min(Math.max(rect.width, 280), vw - 16)
      const left = Math.max(8, Math.min(rect.left, vw - width - 8))
      const spaceBelow = vh - rect.bottom - 12
      const spaceAbove = rect.top - 12

      if (spaceBelow >= 190 || spaceBelow >= spaceAbove) {
        setPos({ left, width, top: Math.min(rect.bottom + 4, vh - 120) })
      } else {
        setPos({ left, width, bottom: Math.max(12, vh - rect.top + 4) })
      }
    }

    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [isOpen, anchorRef, candidates.length, query])

  useEffect(() => {
    if (!isOpen) return
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (anchorRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('#composer-mention-btn')) return
      onClose()
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('touchstart', handleOutside, { passive: true })
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('touchstart', handleOutside)
    }
  }, [isOpen, anchorRef, onClose])

  useEffect(() => {
    const activeBtn = itemRefs.current[highlightedIndex]
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIndex, isOpen])

  if (!isOpen || !pos || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Упомянуть участника"
      data-testid="composer-mention-menu"
      className="fixed z-[125] rounded-2xl border border-white/[0.14] bg-[#08080a] p-1.5 shadow-[0_24px_80px_rgba(0,0,0,0.95)] max-h-56 overflow-y-auto text-white select-none"
      style={{
        left: pos.left,
        width: pos.width,
        ...(typeof pos.top === 'number' ? { top: pos.top } : { bottom: pos.bottom }),
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {candidates.length === 0 ? (
        <div className="px-3 py-3 text-[13px] text-white/55 flex items-center gap-2">
          {loading ? (
            <>
              <Loader2 size={14} className="animate-spin text-[#d76737]" />
              <span>Ищем участников…</span>
            </>
          ) : (
            <span>
              {query.trim()
                ? `Никого не найдено по «@${query.trim()}»`
                : 'Начните вводить имя или @username'}
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-0.5">
          {candidates.map((c, idx) => {
            const isHighlighted = idx === highlightedIndex
            const displayName = c.name?.trim() || `@${c.username}`
            return (
              <button
                key={`${c.id}-${c.username}`}
                ref={(node) => {
                  itemRefs.current[idx] = node
                }}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                data-testid={`composer-mention-option-${c.username}`}
                onMouseEnter={() => onHighlight(idx)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(c)
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                  isHighlighted
                    ? 'bg-white/[0.1]'
                    : 'hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <CandidateAvatar candidate={c} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate font-semibold text-[14px] text-white leading-tight">
                        {displayName}
                      </span>
                      {c.verified && <VerifiedBadge size="xs" />}
                      {c.isFriend && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[13px] leading-none font-medium bg-[#d76737]/15 text-[#d76737] border border-[#d76737]/30 shrink-0">
                          Друг
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[13px] text-white/50">
                      @{c.username}
                    </p>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 text-[13px] font-medium text-white/75 tabular-nums shrink-0">
                  <span aria-hidden="true">🔥</span>
                  <span>{c.streak}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>,
    document.body
  )
}
