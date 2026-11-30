'use client'

import { motion } from 'framer-motion'
import { Eye, Heart, MessageCircle, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { playClick } from '@/lib/ogonek/sound'
import {
  buildCanvasDataFromSlide,
  formatStoryAge,
  formatStoryEditedTooltip,
  getRealStoryId,
  isStoryEdited,
  type ViewableStory,
} from '@/lib/ogonek/stories'
import type { StoryEngagementSummary } from '@/lib/ogonek/types'
import { fetchStoryEngagementMeta, subscribeToStoryInteractions } from '@/lib/supabase/api'
import { StoryCanvasStage } from './story-canvas-stage'
import { UserAvatar, VerifiedBadge } from './ui'

type Props = {
  stories: ViewableStory[]
  viewedStoryIds: string[]
  myAvatarSrc: string | null
  currentUserId?: string | null
  onOpenStory: (storyIndex: number, slideIndex?: number) => void
  onCreateStory: () => void
  onClose: () => void
  soundEnabled?: boolean
}

type GridEntry = {
  key: string
  storyIndex: number
  slideIndex: number
  story: ViewableStory
  realStoryId: string
  isUnviewed: boolean
}

export function StoryAllGridModal({
  stories,
  viewedStoryIds,
  myAvatarSrc,
  currentUserId = null,
  onOpenStory,
  onCreateStory,
  onClose,
  soundEnabled = true,
}: Props) {
  useBodyScrollLock(true)
  const [filter, setFilter] = useState<'all' | 'unviewed' | 'mine'>('all')
  const [metaMap, setMetaMap] = useState<Record<string, StoryEngagementSummary>>({})

  const entries: GridEntry[] = useMemo(() => {
    const list: GridEntry[] = []
    stories.forEach((story, storyIndex) => {
      const unviewed =
        story.kind === 'friend' && story.friendId
          ? !viewedStoryIds.includes(story.friendId)
          : false

      story.slides.forEach((slide, slideIndex) => {
        const realStoryId = getRealStoryId(slide)
        list.push({
          key: `${story.id}-${slide.id}-${slideIndex}`,
          storyIndex,
          slideIndex,
          story,
          realStoryId,
          isUnviewed: unviewed,
        })
      })
    })
    return list
  }, [stories, viewedStoryIds])

  const filteredEntries = useMemo(() => {
    if (filter === 'mine') return entries.filter((e) => e.story.kind === 'mine')
    if (filter === 'unviewed') return entries.filter((e) => e.isUnviewed)
    return entries
  }, [entries, filter])

  const allStoryIds = useMemo(
    () => Array.from(new Set(entries.map((e) => e.realStoryId).filter(Boolean))),
    [entries]
  )

  useEffect(() => {
    let active = true
    const loadMeta = async () => {
      if (allStoryIds.length === 0) return
      const res = await fetchStoryEngagementMeta(allStoryIds, currentUserId)
      if (active) setMetaMap(res)
    }
    void loadMeta()
    const unsub = subscribeToStoryInteractions(() => {
      void loadMeta()
    })
    return () => {
      active = false
      unsub()
    }
  }, [allStoryIds, currentUserId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const modal = (
    <motion.div
      data-testid="story-all-grid-modal"
      className="fixed inset-0 z-[90] h-[100dvh] w-full max-w-[100vw] bg-black md:bg-black/92 md:backdrop-blur-xl flex items-stretch md:items-center justify-center p-0 md:p-5 overflow-hidden"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Все истории"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <motion.div
        initial={{ y: 18, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 18, scale: 0.98 }}
        transition={{ duration: 0.16 }}
        className="w-full h-full md:h-auto md:max-w-[980px] md:max-h-[92dvh] flex flex-col bg-black md:bg-[#060608] rounded-none md:rounded-3xl border-0 md:border md:border-white/[0.12] shadow-none md:shadow-[0_32px_90px_rgba(0,0,0,0.95)] overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка */}
        <header className="flex items-center justify-between gap-2 px-3 sm:px-6 py-3 sm:py-4 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#d76737]/15 text-[#d76737] flex items-center justify-center shrink-0">
              <Sparkles size={16} />
            </span>
            <div className="min-w-0">
              <h2 className="text-[16px] sm:text-[18px] font-extrabold text-white tracking-tight truncate">
                Все истории
              </h2>
              <p className="text-[11px] text-white/50 truncate">
                {entries.length > 0 ? `${entries.length} активных кадров` : 'Пока нет активных историй'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                onClose()
                onCreateStory()
              }}
              className="h-8 sm:h-9 px-3 sm:px-3.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus size={14} strokeWidth={2.8} />
              <span>Создать</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-white/75 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Закрыть сетку историй"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Фильтры */}
        <div className="flex items-center gap-2 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-white/[0.06] shrink-0 overflow-x-auto no-scrollbar">
          {[
            { id: 'all', label: `Все (${entries.length})` },
            { id: 'unviewed', label: `Новые (${entries.filter((e) => e.isUnviewed).length})` },
            { id: 'mine', label: `Мои (${entries.filter((e) => e.story.kind === 'mine').length})` },
          ].map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  setFilter(tab.id as typeof filter)
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-white/[0.06] text-white/65 hover:text-white hover:bg-white/[0.12]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Адаптивная сетка 9:16: 2 колонки на мобиле, 3-4 на десктопе */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-6">
          {filteredEntries.length === 0 ? (
            <div className="py-16 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-white/[0.06] flex items-center justify-center text-white/50">
                <Sparkles size={20} />
              </div>
              <p className="text-sm font-semibold text-white/75">
                {filter === 'unviewed'
                  ? 'Все истории уже просмотрены'
                  : filter === 'mine'
                    ? 'У тебя пока нет активных историй'
                    : 'Пока никто не выложил историю'}
              </p>
              <button
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  onClose()
                  onCreateStory()
                }}
                className="px-4 py-2 rounded-full bg-[#d76737] text-black text-xs font-extrabold hover:bg-[#e0784b] transition-colors cursor-pointer"
              >
                + Собрать первую историю 9:16
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
              {filteredEntries.map((entry) => {
                const slide = entry.story.slides[entry.slideIndex]
                const canvasData = buildCanvasDataFromSlide(slide)
                const edited = isStoryEdited(slide.createdAtISO, slide.updatedAtISO)
                const summary = metaMap[entry.realStoryId]
                const views = summary?.viewCount ?? 0
                const likes = summary?.likeCount ?? 0
                const comments = summary?.commentCount ?? 0
                const ageText = slide.createdAtISO
                  ? formatStoryAge(slide.createdAtISO)
                  : entry.story.postedLabel
                const avatarSrc =
                  entry.story.kind === 'mine'
                    ? myAvatarSrc || entry.story.avatarUrl
                    : entry.story.avatarUrl

                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      onClose()
                      onOpenStory(entry.storyIndex, entry.slideIndex)
                    }}
                    className={`group relative aspect-[9/16] w-full rounded-2xl overflow-hidden bg-[#0b0b0e] text-left transition-transform duration-150 hover:scale-[1.015] active:scale-[0.99] cursor-pointer ${
                      entry.isUnviewed
                        ? 'ring-2 ring-[#d76737]'
                        : 'border border-white/[0.12] hover:border-white/30'
                    }`}
                    aria-label={`Открыть историю ${entry.story.name}`}
                  >
                    {/* Реальный мини-превью самой сторис */}
                    <StoryCanvasStage
                      canvasData={canvasData}
                      fromColor={slide.from}
                      toColor={slide.to}
                      accentColor={slide.accent}
                      editable={false}
                    />

                    {/* Верхняя шапка карточки */}
                    <div
                      className="absolute top-0 inset-x-0 z-20 p-2.5 pb-6 flex items-center gap-2 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.35) 60%, transparent 100%)',
                      }}
                    >
                      <div
                        className={`w-7 h-7 rounded-full shrink-0 overflow-hidden ${
                          entry.isUnviewed
                            ? 'ring-2 ring-[#d76737]'
                            : 'ring-1 ring-white/30'
                        }`}
                      >
                        <UserAvatar
                          avatarUrl={avatarSrc}
                          avatarColor={entry.story.avatarColor}
                          displayName={entry.story.name}
                          username={entry.story.username}
                          initials={entry.story.initials}
                          size={28}
                          fillContainer
                          bordered={false}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="text-[11.5px] font-extrabold text-white truncate">
                            {entry.story.name}
                          </span>
                          {entry.story.verified && <VerifiedBadge size="xs" />}
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-white/70 truncate">
                          <span>{ageText}</span>
                          {edited && (
                            <span
                              title={formatStoryEditedTooltip(slide.updatedAtISO)}
                              className="text-white/55 italic"
                            >
                              · изменено
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Нижняя статистика карточки */}
                    <div
                      className="absolute bottom-0 inset-x-0 z-20 px-2.5 pb-2.5 pt-8 flex items-center justify-between pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(0deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.4) 60%, transparent 100%)',
                      }}
                    >
                      <span className="inline-flex items-center gap-2 text-[11px] font-bold text-white/90 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Eye size={11} className="text-white/70" />
                          {views}
                        </span>
                        <span className="text-white/35">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Heart
                            size={11}
                            className={summary?.likedByMe ? 'fill-white text-white' : 'text-white/70'}
                          />
                          {likes}
                        </span>
                        <span className="text-white/35">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle size={11} className="text-white/70" />
                          {comments}
                        </span>
                      </span>
                      {entry.story.slides.length > 1 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-black/55 border border-white/15 text-[9.5px] font-mono text-white/80">
                          {entry.slideIndex + 1}/{entry.story.slides.length}
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(modal, document.body)
  }
  return modal
}
