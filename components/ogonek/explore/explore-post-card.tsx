'use client'

import React from 'react'
import { Star, Trophy } from 'lucide-react'
import { SMART_TOPIC_BY_ID, type SmartTopicId } from '@/lib/ogonek/smart-search'
import { SHORT_TOPIC_LABELS, type ExplorePostItem } from '@/lib/server/explore-search'
import { getInitials } from '@/lib/ogonek/initials'
import { extractRichTextImageUrls, richTextToPlainText } from '@/lib/ogonek/rich-text'
import { InlineMentionText } from '../inline-mention-text'
import { UserAvatar, VerifiedBadge } from '../ui'

type Props = {
  post: ExplorePostItem
  searchQuery?: string
  onOpenAuthor: (authorId: string, isMe: boolean) => void
  onOpenDayModal: (post: ExplorePostItem) => void
  onSelectTopic?: (topicId: SmartTopicId) => void
  onLightbox?: (url: string) => void
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function HighlightedText({
  text,
  terms,
}: {
  text: string
  terms: string[]
}) {
  const cleanTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))
  ).sort((a, b) => b.length - a.length)

  if (!text || cleanTerms.length === 0) {
    return <>{text}</>
  }

  const pattern = new RegExp(`(${cleanTerms.map(escapeRegExp).join('|')})`, 'gi')
  const parts = text.split(pattern)

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null
        const isMatch = cleanTerms.some((t) => part.toLowerCase() === t.toLowerCase())
        return isMatch ? (
          <mark
            key={idx}
            className="bg-[#d76737]/25 text-[#f6a17a] rounded px-0.5 font-semibold"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      })}
    </>
  )
}

function formatPostDate(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

function pickPrimaryText(post: ExplorePostItem, terms: string[]): string {
  const lowerTerms = terms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2)
  if (lowerTerms.length > 0) {
    const matchedPride = post.prides.find((p) =>
      lowerTerms.some((t) => richTextToPlainText(p.text).toLowerCase().includes(t))
    )
    if (matchedPride) return richTextToPlainText(matchedPride.text) || 'Фото дня'

    const matchedGrat = post.gratitudes.find((g) =>
      lowerTerms.some((t) => richTextToPlainText(g.text).toLowerCase().includes(t))
    )
    if (matchedGrat) return richTextToPlainText(matchedGrat.text) || 'Фото дня'
  }
  return (
    richTextToPlainText(post.prides[0]?.text) ||
    richTextToPlainText(post.title) ||
    `День #${post.dayNumber}`
  )
}

/**
 * Ультра-компактная карточка записи в 1 колонку:
 *  - строго 1 главная/совпавшая гордость с обрезкой `line-clamp-3`
 *  - максимум 2 тематических бейджа
 *  - компактное превью фото справа (если есть), без раздувания высоты
 *  - клик по карточке открывает полную модалку дня
 */
export function ExplorePostCard({
  post,
  searchQuery = '',
  onOpenAuthor,
  onOpenDayModal,
  onSelectTopic,
  onLightbox,
}: Props) {
  const highlightTerms = [
    ...post.matchedHighlights,
    ...(searchQuery.trim() ? [searchQuery.trim().replace(/^[#@]+/, '')] : []),
  ]

  const primaryText = pickPrimaryText(post, highlightTerms)
  const extraPridesCount = Math.max(0, post.prides.length - 1)
  const firstPhoto =
    post.photos[0] ||
    extractRichTextImageUrls(post.prides[0]?.text)[0] ||
    null
  const topTopics = post.matchedTopics.slice(0, 2)

  return (
    <article
      data-testid={`explore-post-card-${post.dayNumber}`}
      onClick={() => onOpenDayModal(post)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpenDayModal(post)
        }
      }}
      className="rounded-2xl bg-[#0a0a0d] border border-white/[0.08] hover:border-white/[0.18] px-4 py-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer min-w-0 text-left"
    >
      {/* Строка 1: Автор + дата/день + оценка */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onOpenAuthor(post.author.id, post.author.isMe)
          }}
          className="flex items-center gap-2 text-left min-w-0 flex-1 group cursor-pointer"
        >
          <UserAvatar
            avatarUrl={post.author.avatar}
            avatarColor={post.author.avatarColor}
            displayName={post.author.name}
            username={post.author.username}
            initials={getInitials(post.author.name, post.author.username)}
            size={30}
            bordered={false}
          />
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[13px] font-bold text-white truncate group-hover:text-[#d76737] transition-colors">
              {post.author.name}
            </span>
            {post.author.verified && <VerifiedBadge size="xs" />}
            <span className="text-[12px] text-white/45 truncate">
              · {formatPostDate(post.date)} · #{post.dayNumber}
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {post.isMilestone && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#d76737]/15 text-[#f28b5e]"
              title={post.milestoneLabel || `Веха #${post.dayNumber}`}
            >
              <Trophy size={11} />
              <span>#{post.dayNumber}</span>
            </span>
          )}
          {post.score !== null && post.score > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/[0.05] text-white tabular-nums">
              <Star size={10} className="text-[#d76737] fill-[#d76737]" />
              <span>{post.score.toFixed(1)}</span>
            </span>
          )}
        </div>
      </div>

      {/* Строка 2: Строго 1 главная гордость (line-clamp-3) + мини-фото справа */}
      <div className="flex items-start gap-3 min-w-0">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] leading-[1.45] text-white/90 line-clamp-3 break-words">
            {primaryText.includes('@') || primaryText.includes('#') ? (
              <InlineMentionText
                text={primaryText}
                highlightQuery={highlightTerms[0] || ''}
                onOpenProfile={(targetUid) => {
                  if (targetUid) onOpenAuthor(targetUid, false)
                }}
              />
            ) : (
              <HighlightedText text={primaryText} terms={highlightTerms} />
            )}
          </p>
        </div>

        {firstPhoto && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onLightbox?.(firstPhoto)
            }}
            aria-label={`Открыть фото дня #${post.dayNumber}`}
            className="w-16 h-16 rounded-xl overflow-hidden border border-white/[0.1] bg-black shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={firstPhoto}
              alt=""
              loading="lazy"
              className="w-full h-full object-cover"
            />
          </button>
        )}
      </div>

      {/* Строка 3: До 2 тем + подпись «+ ещё N · Открыть день →» */}
      <div className="flex items-center justify-between gap-2 min-w-0 pt-0.5">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
          {topTopics.map((tid) => {
            const label = SHORT_TOPIC_LABELS[tid] || SMART_TOPIC_BY_ID[tid]?.tag
            if (!label) return null
            return (
              <button
                key={tid}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectTopic?.(tid)
                }}
                className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/[0.04] hover:bg-[#d76737]/20 text-white/65 hover:text-[#f6a17a] whitespace-nowrap transition-colors cursor-pointer"
              >
                {label}
              </button>
            )
          })}
        </div>

        <span className="text-[11px] font-medium text-white/45 hover:text-[#d76737] whitespace-nowrap shrink-0">
          {extraPridesCount > 0 ? `+ ещё ${extraPridesCount} · ` : ''}
          Открыть день →
        </span>
      </div>
    </article>
  )
}
