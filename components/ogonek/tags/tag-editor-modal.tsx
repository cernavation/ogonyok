'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Hash, X } from 'lucide-react'
import type { WinlogTag } from '@/lib/ogonek/tags'
import { TagEditorForm } from './tag-editor-form'

type Props = {
  isOpen: boolean
  initialSlug?: string
  viewerId?: string | null
  viewerUsername?: string | null
  onCreated: (tag: WinlogTag) => void
  onClose: () => void
}

export function TagEditorModal({
  isOpen,
  initialSlug = '',
  viewerId = null,
  viewerUsername = null,
  onCreated,
  onClose,
}: Props) {
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isOpen, onClose])

  if (!isOpen || typeof document === 'undefined') return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Создать тег"
      data-testid="composer-create-tag-modal"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.14] bg-[#060608] text-white shadow-[0_24px_80px_rgba(0,0,0,0.95)]"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#060608]/95 backdrop-blur px-4 py-3.5">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-[#d76737]/15 border border-[#d76737]/30 flex items-center justify-center text-[#d76737]">
              <Hash size={14} />
            </span>
            <h3 className="text-[15px] font-semibold text-white">
              Новый #тег или проект
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="w-8 h-8 rounded-full border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] flex items-center justify-center text-white/65 hover:text-white transition-colors cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-4">
          <TagEditorForm
            compact
            initialSlug={initialSlug}
            viewerId={viewerId}
            viewerUsername={viewerUsername}
            onSaved={onCreated}
            onCancel={onClose}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}
