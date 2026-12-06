'use client'

import React, { useState } from 'react'
import { cn } from '@/lib/utils'
import { isRichTextHtml, parseRichTextAst, type RichTextAstNode } from '@/lib/ogonek/rich-text'
import type { MentionProfile } from '@/lib/ogonek/mentions'
import type { WinlogTag } from '@/lib/ogonek/tags'
import { InlineMentionText } from './inline-mention-text'
import { Lightbox } from './lightbox'

export type RichTextContentProps = {
  text?: string | null
  className?: string
  highlightQuery?: string
  onOpenProfile?: (userIdOrUsername: string) => void
  onMessage?: (profile: MentionProfile) => void
  onOpenTagExplore?: (slug: string, tag?: WinlogTag | null) => void
  onImageClick?: (src: string) => void
  /** Compact inline mode for single-line / card preview blocks where media should be omitted */
  compactPlain?: boolean
}

export function RichTextContent({
  text,
  className,
  highlightQuery,
  onOpenProfile,
  onMessage,
  onOpenTagExplore,
  onImageClick,
  compactPlain = false,
}: RichTextContentProps) {
  const [fallbackLightboxSrc, setFallbackLightboxSrc] = useState<string | null>(null)
  const raw = typeof text === 'string' ? text : ''

  if (!raw) return null

  const openImage = (src: string) => {
    if (onImageClick) {
      onImageClick(src)
    } else {
      setFallbackLightboxSrc(src)
    }
  }

  if (!isRichTextHtml(raw) || compactPlain) {
    return (
      <span className={cn('whitespace-pre-line break-words [overflow-wrap:anywhere]', className)}>
        <InlineMentionText
          text={raw}
          highlightQuery={highlightQuery}
          onOpenProfile={onOpenProfile}
          onMessage={onMessage}
          onOpenTagExplore={onOpenTagExplore}
        />
      </span>
    )
  }

  const ast = parseRichTextAst(raw)

  const renderNode = (
    node: RichTextAstNode,
    key: string,
    suppressMentions: boolean,
  ): React.ReactNode => {
    if (node.type === 'text') {
      if (suppressMentions) return node.text
      return (
        <InlineMentionText
          key={key}
          text={node.text}
          highlightQuery={highlightQuery}
          onOpenProfile={onOpenProfile}
          onMessage={onMessage}
          onOpenTagExplore={onOpenTagExplore}
        />
      )
    }

    const childSuppress = suppressMentions || node.tag === 'a' || node.tag === 'code' || node.tag === 'pre'
    const renderedChildren = node.children.map((ch, idx) => renderNode(ch, `${key}-${idx}`, childSuppress))
    const alignStyle = node.attrs.textAlign ? { textAlign: node.attrs.textAlign } : undefined

    switch (node.tag) {
      case 'p':
        return (
          <p key={key} style={alignStyle} className="my-2 first:mt-0 last:mb-0 leading-relaxed break-words [overflow-wrap:anywhere]">
            {renderedChildren.length > 0 ? renderedChildren : <br />}
          </p>
        )
      case 'br':
        return <br key={key} />
      case 'hr':
        return <hr key={key} className="my-4 border-t border-white/[0.1]" />
      case 'h1':
        return (
          <h1 key={key} style={alignStyle} className="mt-3 mb-1.5 text-xl sm:text-2xl font-bold text-white leading-tight break-words">
            {renderedChildren}
          </h1>
        )
      case 'h2':
        return (
          <h2 key={key} style={alignStyle} className="mt-3 mb-1.5 text-lg sm:text-xl font-semibold text-white leading-snug break-words">
            {renderedChildren}
          </h2>
        )
      case 'h3':
        return (
          <h3 key={key} style={alignStyle} className="mt-2.5 mb-1 text-base sm:text-lg font-semibold text-white leading-snug break-words">
            {renderedChildren}
          </h3>
        )
      case 'strong':
      case 'b':
        return <strong key={key} className="font-bold text-white">{renderedChildren}</strong>
      case 'em':
      case 'i':
        return <em key={key} className="italic">{renderedChildren}</em>
      case 'u':
        return <u key={key} className="underline underline-offset-2">{renderedChildren}</u>
      case 's':
      case 'del':
        return <s key={key} className="line-through text-white/60">{renderedChildren}</s>
      case 'mark':
        return (
          <mark key={key} className="rounded bg-[#d76737]/28 px-1 text-white">
            {renderedChildren}
          </mark>
        )
      case 'code':
        return (
          <code key={key} className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[13px] text-[#f4f4f6]">
            {renderedChildren}
          </code>
        )
      case 'pre':
        return (
          <pre key={key} className="my-2.5 overflow-x-auto rounded-xl border border-white/[0.1] bg-black p-3 font-mono text-xs sm:text-[13px] leading-relaxed text-[#f4f4f6]">
            {renderedChildren}
          </pre>
        )
      case 'blockquote':
        return (
          <blockquote key={key} className="my-2.5 border-s-2 border-[#d76737] ps-3.5 text-white/75 italic">
            {renderedChildren}
          </blockquote>
        )
      case 'ul':
        return <ul key={key} className="my-2 ms-5 list-disc space-y-1">{renderedChildren}</ul>
      case 'ol':
        return <ol key={key} className="my-2 ms-5 list-decimal space-y-1">{renderedChildren}</ol>
      case 'li':
        return <li key={key} className="[&>p]:my-0 leading-relaxed">{renderedChildren}</li>
      case 'a':
        if (!node.attrs.href) {
          return <React.Fragment key={key}>{renderedChildren}</React.Fragment>
        }
        return (
          <a
            key={key}
            href={node.attrs.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-[#60a5fa] underline underline-offset-2 hover:text-[#93c5fd] transition-colors break-words cursor-pointer"
          >
            {renderedChildren}
          </a>
        )
      case 'img':
        if (!node.attrs.src) return null
        return (
          <button
            key={key}
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              openImage(node.attrs.src!)
            }}
            aria-label={node.attrs.alt || 'Открыть изображение'}
            className="block my-3 max-w-full rounded-2xl overflow-hidden border border-white/[0.08] bg-black cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#d76737]/50"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={node.attrs.src}
              alt={node.attrs.alt || 'Изображение записи'}
              loading="lazy"
              className="max-h-[420px] w-auto max-w-full object-contain block"
            />
          </button>
        )
      default:
        return <React.Fragment key={key}>{renderedChildren}</React.Fragment>
    }
  }

  return (
    <>
      <div className={cn('winlog-richtext min-w-0 w-full text-[var(--text-primary)]', className)}>
        {ast.map((node, idx) => renderNode(node, `rt-${idx}`, false))}
      </div>
      {fallbackLightboxSrc && (
        <Lightbox src={fallbackLightboxSrc} onClose={() => setFallbackLightboxSrc(null)} />
      )}
    </>
  )
}
