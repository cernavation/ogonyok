'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Hash, Loader2, Lock, Settings, Sparkles } from 'lucide-react'
import { TagAvatar } from '@/components/ui/inline-mention'
import { isValidTagSlug, normalizeTagSlug, type WinlogTag } from '@/lib/ogonek/tags'

type Props = {
  isOpen: boolean
  anchorRef: React.RefObject<HTMLTextAreaElement | null>
  myTags: WinlogTag[]
  recentTags: WinlogTag[]
  publicTags: WinlogTag[]
  viewerId?: string | null
  highlightedIndex: number
  loading?: boolean
  query: string
  onHighlight: (index: number) => void
  onSelect: (tag: WinlogTag) => void
  onCreateNew: (slug: string) => void
  onOpenSettings: () => void
  onClose: () => void
}

export function buildComposerTagFlatList(
  myTags: WinlogTag[],
  recentTags: WinlogTag[],
  publicTags: WinlogTag[],
): {
  personalSection: WinlogTag[]
  communitySection: WinlogTag[]
  flat: WinlogTag[]
} {
  const seenIds = new Set<string>()
  const personalSection: WinlogTag[] = []

  for (const t of recentTags) {
    if (!seenIds.has(t.id)) {
      seenIds.add(t.id)
      personalSection.push(t)
    }
  }
  for (const t of myTags) {
    if (!seenIds.has(t.id)) {
      seenIds.add(t.id)
      personalSection.push(t)
    }
  }

  const communitySection: WinlogTag[] = []
  for (const t of publicTags) {
    if (!seenIds.has(t.id)) {
      seenIds.add(t.id)
      communitySection.push(t)
    }
  }

  return {
    personalSection,
    communitySection,
    flat: [...personalSection, ...communitySection],
  }
}

export function ComposerTagMenu({
  isOpen,
  anchorRef,
  myTags,
  recentTags,
  publicTags,
  viewerId = null,
  highlightedIndex,
  loading = false,
  query,
  onHighlight,
  onSelect,
  onCreateNew,
  onOpenSettings,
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

  const { personalSection, communitySection, flat } = useMemo(
    () => buildComposerTagFlatList(myTags, recentTags, publicTags),
    [myTags, recentTags, publicTags],
  )

  const cleanQuery = normalizeTagSlug(query)
  const hasExactMatch = useMemo(
    () => Boolean(cleanQuery && flat.some((t) => t.slugNormalized === cleanQuery)),
    [cleanQuery, flat],
  )
  const showCreateButton = !hasExactMatch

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
      const width = Math.min(Math.max(rect.width, 290), vw - 16)
      const left = Math.max(8, Math.min(rect.left, vw - width - 8))
      const spaceBelow = vh - rect.bottom - 12
      const spaceAbove = rect.top - 12

      if (spaceBelow >= 210 || spaceBelow >= spaceAbove) {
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
  }, [isOpen, anchorRef, flat.length, query])

  useEffect(() => {
    if (!isOpen) return
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (anchorRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('#composer-tag-btn')) return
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

  const renderRow = (tag: WinlogTag, globalIdx: number) => {
    const isHighlighted = globalIdx === highlightedIndex
    const isMine = Boolean(viewerId && tag.ownerId === viewerId)
    return (
      <button
        key={`${tag.id}-${tag.slug}`}
        ref={(node) => {
          itemRefs.current[globalIdx] = node
        }}
        type="button"
        role="option"
        aria-selected={isHighlighted}
        data-testid={`composer-tag-option-${tag.slugNormalized}`}
        onMouseEnter={() => onHighlight(globalIdx)}
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onClick={(e) => {
          e.stopPropagation()
          onSelect(tag)
        }}
        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
          isHighlighted ? 'bg-white/[0.1]' : 'hover:bg-white/[0.06]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <TagAvatar
            src={tag.avatarUrl}
            displayName={tag.displayName}
            size={30}
            className="ring-1 ring-white/15"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate font-semibold text-[14px] text-white leading-tight">
                {tag.displayName}
              </span>
              {!tag.isPublic ? (
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] leading-none font-medium bg-white/[0.07] text-white/75 border border-white/[0.12] shrink-0">
                  <Lock size={10} />
                  <span>Личный</span>
                </span>
              ) : isMine ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] leading-none font-medium bg-[#d76737]/15 text-[#d76737] border border-[#d76737]/30 shrink-0">
                  Мой
                </span>
              ) : null}
            </div>
            <p className="truncate text-[12px] text-white/50">
              #{tag.slug}
              {tag.description ? ` · ${tag.description}` : ''}
            </p>
          </div>
        </div>

        {tag.usageScope === 'everyone' && !isMine && (
          <Sparkles size={13} className="text-[#d76737]/75 shrink-0" />
        )}
      </button>
    )
  }

  return createPortal(
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Выбрать или создать #тег"
      data-testid="composer-tag-menu"
      className="fixed z-[125] rounded-2xl border border-white/[0.14] bg-[#08080a] p-1.5 shadow-[0_24px_80px_rgba(0,0,0,0.95)] max-h-64 overflow-y-auto text-white select-none"
      style={{
        left: pos.left,
        width: pos.width,
        ...(typeof pos.top === 'number' ? { top: pos.top } : { bottom: pos.bottom }),
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Шапка меню + шестерёнка в настройки тегов */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-white/[0.08] mb-1">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-white/45">
          <Hash size={11} className="text-[#d76737]" />
          <span>Теги и проекты</span>
        </span>
        <button
          type="button"
          data-testid="composer-tag-settings-link"
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onClick={(e) => {
            e.stopPropagation()
            onOpenSettings()
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-white/60 hover:text-[#d76737] transition-colors cursor-pointer"
        >
          <Settings size={11} />
          <span>Настроить теги →</span>
        </button>
      </div>

      {flat.length === 0 ? (
        <div className="px-3 py-2.5 text-[13px] text-white/55 flex items-center gap-2">
          {loading ? (
            <>
              <Loader2 size={14} className="animate-spin text-[#d76737]" />
              <span>Ищем теги…</span>
            </>
          ) : (
            <span>
              {cleanQuery
                ? `Тег #${cleanQuery} ещё не создан`
                : 'У тебя пока нет сохранённых #тегов'}
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-0.5">
          {personalSection.length > 0 && (
            <>
              <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium text-white/40">
                Недавние / Мои теги
              </div>
              {personalSection.map((tag, idx) => renderRow(tag, idx))}
            </>
          )}

          {communitySection.length > 0 && (
            <>
              <div className="px-2.5 pt-1.5 pb-0.5 text-[11px] font-medium text-white/40">
                Публичные теги сообщества
              </div>
              {communitySection.map((tag, idx) =>
                renderRow(tag, personalSection.length + idx),
              )}
            </>
          )}
        </div>
      )}

      {showCreateButton && (
        <div className="pt-1 mt-1 border-t border-white/[0.08]">
          <button
            type="button"
            data-testid="composer-tag-create-cta"
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onClick={(e) => {
              e.stopPropagation()
              onCreateNew(isValidTagSlug(cleanQuery) ? cleanQuery : cleanQuery)
            }}
            className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-[#d76737] hover:bg-[#d76737]/12 transition-colors cursor-pointer"
          >
            <Hash size={14} className="shrink-0" />
            <span className="truncate">
              {cleanQuery ? `+ Создать тег #${cleanQuery}` : '+ Создать новый тег'}
            </span>
          </button>
        </div>
      )}
    </div>,
    document.body,
  )
}
