'use client'

import { Download, X } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  imageUrl: string
  title?: string
  onClose: () => void
}

export function ChatMediaLightbox({ imageUrl, title, onClose }: Props) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const content = (
    <div
      data-testid="chat-media-lightbox"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/92 p-4 backdrop-blur-md animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] max-w-[92vw] overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
          <a
            href={imageUrl}
            download={title || 'winlog-photo.jpg'}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md hover:bg-black/90 transition-colors"
            title="Скачать фото"
          >
            <Download size={16} />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md hover:bg-black/90 transition-colors cursor-pointer"
            aria-label="Закрыть (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt={title || 'Фотография'}
          className="max-h-[88vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
        />
      </div>
    </div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body)
  }
  return content
}
