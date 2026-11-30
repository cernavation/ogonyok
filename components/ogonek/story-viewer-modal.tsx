'use client'

import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileCode2,
  Heart,
  LayoutGrid,
  Link2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Send,
  Share2,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { formatRelativeTime } from '@/lib/ogonek/comments'
import { buildStoryAttachment } from '@/lib/ogonek/messenger'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import {
  buildCanvasDataFromSlide,
  formatStoryEditedTooltip,
  getRealStoryId,
  isStoryEdited,
  type ViewableStory,
} from '@/lib/ogonek/stories'
import type { StoryPhoto } from '@/lib/ogonek/story-digest'
import {
  buildStoryPermalink,
  buildStoryShareText,
  downloadStoryCard,
  downloadStoryCardSvg,
} from '@/lib/ogonek/story-share'
import type {
  ChatAttachment,
  MyStory,
  StoryComment,
  StoryEngagementUser,
} from '@/lib/ogonek/types'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'
import {
  createStoryCommentInDb,
  deleteStoryCommentInDb,
  fetchStoryCommentsFromDb,
  fetchStoryEngagementMeta,
  fetchStoryLikesListFromDb,
  fetchStoryViewsListFromDb,
  recordStoryViewInDb,
  subscribeToStoryInteractions,
  toggleStoryLikeInDb,
} from '@/lib/supabase/api'
import { ForwardToChatModal } from './messenger'
import { StoryCanvasStage } from './story-canvas-stage'
import { UserAvatar, VerifiedBadge } from './ui'

type Props = {
  stories: ViewableStory[]
  startIndex: number
  startSlideIndex?: number
  /** Уже разрешённый src аватара пользователя (для «Моей истории») */
  myAvatarSrc: string | null
  currentUserId?: string | null
  onClose: () => void
  /** Переход к профилю автора сторис */
  onOpenUserProfile?: (userId?: string | null) => void
  /** Помечает сторис друга просмотренной (кружок гаснет) */
  onStoryViewed?: (friendId: string) => void
  /** Открывает Студию для редактирования выбранного личного кадра */
  onEditStory?: (myStory: MyStory) => void
  /** Удаляет кадр личной истории */
  onDeleteStory?: (myStoryId: string) => void
  /** Реакция на сторис (для обратной совместимости стора) */
  onToggleReaction?: (target: string, emojiId: string) => void
  myReactionsFor?: (target: string) => string[]
  reactionCountsFor?: (target: string) => Record<string, number>
  /** Сохраняет ответ в личку автору сторис */
  onSendReply?: (target: string, text: string) => void
  onNotify: (message: string) => void
  soundEnabled?: boolean
}

const SLIDE_DURATION_MS = 6500
const TICK_MS = 60

function useViewerAspectFitBox(
  containerRef: React.RefObject<HTMLDivElement | null>,
  deps: unknown[]
) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)

  const measure = () => {
    const el = containerRef.current
    if (!el) return
    const availW = el.clientWidth
    const availH = el.clientHeight
    if (availW <= 0 || availH <= 0) return
    const widthFromHeight = availH * (9 / 16)
    const width = Math.max(120, Math.floor(Math.min(availW, widthFromHeight)))
    const height = Math.max(213, Math.floor(width * (16 / 9)))
    setBox((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height }
    )
  }

  useLayoutEffect(() => {
    measure()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return box
}

function StoryPhotoTile({ photo }: { photo: StoryPhoto }) {
  const src = usePhotoUrl(photo.ref ?? null)
  return (
    <span
      className="story-viewer__tile-media"
      style={src ? undefined : { background: photo.gradient }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={photo.caption} loading="lazy" />
      ) : (
        <span className="story-viewer__tile-emoji" aria-hidden="true">
          {photo.emoji}
        </span>
      )}
    </span>
  )
}

export function StoryViewerModal({
  stories,
  startIndex,
  startSlideIndex = 0,
  myAvatarSrc,
  currentUserId = null,
  onClose,
  onOpenUserProfile,
  onStoryViewed,
  onEditStory,
  onDeleteStory,
  onToggleReaction,
  onSendReply,
  onNotify,
  soundEnabled = true,
}: Props) {
  useBodyScrollLock(true)

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  )
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 768px)')
    const sync = () => setIsDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const safeStories = Array.isArray(stories) ? stories : []
  const [storyIndex, setStoryIndex] = useState(() =>
    Math.min(Math.max(startIndex, 0), Math.max(safeStories.length - 1, 0))
  )
  const [slideIndex, setSlideIndex] = useState(() => Math.max(0, startSlideIndex))
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reply, setReply] = useState('')
  const [replyFocused, setReplyFocused] = useState(false)
  const [panel, setPanel] = useState<'none' | 'day' | 'share' | 'comments' | 'views'>('none')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [viewsTab, setViewsTab] = useState<'views' | 'likes'>('views')
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [sharing, setSharing] = useState(false)
  const [copiedText, setCopiedText] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [forwardAttachment, setForwardAttachment] = useState<ChatAttachment | null>(null)

  // Реальные данные Supabase для активного кадра
  const [likeCount, setLikeCount] = useState(0)
  const [likedByMe, setLikedByMe] = useState(false)
  const [commentCount, setCommentCount] = useState(0)
  const [viewCount, setViewCount] = useState(0)
  const [comments, setComments] = useState<StoryComment[]>([])
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentInput, setCommentInput] = useState('')
  const [sendingComment, setSendingComment] = useState(false)
  const [viewers, setViewers] = useState<StoryEngagementUser[]>([])
  const [likers, setLikers] = useState<StoryEngagementUser[]>([])
  const [viewsLoading, setViewsLoading] = useState(false)

  const replyRef = useRef<HTMLInputElement>(null)
  const commentInputRef = useRef<HTMLInputElement>(null)
  const mobileStageSlotRef = useRef<HTMLDivElement>(null)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const recordedViewsRef = useRef<Set<string>>(new Set())

  const story = safeStories[Math.min(storyIndex, Math.max(safeStories.length - 1, 0))]
  const storySlides = Array.isArray(story?.slides) ? story.slides : []
  const slide = storySlides[Math.min(slideIndex, Math.max(storySlides.length - 1, 0))]
  const digest = story?.digest
  const photos = digest?.photos ?? []
  const realStoryId = slide ? getRealStoryId(slide) : ''
  const reactTarget = story ? `story:${realStoryId || story.id}` : ''

  const mobileCanvasBox = useViewerAspectFitBox(mobileStageSlotRef, [
    isDesktop,
    storyIndex,
    slideIndex,
  ])

  const panelPaused =
    panel !== 'none' || mobileMenuOpen || lightbox !== null || replyFocused || Boolean(forwardAttachment)

  useEffect(() => {
    if (safeStories.length === 0) {
      onClose()
      return
    }
    if (storyIndex > safeStories.length - 1) {
      setStoryIndex(safeStories.length - 1)
      setSlideIndex(0)
      setProgress(0)
    }
  }, [safeStories.length, storyIndex, onClose])

  // Фиксация просмотра сторис (кружок друга + запись в public.story_views)
  useEffect(() => {
    if (story?.kind === 'friend' && story.friendId) {
      onStoryViewed?.(story.friendId)
    }
    if (realStoryId && story?.kind !== 'mine' && !recordedViewsRef.current.has(realStoryId)) {
      recordedViewsRef.current.add(realStoryId)
      void recordStoryViewInDb(realStoryId, currentUserId)
    }
  }, [story?.id, story?.kind, story?.friendId, realStoryId, currentUserId, onStoryViewed])

  // Загрузка реальных счётчиков лайков, комментариев, просмотров из Supabase + Realtime
  const refreshEngagement = useCallback(async () => {
    if (!realStoryId) return
    const meta = await fetchStoryEngagementMeta([realStoryId], currentUserId)
    const entry = meta[realStoryId]
    if (entry) {
      setLikeCount(entry.likeCount)
      setLikedByMe(entry.likedByMe)
      setCommentCount(entry.commentCount)
      setViewCount(entry.viewCount)
    }
  }, [realStoryId, currentUserId])

  useEffect(() => {
    setLikeCount(0)
    setLikedByMe(false)
    setCommentCount(0)
    setViewCount(0)
    setComments([])
    void refreshEngagement()
    const unsub = subscribeToStoryInteractions((hintId) => {
      if (!hintId || hintId === realStoryId) {
        void refreshEngagement()
        if (panel === 'comments' && realStoryId) {
          void fetchStoryCommentsFromDb(realStoryId).then(setComments)
        }
      }
    })
    return () => unsub()
  }, [realStoryId, refreshEngagement, panel])

  // Подгрузка списка комментариев при открытии шторки
  useEffect(() => {
    if (panel !== 'comments' || !realStoryId) return
    let active = true
    setCommentsLoading(true)
    void fetchStoryCommentsFromDb(realStoryId).then((list) => {
      if (active) {
        setComments(list)
        setCommentCount(list.length)
        setCommentsLoading(false)
      }
    })
    return () => {
      active = false
    }
  }, [panel, realStoryId])

  // Подгрузка списков просмотров и лайков при открытии шторки (для автора)
  useEffect(() => {
    if (panel !== 'views' || !realStoryId) return
    let active = true
    setViewsLoading(true)
    void Promise.all([
      fetchStoryViewsListFromDb(realStoryId),
      fetchStoryLikesListFromDb(realStoryId),
    ]).then(([vList, lList]) => {
      if (active) {
        setViewers(vList)
        setLikers(lList)
        setViewsLoading(false)
      }
    })
    return () => {
      active = false
    }
  }, [panel, realStoryId])

  const advance = useCallback(() => {
    if (!story) return
    if (slideIndex < story.slides.length - 1) {
      setSlideIndex((i) => i + 1)
      setProgress(0)
    } else if (storyIndex < safeStories.length - 1) {
      setStoryIndex((i) => i + 1)
      setSlideIndex(0)
      setProgress(0)
    } else {
      onClose()
    }
  }, [story, slideIndex, storyIndex, safeStories.length, onClose])

  const goPrev = useCallback(() => {
    if (!story) return
    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1)
      setProgress(0)
    } else if (storyIndex > 0) {
      const prevStory = safeStories[storyIndex - 1]
      const prevSlides = Array.isArray(prevStory?.slides) ? prevStory.slides : []
      setStoryIndex((i) => i - 1)
      setSlideIndex(Math.max(0, prevSlides.length - 1))
      setProgress(0)
    } else {
      setProgress(0)
    }
  }, [story, slideIndex, storyIndex, safeStories])

  const jumpToSlide = useCallback(
    (index: number) => {
      if (!story) return
      playClick(soundEnabled)
      setSlideIndex(Math.min(Math.max(index, 0), story.slides.length - 1))
      setProgress(0)
    },
    [story, soundEnabled]
  )

  useEffect(() => {
    if (paused || panelPaused || !story || !slide) return
    const step = (TICK_MS / SLIDE_DURATION_MS) * 100
    const id = setInterval(() => {
      setProgress((p) => Math.min(100, p + step))
    }, TICK_MS)
    return () => clearInterval(id)
  }, [paused, panelPaused, story, slide, storyIndex, slideIndex])

  useEffect(() => {
    if (progress < 100 || !story) return
    const timer = setTimeout(advance, 180)
    return () => clearTimeout(timer)
  }, [progress, advance, story])

  useEffect(() => {
    setProgress(0)
  }, [storyIndex, slideIndex])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea') {
        if (event.key === 'Escape') (event.target as HTMLElement).blur()
        return
      }
      if (event.key === 'Escape') {
        if (lightbox !== null) setLightbox(null)
        else if (mobileMenuOpen) setMobileMenuOpen(false)
        else if (panel !== 'none') setPanel('none')
        else onClose()
        return
      }
      if (panel !== 'none' || mobileMenuOpen || lightbox !== null) return
      if (event.key === 'ArrowRight') advance()
      if (event.key === 'ArrowLeft') goPrev()
      if (event.key === ' ') {
        event.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose, advance, goPrev, panel, lightbox])

  const handleToggleHeart = async () => {
    if (!realStoryId || !story) return
    playClick(soundEnabled)
    const prevLiked = likedByMe
    const prevCount = likeCount
    const nextLiked = !prevLiked
    setLikedByMe(nextLiked)
    setLikeCount(Math.max(0, prevCount + (nextLiked ? 1 : -1)))
    onToggleReaction?.(reactTarget, 'heart')

    const res = await toggleStoryLikeInDb(realStoryId, currentUserId)
    if (!res.ok) {
      setLikedByMe(prevLiked)
      setLikeCount(prevCount)
      if (res.error) onNotify(res.error)
      return
    }
    setLikedByMe(res.liked)
    if (typeof res.count === 'number') setLikeCount(res.count)
  }

  const handleAddComment = async (e: FormEvent) => {
    e.preventDefault()
    if (!realStoryId || sendingComment) return
    const trimmed = commentInput.trim()
    if (!trimmed) {
      commentInputRef.current?.focus()
      return
    }
    setSendingComment(true)
    const res = await createStoryCommentInDb(realStoryId, trimmed, currentUserId)
    setSendingComment(false)
    if (!res.ok || !res.comment) {
      onNotify(res.error || 'Не удалось отправить комментарий')
      return
    }
    playSuccess(soundEnabled)
    setCommentInput('')
    setComments((prev) => [...prev, res.comment!])
    setCommentCount((c) => c + 1)
  }

  const handleDeleteComment = async (commentId: string) => {
    playClick(soundEnabled)
    const res = await deleteStoryCommentInDb(commentId)
    if (!res.ok) {
      onNotify(res.error || 'Не удалось удалить комментарий')
      return
    }
    setComments((prev) => prev.filter((c) => c.id !== commentId))
    setCommentCount((c) => Math.max(0, c - 1))
  }

  if (!story || !slide) return null

  const resolvedAvatarUrl =
    story.kind === 'mine' ? (myAvatarSrc || story.avatarUrl) : story.avatarUrl
  const canvasData = buildCanvasDataFromSlide(slide)
  const shareText = buildStoryShareText(story.name, story.username, slide, digest)
  const shareUrl = buildStoryPermalink(realStoryId || story.id)
  const shareCardInput = {
    name: story.name,
    username: story.username,
    verified: story.verified,
    initials: story.initials,
    avatarUrl: resolvedAvatarUrl,
    avatarColor: story.avatarColor,
    slide,
    digest: story.digest,
    postedLabel: story.postedLabel,
  }

  const edited = isStoryEdited(slide.createdAtISO, slide.updatedAtISO)
  const currentMyStory: MyStory | null =
    story.kind === 'mine' ? (story.myStories?.[slideIndex] ?? null) : null

  const handleReply = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = reply.trim()
    if (!trimmed) {
      replyRef.current?.focus()
      return
    }
    playSuccess(soundEnabled)
    onSendReply?.(reactTarget, trimmed)
    onNotify(`Ответ отправлен @${story.username} 💬`)
    setReply('')
    setReplyFocused(false)
    replyRef.current?.blur()
  }

  const handleEdit = () => {
    playClick(soundEnabled)
    if (!currentMyStory || !onEditStory) return
    onEditStory(currentMyStory)
  }

  const handleDelete = () => {
    playClick(soundEnabled)
    const myId = story.myStoryIds?.[slideIndex]
    if (!myId) return
    onDeleteStory?.(myId)
    onNotify('Кадр истории удалён')
  }

  const handleForwardStory = () => {
    playClick(soundEnabled)
    setForwardAttachment(
      buildStoryAttachment({
        storyId: realStoryId || story.id,
        authorName: story.name,
        username: story.username,
        slide,
        slideIndex,
        totalSlides: story.slides.length,
        photo: slide.photo ?? null,
        visibility: slide.visibility ?? 'public',
      })
    )
  }

  const handleDownloadCard = async () => {
    playClick(soundEnabled)
    setSharing(true)
    try {
      await downloadStoryCard(shareCardInput)
      onNotify('Карточка сторис сохранена (PNG 1080×1920) 📸')
    } catch {
      onNotify('Не удалось собрать карточку сторис')
    } finally {
      setSharing(false)
    }
  }

  const handleDownloadSvg = async () => {
    playClick(soundEnabled)
    setSharing(true)
    try {
      await downloadStoryCardSvg(shareCardInput)
      onNotify('Векторная карточка SVG сохранена ✨')
    } catch {
      onNotify('Не удалось собрать SVG-карточку')
    } finally {
      setSharing(false)
    }
  }

  const handleCopyText = async () => {
    playClick(soundEnabled)
    try {
      await navigator.clipboard.writeText(shareText)
      setCopiedText(true)
      setTimeout(() => setCopiedText(false), 2000)
      onNotify('Текст сторис скопирован в буфер')
    } catch {
      onNotify('Не удалось скопировать текст')
    }
  }

  const handleCopyLink = async () => {
    playClick(soundEnabled)
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2000)
      onNotify('Ссылка на сторис скопирована')
    } catch {
      onNotify('Не удалось скопировать ссылку')
    }
  }

  const handleNativeShare = async () => {
    playClick(soundEnabled)
    setSharing(true)
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: 'Сторис Winlog', text: shareText, url: shareUrl })
      } else {
        await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`)
      }
      onNotify('Сторис готова к отправке ✨')
    } catch {
      // Пользователь отменил системный диалог
    } finally {
      setSharing(false)
    }
  }

  const bars = story.slides
  const currentProgress = (i: number) => (i < slideIndex ? 100 : i === slideIndex ? progress : 0)
  const activePhoto = lightbox !== null ? photos[lightbox] : undefined
  const isTypingReply = replyFocused || reply.trim().length > 0

  const handleOpenAuthorProfile = () => {
    playClick(soundEnabled)
    const targetProfileId =
      story.kind === 'mine' ? null : (story.friendId || story.username || null)
    onClose()
    onOpenUserProfile?.(targetProfileId)
  }

  const viewerOverlays = (
    <>
      {/* ШТОРА 1: КОММЕНТАРИИ ПОД СТОРИС (public.story_comments) */}
      <AnimatePresence>
        {panel === 'comments' && (
          <motion.section
            className="absolute inset-x-0 bottom-0 z-30 max-h-[78%] flex flex-col bg-[#08080a]/95 backdrop-blur-2xl rounded-t-3xl border-t border-white/[0.12] shadow-[0_-24px_60px_rgba(0,0,0,0.85)]"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            aria-label="Комментарии к сторис"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                <MessageCircle size={15} className="text-[#d76737]" />
                <span>Комментарии</span>
                <span className="text-xs font-mono text-white/50">{comments.length}</span>
              </div>
              <button
                type="button"
                onClick={() => setPanel('none')}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label="Закрыть комментарии"
              >
                <X size={16} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-3">
              {commentsLoading ? (
                <p className="text-xs text-white/45 text-center py-6">Загрузка комментариев…</p>
              ) : comments.length === 0 ? (
                <p className="text-xs text-white/50 text-center py-8">
                  Пока нет комментариев. Поддержи автора первым ✨
                </p>
              ) : (
                comments.map((c) => {
                  const canDel =
                    story.kind === 'mine' ||
                    (currentUserId && c.userId.toLowerCase() === currentUserId.toLowerCase())
                  return (
                    <div key={c.id} className="flex items-start gap-2.5">
                      <UserAvatar
                        avatarUrl={c.avatarUrl}
                        avatarColor={c.avatarColor}
                        displayName={c.authorName}
                        username={c.username}
                        size={32}
                        bordered={false}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-bold text-white truncate">
                            {c.authorName}
                          </span>
                          {c.verified && <VerifiedBadge size="xs" />}
                          <span className="text-[11px] text-white/45 shrink-0">
                            {formatRelativeTime(c.createdAtISO)}
                          </span>
                        </div>
                        <p className="text-[13.5px] text-white/90 leading-snug break-words mt-0.5 select-text">
                          {c.text}
                        </p>
                      </div>
                      {canDel && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(c.id)}
                          className="w-7 h-7 rounded-full text-white/35 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center shrink-0 cursor-pointer"
                          aria-label="Удалить комментарий"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  )
                })
              )}
            </div>

            <form
              onSubmit={handleAddComment}
              className="p-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-white/[0.08] flex items-center gap-2 shrink-0 bg-black/50"
            >
              <input
                ref={commentInputRef}
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                maxLength={32768}
                placeholder="Написать комментарий…"
                className="flex-1 min-w-0 h-10 rounded-full border border-white/15 bg-white/[0.06] px-4 text-[16px] sm:text-[14px] text-white placeholder:text-white/45 focus:outline-none focus:border-[#d76737]"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentInput.trim()}
                className="h-10 px-4 rounded-full bg-[#d76737] disabled:opacity-45 text-black font-bold text-xs flex items-center gap-1 shrink-0 cursor-pointer"
                aria-label="Отправить комментарий"
              >
                <Send size={14} />
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ШТОРА 2: КТО ПОСМОТРЕЛ И КТО ЛАЙКНУЛ (ДЛЯ АВТОРА) */}
      <AnimatePresence>
        {panel === 'views' && (
          <motion.section
            className="absolute inset-x-0 bottom-0 z-30 max-h-[76%] flex flex-col bg-[#08080a]/95 backdrop-blur-2xl rounded-t-3xl border-t border-white/[0.12] shadow-[0_-24px_60px_rgba(0,0,0,0.85)]"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            aria-label="Просмотры и лайки сторис"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewsTab('views')}
                  className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                    viewsTab === 'views' ? 'bg-white text-black' : 'bg-white/10 text-white/70'
                  }`}
                >
                  <Eye size={13} />
                  <span>Просмотры ({viewers.length || viewCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewsTab('likes')}
                  className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                    viewsTab === 'likes' ? 'bg-white text-black' : 'bg-white/10 text-white/70'
                  }`}
                >
                  <Heart size={13} className={viewsTab === 'likes' ? 'fill-black' : ''} />
                  <span>Лайки ({likers.length || likeCount})</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPanel('none')}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label="Закрыть статистику"
              >
                <X size={16} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-3 pb-[max(16px,env(safe-area-inset-bottom))] flex flex-col gap-2.5">
              {viewsLoading ? (
                <p className="text-xs text-white/45 text-center py-8">Загрузка списка…</p>
              ) : (viewsTab === 'views' ? viewers : likers).length === 0 ? (
                <p className="text-xs text-white/50 text-center py-8">
                  {viewsTab === 'views' ? 'Пока никто не посмотрел этот кадр' : 'Пока нет лайков'}
                </p>
              ) : (
                (viewsTab === 'views' ? viewers : likers).map((u) => (
                  <button
                    key={`${viewsTab}-${u.userId}`}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      onClose()
                      onOpenUserProfile?.(u.userId)
                    }}
                    className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/[0.06] text-left transition-colors cursor-pointer"
                  >
                    <UserAvatar
                      avatarUrl={u.avatarUrl}
                      avatarColor={u.avatarColor}
                      displayName={u.displayName}
                      username={u.username}
                      size={36}
                      bordered={false}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-bold text-white truncate">
                          {u.displayName}
                        </span>
                        {u.verified && <VerifiedBadge size="xs" />}
                      </div>
                      <span className="text-[11px] text-white/50">@{u.username}</span>
                    </div>
                    <span className="text-[11px] text-white/45 shrink-0">
                      {formatRelativeTime(u.atISO)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ШТОРА 3: ОПУБЛИКОВАННЫЙ ДЕНЬ АВТОРА */}
      <AnimatePresence>
        {panel === 'day' && digest && (
          <motion.section
            className="story-viewer__sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            aria-label="Опубликованный день автора"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="story-viewer__sheet-head">
              <span className="story-viewer__sheet-title">
                <Sparkles size={15} className="story-viewer__sheet-ico" />
                {digest.title}
              </span>
              <button
                type="button"
                className="story-viewer__sheet-close"
                onClick={() => setPanel('none')}
                aria-label="Закрыть день"
              >
                <X size={18} />
              </button>
            </header>

            <div className="story-viewer__sheet-body">
              <p className="story-viewer__sheet-meta">
                {digest.dateLabel}
                {digest.city ? ` · ${digest.city}` : ''}
              </p>

              <div className="story-viewer__pride" style={{ borderColor: slide.accent }}>
                <span className="story-viewer__pride-kicker" style={{ color: slide.accent }}>
                  💪 Главная гордость дня
                </span>
                <span className="story-viewer__pride-text">{digest.mainPride}</span>
                <span className="story-viewer__pride-scale">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <Star
                      key={i}
                      size={13}
                      className={i < digest.mainPrideScale ? 'is-on' : ''}
                      fill={i < digest.mainPrideScale ? 'currentColor' : 'none'}
                      aria-hidden="true"
                    />
                  ))}
                  <span className="story-viewer__pride-score">{digest.mainPrideScale}/10</span>
                </span>
              </div>

              <p className="story-viewer__label">
                {digest.hasRealPhotos ? '📸 Фотографии дня' : '🎞 Вдохновение дня'}
              </p>
              <div className="story-viewer__grid">
                {photos.map((photo, i) => (
                  <button
                    key={photo.id}
                    type="button"
                    className="story-viewer__tile"
                    onClick={() => {
                      playClick(soundEnabled)
                      setLightbox(i)
                    }}
                    aria-label={`Открыть фото: ${photo.caption}`}
                  >
                    <StoryPhotoTile photo={photo} />
                    <span className="story-viewer__tile-cap">{photo.caption}</span>
                  </button>
                ))}
              </div>

              <div className="story-viewer__stats">
                <div className="story-viewer__stat">
                  <span className="story-viewer__stat-val">🔥 {digest.streak}</span>
                  <span className="story-viewer__stat-lbl">дней серии</span>
                </div>
                {digest.together > 0 && (
                  <div className="story-viewer__stat">
                    <span className="story-viewer__stat-val">🤝 {digest.together}</span>
                    <span className="story-viewer__stat-lbl">плечом к плечу</span>
                  </div>
                )}
                {digest.supportCount > 0 && (
                  <div className="story-viewer__stat">
                    <span className="story-viewer__stat-val">✨ {digest.supportCount}</span>
                    <span className="story-viewer__stat-lbl">поддержек</span>
                  </div>
                )}
              </div>

              {digest.prides.length > 1 && (
                <>
                  <p className="story-viewer__label">🔥 Ещё в этом дне</p>
                  <ul className="story-viewer__list">
                    {digest.prides.slice(1).map((p, i) => (
                      <li key={i} className="story-viewer__list-item">
                        {p}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {digest.gratitudes.length > 0 && (
                <>
                  <p className="story-viewer__label">❤️ Благодарности</p>
                  <ul className="story-viewer__list">
                    {digest.gratitudes.map((g, i) => (
                      <li key={i} className="story-viewer__list-item story-viewer__list-item--warm">
                        {g}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {digest.tags.length > 0 && (
                <div className="story-viewer__tags">
                  {digest.tags.map((tag, i) => (
                    <span key={`${tag}-${i}`} className="story-viewer__tag">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="story-viewer__sheet-actions">
                <button
                  type="button"
                  className="story-viewer__cta"
                  onClick={() => setPanel('share')}
                >
                  <Share2 size={16} /> Поделиться этим днём
                </button>
                <button
                  type="button"
                  className="story-viewer__cta story-viewer__cta--ghost"
                  onClick={() => setPanel('none')}
                >
                  Вернуться к сторис
                </button>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ШТОРА 4: ШЕРИНГ (ЧИСТЫЙ ЭКСПОРТ PNG/SVG И ССЫЛКА /feed?story=...) */}
      <AnimatePresence>
        {panel === 'share' && (
          <motion.section
            className="story-viewer__sheet story-viewer__sheet--share"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            aria-label="Поделиться сторис"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="story-viewer__sheet-head">
              <span className="story-viewer__sheet-title">
                <Share2 size={15} className="story-viewer__sheet-ico" />
                Поделиться сторис
              </span>
              <button
                type="button"
                className="story-viewer__sheet-close"
                onClick={() => setPanel('none')}
                aria-label="Закрыть окно шеринга"
              >
                <X size={18} />
              </button>
            </header>

            <div className="story-viewer__sheet-body">
              <p className="story-viewer__sheet-meta">
                Чистая вертикальная карточка 9:16 (1080×1920), прямая ссылка в Winlog или отправка другу в чат.
              </p>

              <div className="story-viewer__share-actions">
                <button
                  type="button"
                  className="story-viewer__share-btn story-viewer__share-btn--primary !text-black"
                  onClick={handleDownloadCard}
                  disabled={sharing}
                >
                  <Download size={18} />
                  <span>{sharing ? 'Собираю PNG…' : 'Скачать карточку (PNG 1080×1920)'}</span>
                </button>
                <button
                  type="button"
                  className="story-viewer__share-btn"
                  onClick={handleDownloadSvg}
                  disabled={sharing}
                >
                  <FileCode2 size={18} />
                  <span>Скачать вектор (SVG)</span>
                </button>
                <button
                  type="button"
                  className="story-viewer__share-btn"
                  onClick={handleForwardStory}
                >
                  <Send size={18} />
                  <span>Отправить другу в чат</span>
                </button>
                <button
                  type="button"
                  className="story-viewer__share-btn"
                  onClick={handleCopyLink}
                >
                  <Link2 size={18} />
                  <span>{copiedLink ? 'Ссылка скопирована!' : 'Скопировать ссылку'}</span>
                </button>
                <button
                  type="button"
                  className="story-viewer__share-btn"
                  onClick={handleCopyText}
                >
                  <Copy size={18} />
                  <span>{copiedText ? 'Текст скопирован!' : 'Скопировать текст'}</span>
                </button>
                <button
                  type="button"
                  className="story-viewer__share-btn"
                  onClick={handleNativeShare}
                  disabled={sharing}
                >
                  <Share2 size={18} />
                  <span>Поделиться в… (системно)</span>
                </button>
              </div>

              <p className="story-viewer__share-hint">
                <MapPin size={13} aria-hidden="true" /> {story.name} · @{story.username}
              </p>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Просмотр одного фото дня */}
      <AnimatePresence>
        {activePhoto && (
          <motion.div
            className="story-viewer__photo"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(null)}
            role="dialog"
            aria-label={`Фото: ${activePhoto.caption}`}
          >
            <button
              type="button"
              className="story-viewer__photo-close"
              onClick={() => setLightbox(null)}
              aria-label="Закрыть фото"
            >
              <X size={20} />
            </button>
            <div className="story-viewer__photo-frame" onClick={(e) => e.stopPropagation()}>
              <StoryPhotoTile photo={activePhoto} />
              <span className="story-viewer__photo-cap">
                {activePhoto.emoji} {activePhoto.caption}
              </span>
              {photos.length > 1 && (
                <div className="story-viewer__photo-nav">
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((cur) =>
                        cur === null ? 0 : (cur - 1 + photos.length) % photos.length
                      )
                    }
                    aria-label="Предыдущее фото"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  <span className="story-viewer__photo-index">
                    {(lightbox ?? 0) + 1} / {photos.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLightbox((cur) => (cur === null ? 0 : (cur + 1) % photos.length))}
                    aria-label="Следующее фото"
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )

  const modal = !isDesktop ? (
    /* ════════════════════════════════════════════════════════════════════════
       МОБИЛЬНЫЙ ПРОСМОТРЩИК СТОРИС (< 768px): ПОЛНОЭКРАННЫЙ РЕЖИМ 0px OVERFLOW
       ════════════════════════════════════════════════════════════════════════ */
    <motion.div
      data-testid="story-viewer-mobile"
      className="fixed inset-0 z-[95] h-[100dvh] w-full max-w-[100vw] bg-black overflow-hidden flex flex-col"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={`История ${story.name}`}
      onTouchStart={(e) => {
        const t = e.touches[0]
        if (t) touchStartRef.current = { x: t.clientX, y: t.clientY }
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current
        touchStartRef.current = null
        if (!start || panel !== 'none' || mobileMenuOpen || lightbox !== null) return
        const t = e.changedTouches[0]
        if (!t) return
        const dx = t.clientX - start.x
        const dy = t.clientY - start.y
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (dx < 0) advance()
          else goPrev()
        }
      }}
    >
      {/* Верхняя зона: полоски прогресса + 1-строчная шапка */}
      <div className="shrink-0 pt-[max(12px,env(safe-area-inset-top))] px-3 pb-2 z-20 bg-gradient-to-b from-black/85 via-black/45 to-transparent">
        {/* Полоски прогресса */}
        <div className="flex gap-1.5 mb-2.5">
          {bars.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className="story-viewer__bar !h-[3px] !min-h-0 !max-h-[3px] !p-0"
              onClick={(e) => {
                e.stopPropagation()
                jumpToSlide(i)
              }}
              aria-label={`Кадр ${i + 1} из ${bars.length}`}
            >
              <span className="story-viewer__bar-fill" style={{ width: `${currentProgress(i)}%` }} />
            </button>
          ))}
        </div>

        {/* Строго 1 строка: аватар + имя + галочка + время/изменено + (⋯ и ×) */}
        <header className="flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleOpenAuthorProfile()
            }}
            className="flex items-center gap-2 min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer focus:outline-none"
            aria-label={`Открыть профиль ${story.name}`}
          >
            <span className="w-8 h-8 rounded-full overflow-hidden border border-white/40 shrink-0">
              <UserAvatar
                avatarUrl={resolvedAvatarUrl}
                avatarColor={story.avatarColor}
                displayName={story.name}
                username={story.username}
                initials={story.initials}
                size={32}
                fillContainer
                bordered={false}
              />
            </span>
            <span className="flex items-center gap-1.5 min-w-0 flex-1 whitespace-nowrap overflow-hidden">
              <span className="text-[13.5px] font-bold text-white truncate">{story.name}</span>
              {story.verified && <VerifiedBadge size="xs" />}
              <span className="text-[12px] text-white/60 shrink-0">{story.postedLabel}</span>
              {edited && (
                <span
                  title={formatStoryEditedTooltip(slide.updatedAtISO)}
                  className="text-[11px] italic text-white/65 shrink-0 truncate"
                >
                  · изменено
                </span>
              )}
            </span>
          </button>

          <div
            className="relative flex items-center gap-1.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                setMobileMenuOpen((v) => !v)
              }}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              aria-label="Меню сторис"
            >
              <MoreHorizontal size={16} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              aria-label="Закрыть истории"
            >
              <X size={17} />
            </button>

            {mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div className="absolute right-0 top-10 z-40 w-48 rounded-2xl border border-white/[0.14] bg-[#0e0e12]/95 backdrop-blur-xl p-1.5 shadow-2xl text-xs font-semibold text-white">
                  {story.kind === 'mine' && currentMyStory && onEditStory && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false)
                        handleEdit()
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08] cursor-pointer"
                    >
                      <Pencil size={14} className="text-white/70" />
                      <span>Редактировать</span>
                    </button>
                  )}
                  {story.kind === 'mine' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false)
                        setViewsTab('views')
                        setPanel('views')
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08] cursor-pointer"
                    >
                      <Eye size={14} className="text-white/70" />
                      <span>Просмотры ({viewCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false)
                      setPaused((p) => !p)
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08] cursor-pointer"
                  >
                    {paused ? <Play size={14} className="text-white/70" /> : <Pause size={14} className="text-white/70" />}
                    <span>{paused ? 'Продолжить' : 'Пауза'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false)
                      setPanel('share')
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Share2 size={14} className="text-white/70" />
                    <span>Поделиться / 9:16</span>
                  </button>
                  {story.kind === 'mine' && onDeleteStory && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false)
                        handleDelete()
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-red-400 hover:bg-red-500/15 cursor-pointer"
                    >
                      <Trash2 size={14} />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </header>
      </div>

      {/* Центральный холст Сторис 9:16 */}
      <div
        ref={mobileStageSlotRef}
        className="w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden relative px-1"
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerCancel={() => setPaused(false)}
      >
        <div
          style={
            mobileCanvasBox
              ? { width: `${mobileCanvasBox.width}px`, height: `${mobileCanvasBox.height}px` }
              : undefined
          }
          className={`relative aspect-[9/16] max-h-full max-w-full ${
            mobileCanvasBox ? '' : 'h-full w-auto'
          } rounded-2xl overflow-hidden`}
        >
          <StoryCanvasStage
            canvasData={canvasData}
            fromColor={slide.from}
            toColor={slide.to}
            accentColor={slide.accent}
            editable={false}
            className="!w-full !h-full"
          />
        </div>

        {/* Зоны тапа влево / вправо */}
        <button
          type="button"
          className="absolute inset-y-0 left-0 w-1/3 z-10 bg-transparent border-0"
          onClick={goPrev}
          aria-label="Предыдущий кадр"
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 w-1/3 z-10 bg-transparent border-0"
          onClick={advance}
          aria-label="Следующий кадр"
        />

        {/* Пилюля прикреплённого дня и просмотры автора */}
        {(digest || story.kind === 'mine') && (
          <div
            className="absolute left-3 right-3 bottom-2 z-20 flex items-center justify-between gap-2 pointer-events-none"
            onClick={(e) => e.stopPropagation()}
          >
            {digest ? (
              <button
                type="button"
                className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/65 backdrop-blur-md border border-white/18 text-[12px] font-bold text-white/95 cursor-pointer"
                onClick={() => {
                  playClick(soundEnabled)
                  setPanel('day')
                }}
              >
                <LayoutGrid size={13} className="text-[#d76737]" />
                <span>
                  {digest.dayId ? `День #${digest.dayId}` : digest.city || 'День в огне'} · {photos.length} фото
                </span>
              </button>
            ) : (
              <span />
            )}

            {story.kind === 'mine' && (
              <button
                type="button"
                className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/65 backdrop-blur-md border border-white/18 text-[12px] font-bold text-white tabular-nums cursor-pointer"
                onClick={() => {
                  playClick(soundEnabled)
                  setViewsTab('views')
                  setPanel('views')
                }}
                aria-label="Кто посмотрел и лайкнул"
              >
                <Eye size={13} className="text-white/80" />
                <span>{viewCount}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Нижняя панель строго в 1 строку */}
      <form
        className="shrink-0 pb-[max(12px,env(safe-area-inset-bottom))] px-3 pt-2 bg-gradient-to-t from-black via-black/80 to-transparent flex items-center gap-2 z-20"
        onSubmit={handleReply}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={replyRef}
          className="flex-1 min-w-0 text-[16px] h-10 rounded-full border border-white/25 bg-white/[0.08] px-3.5 text-white placeholder:text-white/55 focus:outline-none focus:border-white"
          placeholder={`Ответить @${story.username}`}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onFocus={() => setReplyFocused(true)}
          onBlur={() => setReplyFocused(false)}
          aria-label="Ответить на историю"
        />

        {isTypingReply ? (
          <button
            type="submit"
            onMouseDown={(e) => e.preventDefault()}
            className="h-10 px-3.5 rounded-full bg-[#d76737] text-black font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
            aria-label="Отправить ответ"
          >
            <Send size={14} />
            <span>Отправить</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              className={`h-10 px-2.5 rounded-full border border-white/15 bg-black/50 backdrop-blur-md flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                likedByMe ? 'text-white border-white/40 bg-white/15' : 'text-white/80'
              }`}
              onClick={handleToggleHeart}
              aria-label={likedByMe ? 'Убрать лайк' : 'Поставить лайк'}
              aria-pressed={likedByMe}
            >
              <Heart size={16} className={likedByMe ? 'fill-white text-white' : ''} />
              {likeCount > 0 && (
                <span className="text-[12px] font-bold text-white tabular-nums">{likeCount}</span>
              )}
            </button>

            <button
              type="button"
              className="h-10 px-2.5 rounded-full border border-white/15 bg-black/50 backdrop-blur-md text-white/80 flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
              onClick={() => {
                playClick(soundEnabled)
                setPanel('comments')
              }}
              aria-label="Комментарии под сторис"
            >
              <MessageCircle size={16} />
              {commentCount > 0 && (
                <span className="text-[12px] font-bold text-white tabular-nums">{commentCount}</span>
              )}
            </button>

            <button
              type="button"
              className="w-10 h-10 rounded-full border border-white/15 bg-black/50 backdrop-blur-md text-white/80 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              onClick={handleForwardStory}
              aria-label="Отправить сторис другу в чат"
            >
              <Send size={15} />
            </button>
          </>
        )}
      </form>

      {viewerOverlays}

      {forwardAttachment && (
        <ForwardToChatModal
          attachment={forwardAttachment}
          initialNote={`Сторис: ${story.name} — @${story.username}`}
          onClose={() => setForwardAttachment(null)}
          onNotify={onNotify}
          soundEnabled={soundEnabled}
          backdropClassName="!z-[110]"
        />
      )}
    </motion.div>
  ) : (
    /* ════════════════════════════════════════════════════════════════════════
       ДЕСКТОПНЫЙ ПРОСМОТРЩИК СТОРИС (>= 768px)
       ════════════════════════════════════════════════════════════════════════ */
    <motion.div
      data-testid="story-viewer-desktop"
      className="story-viewer-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={`История ${story.name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <button
        type="button"
        className="story-viewer-nav story-viewer-nav--prev hidden md:grid"
        onClick={goPrev}
        aria-label="Предыдущий кадр"
      >
        <ChevronLeft size={26} />
      </button>

      <div
        className="story-viewer"
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerLeave={() => setPaused(false)}
      >
        {/* Живой холст 9:16 с фоном, парящими эмодзи, фото и слоями пазла */}
        <div className="story-viewer__bg">
          <StoryCanvasStage
            canvasData={canvasData}
            fromColor={slide.from}
            toColor={slide.to}
            accentColor={slide.accent}
            editable={false}
          />
        </div>

        {/* Прогресс-бары */}
        <div className="story-viewer__bars">
          {bars.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className="story-viewer__bar"
              onClick={(e) => {
                e.stopPropagation()
                jumpToSlide(i)
              }}
              aria-label={`Кадр ${i + 1} из ${bars.length}`}
            >
              <span className="story-viewer__bar-fill" style={{ width: `${currentProgress(i)}%` }} />
            </button>
          ))}
        </div>

        {/* Шапка */}
        <header className="story-viewer__head">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleOpenAuthorProfile()
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer hover:opacity-85 transition-opacity bg-transparent border-0 p-0 focus:outline-none"
            title={`Открыть профиль ${story.name}`}
            aria-label={`Открыть профиль ${story.name}`}
          >
            <span className="story-viewer__avatar shrink-0" aria-hidden="true">
              <UserAvatar
                avatarUrl={resolvedAvatarUrl}
                avatarColor={story.avatarColor}
                displayName={story.name}
                username={story.username}
                initials={story.initials}
                size={36}
                bordered={false}
              />
            </span>
            <span className="story-viewer__ident min-w-0">
              <span className="story-viewer__name flex items-center gap-1.5">
                <span className="truncate">{story.name}</span>
                {story.verified && <VerifiedBadge size="xs" />}
              </span>
              <span className="story-viewer__meta flex items-center gap-1 truncate">
                <span className="truncate">@{story.username}</span>
                <span>·</span>
                <span className="shrink-0">{story.postedLabel}</span>
                {edited && (
                  <>
                    <span>·</span>
                    <span
                      title={formatStoryEditedTooltip(slide.updatedAtISO)}
                      className="shrink-0 italic text-white/75"
                    >
                      изменено
                    </span>
                  </>
                )}
              </span>
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            {story.kind === 'mine' && currentMyStory && onEditStory && (
              <button
                type="button"
                className="story-viewer__pause cursor-pointer"
                onClick={handleEdit}
                aria-label="Редактировать сторис"
                title="Редактировать"
              >
                <Pencil size={15} />
              </button>
            )}
            {story.kind === 'mine' && onDeleteStory && (
              <button
                type="button"
                className="story-viewer__pause hover:!text-red-400 cursor-pointer"
                onClick={handleDelete}
                aria-label="Удалить кадр"
                title="Удалить"
              >
                <Trash2 size={15} />
              </button>
            )}
            <button
              type="button"
              className="story-viewer__pause cursor-pointer"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Продолжить' : 'Пауза'}
              title={paused ? 'Продолжить' : 'Пауза'}
            >
              {paused ? <Play size={15} /> : <Pause size={15} />}
            </button>
            <button
              type="button"
              className="story-viewer__close cursor-pointer"
              onClick={onClose}
              aria-label="Закрыть истории"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Зоны тапа влево / вправо */}
        <button
          type="button"
          className="story-viewer__tap story-viewer__tap--prev"
          onClick={goPrev}
          aria-label="Назад"
        />
        <button
          type="button"
          className="story-viewer__tap story-viewer__tap--next"
          onClick={advance}
          aria-label="Вперёд"
        />

        {/* Компактная полоса поверх нижней зоны: Прикреплённый день + Просмотры автора */}
        <div
          className="absolute left-3 right-3 bottom-[64px] z-20 flex items-center justify-between gap-2 pointer-events-none"
          onClick={(e) => e.stopPropagation()}
        >
          {digest ? (
            <button
              type="button"
              className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/55 backdrop-blur-md border border-white/18 text-[12px] font-bold text-white/95 hover:bg-black/75 transition-colors cursor-pointer"
              onClick={() => {
                playClick(soundEnabled)
                setPanel('day')
              }}
            >
              <LayoutGrid size={13} className="text-[#d76737]" />
              <span>
                {digest.dayId ? `День #${digest.dayId}` : digest.city || 'День в огне'} · {photos.length} фото
              </span>
            </button>
          ) : (
            <span />
          )}

          {story.kind === 'mine' && (
            <button
              type="button"
              className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/55 backdrop-blur-md border border-white/18 text-[12px] font-bold text-white hover:bg-black/75 transition-colors cursor-pointer tabular-nums"
              onClick={() => {
                playClick(soundEnabled)
                setViewsTab('views')
                setPanel('views')
              }}
              aria-label="Кто посмотрел и лайкнул"
              title="Просмотры и лайки"
            >
              <Eye size={13} className="text-white/80" />
              <span>{viewCount}</span>
            </button>
          )}
        </div>

        {/* Нижняя панель */}
        <form
          className="story-viewer__foot"
          onSubmit={handleReply}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            ref={replyRef}
            className="story-viewer__reply text-[16px] sm:text-[14px]"
            placeholder={`Ответить @${story.username}`}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onFocus={() => setReplyFocused(true)}
            onBlur={() => setReplyFocused(false)}
            aria-label="Ответить на историю"
          />

          {isTypingReply ? (
            <button
              type="submit"
              onMouseDown={(e) => e.preventDefault()}
              className="h-[42px] px-4 rounded-full bg-[#d76737] text-black font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
              aria-label="Отправить ответ"
            >
              <Send size={15} />
              <span>Отправить</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`h-[42px] px-3 rounded-full border border-white/15 bg-black/45 backdrop-blur-md flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                  likedByMe ? 'text-white border-white/40 bg-white/15' : 'text-white/75 hover:text-white'
                }`}
                onClick={handleToggleHeart}
                aria-label={likedByMe ? 'Убрать лайк' : 'Поставить лайк'}
                aria-pressed={likedByMe}
              >
                <Heart size={17} className={likedByMe ? 'fill-white text-white' : ''} />
                {likeCount > 0 && (
                  <span className="text-[12px] font-bold text-white tabular-nums">{likeCount}</span>
                )}
              </button>

              <button
                type="button"
                className="h-[42px] px-3 rounded-full border border-white/15 bg-black/45 backdrop-blur-md text-white/80 hover:text-white flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                onClick={() => {
                  playClick(soundEnabled)
                  setPanel('comments')
                }}
                aria-label="Комментарии под сторис"
                title="Комментарии"
              >
                <MessageCircle size={17} />
                {commentCount > 0 && (
                  <span className="text-[12px] font-bold text-white tabular-nums">{commentCount}</span>
                )}
              </button>

              <button
                type="button"
                className="w-[42px] h-[42px] rounded-full border border-white/15 bg-black/45 backdrop-blur-md text-white/80 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                onClick={handleForwardStory}
                aria-label="Отправить сторис другу в чат"
                title="Отправить в чат"
              >
                <Send size={16} />
              </button>

              <button
                type="button"
                className="w-[42px] h-[42px] rounded-full border border-white/15 bg-black/45 backdrop-blur-md text-white/80 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                onClick={() => {
                  playClick(soundEnabled)
                  setPanel('share')
                }}
                aria-label="Поделиться сторис"
                title="Поделиться"
              >
                <Share2 size={16} />
              </button>
            </>
          )}
        </form>

        {viewerOverlays}
      </div>

      <button
        type="button"
        className="story-viewer-nav story-viewer-nav--next hidden md:grid"
        onClick={advance}
        aria-label="Следующий кадр"
      >
        <ChevronRight size={26} />
      </button>

      {forwardAttachment && (
        <ForwardToChatModal
          attachment={forwardAttachment}
          initialNote={`Сторис: ${story.name} — @${story.username}`}
          onClose={() => setForwardAttachment(null)}
          onNotify={onNotify}
          soundEnabled={soundEnabled}
          backdropClassName="!z-[110]"
        />
      )}
    </motion.div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(modal, document.body)
  }
  return modal
}
