'use client'

import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'

type Props = {
  source: string
  alt: string
  onOpen: (resolvedUrl: string) => void
  className?: string
}

export function VaultPhotoThumb({ source, alt, onOpen, className = '' }: Props) {
  const url = usePhotoUrl(source)
  if (!url) return null

  return (
    <button
      type="button"
      onClick={() => onOpen(url)}
      className={`group relative overflow-hidden rounded-xl border border-white/[0.12] bg-black focus:outline-none ${className}`}
      aria-label={`Открыть фото: ${alt}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={alt}
        loading="lazy"
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
      />
    </button>
  )
}
