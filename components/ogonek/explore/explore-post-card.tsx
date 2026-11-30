'use client'

import React from 'react'
import { ArrowUpRight, Flame, Heart, Lock, Star, Trophy, User } from 'lucide-react'
import { SMART_TOPIC_BY_ID, type SmartTopicId } from '@/lib/ogonek/smart-search'
import type { ExplorePostItem } from '@/lib/server/explore-search'
import { getInitials } from '@/lib/ogonek/initials'
import { UserAvatar, VerifiedBadge } from '../ui'

type Props = {
  post: ExplorePostItem
  searchQuery?: string
  compact?: boolean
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
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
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

export function ExplorePostCard({
  post,
  searchQuery = '',
  compact = false,
  onOpenAuthor,
  onOpenDayModal,
  onSelectTopic,
  onLightbox,
}: Props) {
  const highlightTerms = [
    ...post.matchedHighlights,
    ...(searchQuery.trim() ? [searchQuery.trim().replace(/^[#@]+/, '')] : []),
  ]
  const visiblePrides = post.prides.slice(0, compact ? 2 : 3)
  const firstGrat = post.gratitudes[0]?.text

  return (
    <article
      data-testid={`explore-post-card-${post.dayNumber}`}
      className="rounded-2xl bg-[#0a0a0d] border border-white/[0.08] p-4 flex flex-col gap-3 hover:border-white/[0.15] transition-colors min-w-0"
    >
      {/* Шапка автора и бейджи дня */}
      <div className="flex items-start justify-between gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => onOpenAuthor(post.author.id, post.author.isMe)}
          className="flex items-center gap-2.5 text-left min-w-0 flex-1 group cursor-pointer"
        >
          <UserAvatar
            avatarUrl={post.author.avatar}
            avatarColor={post.author.avatarColor}
            displayName={post.author.name}
            username={post.author.username}
            initials={getInitials(post.author.name, post.author.username)}
            size={38}
            bordered={false}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[14px] font-bold text-white truncate group-hover:text-[#d76737] transition-colors">
                {post.author.name}
              </span>
              {post.author.verified && <VerifiedBadge size="xs" />}
              {post.author.isMe && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#d76737]/20 text-[#d76737] shrink-0">
                  ты
                </span>
              )}
            </div>
            <p className="text-[12px] text-white/50 truncate">
              @{post.author.username} · {formatPostDate(post.date)} · День #{post.dayNumber}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          {post.isMilestone && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#d76737]/15 border border-[#d76737]/40 text-[#f28b5e]">
              <Trophy size={11} />
              <span>День #{post.dayNumber}</span>
            </span>
          )}
          {post.score !== null && post.score > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/[0.06] border border-white/[0.08] text-white tabular-nums">
              <Star size={11} className="text-[#d76737] fill-[#d76737]" />
              <span>{post.score.toFixed(1)}</span>
            </span>
          )}
          {post.visibility !== 'public' && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.04] border border-white/[0.08] text-white/60"
              title={post.visibility === 'friends' ? 'Видно только друзьям' : 'Личная запись'}
            >
              <Lock size={10} />
              <span>{post.visibility === 'friends' ? 'Друзья' : 'Личное'}</span>
            </span>
          )}
        </div>
      </div>

      {/* Тематические бейджи */}
      {post.matchedTopics.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {post.matchedTopics.slice(0, 4).map((tid) => {
            const meta = SMART_TOPIC_BY_ID[tid]
            if (!meta) return null
            return (
              <button
                key={tid}
                type="button"
                onClick={() => onSelectTopic?.(tid)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/[0.04] hover:bg-[#d76737]/20 border border-white/[0.08] hover:border-[#d76737]/40 text-white/80 hover:text-[#f6a17a] transition-colors cursor-pointer"
              >
                <span>{meta.tag}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* Контент гордостей и благодарности с подсветкой совпадений */}
      <div className="flex flex-col gap-1.5 min-w-0">
        {visiblePrides.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {visiblePrides.map((pride, idx) => (
              <li
                key={idx}
                className="text-[14px] leading-relaxed text-white/90 break-words flex items-start gap-2"
              >
                <span className="text-[11px] font-bold text-[#d76737] mt-1 tabular-nums shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="min-w-0 flex-1">
                  <HighlightedText text={pride.text} terms={highlightTerms} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] leading-relaxed text-white/90 break-words">
            <HighlightedText text={post.title} terms={highlightTerms} />
          </p>
        )}

        {!compact && firstGrat && (
          <p className="text-[12px] text-white/55 flex items-start gap-1.5 pt-0.5 break-words">
            <Heart size={12} className="text-rose-400 fill-rose-400 mt-0.5 shrink-0" />
            <span className="line-clamp-2">
              <HighlightedText text={firstGrat} terms={highlightTerms} />
            </span>
          </p>
        )}
      </div>

      {/* Превью фото (открывается в лайтбоксе по клику) */}
      {post.photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pt-0.5">
          {post.photos.slice(0, compact ? 1 : 3).map((url, idx) => (
            <button
              key={`${url}-${idx}`}
              type="button"
              onClick={() => onLightbox?.(url)}
              className={`relative rounded-xl overflow-hidden border border-white/[0.08] bg-black shrink-0 group cursor-pointer ${
                compact ? 'w-full h-36' : 'w-28 h-24 sm:w-36 sm:h-28'
              }`}
              aria-label={`Открыть фото дня #${post.dayNumber}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={`Фото дня #${post.dayNumber}`}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
            </button>
          ))}
        </div>
      )}

      {/* Нижняя панель действий */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
        <div className="flex items-center gap-3 text-[12px] text-white/50">
          {post.reactionsCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[#d76737] font-semibold">
              <Flame size={13} />
              <span>{post.reactionsCount}</span>
            </span>
          )}
          {post.prides.length > visiblePrides.length && (
            <span>+{post.prides.length - visiblePrides.length} ещё</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenAuthor(post.author.id, post.author.isMe)}
            className="min-h-[32px] px-3 rounded-full text-[12px] font-semibold text-white/75 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <User size={12} />
            <span>Профиль автора</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenDayModal(post)}
            className="min-h-[32px] px-3.5 rounded-full text-[12px] font-bold bg-[#d76737] hover:bg-[#e0784b] text-black inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <span>К дню</span>
            <ArrowUpRight size={13} />
          </button>
        </div>
      </div>
    </article>
  )
}
