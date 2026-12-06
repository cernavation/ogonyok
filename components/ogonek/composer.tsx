'use client'

import { AtSign, BookmarkCheck, Briefcase, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Dumbbell, Flame, Globe, GraduationCap, Hash, Heart, HelpCircle, ImagePlus, ListPlus, Loader2, Lock, Mic, Moon, Plus, Send, Shield, Sparkles, Star, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  RU_WEEKDAY_SHORT,
  buildCalendarMonthGrid,
  clampDateISOToToday,
  dateKeyToMiddayISO,
  extractCalendarDateKey,
  formatMonthTitleRu,
  formatShortDateRuFromKey,
  getLocalTodayDateKey,
  getLocalYesterdayDateKey,
  isFutureDateKey,
} from '@/lib/ogonek/calendar-date'
import {
  findDayByDateKey,
  getNightYesterdayHint,
  resolveComposerDateConflict,
} from '@/lib/ogonek/day-guards'
import type { PrideEvaluation } from '@/lib/ogonek/evaluate-heuristic'
import { getFriend } from '@/lib/ogonek/friends'
import {
  applyMentionReplacement,
  filterAndRankMentionCandidates,
  findActiveMentionQuery,
  normalizeMentionUsername,
  type ActiveMentionQuery,
  type MentionCandidate,
} from '@/lib/ogonek/mentions'
import { getCachedMentionProfile, seedMentionProfile } from '@/lib/ogonek/mentions-client'
import { isProfileHiddenFromSearch } from '@/lib/ogonek/privacy'
import { searchSocialUsers } from '@/lib/ogonek/social'
import { savePhoto, resolvePhotoUrl, uploadDayPhotoToStorage } from '@/lib/ogonek/photos'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { AttachedPhotoTarget, ChatGroupMeta, ComposerDraft, ComposerPayload, Day, Mode, OvercomeLevel, VisibilityLevel } from '@/lib/ogonek/types'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import {
  getCachedProfileSync,
  getMutualFriendProfiles,
  getProfilesByIds,
  getRecentProfiles,
  searchProfiles,
  type ProfileRecord,
} from '@/lib/supabase/api'
import { normalizeVisibility } from '@/lib/ogonek/visibility'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { canUploadDayPhoto, getTierLimits, normalizeTier } from '@/lib/ogonek/permissions'
import {
  isSingleUrl,
  parseListItems,
  distributeListItems,
  handleLargeTextPaste,
  splitRemainder,
  formatCharCount,
} from '@/lib/ogonek/smart-composer'
import dynamic from 'next/dynamic'
import {
  RichTextEditor,
  type EditorCursorTriggerContext,
  type RichTextEditorHandle,
} from '@/components/ui/rich-text-editor'
import {
  countRichTextImages,
  countRichTextImagesInEntries,
  isRichTextEmpty,
  isRichTextHtml,
  MAX_INLINE_IMAGES_PER_ENTRY,
  richTextToPlainText,
  sanitizePersistedPhotoRef,
  sanitizeRichTextHtml,
  sanitizeRichTextUrl,
  stripImagesFromRichTextHtml,
} from '@/lib/ogonek/rich-text'
import { ComposerMentionMenu } from './composer-mention-menu'
import { buildComposerTagFlatList, ComposerTagMenu } from './composer-tag-menu'
import { ModalShell } from './modal-shell'
import { TagEditorModal } from './tags/tag-editor-modal'
import { Toast } from './toast'
import { Tooltip } from './tooltip'
import { VisibilitySwitcher } from './visibility-switcher'
import {
  applyTagReplacement,
  findActiveTagQuery,
  type ActiveTagQuery,
  type TagAutocompleteResult,
  type WinlogTag,
} from '@/lib/ogonek/tags'
import { fetchTagsAutocomplete, seedResolvedTag } from '@/lib/ogonek/tags-client'

const PublishPrideStoryModal = dynamic(
  () => import('./publish-pride-story-modal').then((m) => m.PublishPrideStoryModal),
  { ssr: false }
)
const EvaluationCeremonyModal = dynamic(
  () => import('./evaluation-ceremony-modal').then((m) => m.EvaluationCeremonyModal),
  { ssr: false }
)

type PromptSphere = {
  id: string
  label: string
  Icon: any
  questions: string[]
}

const COMPOSER_PROMPT_SPHERES: PromptSphere[] = [
  {
    id: 'sport',
    label: 'Спорт',
    Icon: Dumbbell,
    questions: [
      'Какую тренировку, прогулку или зарядку сделал сегодня?',
      'Какой спортивный прогресс или привычку заметил сегодня?',
      'Что преодолел, чтобы заняться спортом или здоровьем?',
      'За что благодарен своему телу и здоровью сегодня?',
    ],
  },
  {
    id: 'business',
    label: 'Бизнес',
    Icon: Briefcase,
    questions: [
      'Что продвинул в работе, проекте или бизнесе сегодня?',
      'Какую сложную задачу, сделку или разговор завершил?',
      'Какое решение или шаг приблизил к цели?',
      'За какой опыт/поддержку в работе благодарен сегодня?',
    ],
  },
  {
    id: 'study',
    label: 'Учеба',
    Icon: GraduationCap,
    questions: [
      'Что нового узнал, повторил или разобрал сегодня?',
      'Какая учебная задача или глава закрыта?',
      'Как применил знания на практике?',
      'За какую возможность учиться благодарен сегодня?',
    ],
  },
  {
    id: 'relations',
    label: 'Отношения',
    Icon: Users,
    questions: [
      'Кому помог или с кем тепло общался сегодня?',
      'Какой важный разговор состоялся?',
      'Как проявил заботу или внимание к близким?',
      'За какую поддержку или общение благодарен сегодня?',
    ],
  },
  {
    id: 'overcome',
    label: 'Преодоление себя',
    Icon: Flame,
    questions: [
      'Что сделал вопреки лени, страху или усталости?',
      'Какой внутренний барьер или привычку преодолел?',
      'Какой урок вынес из трудной ситуации?',
      'За какой опыт преодоления благодарен сегодня?',
    ],
  },
]

const PRIDE_HINT_QUESTIONS = [
  'Какой барьер или лень сегодня преодолел?',
  'Какую главную победу зафиксировал в делах или спорте?',
  'Что сделал вопреки усталости или страху?',
  'Какое важное решение или действие продвинуло к цели?',
  'Чем больше всего гордишься перед собой за сегодня?',
]

const GRATITUDE_HINT_QUESTIONS = [
  'Кому из близких, друзей или коллег ты благодарен сегодня?',
  'За какую поддержку, тепло или заботу говоришь спасибо?',
  'Какое приятное событие или урок дня вызвало благодарность?',
  'За что благодарен своему телу, здоровью и силам?',
  'За какую возможность или случай в жизни признателен сегодня?',
]

function isDirectRenderablePhotoUrl(url: string | null): boolean {
  if (!url) return false
  return /^(?:https?:\/\/|data:image\/|\/)/i.test(url)
}

function getDayPhotoCandidate(day: Day | null | undefined): string | null {
  if (!day) return null
  if (day.media_url) return sanitizePersistedPhotoRef(day.media_url)
  if ((day as any).mediaUrl) return sanitizePersistedPhotoRef((day as any).mediaUrl)
  if ((day as any).item?.media_url) return sanitizePersistedPhotoRef((day as any).item.media_url)
  if (Array.isArray(day.photos) && day.photos.length > 0 && day.photos[0]) {
    const clean = sanitizePersistedPhotoRef(day.photos[0])
    if (clean) return clean
  }
  if (Array.isArray(day.prides)) {
    for (const p of day.prides) {
      if ((p as any).media_url) return sanitizePersistedPhotoRef((p as any).media_url)
      if ((p as any).mediaUrl) return sanitizePersistedPhotoRef((p as any).mediaUrl)
      if (Array.isArray((p as any).photos) && (p as any).photos.length > 0) {
        const clean = sanitizePersistedPhotoRef((p as any).photos[0])
        if (clean) return clean
      }
    }
  }
  return null
}

export const DRAFT_STORAGE_KEY = 'priday_draft'
export const SKIP_PUBLIC_WARNING_STORAGE_KEY = 'priday_skip_public_warning'

type Props = {
  initialDraft?: ComposerDraft | null
  editingDay?: Day | null
  /** Действие быстрого запуска с Главной ('photo' | 'date') */
  initialAction?: 'photo' | 'date' | null
  /** Next new day id (for display in title) */
  nextDayId?: number
  /** Next new day date ISO string (auto-populated from last day + 1) */
  nextDayDateISO?: string
  onSaveDraft?: (draft: ComposerDraft) => void
  onClearDraft?: () => void
  onClose: () => void
  onSaved: (payload: ComposerPayload, editingDayId?: number, dateISO?: string) => Promise<{ ok: boolean; error?: string } | void> | void
  soundEnabled?: boolean
  /** Уведомление пользователя (тосты) — для публикации в Сторис */
  onNotify?: (message: string) => void
}

function getCachedComposerDraft(): ComposerDraft | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY) || localStorage.getItem('ogonek.draft.composer')
    if (!raw) return null
    const parsed = JSON.parse(raw) as ComposerDraft
    if (!parsed || typeof parsed !== 'object') return null

    // Очищаем протухший blob: URL и невалидные ссылки из черновика, чтобы не рендерить битое "Фото дня"
    const cleanedPhoto = sanitizePersistedPhotoRef(parsed.photo)
    if (parsed.photo && cleanedPhoto !== parsed.photo) {
      const sanitizedDraft: ComposerDraft = {
        ...parsed,
        photo: cleanedPhoto,
        attachedTargets: cleanedPhoto ? parsed.attachedTargets : [],
      }
      try {
        const serialized = JSON.stringify(sanitizedDraft)
        if (localStorage.getItem(DRAFT_STORAGE_KEY)) {
          localStorage.setItem(DRAFT_STORAGE_KEY, serialized)
        }
        if (localStorage.getItem('ogonek.draft.composer')) {
          localStorage.setItem('ogonek.draft.composer', serialized)
        }
      } catch {}
      return sanitizedDraft
    }
    return parsed
  } catch {
    return null
  }
}

type ComposerFormSnapshot = {
  tab: Mode
  extra: boolean
  prides: string[]
  gratitudes: string[]
  preview: string | null
  photoId: string | null
  selectedFile: File | null
  attachedTargets: AttachedPhotoTarget[]
  evaluations: Record<number, PrideEvaluation>
  ratingsAreDefault: boolean
  dayVisibility: VisibilityLevel
  dayGroupId: string | null
  dayGroupName: string | undefined
  prideVis: Record<number, VisibilityLevel>
  prideGroupMap: Record<number, { id: string | null; name?: string }>
  gratitudeVis: Record<number, VisibilityLevel>
  gratitudeGroupMap: Record<number, { id: string | null; name?: string }>
}

function buildFormSnapshotFromDay(day: Day, defaultVis: VisibilityLevel): ComposerFormSnapshot {
  const prides = Array.isArray(day.prides)
    ? day.prides.map((p) => (p.text === '—' ? '' : p.text))
    : []
  while (prides.length < 6) prides.push('')

  const gratitudes = Array.isArray(day.gratitudes)
    ? day.gratitudes.map((g) => {
        const text = typeof g === 'string' ? g : g.text
        return text === '—' ? '' : text
      })
    : []
  while (gratitudes.length < 6) gratitudes.push('')

  const candidatePhoto = getDayPhotoCandidate(day)
  const sanitizedDayRef = sanitizePersistedPhotoRef(candidatePhoto)
  const preview = isDirectRenderablePhotoUrl(sanitizedDayRef) ? sanitizedDayRef : null
  const photoId = sanitizedDayRef && !isDirectRenderablePhotoUrl(sanitizedDayRef) ? sanitizedDayRef : null

  const attachedTargets: AttachedPhotoTarget[] =
    day.attached_targets && Array.isArray(day.attached_targets)
      ? day.attached_targets
      : (day as any).attachedTargets && Array.isArray((day as any).attachedTargets)
      ? (day as any).attachedTargets
      : []

  const evaluations: Record<number, PrideEvaluation> = {}
  if (Array.isArray(day.prides)) {
    day.prides.forEach((p, idx) => {
      const sc =
        typeof (p as any).score === 'number' && (p as any).score > 0
          ? (p as any).score
          : typeof p.scale === 'number' && p.scale > 0
          ? p.scale
          : 0
      if (sc > 0) {
        evaluations[idx] = {
          scale: Math.max(1, Math.min(10, Math.round(sc))),
          score: sc,
          overcome: typeof p.overcome === 'number' ? p.overcome : 0,
          tags: [],
          verdict: 'Оригинальная оценка дня',
        }
      }
    })
  }

  const filled = (day.prides || []).filter((p) => p.text && p.text !== '—')
  const ratingsAreDefault = filled.length === 0 ? true : filled.every((p) => p.scale === 8 && p.overcome === 1)

  const dayVisibility = day.visibility ? normalizeVisibility(day.visibility) : defaultVis
  const prideVis: Record<number, VisibilityLevel> = {}
  const prideGroupMap: Record<number, { id: string | null; name?: string }> = {}
  ;(day.prides || []).forEach((p, idx) => {
    prideVis[idx] = normalizeVisibility(p.visibility ?? day.visibility ?? defaultVis)
    if (p.groupId) prideGroupMap[idx] = { id: p.groupId, name: p.groupName }
  })

  const gratitudeVis: Record<number, VisibilityLevel> = {}
  const gratitudeGroupMap: Record<number, { id: string | null; name?: string }> = {}
  ;(day.gratitudes || []).forEach((g, idx) => {
    const vis = typeof g === 'object' && g.visibility ? g.visibility : day.visibility ?? defaultVis
    gratitudeVis[idx] = normalizeVisibility(vis)
    if (typeof g === 'object' && g.groupId) gratitudeGroupMap[idx] = { id: g.groupId, name: g.groupName }
  })

  return {
    tab: 'pride',
    extra: (day.prides?.length || 0) > 5 || (day.gratitudes?.length || 0) > 5,
    prides,
    gratitudes,
    preview,
    photoId,
    selectedFile: null,
    attachedTargets,
    evaluations,
    ratingsAreDefault,
    dayVisibility,
    dayGroupId: day.groupId ?? null,
    dayGroupName: day.groupName,
    prideVis: Object.keys(prideVis).length > 0 ? prideVis : { 0: defaultVis, 1: defaultVis, 2: defaultVis, 3: defaultVis, 4: defaultVis },
    prideGroupMap,
    gratitudeVis: Object.keys(gratitudeVis).length > 0 ? gratitudeVis : { 0: defaultVis, 1: defaultVis, 2: defaultVis, 3: defaultVis, 4: defaultVis },
    gratitudeGroupMap,
  }
}

function buildFormSnapshotFromDraft(
  draft: ComposerDraft | null | undefined,
  defaultVis: VisibilityLevel,
  defaultGroupId: string | null = null,
  defaultGroupTitle?: string
): ComposerFormSnapshot {
  const evaluations: Record<number, PrideEvaluation> = {}
  if (draft?.evaluations) {
    Object.entries(draft.evaluations).forEach(([k, ev]) => {
      const idx = Number(k)
      if (ev) {
        evaluations[idx] = {
          scale: ev.scale,
          score: ev.score,
          overcome: ev.overcome as OvercomeLevel,
          verdict: ev.verdict || '',
          tags: ev.tags || [],
        }
      }
    })
  }

  const cleanedDraftPhotoRef = sanitizePersistedPhotoRef(draft?.photo)
  const draftPreview = isDirectRenderablePhotoUrl(cleanedDraftPhotoRef) ? cleanedDraftPhotoRef : null
  const draftPhotoId =
    cleanedDraftPhotoRef && !isDirectRenderablePhotoUrl(cleanedDraftPhotoRef)
      ? cleanedDraftPhotoRef
      : null

  return {
    tab: draft?.tab || 'pride',
    extra: draft?.extra || false,
    prides: draft?.prides ? [...draft.prides] : ['', '', '', '', '', ''],
    gratitudes: draft?.gratitudes ? [...draft.gratitudes] : ['', '', '', '', '', ''],
    preview: draftPreview,
    photoId: draftPhotoId,
    selectedFile: null,
    attachedTargets:
      (draftPreview || draftPhotoId) && draft?.attachedTargets && Array.isArray(draft.attachedTargets)
        ? draft.attachedTargets
        : [],
    evaluations,
    ratingsAreDefault: true,
    dayVisibility: draft?.visibility ? normalizeVisibility(draft.visibility) : defaultVis,
    dayGroupId: draft?.groupId ?? defaultGroupId,
    dayGroupName: draft?.groupName ?? defaultGroupTitle,
    prideVis: draft?.prideVisibilities
      ? { ...draft.prideVisibilities }
      : { 0: defaultVis, 1: defaultVis, 2: defaultVis, 3: defaultVis, 4: defaultVis },
    prideGroupMap: {},
    gratitudeVis: draft?.gratitudeVisibilities
      ? { ...draft.gratitudeVisibilities }
      : { 0: defaultVis, 1: defaultVis, 2: defaultVis, 3: defaultVis, 4: defaultVis },
    gratitudeGroupMap: {},
  }
}

export function Composer({
  initialDraft: passedInitialDraft,
  editingDay,
  initialAction = null,
  nextDayId,
  nextDayDateISO,
  onSaveDraft,
  onClearDraft,
  onClose,
  onSaved,
  soundEnabled = true,
  onNotify,
}: Props) {
  useBodyScrollLock(true)

  // ── ЭТАП 9: приватность дня и каждой гордости отдельно ──────────────────
  const { postMyStory, state: storeState } = useOgonekStore()
  const myAvatarSrc = usePhotoUrl(storeState.profile.avatarImage)
  const defaultVis: VisibilityLevel = storeState.privacy?.defaultDayVisibility || 'public'
  const defaultGroupId: string | null =
    defaultVis === 'group' ? (storeState.privacy?.defaultGroupId ?? null) : null
  const defaultGroupTitle: string | undefined = defaultGroupId
    ? storeState.chatThreads?.[defaultGroupId]?.groupMeta?.title
    : undefined

  const todayKey = getLocalTodayDateKey()
  const yesterdayKey = getLocalYesterdayDateKey()

  // Date picker for new days (editable by user, strictly clamped <= local today)
  const [dateISO, setDateISO] = useState<string>(() => {
    if (editingDay?.dateISO) return clampDateISOToToday(editingDay.dateISO)
    if (nextDayDateISO) return clampDateISOToToday(nextDayDateISO)
    return dateKeyToMiddayISO(getLocalTodayDateKey())
  })

  const selectedDateKey = useMemo(() => {
    return extractCalendarDateKey(dateISO) || todayKey
  }, [dateISO, todayKey])

  const initialDraft = useMemo(() => {
    return passedInitialDraft || (editingDay ? null : getCachedComposerDraft())
  }, [passedInitialDraft, editingDay])

  // Если выбранная дата уже содержит сохранённый день — автоматически переходим в режим редактирования
  // и подгружаем существующие записи (защита от молчаливой перезаписи пустыми полями)
  const activeEditingDay = useMemo(() => {
    if (editingDay) return editingDay
    return findDayByDateKey(storeState.days || [], selectedDateKey)
  }, [editingDay, storeState.days, selectedDateKey])

  const initialNewDaySnapshot = useMemo(
    () => buildFormSnapshotFromDraft(initialDraft, defaultVis, defaultGroupId, defaultGroupTitle),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )
  const newDayBufferRef = useRef<ComposerFormSnapshot>(initialNewDaySnapshot)

  const initialSourceDay = editingDay ?? findDayByDateKey(storeState.days || [], extractCalendarDateKey(dateISO) || todayKey)
  const initialForm = initialSourceDay
    ? buildFormSnapshotFromDay(initialSourceDay, defaultVis)
    : initialNewDaySnapshot

  const [tab, setTab] = useState<Mode>(() => initialForm.tab)
  const [extra, setExtra] = useState(() => initialForm.extra)
  const [recording, setRecording] = useState<number | null>(null)
  const [prides, setPrides] = useState<string[]>(() => initialForm.prides)
  const [gratitudes, setGratitudes] = useState<string[]>(() => initialForm.gratitudes)
  const candidatePhoto = getDayPhotoCandidate(activeEditingDay)
  const [selectedFile, setSelectedFile] = useState<File | null>(() => initialForm.selectedFile)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [preview, setPreview] = useState<string | null>(() => initialForm.preview)
  const [previewBroken, setPreviewBroken] = useState(false)
  const previewRef = useRef<string | null>(preview)
  const [didSubmitSuccess, setDidSubmitSuccess] = useState(false)
  const [photoId, setPhotoId] = useState<string | null>(() => initialForm.photoId)
  const [attachedTargets, setAttachedTargets] = useState<AttachedPhotoTarget[]>(() => initialForm.attachedTargets)
  const [photoUpgradeNotice, setPhotoUpgradeNotice] = useState<{
    title: string
    requiredTier: 'pro' | 'ultra'
  } | null>(null)

  const totalInlinePhotosInEntries = useMemo(
    () => countRichTextImagesInEntries(prides, gratitudes),
    [prides, gratitudes]
  )
  const hasValidAttachedPreview = Boolean(preview && !previewBroken)
  const totalPhotosUsedInDay = totalInlinePhotosInEntries + (hasValidAttachedPreview ? 1 : 0)

  const dayPhotoPolicy = useMemo(
    () =>
      canUploadDayPhoto({
        tier: storeState.profile?.subscription_tier,
        validUntil:
          storeState.profile?.subscription_expires_at ||
          (storeState.profile as any)?.subscription_valid_until,
        username: storeState.profile?.username,
        currentCount: totalPhotosUsedInDay,
      }),
    [
      storeState.profile?.subscription_tier,
      storeState.profile?.subscription_expires_at,
      (storeState.profile as any)?.subscription_valid_until,
      storeState.profile?.username,
      totalPhotosUsedInDay,
    ]
  )
  const canUploadPhotosTier = dayPhotoPolicy.max > 0

  const handleBlockedPhotoAttempt = useCallback(
    (source?: 'toolbar' | 'footer' | 'paste' | 'drop' | 'limit') => {
      playClick(soundEnabled)
      if (!canUploadPhotosTier) {
        const msg = 'Вставка фото в записи доступна на тарифе Премиум и Ultra'
        setPhotoUpgradeNotice({ title: msg, requiredTier: 'pro' })
        onNotify?.(msg)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('ogonek:open-upgrade', {
              detail: {
                feature: 'photos',
                requiredTier: 'pro',
                force: true,
                customTitle: 'Фотографии в записях дня',
                customBenefit: msg,
              },
            })
          )
        }
        return
      }
      const limitMsg =
        dayPhotoPolicy.error ||
        (source === 'limit' ? 'Достигнут лимит фото в день' : 'Достигнут лимит фото на сегодня')
      const targetTier = 'ultra' as const
      setPhotoUpgradeNotice({ title: limitMsg, requiredTier: targetTier })
      onNotify?.(limitMsg)
      if (dayPhotoPolicy.effectiveTier === 'pro' && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ogonek:open-upgrade', {
            detail: {
              feature: 'photos',
              requiredTier: 'ultra',
              force: true,
              customTitle: 'До 3 фото в день на тарифе Ultra',
              customBenefit: limitMsg,
            },
          })
        )
      }
    },
    [canUploadPhotosTier, dayPhotoPolicy.error, dayPhotoPolicy.effectiveTier, onNotify, soundEnabled]
  )

  const handleToggleTarget = (targetType: 'pride' | 'gratitude', index: number) => {
    playClick(soundEnabled)
    setAttachedTargets((prev) => {
      const current = prev.length > 0 ? prev : [{ type: tab, index: activeSlot + 1 }]
      const exists = current.some((t) => t.type === targetType && t.index === index)
      if (exists) {
        return current.filter((t) => !(t.type === targetType && t.index === index))
      } else {
        return [...current, { type: targetType, index }]
      }
    })
  }

  const isTargetActive = (targetType: 'pride' | 'gratitude', index: number) => {
    if (attachedTargets.length === 0 && hasValidAttachedPreview) {
      return tab === targetType && activeSlot + 1 === index
    }
    return attachedTargets.some((t) => t.type === targetType && t.index === index)
  }

  const pendingPhotoRefToResolve = candidatePhoto || (!preview ? photoId : null)
  useEffect(() => {
    if (!pendingPhotoRefToResolve) return
    let cancelled = false
    resolvePhotoUrl(pendingPhotoRefToResolve).then((resolved) => {
      if (cancelled) return
      if (resolved) {
        setPreviewBroken(false)
        setPreview(resolved)
        previewRef.current = resolved
      } else {
        // Не показываем сломанное превью "Фото дня", если файл не найден в IndexedDB/Storage
        setPreviewBroken(false)
        setPreview(null)
        previewRef.current = null
        setPhotoId(null)
        setAttachedTargets([])
      }
    })
    return () => {
      cancelled = true
    }
  }, [pendingPhotoRefToResolve])
  const [isEvaluating, setIsEvaluating] = useState(false)
  const [evaluations, setEvaluations] = useState<Record<number, PrideEvaluation>>(() => initialForm.evaluations)
  const [isPublishing, setIsPublishing] = useState(false)
  // Whether pride ratings are still default/missing → need auto AI evaluation on publish
  const [ratingsAreDefault, setRatingsAreDefault] = useState<boolean>(() => initialForm.ratingsAreDefault)

  /** Приватность всего дня */
  const [dayVisibility, setDayVisibility] = useState<VisibilityLevel>(() => initialForm.dayVisibility)
  const [dayGroupId, setDayGroupId] = useState<string | null>(() => initialForm.dayGroupId)
  const [dayGroupName, setDayGroupName] = useState<string | undefined>(() => initialForm.dayGroupName)

  /** Приватность каждой гордости по её индексу в форме (0..5) */
  const [prideVis, setPrideVis] = useState<Record<number, VisibilityLevel>>(() => initialForm.prideVis)

  const [prideGroupMap, setPrideGroupMap] = useState<Record<number, { id: string | null; name?: string }>>(() => initialForm.prideGroupMap)

  /** Приватность каждой благодарности по её индексу в форме (0..5) */
  const [gratitudeVis, setGratitudeVis] = useState<Record<number, VisibilityLevel>>(() => initialForm.gratitudeVis)

  const [gratitudeGroupMap, setGratitudeGroupMap] = useState<Record<number, { id: string | null; name?: string }>>(() => initialForm.gratitudeGroupMap)

  const [audienceMenuOpen, setAudienceMenuOpen] = useState(false)
  const audienceBtnRef = useRef<HTMLButtonElement | null>(null)
  const audienceMenuRef = useRef<HTMLDivElement | null>(null)
  const [audiencePos, setAudiencePos] = useState<{ top: number; left: number; width: number } | null>(null)
  const [showPublicWarning, setShowPublicWarning] = useState(false)
  const [dontShowPublicWarningAgain, setDontShowPublicWarningAgain] = useState(false)
  const [showHelpGuide, setShowHelpGuide] = useState(false)
  const [dateMenuOpen, setDateMenuOpen] = useState(false)
  const dateBtnRef = useRef<HTMLButtonElement | null>(null)
  const dateMenuRef = useRef<HTMLDivElement | null>(null)
  const [datePos, setDatePos] = useState<{ top: number; left: number } | null>(null)

  /** Модалка торжественной ИИ-оценки дня */
  const [showCeremonyModal, setShowCeremonyModal] = useState(false)

  /** Индекс гордости, для которой открыт мастер публикации в Сторис */
  const [storyModalIndex, setStoryModalIndex] = useState<number | null>(null)

  // ЭТАП 22 — панель быстрых умных подсказок
  const [promptSphereId, setPromptSphereId] = useState<string>('sport')
  const [activePrompt, setActivePrompt] = useState<string | null>(null)
  const [hintIndex, setHintIndex] = useState(0)

  const userSelectedDateRef = useRef(false)
  const loadedExistingDayIdRef = useRef<number | null>(initialSourceDay?.id ?? null)

  const applyFormSnapshot = (snap: ComposerFormSnapshot) => {
    setExtra(snap.extra)
    setPrides([...snap.prides])
    setGratitudes([...snap.gratitudes])
    setPreview(snap.preview)
    previewRef.current = snap.preview
    setPhotoId(snap.photoId)
    setSelectedFile(snap.selectedFile)
    setAttachedTargets([...snap.attachedTargets])
    setEvaluations({ ...snap.evaluations })
    setRatingsAreDefault(snap.ratingsAreDefault)
    setDayVisibility(snap.dayVisibility)
    setDayGroupId(snap.dayGroupId)
    setDayGroupName(snap.dayGroupName)
    setPrideVis({ ...snap.prideVis })
    setPrideGroupMap({ ...snap.prideGroupMap })
    setGratitudeVis({ ...snap.gratitudeVis })
    setGratitudeGroupMap({ ...snap.gratitudeGroupMap })
  }

  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date()
    const initKey = extractCalendarDateKey(editingDay?.dateISO || nextDayDateISO) || getLocalTodayDateKey(now)
    const [y, m] = initKey.split('-').map(Number)
    if (y && m) {
      return { year: y, month: m - 1 }
    }
    return { year: now.getFullYear(), month: now.getMonth() }
  })

  const closedDayKeys = useMemo(() => {
    const set = new Set<string>()
    for (const entry of storeState.days || []) {
      if (entry.status === 'missed') continue
      const k = extractCalendarDateKey(entry.dateISO)
      if (k && k <= todayKey) {
        set.add(k)
      }
    }
    return set
  }, [storeState.days, todayKey])

  const dateConflictInfo = useMemo(
    () =>
      resolveComposerDateConflict({
        days: storeState.days || [],
        selectedDateKey,
        isExplicitEdit: Boolean(editingDay),
      }),
    [storeState.days, selectedDateKey, editingDay]
  )

  const nightHint = useMemo(
    () =>
      getNightYesterdayHint({
        days: storeState.days || [],
        selectedDateKey,
        isExplicitEdit: Boolean(editingDay),
      }),
    [storeState.days, selectedDateKey, editingDay]
  )

  // Если облачные дни подгрузились после открытия модалки и на выбранной дате уже есть запись —
  // автоматически переключаемся в безопасный режим редактирования, не затирая старый день.
  useEffect(() => {
    if (editingDay || didSubmitSuccess) return
    if (activeEditingDay) {
      if (loadedExistingDayIdRef.current !== activeEditingDay.id) {
        if (
          loadedExistingDayIdRef.current === null &&
          (prides.some((p) => p.trim().length > 0) || gratitudes.some((g) => g.trim().length > 0))
        ) {
          newDayBufferRef.current = {
            tab,
            extra,
            prides: [...prides],
            gratitudes: [...gratitudes],
            preview,
            photoId,
            selectedFile,
            attachedTargets: [...attachedTargets],
            evaluations: { ...evaluations },
            ratingsAreDefault,
            dayVisibility,
            dayGroupId,
            dayGroupName,
            prideVis: { ...prideVis },
            prideGroupMap: { ...prideGroupMap },
            gratitudeVis: { ...gratitudeVis },
            gratitudeGroupMap: { ...gratitudeGroupMap },
          }
        }
        loadedExistingDayIdRef.current = activeEditingDay.id
        applyFormSnapshot(buildFormSnapshotFromDay(activeEditingDay, defaultVis))
      }
    } else if (loadedExistingDayIdRef.current !== null) {
      loadedExistingDayIdRef.current = null
      applyFormSnapshot(newDayBufferRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingDay, activeEditingDay, didSubmitSuccess])

  // Sync nextDayDateISO if it changes after mount (hydration), clamped to <= today
  useEffect(() => {
    if (!editingDay && !userSelectedDateRef.current && nextDayDateISO && !initialDraft) {
      setDateISO(clampDateISOToToday(nextDayDateISO))
    }
  }, [nextDayDateISO, editingDay, initialDraft])

  useEffect(() => {
    if (!dateMenuOpen) {
      setDatePos(null)
      return
    }
    // Sync calendar view to selected date's month on open (never future month)
    const [sy, sm] = selectedDateKey.split('-').map(Number)
    const [ty, tm] = todayKey.split('-').map(Number)
    if (sy && sm && ty && tm) {
      const target =
        sy > ty || (sy === ty && sm - 1 > tm - 1)
          ? { year: ty, month: tm - 1 }
          : { year: sy, month: sm - 1 }
      setCalendarMonth(target)
    }

    const updatePos = () => {
      if (!dateBtnRef.current || typeof window === 'undefined') return
      const rect = dateBtnRef.current.getBoundingClientRect()
      const menuWidth = 280
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      const left = Math.max(12, Math.min(rect.left, viewportW - menuWidth - 12))
      const spaceBelow = viewportH - rect.bottom - 12
      const estimatedHeight = 330
      const top =
        spaceBelow >= 260 || rect.top < 280
          ? rect.bottom + 6
          : Math.max(12, rect.top - estimatedHeight - 6)
      setDatePos({ top, left })
    }
    updatePos()

    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (dateBtnRef.current?.contains(target)) return
      if (dateMenuRef.current?.contains(target)) return
      setDateMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDateMenuOpen(false)
      }
    }
    window.addEventListener('resize', updatePos)
    window.addEventListener('scroll', updatePos, true)
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', updatePos, true)
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onKey)
    }
  }, [dateMenuOpen, selectedDateKey, todayKey])

  const handleSelectDateKey = (dateKey: string) => {
    if (isFutureDateKey(dateKey)) {
      onNotify?.('Нельзя выбрать будущую дату')
      return
    }
    if (dateKey === selectedDateKey) {
      setDateMenuOpen(false)
      return
    }
    playClick(soundEnabled)
    userSelectedDateRef.current = true

    // Если уходим со свободной даты — сохраняем введённый текст нового дня в буфер
    if (!activeEditingDay) {
      newDayBufferRef.current = {
        tab,
        extra,
        prides: [...prides],
        gratitudes: [...gratitudes],
        preview,
        photoId,
        selectedFile,
        attachedTargets: [...attachedTargets],
        evaluations: { ...evaluations },
        ratingsAreDefault,
        dayVisibility,
        dayGroupId,
        dayGroupName,
        prideVis: { ...prideVis },
        prideGroupMap: { ...prideGroupMap },
        gratitudeVis: { ...gratitudeVis },
        gratitudeGroupMap: { ...gratitudeGroupMap },
      }
    }

    const existingOnTarget = editingDay ? null : findDayByDateKey(storeState.days || [], dateKey)
    setDateISO(dateKeyToMiddayISO(dateKey))
    setDateMenuOpen(false)

    if (existingOnTarget) {
      loadedExistingDayIdRef.current = existingOnTarget.id
      applyFormSnapshot(buildFormSnapshotFromDay(existingOnTarget, defaultVis))
      setActiveSlot(0)
      onNotify?.(`За ${formatShortDateRuFromKey(dateKey)} открыт День #${existingOnTarget.id} для редактирования`)
    } else {
      loadedExistingDayIdRef.current = null
      applyFormSnapshot(newDayBufferRef.current)
      setActiveSlot(0)
    }
  }

  const [todayYearNum, todayMonthNum] = todayKey.split('-').map(Number)
  const isAtCurrentOrFutureMonth =
    calendarMonth.year > todayYearNum ||
    (calendarMonth.year === todayYearNum && calendarMonth.month >= todayMonthNum - 1)

  const calendarCells = useMemo(() => {
    return buildCalendarMonthGrid(calendarMonth.year, calendarMonth.month, {
      todayKey,
      selectedKey: selectedDateKey,
      closedDayKeys,
    })
  }, [calendarMonth.year, calendarMonth.month, todayKey, selectedDateKey, closedDayKeys])

  useEffect(() => {
    if (!audienceMenuOpen) {
      setAudiencePos(null)
      return
    }
    const updatePos = () => {
      if (!audienceBtnRef.current || typeof window === 'undefined') return
      const rect = audienceBtnRef.current.getBoundingClientRect()
      const menuWidth = 256
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      const left = Math.max(12, Math.min(rect.right - menuWidth, viewportW - menuWidth - 12))
      const spaceBelow = viewportH - rect.bottom - 12
      const estimatedHeight = 290
      const top =
        spaceBelow >= 210 || rect.top < 240
          ? rect.bottom + 6
          : Math.max(12, rect.top - estimatedHeight - 6)
      setAudiencePos({ top, left, width: menuWidth })
    }
    updatePos()
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (audienceBtnRef.current?.contains(target)) return
      if (audienceMenuRef.current?.contains(target)) return
      setAudienceMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAudienceMenuOpen(false)
      }
    }
    window.addEventListener('resize', updatePos)
    window.addEventListener('scroll', updatePos, true)
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', updatePos, true)
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onKey)
    }
  }, [audienceMenuOpen])

  useEffect(() => {
    return () => {
      if (previewRef.current && previewRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewRef.current)
      }
    }
  }, [])

  // Auto-save draft in real time (debounce 500ms + synchronous localStorage backup)
  useEffect(() => {
    if (activeEditingDay || didSubmitSuccess) return
    const persistedDraftPhoto = canUploadPhotosTier
      ? sanitizePersistedPhotoRef(photoId) || sanitizePersistedPhotoRef(preview)
      : null
    const hasAnyContent =
      prides.some((p) => !isRichTextEmpty(p)) ||
      gratitudes.some((g) => !isRichTextEmpty(g)) ||
      Boolean(persistedDraftPhoto)

    if (hasAnyContent) {
      const draftPayload: ComposerDraft = {
        prides,
        gratitudes,
        photo: persistedDraftPhoto,
        attachedTargets: persistedDraftPhoto ? attachedTargets : [],
        tab,
        extra,
        lastSavedISO: new Date().toISOString(),
        visibility: dayVisibility,
        prideVisibilities: prideVis,
        gratitudeVisibilities: gratitudeVis,
        evaluations,
      }

      // Дебаунсированное сохранение черновика (не блокирует ввод и не сбивает стек Cmd+Z)
      const timer = setTimeout(() => {
        try {
          localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftPayload))
          localStorage.setItem('ogonek.draft.composer', JSON.stringify(draftPayload))
        } catch {}
        onSaveDraft?.(draftPayload)
      }, 500)
      return () => clearTimeout(timer)
    }
  }, [prides, gratitudes, preview, attachedTargets, tab, extra, onSaveDraft, activeEditingDay, didSubmitSuccess, dayVisibility, prideVis, gratitudeVis, evaluations])

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (!canUploadPhotosTier) {
        if (fileInputRef.current) fileInputRef.current.value = ''
        handleBlockedPhotoAttempt('footer')
        return
      }
      if (!dayPhotoPolicy.allowed) {
        if (fileInputRef.current) fileInputRef.current.value = ''
        handleBlockedPhotoAttempt('limit')
        return
      }
      if (previewRef.current && previewRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewRef.current)
      }
      const url = URL.createObjectURL(file)
      previewRef.current = url
      setPreviewBroken(false)
      setPreview(url)
      setSelectedFile(file)
      if (attachedTargets.length === 0) {
        setAttachedTargets([{ type: tab, index: activeSlot + 1 }])
      }

      try {
        const id = await savePhoto(file)
        setPhotoId(id)
      } catch {
        // Fallback to transient blob url
      }
    }
  }

  const handleRemovePhoto = () => {
    playClick(soundEnabled)
    if (previewRef.current && previewRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewRef.current)
    }
    setPreviewBroken(false)
    setPreview(null)
    previewRef.current = null
    setPhotoId(null)
    setSelectedFile(null)
    setAttachedTargets([])
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleInputChange = (index: number, val: string) => {
    if (tab === 'pride') {
      setPrides((prev) => prev.map((item, i) => (i === index ? val : item)))
    } else {
      setGratitudes((prev) => prev.map((item, i) => (i === index ? val : item)))
    }
  }

  const applyPrompt = (question: string) => {
    playClick(soundEnabled)
    setActivePrompt(question)
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(question)
      }
    } catch {
      // ignore clipboard errors
    }
    onNotify?.('Подсказка скопирована — опиши свой ответ в поле')
  }

  const currentValues = tab === 'pride' ? prides : gratitudes
  const visibleValues = currentValues.slice(0, extra ? 6 : 5)

  const filledPrides = prides
    .filter((p) => !isRichTextEmpty(p))
    .map((p) => (isRichTextHtml(p) ? sanitizeRichTextHtml(p) : p.trim()))
  const filledGratitudes = gratitudes
    .filter((g) => !isRichTextEmpty(g))
    .map((g) => (isRichTextHtml(g) ? sanitizeRichTextHtml(g) : g.trim()))
  const totalFilled = filledPrides.length + filledGratitudes.length

  const targetLevel = Math.max(
    1,
    Math.min(5, Number(storeState.profile?.difficultyLevel || storeState.profile?.level || 3))
  )
  const userLevel = targetLevel

  const [manualExtraPrideSlots, setManualExtraPrideSlots] = useState(0)
  const [manualExtraGratitudeSlots, setManualExtraGratitudeSlots] = useState(0)

  const highestFilledPride = useMemo(() => {
    let max = 0
    for (let i = 0; i < 5; i++) {
      if (!isRichTextEmpty(prides[i])) max = i + 1
    }
    return max
  }, [prides])

  const highestFilledGratitude = useMemo(() => {
    let max = 0
    for (let i = 0; i < 5; i++) {
      if (!isRichTextEmpty(gratitudes[i])) max = i + 1
    }
    return max
  }, [gratitudes])

  const prideVisibleSlots = Math.min(
    5,
    Math.max(targetLevel, highestFilledPride, targetLevel + manualExtraPrideSlots)
  )
  const gratitudeVisibleSlots = Math.min(
    5,
    Math.max(targetLevel, highestFilledGratitude, targetLevel + manualExtraGratitudeSlots)
  )
  const currentVisibleSlots = tab === 'pride' ? prideVisibleSlots : gratitudeVisibleSlots
  const currentFilledCount = tab === 'pride' ? filledPrides.length : filledGratitudes.length

  const userTier = normalizeTier(
    storeState.profile?.subscription_tier,
    storeState.profile?.subscription_expires_at || (storeState.profile as any)?.subscription_valid_until,
    storeState.profile?.username
  )
  const tierLimits = getTierLimits(userTier)
  const hasAiEvaluation = tierLimits.aiEvaluationsPerDay > 0
  const maxChars = Math.max(tierLimits.maxCharsPerEntry, 50000)

  const didRunInitialActionRef = useRef(false)
  useEffect(() => {
    if (!initialAction || didRunInitialActionRef.current) return
    didRunInitialActionRef.current = true
    const timer = setTimeout(() => {
      if (initialAction === 'photo') {
        if (!canUploadPhotosTier) {
          handleBlockedPhotoAttempt('toolbar')
        } else if (!dayPhotoPolicy.allowed) {
          handleBlockedPhotoAttempt('limit')
        } else {
          fileInputRef.current?.click()
        }
      } else if (initialAction === 'date') {
        setAudienceMenuOpen(false)
        setDateMenuOpen(true)
      }
    }, 60)
    return () => clearTimeout(timer)
  }, [initialAction, canUploadPhotosTier, dayPhotoPolicy.allowed, handleBlockedPhotoAttempt])

  // Validation: ensure no pride or gratitude exceeds maxChars
  const hasOverlongItem = useMemo(() => {
    return (
      prides.some((p) => richTextToPlainText(p).length > maxChars) ||
      gratitudes.some((g) => richTextToPlainText(g).length > maxChars)
    )
  }, [prides, gratitudes, maxChars])

  // Validation: require at least level entries to publish (Правило 1 ТЗ) and within char limits
  const canPublish = filledPrides.length >= userLevel && !hasOverlongItem
  // Can save as draft with any content
  const canDraft = totalFilled > 0

  /**
   * Оценка гордостей дня через ИИ (/api/evaluate).
   */
  const computeEvaluations = async (): Promise<Record<number, PrideEvaluation>> => {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true
    const nextEvalMap: Record<number, PrideEvaluation> = { ...evaluations }

    if (isOnline && filledPrides.length > 0) {
      const currentUserId =
        storeState.auth.activeAccountId ||
        (storeState.profile as any)?.id ||
        storeState.profile.username ||
        '94e9eaf7-ec74-4366-9ce3-7de1e670f52b'

      try {
        const plainPrides = filledPrides
          .map((p) => richTextToPlainText(p))
          .filter((t) => t.trim().length > 0)
        const plainGratitudes = filledGratitudes
          .map((g) => richTextToPlainText(g))
          .filter((t) => t.trim().length > 0)

        const res = await fetch('/api/evaluate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': currentUserId,
          },
          body: JSON.stringify({
            prides: plainPrides.length > 0 ? plainPrides : ['Фото дня'],
            gratitudes: plainGratitudes,
            userId: currentUserId,
          }),
        })
        if (res.ok) {
          const data = (await res.json()) as any
          const list = Array.isArray(data.prideEvaluations) && data.prideEvaluations.length > 0
            ? data.prideEvaluations
            : Array.isArray(data.evaluations) && data.evaluations.length > 0
            ? data.evaluations
            : null

          if (list) {
            let filledIdx = 0
            prides.forEach((p, origIdx) => {
              if (!isRichTextEmpty(p) && list[filledIdx]) {
                const item = list[filledIdx]
                const sc = typeof item.score === 'number' ? item.score : (typeof item.scale === 'number' ? item.scale : 8)
                if (!nextEvalMap[origIdx]) {
                  nextEvalMap[origIdx] = {
                    scale: Math.max(1, Math.min(10, Math.round(sc))),
                    verdict: String(item.verdict || item.comment || data.verdict || ''),
                    overcome: (Number(item.overcome) || 0) as OvercomeLevel,
                    tags: Array.isArray(item.tags) ? item.tags : ['#Дисциплина'],
                  }
                }
                filledIdx++
              }
            })
          }
        }
      } catch (err) {
        console.warn('Network error during computeEvaluations:', err)
      }
    }

    return nextEvalMap
  }

  /** Клик по ❓: подставляет наводящий контекстный вопрос в плейсхолдер */
  const handleHintQuestion = () => {
    playClick(soundEnabled)
    const questions = tab === 'pride' ? PRIDE_HINT_QUESTIONS : GRATITUDE_HINT_QUESTIONS
    const q = questions[hintIndex % questions.length]
    setHintIndex((prev) => prev + 1)
    setCustomPlaceholder(q)
    richEditorRef.current?.focus()
    onNotify?.(`💡 Подсказка: ${q}`)
  }

  const handleEvaluateAi = async () => {
    if (filledPrides.length === 0 || isEvaluating) return

    playClick(soundEnabled)
    setIsEvaluating(true)

    try {
      const nextEvalMap = await computeEvaluations()
      setEvaluations(nextEvalMap)
      setRatingsAreDefault(false)
      playSuccess(soundEnabled)
    } finally {
      setIsEvaluating(false)
    }
  }

  const uploadPhotoIfSelected = async (): Promise<string | null> => {
    if (!canUploadPhotosTier) return null
    if (!selectedFile) return sanitizePersistedPhotoRef(photoId || preview)
    try {
      const res = await uploadDayPhotoToStorage(selectedFile, selectedFile.name)
      if (res.ok && res.url) {
        return res.url
      }
    } catch (err) {
      console.warn('Storage upload error:', err)
    }
    return sanitizePersistedPhotoRef(photoId || preview)
  }

  const buildPayload = (
    evalMap: Record<number, PrideEvaluation> = evaluations,
    exactScore?: number,
    verdict?: string,
    photoUrlOverride?: string | null
  ): ComposerPayload => {
    // Ratings must be keyed by the compacted index (payload.prides has blanks removed)
    const ratings: Record<number, { scale: number; score?: number; overcome: OvercomeLevel; comment?: string }> = {}
    let filledIdx = 0
    prides.forEach((p, origIdx) => {
      if (isRichTextEmpty(p)) return
      const ev = evalMap[origIdx]
      if (ev && ((typeof ev.score === 'number' && ev.score > 0) || ev.scale > 0)) {
        const sc = typeof ev.score === 'number' && ev.score > 0 ? ev.score : ev.scale
        ratings[filledIdx] = {
          scale: Math.max(1, Math.min(10, Math.round(sc))),
          score: sc,
          overcome: (Math.min(3, Math.max(0, ev.overcome)) as OvercomeLevel) || 0,
          comment: ev.verdict,
        }
      }
      filledIdx++
    })

    const prideVisibilities: Record<number, VisibilityLevel> = {}
    const prideGroupIds: Record<number, string | null> = {}
    const prideGroupNames: Record<number, string | undefined> = {}
    let visIdx = 0
    prides.forEach((p, origIdx) => {
      if (isRichTextEmpty(p)) return
      prideVisibilities[visIdx] = normalizeVisibility(prideVis[origIdx] ?? dayVisibility)
      prideGroupIds[visIdx] = prideGroupMap[origIdx]?.id || null
      prideGroupNames[visIdx] = prideGroupMap[origIdx]?.name
      visIdx++
    })

    const gratitudeVisibilities: Record<number, VisibilityLevel> = {}
    const gratitudeGroupIds: Record<number, string | null> = {}
    const gratitudeGroupNames: Record<number, string | undefined> = {}
    let gVisIdx = 0
    gratitudes.forEach((g, origIdx) => {
      if (isRichTextEmpty(g)) return
      gratitudeVisibilities[gVisIdx] = normalizeVisibility(gratitudeVis[origIdx] ?? dayVisibility)
      gratitudeGroupIds[gVisIdx] = gratitudeGroupMap[origIdx]?.id || null
      gratitudeGroupNames[gVisIdx] = gratitudeGroupMap[origIdx]?.name
      gVisIdx++
    })

    // Вычисляем точный средний балл (например 8.8) если не передан
    const prideScores = Object.values(ratings)
      .map((r) => r.score ?? r.scale)
      .filter((s): s is number => typeof s === 'number' && !isNaN(s) && s > 0)
    const computedScore = typeof exactScore === 'number' && !isNaN(exactScore)
      ? exactScore
      : (prideScores.length > 0 ? Number((prideScores.reduce((a, b) => a + b, 0) / prideScores.length).toFixed(1)) : undefined)

    const resolvedTargets = hasValidAttachedPreview && canUploadPhotosTier
      ? (attachedTargets.length > 0 ? attachedTargets : [{ type: tab, index: activeSlot + 1 }])
      : []

    const safePrides =
      canUploadPhotosTier || activeEditingDay
        ? filledPrides
        : filledPrides.map((p) => stripImagesFromRichTextHtml(p)).filter((p) => !isRichTextEmpty(p))
    const safeGratitudes =
      canUploadPhotosTier || activeEditingDay
        ? filledGratitudes
        : filledGratitudes.map((g) => stripImagesFromRichTextHtml(g)).filter((g) => !isRichTextEmpty(g))

    const resolvedPhoto = canUploadPhotosTier
      ? sanitizePersistedPhotoRef(
          photoUrlOverride !== undefined ? photoUrlOverride : (photoId || preview)
        )
      : null

    return {
      prides: safePrides,
      gratitudes: safeGratitudes,
      photo: resolvedPhoto,
      attachedTargets: resolvedTargets,
      attached_targets: resolvedTargets,
      ratings,
      score: computedScore,
      aiScore: computedScore,
      aiVerdict: verdict,
      visibility: dayVisibility,
      groupId: dayGroupId,
      groupName: dayGroupName,
      prideVisibilities,
      prideGroupIds,
      prideGroupNames,
      gratitudeVisibilities,
      gratitudeGroupIds,
      gratitudeGroupNames,
    }
  }

  const handleSaveDraft = () => {
    if (!canDraft) return
    playClick(soundEnabled)
    const persistedPhoto = canUploadPhotosTier
      ? sanitizePersistedPhotoRef(photoId) || sanitizePersistedPhotoRef(preview)
      : null
    onSaveDraft?.({
      prides,
      gratitudes,
      photo: persistedPhoto,
      attachedTargets: persistedPhoto ? attachedTargets : [],
      tab,
      extra,
      lastSavedISO: new Date().toISOString(),
      visibility: dayVisibility,
      prideVisibilities: prideVis,
      gratitudeVisibilities: gratitudeVis,
    })
    onClose()
  }

  const handlePublish = async () => {
    if (hasOverlongItem) {
      onNotify?.(`Длина записи превышает лимит тарифа (${maxChars} симв.)`)
      return
    }
    const selectedKey = extractCalendarDateKey(dateISO)
    if (!activeEditingDay && selectedKey && isFutureDateKey(selectedKey)) {
      onNotify?.('Нельзя сохранить запись на будущую дату')
      setDateISO(dateKeyToMiddayISO(getLocalTodayDateKey()))
      return
    }
    const publishEnabled = activeEditingDay ? totalFilled > 0 && !hasOverlongItem : canPublish
    if (!publishEnabled || isPublishing || isEvaluating) return

    // Интерактивная AI-церемония оценки запускается только на тарифах с ИИ-оценкой (Pro / Ultra)
    if (hasAiEvaluation && filledPrides.length > 0) {
      setShowCeremonyModal(true)
      return
    }

    setIsPublishing(true)
    try {
      const finalPhotoUrl = await uploadPhotoIfSelected()
      const payload = buildPayload(evaluations, undefined, undefined, finalPhotoUrl)
      const safeDateISO = activeEditingDay
        ? undefined
        : dateKeyToMiddayISO(extractCalendarDateKey(dateISO) || getLocalTodayDateKey())
      const res = await onSaved(payload, activeEditingDay?.id, safeDateISO)
      if (res && typeof res === 'object' && 'ok' in res && res.ok === false) {
        onNotify?.(`❌ ${res.error || 'Ошибка при сохранении в Supabase'}`)
        setIsPublishing(false)
        return
      }
      setDidSubmitSuccess(true)
      playSuccess(soundEnabled)
      if (!activeEditingDay) {
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY)
          localStorage.removeItem('ogonek.draft.composer')
        } catch {}
        onClearDraft?.()
      }
      onClose()
    } catch (err: any) {
      onNotify?.(`❌ Ошибка сохранения: ${err?.message || 'Не удалось сохранить запись'}`)
    } finally {
      setIsPublishing(false)
    }
  }

  const handleCeremonyComplete = async (
    evalMap: Record<number, PrideEvaluation>,
    mentorWord: string,
    avgScore: number
  ) => {
    setShowCeremonyModal(false)
    setEvaluations(evalMap)
    setRatingsAreDefault(false)

    const selectedKey = extractCalendarDateKey(dateISO)
    if (!activeEditingDay && selectedKey && isFutureDateKey(selectedKey)) {
      onNotify?.('Нельзя сохранить запись на будущую дату')
      setDateISO(dateKeyToMiddayISO(getLocalTodayDateKey()))
      return
    }

    setIsPublishing(true)
    try {
      const finalPhotoUrl = await uploadPhotoIfSelected()
      const payload = buildPayload(evalMap, avgScore, mentorWord, finalPhotoUrl)
      const safeDateISO = activeEditingDay
        ? undefined
        : dateKeyToMiddayISO(extractCalendarDateKey(dateISO) || getLocalTodayDateKey())
      const res = await onSaved(payload, activeEditingDay?.id, safeDateISO)
      if (res && typeof res === 'object' && 'ok' in res && res.ok === false) {
        onNotify?.(`❌ ${res.error || 'Ошибка при сохранении в Supabase'}`)
        setIsPublishing(false)
        return
      }
      setDidSubmitSuccess(true)
      playSuccess(soundEnabled)
      if (!activeEditingDay) {
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY)
          localStorage.removeItem('ogonek.draft.composer')
        } catch {}
        onClearDraft?.()
      }
      onClose()
    } catch (err: any) {
      onNotify?.(`❌ Ошибка сохранения: ${err?.message || 'Не удалось сохранить запись'}`)
    } finally {
      setIsPublishing(false)
    }
  }

  // Format date for the date input (yyyy-MM-dd) strictly in local time
  const dateValue = selectedDateKey

  const displayDayId = activeEditingDay?.id ?? nextDayId

  const [activeSlot, setActiveSlot] = useState(0)
  const [customPlaceholder, setCustomPlaceholder] = useState<string | null>(null)

  useEffect(() => {
    if (activeSlot >= currentVisibleSlots) {
      setActiveSlot(Math.max(0, currentVisibleSlots - 1))
    }
  }, [activeSlot, currentVisibleSlots])

  useEffect(() => {
    setCustomPlaceholder(null)
  }, [tab, activeSlot])
  const activeValue = currentValues[activeSlot] || ''
  const plainActiveText = useMemo(() => richTextToPlainText(activeValue), [activeValue])
  const currentLength = plainActiveText.length
  const charRatio = maxChars > 0 ? currentLength / maxChars : 0
  const isOverLimit = currentLength > maxChars
  const showCharCounter = charRatio > 0.7 || isOverLimit
  const isCharLimitDanger = isOverLimit || charRatio >= 0.95
  const manualSlotRating =
    evaluations[activeSlot] && evaluations[activeSlot].scale > 0
      ? Math.max(1, Math.min(10, Math.round(evaluations[activeSlot].scale)))
      : null

  const handleSelectManualRating = (scoreVal: number) => {
    playClick(soundEnabled)
    setRatingsAreDefault(false)
    setEvaluations((prev) => ({
      ...prev,
      [activeSlot]: {
        scale: scoreVal,
        score: scoreVal,
        overcome: prev[activeSlot]?.overcome ?? (scoreVal >= 9 ? 2 : scoreVal >= 7 ? 1 : 0),
        tags: prev[activeSlot]?.tags ?? [],
        verdict: prev[activeSlot]?.verdict ?? 'Самооценка',
      },
    }))
  }

  const richEditorRef = useRef<RichTextEditorHandle | null>(null)
  const editorWrapperRef = useRef<HTMLDivElement | null>(null)
  const [uploadingInlineImages, setUploadingInlineImages] = useState(false)

  const handleUploadInlineImages = useCallback(
    async (files: File[]) => {
      if (!canUploadPhotosTier) {
        handleBlockedPhotoAttempt('toolbar')
        return
      }
      if (!dayPhotoPolicy.allowed) {
        handleBlockedPhotoAttempt('limit')
        return
      }

      const validFiles = files.filter((f) => f && f.type.startsWith('image/'))
      if (validFiles.length === 0) return

      const existingCount = countRichTextImages(activeValue)
      const perSlotRemaining = Math.max(0, MAX_INLINE_IMAGES_PER_ENTRY - existingCount)
      if (perSlotRemaining === 0) {
        onNotify?.(`Максимум ${MAX_INLINE_IMAGES_PER_ENTRY} изображений в одной записи`)
        return
      }

      const remaining = dayPhotoPolicy.isUnlimited
        ? perSlotRemaining
        : Math.min(perSlotRemaining, dayPhotoPolicy.remaining)

      if (remaining === 0) {
        handleBlockedPhotoAttempt('limit')
        return
      }

      const queue = validFiles.slice(0, remaining)
      if (validFiles.length > remaining) {
        onNotify?.(
          dayPhotoPolicy.isUnlimited
            ? `Будут добавлены первые ${remaining} фото (лимит ${MAX_INLINE_IMAGES_PER_ENTRY} на запись)`
            : `Будут добавлены первые ${remaining} фото (лимит вашего тарифа: ${dayPhotoPolicy.max} в день)`
        )
      }

      setUploadingInlineImages(true)
      let inserted = 0
      try {
        for (const file of queue) {
          const res = await uploadDayPhotoToStorage(file, file.name)
          const safeUrl = res.ok && res.url ? sanitizeRichTextUrl(res.url) : null
          if (safeUrl) {
            richEditorRef.current?.insertImageUrl(safeUrl, file.name || 'Фото')
            inserted += 1
          } else {
            onNotify?.(res.error || 'Не удалось загрузить фото в хранилище')
          }
        }
        if (inserted > 0) {
          playSuccess(soundEnabled)
        }
      } catch (err: any) {
        onNotify?.(err?.message || 'Ошибка загрузки изображения')
      } finally {
        setUploadingInlineImages(false)
      }
    },
    [
      activeValue,
      canUploadPhotosTier,
      dayPhotoPolicy.allowed,
      dayPhotoPolicy.isUnlimited,
      dayPhotoPolicy.max,
      dayPhotoPolicy.remaining,
      handleBlockedPhotoAttempt,
      onNotify,
      soundEnabled,
    ],
  )

  // ── @-упоминания друзей и участников Winlog ───────────────────────────
  const [mentionTrigger, setMentionTrigger] = useState<ActiveMentionQuery | null>(null)
  const [mentionHighlightIdx, setMentionHighlightIdx] = useState(0)
  const [cloudMentionFriends, setCloudMentionFriends] = useState<MentionCandidate[]>([])
  const [cloudMentionUsers, setCloudMentionUsers] = useState<MentionCandidate[]>([])
  const [mentionSearchUsers, setMentionSearchUsers] = useState<MentionCandidate[]>([])
  const [mentionSearchLoading, setMentionSearchLoading] = useState(false)
  const mentionMenuOpen = mentionTrigger !== null

  const currentUid = storeState.auth?.activeAccountId || null
  const ownUsernameLower = normalizeMentionUsername(storeState.profile?.username || '')

  useEffect(() => {
    setMentionTrigger(null)
    setMentionHighlightIdx(0)
  }, [tab, activeSlot])

  // Предзагрузка друзей и активных участников Winlog для мгновенного @-автокомплита
  useEffect(() => {
    let cancelled = false
    const isRealUid = Boolean(
      currentUid && !currentUid.startsWith('anon-') && !currentUid.startsWith('acct-guest')
    )
    const friendIds = Array.isArray(storeState.friendIds) ? storeState.friendIds : []
    const blockedSet = new Set(storeState.blockedUserIds ?? [])

    const toCandidate = (p: ProfileRecord, isFriend: boolean): MentionCandidate => ({
      id: p.id,
      username: p.username,
      name: p.display_name || `@${p.username}`,
      avatar: p.avatar_image || p.avatar_url || null,
      avatarColor: p.avatar_color || '#18181f',
      verified: Boolean(p.verified),
      streak: Number(p.streak_count ?? p.streak ?? 0),
      isFriend,
    })

    const loadInitial = async () => {
      try {
        const [friendProfiles, recentProfiles] = await Promise.all([
          friendIds.length > 0
            ? getProfilesByIds(friendIds).then((map) => Object.values(map))
            : isRealUid && currentUid
              ? getMutualFriendProfiles(currentUid)
              : Promise.resolve([] as ProfileRecord[]),
          getRecentProfiles(20, currentUid || ownUsernameLower || undefined),
        ])
        if (cancelled) return

        const friendIdSet = new Set(friendIds)
        const mappedFriends = friendProfiles
          .filter((p) => p?.username && p.id !== currentUid && !blockedSet.has(p.id))
          .map((p) => {
            friendIdSet.add(p.id)
            return toCandidate(p, true)
          })

        const mappedRecent = recentProfiles
          .filter(
            (p) =>
              p?.username &&
              p.id !== currentUid &&
              normalizeMentionUsername(p.username) !== ownUsernameLower &&
              !blockedSet.has(p.id) &&
              !isProfileHiddenFromSearch(p)
          )
          .map((p) => toCandidate(p, friendIdSet.has(p.id)))

        setCloudMentionFriends(mappedFriends)
        setCloudMentionUsers(mappedRecent)
      } catch {}
    }

    void loadInitial()
    return () => {
      cancelled = true
    }
  }, [currentUid, ownUsernameLower, storeState.friendIds, storeState.blockedUserIds])

  // Debounced поиск участников Winlog при наборе @запрос
  useEffect(() => {
    const rawQ = mentionTrigger?.query.trim() || ''
    if (!mentionMenuOpen || rawQ.length < 1) {
      setMentionSearchUsers([])
      setMentionSearchLoading(false)
      return
    }

    let cancelled = false
    setMentionSearchLoading(true)
    const blockedSet = new Set(storeState.blockedUserIds ?? [])
    const friendIdSet = new Set(storeState.friendIds ?? [])

    const timer = setTimeout(async () => {
      try {
        const [directRes, socialRes] = await Promise.all([
          searchProfiles(rawQ, currentUid || ownUsernameLower || undefined).catch(() => []),
          searchSocialUsers(rawQ, { limit: 12, viewerId: currentUid }).then((r) => r.users).catch(() => []),
        ])
        if (cancelled) return

        const merged: MentionCandidate[] = []
        for (const p of directRes) {
          if (!p?.username || p.id === currentUid || blockedSet.has(p.id) || isProfileHiddenFromSearch(p)) continue
          if (normalizeMentionUsername(p.username) === ownUsernameLower) continue
          merged.push({
            id: p.id,
            username: p.username,
            name: p.display_name || `@${p.username}`,
            avatar: p.avatar_image || p.avatar_url || null,
            avatarColor: p.avatar_color || '#18181f',
            verified: Boolean(p.verified),
            streak: Number(p.streak_count ?? p.streak ?? 0),
            isFriend: friendIdSet.has(p.id),
          })
        }
        for (const u of socialRes) {
          if (!u?.username || u.id === currentUid || blockedSet.has(u.id)) continue
          if (normalizeMentionUsername(u.username) === ownUsernameLower) continue
          merged.push({
            id: u.id,
            username: u.username,
            name: u.displayName || `@${u.username}`,
            avatar: u.avatarUrl || null,
            avatarColor: u.avatarColor || '#18181f',
            verified: Boolean(u.verified),
            streak: Number(u.streak ?? 0),
            isFriend: friendIdSet.has(u.id) || u.friendshipStatus === 'accepted',
          })
        }
        setMentionSearchUsers(merged)
      } catch {
        if (!cancelled) setMentionSearchUsers([])
      } finally {
        if (!cancelled) setMentionSearchLoading(false)
      }
    }, 180)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [
    mentionMenuOpen,
    mentionTrigger?.query,
    currentUid,
    ownUsernameLower,
    storeState.blockedUserIds,
    storeState.friendIds,
  ])

  const storeMentionCandidates = useMemo(() => {
    const out: MentionCandidate[] = []
    const blockedSet = new Set(storeState.blockedUserIds ?? [])
    const friendIds = storeState.friendIds ?? []
    const friendSet = new Set(friendIds)

    for (const fid of friendIds) {
      if (!fid || blockedSet.has(fid) || fid === currentUid) continue
      const cached = getCachedProfileSync(fid)
      if (cached?.username) {
        out.push({
          id: cached.id,
          username: cached.username,
          name: cached.display_name || `@${cached.username}`,
          avatar: cached.avatar_image || cached.avatar_url || null,
          avatarColor: cached.avatar_color || '#18181f',
          verified: Boolean(cached.verified),
          streak: Number(cached.streak_count ?? cached.streak ?? 0),
          isFriend: true,
        })
        continue
      }
      const f = getFriend(fid)
      if (f?.username) {
        out.push({
          id: f.id,
          username: f.username,
          name: f.name || `@${f.username}`,
          avatar: f.avatarUrl || null,
          avatarColor: f.avatarColor || '#18181f',
          verified: Boolean(f.verified),
          streak: Number(f.streak ?? 0),
          isFriend: true,
        })
      }
    }

    if (storeState.chatThreads) {
      for (const [tid, thread] of Object.entries(storeState.chatThreads)) {
        const peer = thread?.peerMeta
        if (!peer?.username || tid === currentUid || blockedSet.has(tid)) continue
        if (normalizeMentionUsername(peer.username) === ownUsernameLower) continue
        const cachedMention = getCachedMentionProfile(peer.username)
        out.push({
          id: tid,
          username: peer.username,
          name: peer.name || cachedMention?.name || `@${peer.username}`,
          avatar: peer.avatarUrl || cachedMention?.avatar || null,
          avatarColor: peer.avatarColor || cachedMention?.avatarColor || '#18181f',
          verified: Boolean(peer.verified || cachedMention?.verified),
          streak: Number(cachedMention?.streak ?? 0),
          isFriend: friendSet.has(tid) || Boolean(cachedMention?.isMutualFriend),
        })
      }
    }

    return out
  }, [storeState.friendIds, storeState.blockedUserIds, storeState.chatThreads, currentUid, ownUsernameLower])

  const rankedMentionCandidates = useMemo(() => {
    const rawQ = mentionTrigger?.query || ''
    return filterAndRankMentionCandidates(
      [...storeMentionCandidates, ...cloudMentionFriends, ...cloudMentionUsers, ...mentionSearchUsers],
      rawQ,
      16
    )
  }, [storeMentionCandidates, cloudMentionFriends, cloudMentionUsers, mentionSearchUsers, mentionTrigger?.query])

  useEffect(() => {
    setMentionHighlightIdx(0)
  }, [mentionTrigger?.query])

  useEffect(() => {
    if (mentionHighlightIdx >= rankedMentionCandidates.length && rankedMentionCandidates.length > 0) {
      setMentionHighlightIdx(rankedMentionCandidates.length - 1)
    }
  }, [mentionHighlightIdx, rankedMentionCandidates.length])

  const handleSelectMentionCandidate = useCallback(
    (candidate: MentionCandidate) => {
      if (!mentionTrigger) return
      playClick(soundEnabled)
      const replaceLen = Math.max(1, mentionTrigger.endIndex - mentionTrigger.startIndex)
      if (richEditorRef.current?.getEditor()) {
        richEditorRef.current.replaceRangeWithText(replaceLen, `@${candidate.username} `)
        richEditorRef.current.focus()
      } else {
        const { nextText } = applyMentionReplacement(
          activeValue,
          mentionTrigger.startIndex,
          mentionTrigger.endIndex,
          candidate.username
        )
        if (tab === 'pride') {
          setPrides((prev) => prev.map((item, i) => (i === activeSlot ? nextText : item)))
        } else {
          setGratitudes((prev) => prev.map((item, i) => (i === activeSlot ? nextText : item)))
        }
      }
      seedMentionProfile({
        id: candidate.id,
        username: candidate.username,
        name: candidate.name,
        avatar: candidate.avatar,
        avatarColor: candidate.avatarColor,
        verified: candidate.verified,
        streak: candidate.streak,
        bio: '',
        latestVisiblePride: null,
        isMutualFriend: candidate.isFriend,
        canMessage: true,
        hydrated: false,
      })
      setMentionTrigger(null)
      setMentionHighlightIdx(0)
    },
    [mentionTrigger, soundEnabled, activeValue, tab, activeSlot]
  )

  const handleInsertMentionTrigger = useCallback(() => {
    playClick(soundEnabled)
    setTagTrigger(null)
    setMentionHighlightIdx(0)
    if (richEditorRef.current?.getEditor()) {
      richEditorRef.current.insertTextAtCursor('@')
      richEditorRef.current.focus()
    } else {
      setMentionTrigger({ query: '', startIndex: 0, endIndex: 1 })
    }
  }, [soundEnabled])

  // ── #-теги и карточки проектов ─────────────────────────────────────────
  const [tagTrigger, setTagTrigger] = useState<ActiveTagQuery | null>(null)
  const [tagHighlightIdx, setTagHighlightIdx] = useState(0)
  const [baselineTagData, setBaselineTagData] = useState<TagAutocompleteResult>({
    myTags: [],
    recentTags: [],
    publicTags: [],
  })
  const [remoteTagData, setRemoteTagData] = useState<TagAutocompleteResult | null>(null)
  const [tagSearchLoading, setTagSearchLoading] = useState(false)
  const [createTagModalSlug, setCreateTagModalSlug] = useState<string | null>(null)
  const savedTagTriggerRef = useRef<ActiveTagQuery | null>(null)
  const tagMenuOpen = tagTrigger !== null

  useEffect(() => {
    setTagTrigger(null)
    setTagHighlightIdx(0)
  }, [tab, activeSlot])

  // Загружаем недавние/мои и публичные теги при открытии композера и при вводе #
  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    const queryStr = tagTrigger?.query || ''
    if (!tagTrigger) {
      setRemoteTagData(null)
      // Тихая предзагрузка при открытии композера для мгновенного 0ms-поповера
      void fetchTagsAutocomplete('', controller.signal)
        .then((res) => {
          if (!cancelled) setBaselineTagData(res)
        })
        .catch(() => {})
      return () => {
        cancelled = true
        controller.abort()
      }
    }

    setTagSearchLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchTagsAutocomplete(queryStr, controller.signal)
        if (!cancelled) {
          if (!queryStr) {
            setBaselineTagData(res)
            setRemoteTagData(null)
          } else {
            setRemoteTagData(res)
          }
        }
      } catch {
        // ignore abort
      } finally {
        if (!cancelled) setTagSearchLoading(false)
      }
    }, queryStr ? 90 : 0)

    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [tagMenuOpen, tagTrigger?.query])

  const tagAutocompleteData = useMemo<TagAutocompleteResult>(() => {
    const cleanQ = (tagTrigger?.query || '').trim().toLowerCase()
    const filterList = (list: WinlogTag[]) =>
      !cleanQ
        ? list
        : list.filter(
            (t) =>
              t.slugNormalized.includes(cleanQ) ||
              t.displayName.toLowerCase().includes(cleanQ) ||
              t.description.toLowerCase().includes(cleanQ)
          )

    const mergeLists = (localList: WinlogTag[], remoteList: WinlogTag[] = []) => {
      const merged = new Map<string, WinlogTag>()
      for (const item of filterList(localList)) merged.set(item.id, item)
      for (const item of remoteList) merged.set(item.id, item)
      return Array.from(merged.values())
    }

    return {
      myTags: mergeLists(baselineTagData.myTags, remoteTagData?.myTags),
      recentTags: mergeLists(baselineTagData.recentTags, remoteTagData?.recentTags),
      publicTags: mergeLists(baselineTagData.publicTags, remoteTagData?.publicTags),
    }
  }, [baselineTagData, remoteTagData, tagTrigger?.query])

  const { flat: flatTagCandidates } = useMemo(
    () =>
      buildComposerTagFlatList(
        tagAutocompleteData.myTags,
        tagAutocompleteData.recentTags,
        tagAutocompleteData.publicTags
      ),
    [tagAutocompleteData]
  )

  useEffect(() => {
    setTagHighlightIdx(0)
  }, [tagTrigger?.query])

  useEffect(() => {
    if (tagHighlightIdx >= flatTagCandidates.length && flatTagCandidates.length > 0) {
      setTagHighlightIdx(flatTagCandidates.length - 1)
    }
  }, [tagHighlightIdx, flatTagCandidates.length])

  const handleCursorContextChange = useCallback((ctx: EditorCursorTriggerContext) => {
    if (ctx.isInsideCodeOrLink) {
      setMentionTrigger(null)
      setTagTrigger(null)
      return
    }
    const nextMention = findActiveMentionQuery(ctx.textBefore, ctx.caretOffsetInBlock)
    setMentionTrigger(nextMention)
    if (nextMention) {
      setTagTrigger(null)
      return
    }
    setTagTrigger(findActiveTagQuery(ctx.textBefore, ctx.caretOffsetInBlock))
  }, [])

  const handleSelectTagCandidate = useCallback(
    (tag: WinlogTag, explicitTrigger?: ActiveTagQuery | null) => {
      const targetTrigger = explicitTrigger ?? tagTrigger
      if (!targetTrigger) return
      playClick(soundEnabled)
      const replaceLen = Math.max(1, targetTrigger.endIndex - targetTrigger.startIndex)
      if (richEditorRef.current?.getEditor()) {
        richEditorRef.current.replaceRangeWithText(replaceLen, `#${tag.slug} `)
        richEditorRef.current.focus()
      } else {
        const { nextText } = applyTagReplacement(
          activeValue,
          targetTrigger,
          tag.slug
        )
        if (tab === 'pride') {
          setPrides((prev) => prev.map((item, i) => (i === activeSlot ? nextText : item)))
        } else {
          setGratitudes((prev) => prev.map((item, i) => (i === activeSlot ? nextText : item)))
        }
      }
      seedResolvedTag(tag, currentUid)
      setTagTrigger(null)
      setTagHighlightIdx(0)
    },
    [tagTrigger, soundEnabled, activeValue, tab, activeSlot, currentUid]
  )

  const handleInsertTagTrigger = useCallback(() => {
    playClick(soundEnabled)
    setMentionTrigger(null)
    setTagHighlightIdx(0)
    if (richEditorRef.current?.getEditor()) {
      richEditorRef.current.insertTextAtCursor('#')
      richEditorRef.current.focus()
    } else {
      setTagTrigger({ query: '', startIndex: 0, endIndex: 1 })
    }
  }, [soundEnabled])

  const handleOpenCreateTagFromMenu = useCallback(
    (seedSlug: string) => {
      savedTagTriggerRef.current = tagTrigger
      setTagTrigger(null)
      setCreateTagModalSlug(seedSlug)
    },
    [tagTrigger]
  )

  const handleOpenTagSettingsFromMenu = useCallback(() => {
    setTagTrigger(null)
    onClose()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ogonek:navigate-view', {
          detail: { view: 'settings', settingsSection: 'tags' },
        })
      )
    }
  }, [onClose])

  const [showPhotoUpsell, setShowPhotoUpsell] = useState(false)
  const [smartToast, setSmartToast] = useState<{
    id: string
    message: string
    undoAction?: () => void
  } | null>(null)

  const showSmartToast = (message: string, undoAction?: () => void) => {
    setSmartToast({
      id: `${Date.now()}-${Math.random()}`,
      message,
      undoAction,
    })
  }

  const handleImagePaste = async (file: File) => {
    if (!canUploadPhotosTier) {
      handleBlockedPhotoAttempt('paste')
      return
    }
    if (!dayPhotoPolicy.allowed) {
      handleBlockedPhotoAttempt('limit')
      return
    }

    playClick(soundEnabled)
    if (previewRef.current && previewRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewRef.current)
    }
    const url = URL.createObjectURL(file)
    previewRef.current = url
    setPreviewBroken(false)
    setPreview(url)
    setSelectedFile(file)
    if (attachedTargets.length === 0) {
      setAttachedTargets([{ type: tab, index: activeSlot + 1 }])
    }
    try {
      const id = await savePhoto(file)
      setPhotoId(id)
    } catch {}
    showSmartToast('Фото прикреплено к записи')
  }

  const handleSplitRemainder = () => {
    playClick(soundEnabled)
    const activeValues = tab === 'pride' ? prides : gratitudes
    const plainValues = activeValues.map((v) => richTextToPlainText(v))
    const result = splitRemainder(plainValues, activeSlot, maxChars)

    if (tab === 'pride') {
      setPrides(result.newValues)
    } else {
      setGratitudes(result.newValues)
    }

    setActiveSlot(result.remainderSlot)
    const labelItem = tab === 'pride' ? 'гордость' : 'благодарность'
    showSmartToast(`Остаток перенесён в ${labelItem} №${result.remainderSlot + 1}`)
  }

  const handleActiveChange = (val: string) => {
    if (tab === 'pride') {
      setPrides((prev) => {
        const next = [...prev]
        next[activeSlot] = val
        return next
      })
    } else {
      setGratitudes((prev) => {
        const next = [...prev]
        next[activeSlot] = val
        return next
      })
    }
  }

  const handleSwitchTab = (nextTab: Mode) => {
    playClick(soundEnabled)
    setTab(nextTab)
    const targetList = nextTab === 'gratitude' ? gratitudes : prides
    const nextLimit = nextTab === 'gratitude' ? gratitudeVisibleSlots : prideVisibleSlots
    const firstEmptyIdx = targetList
      .slice(0, nextLimit)
      .findIndex((item) => isRichTextEmpty(item))
    setActiveSlot(firstEmptyIdx >= 0 ? firstEmptyIdx : 0)
  }

  const userGroups = useMemo(() => {
    const threads = storeState.chatThreads ?? {}
    const list: ChatGroupMeta[] = []
    Object.values(threads).forEach((t) => {
      if (t.groupMeta) list.push(t.groupMeta)
    })
    return list
  }, [storeState.chatThreads])

  const currentSlotVis: VisibilityLevel =
    (tab === 'pride' ? prideVis[activeSlot] : gratitudeVis[activeSlot]) || defaultVis
  const currentSlotGroup =
    tab === 'pride' ? prideGroupMap[activeSlot] : gratitudeGroupMap[activeSlot]
  const currentSlotGroupId = currentSlotGroup?.id || null

  const currentSlotAudienceLabel = useMemo(() => {
    if (currentSlotVis === 'private') return 'Лично'
    if (currentSlotVis === 'friends') return 'Друзьям'
    if (currentSlotVis === 'group') {
      return currentSlotGroup?.name || 'Группе'
    }
    return 'Всем'
  }, [currentSlotVis, currentSlotGroup])

  const currentSlotScore = useMemo(() => {
    if (tab !== 'pride') return null
    const ev = evaluations[activeSlot]
    if (!ev) return null
    const sc = typeof ev.score === 'number' ? ev.score : ev.scale
    return typeof sc === 'number' && !isNaN(sc) && sc > 0 ? Number(sc.toFixed(1)) : null
  }, [tab, evaluations, activeSlot])

  const selectAudience = (level: VisibilityLevel) => {
    playClick(soundEnabled)
    if (tab === 'pride') {
      setPrideVis((prev) => ({ ...prev, [activeSlot]: level }))
      setPrideGroupMap((prev) => {
        const next = { ...prev }
        delete next[activeSlot]
        return next
      })
    } else {
      setGratitudeVis((prev) => ({ ...prev, [activeSlot]: level }))
      setGratitudeGroupMap((prev) => {
        const next = { ...prev }
        delete next[activeSlot]
        return next
      })
    }
    setAudienceMenuOpen(false)
    const label = level === 'private' ? 'Лично 🔒' : level === 'friends' ? 'Друзьям 👥' : 'Всем 🌐'
    onNotify?.(`${tab === 'pride' ? 'Гордость' : 'Благодарность'} #${activeSlot + 1}: ${label}`)
  }

  const selectGroupAudience = (groupId: string, groupName: string) => {
    playClick(soundEnabled)
    if (tab === 'pride') {
      setPrideVis((prev) => ({ ...prev, [activeSlot]: 'group' }))
      setPrideGroupMap((prev) => ({ ...prev, [activeSlot]: { id: groupId, name: groupName } }))
    } else {
      setGratitudeVis((prev) => ({ ...prev, [activeSlot]: 'group' }))
      setGratitudeGroupMap((prev) => ({ ...prev, [activeSlot]: { id: groupId, name: groupName } }))
    }
    setAudienceMenuOpen(false)
    onNotify?.(`${tab === 'pride' ? 'Гордость' : 'Благодарность'} #${activeSlot + 1} видна группе «${groupName}» 👥`)
  }

  const requestPublicAudience = () => {
    playClick(soundEnabled)
    setAudienceMenuOpen(false)
    if (typeof window !== 'undefined') {
      try {
        if (window.localStorage.getItem(SKIP_PUBLIC_WARNING_STORAGE_KEY) === '1') {
          confirmPublicAudience()
          return
        }
      } catch {}
    }
    setDontShowPublicWarningAgain(false)
    setShowPublicWarning(true)
  }

  const confirmPublicAudience = () => {
    playClick(soundEnabled)
    selectAudience('public')
  }

  const handleApplyToAll = () => {
    playClick(soundEnabled)
    const currentVis = currentSlotVis
    const currentGrp = currentSlotGroup
    const allVis = { 0: currentVis, 1: currentVis, 2: currentVis, 3: currentVis, 4: currentVis }
    const allGrp: Record<number, { id: string | null; name?: string }> = currentGrp
      ? { 0: currentGrp, 1: currentGrp, 2: currentGrp, 3: currentGrp, 4: currentGrp }
      : {}
    setPrideVis(allVis)
    setGratitudeVis(allVis)
    setPrideGroupMap(allGrp)
    setGratitudeGroupMap(allGrp)
    setDayVisibility(currentVis)
    setDayGroupId(currentGrp?.id || null)
    setDayGroupName(currentGrp?.name)
    setAudienceMenuOpen(false)
    onNotify?.(`Аудитория «${currentSlotAudienceLabel}» применена ко всем записям дня`)
  }

  const isCurrentTabAllPrivate = useMemo(() => {
    const visMap = tab === 'pride' ? prideVis : gratitudeVis
    return [0, 1, 2, 3, 4].every((slot) => (visMap[slot] || dayVisibility || 'private') === 'private')
  }, [tab, prideVis, gratitudeVis, dayVisibility])

  const handleToggleAllVisibility = () => {
    const targetLevel: VisibilityLevel = currentSlotVis === 'private' ? 'private' : 'public'
    handleApplyToAll()
  }

  const storyDayLabel = (() => {
    const key = extractCalendarDateKey(activeEditingDay?.dateISO || dateISO)
    if (key) {
      const d = new Date(dateKeyToMiddayISO(key))
      if (Number.isFinite(d.getTime())) {
        return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
      }
    }
    return undefined
  })()

  return (
    <ModalShell
      title={activeEditingDay ? `Редактировать День #${activeEditingDay.id}` : `Записать День #${displayDayId ?? '?'}`}
      onClose={onClose}
      hideHeader
      closeOnEscape={storyModalIndex === null && !dateMenuOpen && !audienceMenuOpen && !showPublicWarning && !mentionMenuOpen && !tagMenuOpen && createTagModalSlug === null}
      modalClassName="w-full! max-w-[min(100vw-20px,680px)]! sm:max-w-[680px]! md:max-w-[680px]! overflow-x-hidden! box-border! p-2.5! min-[375px]:p-3.5! sm:p-[23px]! rounded-2xl! bg-[var(--bg-surface)]! border! border-[var(--border-subtle)]!"
    >
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[100vw] overflow-x-hidden box-border">
      {/* ── X.COM CANONICAL COMPOSER ────────────────────────────────────────── */}
      {/* 1. Хедер: крестик слева, переключатель по центру, «Записать» справа (на мобиле 3 элемента без точек) */}
      <div className="flex items-center justify-between pb-3 mb-2 border-b border-[var(--border)] gap-1 min-[360px]:gap-1.5 md:gap-2 w-full max-w-[100vw] overflow-x-hidden box-border">
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="w-8 h-8 min-w-[32px]! min-h-[32px]! min-[360px]:w-9 min-[360px]:h-9 min-[360px]:min-w-[36px]! min-[360px]:min-h-[36px]! md:w-10 md:h-10 md:min-w-[40px]! md:min-h-[40px]! -ml-1.5 md:-ml-1 rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
        >
          <X size={18} className="min-[360px]:w-5 min-[360px]:h-5" />
        </button>

        {/* По центру: компактный переключатель Гордость | Благодарность (+ прогресс-точки «3/5» на >= md) */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center rounded-full bg-[var(--bg-elev)] p-0.5 border border-[var(--border)] min-w-0 max-w-full" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pride'}
              onClick={() => handleSwitchTab('pride')}
              className={`px-1.5 min-[360px]:px-2 min-[390px]:px-2.5 md:px-3.5 py-1.5 rounded-full text-[10px] min-[360px]:text-[11px] min-[390px]:text-xs md:text-[13px] font-semibold md:font-bold transition-all min-h-[30px]! min-[360px]:min-h-[32px]! md:min-h-[34px]! whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'pride'
                  ? 'bg-[#d76737] text-black shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              Гордость
            </button>
            <button
              type="button"
              role="tab"
              data-tour="composer-gratitude"
              aria-selected={tab === 'gratitude'}
              onClick={() => handleSwitchTab('gratitude')}
              className={`px-1.5 min-[360px]:px-2 min-[390px]:px-2.5 md:px-3.5 py-1.5 rounded-full text-[10px] min-[360px]:text-[11px] min-[390px]:text-xs md:text-[13px] font-semibold md:font-bold transition-all min-h-[30px]! min-[360px]:min-h-[32px]! md:min-h-[34px]! whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'gratitude'
                  ? 'bg-[#d76737] text-black shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              Благодарность
            </button>
          </div>

          <div
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-elev)] border border-[var(--border)] shrink-0"
            title={`Заполнено ${currentFilledCount} из ${targetLevel} по темпу`}
          >
            {Array.from({ length: Math.max(targetLevel, currentFilledCount) }).map((_, idx) => {
              const isFilled = idx < currentFilledCount
              const isOver = idx >= targetLevel && isFilled
              return (
                <div
                  key={idx}
                  className={`w-2 h-2 rounded-full transition-all ${
                    isOver
                      ? 'bg-[#ff8b5c] scale-110'
                      : isFilled
                        ? currentFilledCount >= targetLevel
                          ? 'bg-emerald-400 scale-110'
                          : 'bg-[#d76737] scale-110'
                        : 'bg-[var(--text-3)]/30'
                  }`}
                />
              )
            })}
            <span className="text-[12px] font-mono font-bold text-[var(--text-2)] ml-0.5 tabular-nums">
              {currentFilledCount}/{targetLevel}
            </span>
          </div>
        </div>

        {/* Кнопка «Записать» / «Сохранить изменения» справа */}
        <button
          type="button"
          id="composer-publish-btn"
          data-tour="composer-save"
          onClick={handlePublish}
          disabled={isPublishing || (activeEditingDay ? totalFilled === 0 || hasOverlongItem : !canPublish)}
          title={
            hasOverlongItem
              ? `Длина записи превышает лимит тарифа (${maxChars} симв.)`
              : !canPublish && !activeEditingDay
              ? `Заполните минимум ${targetLevel} ${targetLevel === 1 ? 'гордость' : targetLevel < 5 ? 'гордости' : 'гордостей'}`
              : activeEditingDay
              ? 'Сохранить изменения дня'
              : 'Опубликовать день'
          }
          className="bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black font-semibold md:font-bold text-[10.5px] min-[360px]:text-xs md:text-[14px] px-2 min-[360px]:px-3 min-[390px]:px-3.5 md:px-4 h-8 min-h-[32px]! min-[360px]:h-9 min-[360px]:min-h-[36px]! md:min-h-[34px]! rounded-full shrink-0 whitespace-nowrap disabled:opacity-40 shadow-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          {isPublishing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-black" />
              <span>{activeEditingDay ? 'Сохранение…' : 'Запись…'}</span>
            </>
          ) : activeEditingDay ? (
            'Сохранить изменения'
          ) : (
            'Записать'
          )}
        </button>
      </div>

      {/* Переключатель слотов пунктов по темпу (targetLevel..5) + кнопка «+» для доп. слотов */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 py-1 mb-1 w-full max-w-full box-border">
        <div
          className="flex flex-nowrap items-center gap-1 min-[375px]:gap-1.5 shrink-0"
          role="group"
          aria-label="Пункты записи"
          data-tour="composer-slots"
        >
          {Array.from({ length: currentVisibleSlots }, (_, slot) => {
            const val = currentValues[slot] || ''
            const isFilled = !isRichTextEmpty(val)
            const plainVal = richTextToPlainText(val)
            const isActive = activeSlot === slot
            const isOptional = slot >= targetLevel
            const slotVis: VisibilityLevel =
              (tab === 'pride' ? prideVis[slot] : gratitudeVis[slot]) || dayVisibility || 'public'
            const isItemPrivate = slotVis === 'private'
            return (
              <button
                key={slot}
                type="button"
                data-slot-index={slot + 1}
                onClick={() => {
                  playClick(soundEnabled)
                  setActiveSlot(slot)
                }}
                className={`relative h-8 min-h-[32px]! md:min-h-[34px]! rounded-full font-mono text-xs md:text-[13px] font-bold transition-all flex items-center justify-center gap-1 shrink-0 cursor-pointer ${
                  isOptional
                    ? 'px-2 min-w-[48px]!'
                    : 'w-8 min-w-[32px]! md:min-w-[34px]!'
                } ${
                  isActive
                    ? 'bg-[#d76737] text-black shadow-sm ring-2 ring-[#d76737]/30'
                    : isFilled
                    ? 'bg-white/[0.08] text-white border border-white/25 hover:bg-white/[0.12]'
                    : isOptional
                    ? 'bg-white/[0.02] text-white/55 border border-dashed border-white/[0.16] hover:bg-white/[0.07]'
                    : 'bg-white/[0.03] text-white/50 border border-white/[0.09] hover:bg-white/[0.07]'
                }`}
                title={`Пункт ${slot + 1}${isOptional ? ' (доп. сверх темпа)' : ''}${isFilled ? ': ' + (plainVal || 'изображение') : ' (пусто)'}${isItemPrivate ? ' (🔒 лично)' : ''}`}
              >
                <span>{slot + 1}</span>
                {isOptional && (
                  <span
                    className={`font-sans text-[10px] font-semibold tracking-tight leading-none ${
                      isActive ? 'text-black/75' : 'text-white/45'
                    }`}
                  >
                    доп.
                  </span>
                )}
                {isItemPrivate && (
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-zinc-900 border border-zinc-700 flex items-center justify-center text-zinc-300 text-[8px]">
                    🔒
                  </span>
                )}
              </button>
            )
          })}

          {targetLevel < 5 && currentVisibleSlots < 5 && (
            <Tooltip
              content={
                tab === 'pride'
                  ? 'Добавить доп. гордость до 5'
                  : 'Добавить доп. благодарность до 5'
              }
            >
              <button
                type="button"
                id="composer-add-slot-btn"
                data-testid="composer-add-slot-btn"
                onClick={() => {
                  playClick(soundEnabled)
                  const nextIdx = currentVisibleSlots
                  if (tab === 'pride') {
                    setManualExtraPrideSlots((prev) => Math.min(5 - targetLevel, prev + 1))
                  } else {
                    setManualExtraGratitudeSlots((prev) => Math.min(5 - targetLevel, prev + 1))
                  }
                  setActiveSlot(nextIdx)
                }}
                aria-label={
                  tab === 'pride'
                    ? 'Добавить доп. гордость до 5'
                    : 'Добавить доп. благодарность до 5'
                }
                title={
                  tab === 'pride'
                    ? 'Добавить доп. гордость до 5'
                    : 'Добавить доп. благодарность до 5'
                }
                className="w-8 h-8 min-w-[32px]! min-h-[32px]! md:min-h-[34px]! md:min-w-[34px]! rounded-full border border-dashed border-white/25 bg-white/[0.03] hover:bg-white/[0.09] hover:border-[#d76737]/70 text-white/70 hover:text-[#d76737] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <Plus size={15} strokeWidth={2.4} />
              </button>
            </Tooltip>
          )}
        </div>

        <div className="relative flex flex-nowrap items-center gap-1.5 w-full sm:w-auto shrink-0">
          {/* Компактная кнопка выбора даты дня (кастомный тёмный календарь в Portal) */}
          {!editingDay && (
            <button
              ref={dateBtnRef}
              type="button"
              id="composer-date-chip"
              onClick={() => {
                playClick(soundEnabled)
                setAudienceMenuOpen(false)
                setDateMenuOpen((prev) => !prev)
              }}
              aria-expanded={dateMenuOpen}
              aria-label="Выбрать дату дня"
              title="Дата записываемого дня"
              className="relative h-8 min-h-[32px]! px-2 rounded-full text-xs font-medium flex items-center gap-1 bg-white/[0.05] text-white/75 border border-white/[0.1] hover:border-white/25 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <CalendarDays size={13} className="text-white/55 shrink-0" />
              <span>{formatShortDateRuFromKey(selectedDateKey)}</span>
              <ChevronDown size={11} className="opacity-65 shrink-0" />
            </button>
          )}

          {/* Маленькая чип-кнопка «Лично ▾» (аудитория рендерится в Portal поверх модалки) */}
          <button
            ref={audienceBtnRef}
            type="button"
            id="composer-audience-chip"
            data-tour="composer-audience"
            onClick={() => {
              playClick(soundEnabled)
              setDateMenuOpen(false)
              setAudienceMenuOpen((prev) => !prev)
            }}
            className="h-8 min-h-[32px]! px-2 rounded-full text-xs font-semibold flex items-center gap-1 transition-colors border bg-white/[0.06] text-white/85 border-white/[0.12] hover:bg-white/[0.1] hover:text-white cursor-pointer whitespace-nowrap shrink-0 max-w-[110px]"
            title={`Аудитория: ${currentSlotAudienceLabel}`}
            aria-expanded={audienceMenuOpen}
          >
            {currentSlotVis === 'private' && <Lock size={12} className="text-white/55 shrink-0" />}
            {currentSlotVis === 'friends' && <Users size={12} className="text-white/75 shrink-0" />}
            {currentSlotVis === 'group' && <Users size={12} className="text-[#d76737] shrink-0" />}
            {currentSlotVis === 'public' && <Globe size={12} className="text-white/75 shrink-0" />}
            <span className="truncate min-w-0">{currentSlotAudienceLabel}</span>
            <ChevronDown size={11} className="opacity-70 shrink-0" />
          </button>

          {/* Компактная кнопка-ссылка «Ко всем» */}
          <button
            type="button"
            onClick={handleApplyToAll}
            className="whitespace-nowrap text-[11px] font-medium text-white/55 hover:text-white transition-colors ml-auto sm:ml-0 shrink-0 min-h-[32px]! px-1.5 py-1 cursor-pointer"
            title="Применить ко всем"
            aria-label={`Применить «${currentSlotAudienceLabel}» ко всем записям дня`}
          >
            Ко всем
          </button>
        </div>
      </div>

      {/* Кастомный тёмный календарь Priday через React Portal (без будущих дат) */}
      {dateMenuOpen &&
        datePos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dateMenuRef}
            role="dialog"
            aria-label="Календарь выбора даты"
            data-testid="composer-calendar-popover"
            className="bg-[#070709] border border-white/[0.14] rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.95)] p-3.5 w-[280px] select-none"
            style={{
              position: 'fixed',
              top: datePos.top,
              left: datePos.left,
              zIndex: 120,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Быстрые кнопки: Сегодня / Вчера */}
            <div className="flex items-center gap-1.5 mb-3">
              <button
                type="button"
                id="composer-calendar-today"
                onClick={() => handleSelectDateKey(todayKey)}
                className={`flex-1 h-7 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  selectedDateKey === todayKey
                    ? 'bg-[#d76737] text-black font-semibold'
                    : 'bg-white/[0.06] border border-white/[0.08] text-white/85 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                Сегодня
              </button>
              <button
                type="button"
                id="composer-calendar-yesterday"
                onClick={() => handleSelectDateKey(yesterdayKey)}
                className={`flex-1 h-7 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  selectedDateKey === yesterdayKey
                    ? 'bg-[#d76737] text-black font-semibold'
                    : 'bg-white/[0.06] border border-white/[0.08] text-white/85 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                Вчера
              </button>
            </div>

            {/* Заголовок месяца и переключение < > (вперёд в будущее заблокировано) */}
            <div className="flex items-center justify-between mb-2.5">
              <button
                type="button"
                id="composer-calendar-prev-month"
                aria-label="Предыдущий месяц"
                onClick={() => {
                  playClick(soundEnabled)
                  setCalendarMonth((prev) =>
                    prev.month === 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: prev.month - 1 }
                  )
                }}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="text-[13px] font-semibold text-white tracking-tight">
                {formatMonthTitleRu(calendarMonth.year, calendarMonth.month)}
              </span>
              <button
                type="button"
                id="composer-calendar-next-month"
                aria-label="Следующий месяц"
                disabled={isAtCurrentOrFutureMonth}
                onClick={() => {
                  if (isAtCurrentOrFutureMonth) return
                  playClick(soundEnabled)
                  setCalendarMonth((prev) =>
                    prev.month === 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: prev.month + 1 }
                  )
                }}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                  isAtCurrentOrFutureMonth
                    ? 'text-white/15 cursor-not-allowed pointer-events-none'
                    : 'text-white/70 hover:text-white hover:bg-white/[0.08] cursor-pointer'
                }`}
              >
                <ChevronRight size={15} />
              </button>
            </div>

            {/* Дни недели Пн–Вс */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {RU_WEEKDAY_SHORT.map((wd) => (
                <div key={wd} className="h-6 flex items-center justify-center text-[11px] font-medium text-white/40">
                  {wd}
                </div>
              ))}
            </div>

            {/* Сетка чисел месяца */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  return <div key={`empty-${idx}`} className="h-8" aria-hidden="true" />
                }

                const cellStyleClass = cell.isFuture
                  ? 'rounded-lg text-white/15 cursor-not-allowed pointer-events-none'
                  : cell.isSelected
                  ? 'rounded-lg bg-[#d76737] text-black font-semibold cursor-pointer'
                  : cell.isToday
                  ? 'rounded-lg border border-white/25 text-white hover:bg-white/[0.08] cursor-pointer'
                  : 'rounded-lg text-white/80 hover:bg-white/[0.08] hover:text-white cursor-pointer'

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    data-date-key={cell.dateKey}
                    aria-label={cell.dateKey}
                    aria-pressed={cell.isSelected}
                    disabled={cell.isFuture}
                    title={
                      cell.isFuture
                        ? 'Будущая дата недоступна'
                        : cell.isClosed
                        ? 'За этот день уже есть запись (откроется редактирование)'
                        : 'Свободная дата для новой записи'
                    }
                    onClick={() => {
                      if (!cell.isFuture) {
                        handleSelectDateKey(cell.dateKey)
                      }
                    }}
                    className={`h-8 flex flex-col items-center justify-center text-xs leading-none transition-colors relative ${cellStyleClass}`}
                  >
                    <span className="tabular-nums">{cell.dayNumber}</span>
                    {cell.isClosed ? (
                      <span
                        className={`w-1 h-1 rounded-full mt-0.5 ${
                          cell.isSelected ? 'bg-black/70' : 'bg-white/45'
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="w-1 h-1 mt-0.5 opacity-0" aria-hidden="true" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>,
          document.body
        )}

      {/* Выпадающее меню аудитории через React Portal поверх всей модалки */}
      {audienceMenuOpen &&
        audiencePos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={audienceMenuRef}
            role="menu"
            aria-label="Выбрать аудиторию"
            className="rounded-2xl p-2 shadow-[0_24px_80px_rgba(0,0,0,0.95)] flex flex-col gap-1 border border-white/[0.14]"
            style={{
              position: 'fixed',
              top: audiencePos.top,
              left: audiencePos.left,
              width: audiencePos.width,
              zIndex: 120,
              background: '#08080a',
            }}
          >
            <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white/45">
              Кому видно эту запись:
            </div>

            {/* 1. Лично */}
            <button
              type="button"
              id="composer-audience-option-private"
              onClick={() => selectAudience('private')}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors text-left cursor-pointer ${
                currentSlotVis === 'private'
                  ? 'bg-white/[0.1] text-white font-semibold'
                  : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2">
                <Lock size={13} className="text-white/55" />
                <div>
                  <div>Лично</div>
                  <div className="text-[10px] text-white/45 font-normal">Только в моём дневнике</div>
                </div>
              </div>
              {currentSlotVis === 'private' && <Check size={14} className="text-[#d76737]" />}
            </button>

            {/* 2. Друзьям */}
            <button
              type="button"
              id="composer-audience-option-friends"
              onClick={() => selectAudience('friends')}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors text-left cursor-pointer ${
                currentSlotVis === 'friends'
                  ? 'bg-white/[0.1] text-white font-semibold'
                  : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2">
                <Users size={13} className="text-white/55" />
                <div>
                  <div>Друзьям</div>
                  <div className="text-[10px] text-white/45 font-normal">Видно подтверждённым друзьям</div>
                </div>
              </div>
              {currentSlotVis === 'friends' && <Check size={14} className="text-[#d76737]" />}
            </button>

            {/* 3. Всем */}
            <button
              type="button"
              id="composer-audience-option-public"
              onClick={requestPublicAudience}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors text-left cursor-pointer ${
                currentSlotVis === 'public'
                  ? 'bg-white/[0.1] text-white font-semibold'
                  : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2">
                <Globe size={13} className="text-white/55" />
                <div>
                  <div>Всем</div>
                  <div className="text-[10px] text-white/45 font-normal">Глобальная лента Winlog</div>
                </div>
              </div>
              {currentSlotVis === 'public' && <Check size={14} className="text-[#d76737]" />}
            </button>

            {/* Разделитель и секция групп */}
            <div className="my-1 border-t border-white/[0.08]" />
            <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white/45 flex items-center justify-between">
              <span>Группы:</span>
              {userGroups.length === 0 && (
                <span className="text-[10px] font-normal normal-case text-white/35">нет созданных</span>
              )}
            </div>

            {userGroups.map((g) => {
              const isGroupSelected = currentSlotVis === 'group' && currentSlotGroupId === g.id
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => selectGroupAudience(g.id, g.title)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors text-left cursor-pointer ${
                    isGroupSelected
                      ? 'bg-[#d76737]/15 text-white font-semibold'
                      : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {g.avatarImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={g.avatarImage}
                        alt={g.title}
                        className="w-5 h-5 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] bg-white/[0.08] text-white shrink-0">
                        {g.avatarEmoji || '👥'}
                      </span>
                    )}
                    <div>
                      <div>{g.title}</div>
                      <div className="text-[10px] text-white/45 font-normal">
                        {g.memberIds.length} уч.
                      </div>
                    </div>
                  </div>
                  {isGroupSelected && <Check size={14} className="text-[#d76737]" />}
                </button>
              )
            })}
          </div>,
          document.body
        )}

      {/* Плашка защиты от молчаливой перезаписи дня в стиле Pure Black */}
      {!editingDay && !didSubmitSuccess && dateConflictInfo.hasConflict && dateConflictInfo.existingDay && (
        <div
          id="composer-existing-day-banner"
          data-testid="composer-existing-day-banner"
          className="mt-1.5 mb-1 rounded-xl border border-white/[0.14] bg-[#0a0a0d] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[13px] font-bold text-white">
              <Shield size={14} className="text-[#d76737] shrink-0" />
              <span>
                За {dateConflictInfo.selectedDateLabel} уже есть запись (День #{dateConflictInfo.existingDay.id})
              </span>
            </div>
            <p className="text-[11px] text-white/60 mt-0.5 leading-snug">
              Открыто редактирование, чтобы ничего не стёрлось. Можно дописать или выбрать свободную дату.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {dateConflictInfo.isYesterdayFree && selectedDateKey !== dateConflictInfo.yesterdayKey ? (
              <button
                type="button"
                id="composer-switch-yesterday-btn"
                data-testid="composer-switch-yesterday-btn"
                onClick={() => handleSelectDateKey(dateConflictInfo.yesterdayKey)}
                className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#d76737] hover:bg-[#e0784b] text-black transition-colors whitespace-nowrap cursor-pointer"
              >
                Записать за {dateConflictInfo.yesterdayLabel}
              </button>
            ) : (
              <button
                type="button"
                id="composer-pick-free-date-btn"
                data-testid="composer-pick-free-date-btn"
                onClick={() => {
                  playClick(soundEnabled)
                  setAudienceMenuOpen(false)
                  setDateMenuOpen(true)
                }}
                className="px-3 py-1.5 rounded-full text-xs font-bold bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                Выбрать свободную дату
              </button>
            )}
          </div>
        </div>
      )}

      {/* Умная «ночная» подсказка (00:00–03:59 по локальному времени, если вчера ещё не записано) */}
      {!editingDay && !didSubmitSuccess && !dateConflictInfo.hasConflict && nightHint.show && (
        <div
          id="composer-night-hint-banner"
          data-testid="composer-night-hint-banner"
          className="mt-1.5 mb-1 rounded-xl border border-[#d76737]/30 bg-[#09090b] px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-xs text-white/85 min-w-0">
            <Moon size={14} className="text-[#d76737] shrink-0" />
            <span>Поздно закрываешь день?</span>
          </div>
          <button
            type="button"
            id="composer-night-switch-yesterday-btn"
            data-testid="composer-night-switch-yesterday-btn"
            onClick={() => {
              handleSelectDateKey(nightHint.yesterdayKey)
              onNotify?.(`Дата переключена на вчера (${nightHint.yesterdayLabel})`)
            }}
            className="px-3 py-1.5 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-white transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            Переключить на вчера ({nightHint.yesterdayLabel})
          </button>
        </div>
      )}

      {/* 2. Rich Text редактор Tiptap в стиле Winlog Pure Black */}
      <div
        ref={editorWrapperRef}
        data-tour="composer-pride"
        className="my-2.5 w-full min-w-0"
      >
        <RichTextEditor
          key={`${tab}-${activeSlot}`}
          ref={richEditorRef}
          value={activeValue}
          onValueChange={handleActiveChange}
          onCursorContextChange={handleCursorContextChange}
          onUploadImages={handleUploadInlineImages}
          uploadingImages={uploadingInlineImages}
          canInsertImages={canUploadPhotosTier && dayPhotoPolicy.allowed}
          photoLockTooltip={
            canUploadPhotosTier
              ? dayPhotoPolicy.error || 'Достигнут лимит фото на день для вашего тарифа'
              : 'Вставка фото доступна на тарифе Премиум и Ultra'
          }
          imageButtonTooltip={
            dayPhotoPolicy.isUnlimited
              ? 'Вставить фото в текст'
              : `Вставить фото (${totalPhotosUsedInDay}/${dayPhotoPolicy.max})`
          }
          onBlockedImageAction={(source) => handleBlockedPhotoAttempt(source)}
          placeholder={
            customPlaceholder ||
            (tab === 'pride'
              ? 'Что получилось? Чем гордишься сегодня?'
              : 'За что благодарен сегодня?')
          }
          editorTestId="composer-richtext-editor"
          editorAriaLabel={`Пункт ${activeSlot + 1}`}
          onEditorKeyDown={(e) => {
            if (mentionMenuOpen) {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setMentionTrigger(null)
                return true
              }
              if (rankedMentionCandidates.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  e.stopPropagation()
                  setMentionHighlightIdx((prev) => (prev + 1) % rankedMentionCandidates.length)
                  return true
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  e.stopPropagation()
                  setMentionHighlightIdx(
                    (prev) => (prev - 1 + rankedMentionCandidates.length) % rankedMentionCandidates.length
                  )
                  return true
                }
                if (
                  e.key === 'Tab' ||
                  (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)
                ) {
                  e.preventDefault()
                  e.stopPropagation()
                  const chosen = rankedMentionCandidates[mentionHighlightIdx] || rankedMentionCandidates[0]
                  if (chosen) handleSelectMentionCandidate(chosen)
                  return true
                }
              }
            }

            if (tagMenuOpen) {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setTagTrigger(null)
                return true
              }
              if (flatTagCandidates.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  e.stopPropagation()
                  setTagHighlightIdx((prev) => (prev + 1) % flatTagCandidates.length)
                  return true
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  e.stopPropagation()
                  setTagHighlightIdx(
                    (prev) => (prev - 1 + flatTagCandidates.length) % flatTagCandidates.length
                  )
                  return true
                }
                if (
                  e.key === 'Tab' ||
                  (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)
                ) {
                  e.preventDefault()
                  e.stopPropagation()
                  const chosen = flatTagCandidates[tagHighlightIdx] || flatTagCandidates[0]
                  if (chosen) handleSelectTagCandidate(chosen)
                  return true
                }
              }
            }

            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault()
              void handlePublish()
              return true
            }

            if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
              const ed = richEditorRef.current?.getEditor()
              if (ed && (ed.isActive('bulletList') || ed.isActive('orderedList'))) {
                return false
              }
              e.preventDefault()
              const count = Math.max(1, currentVisibleSlots)
              const next = e.shiftKey ? (activeSlot + count - 1) % count : (activeSlot + 1) % count
              setActiveSlot(next)
              return true
            }

            return false
          }}
        />
      </div>

      <ComposerMentionMenu
        isOpen={mentionMenuOpen}
        anchorRef={editorWrapperRef}
        candidates={rankedMentionCandidates}
        highlightedIndex={mentionHighlightIdx}
        loading={mentionSearchLoading}
        query={mentionTrigger?.query || ''}
        onHighlight={setMentionHighlightIdx}
        onSelect={handleSelectMentionCandidate}
        onClose={() => setMentionTrigger(null)}
      />

      <ComposerTagMenu
        isOpen={tagMenuOpen}
        anchorRef={editorWrapperRef}
        myTags={tagAutocompleteData.myTags}
        recentTags={tagAutocompleteData.recentTags}
        publicTags={tagAutocompleteData.publicTags}
        viewerId={currentUid}
        highlightedIndex={tagHighlightIdx}
        loading={tagSearchLoading}
        query={tagTrigger?.query || ''}
        onHighlight={setTagHighlightIdx}
        onSelect={(tag) => handleSelectTagCandidate(tag)}
        onCreateNew={handleOpenCreateTagFromMenu}
        onOpenSettings={handleOpenTagSettingsFromMenu}
        onClose={() => setTagTrigger(null)}
      />

      <TagEditorModal
        isOpen={createTagModalSlug !== null}
        initialSlug={createTagModalSlug || ''}
        viewerId={currentUid}
        viewerUsername={ownUsernameLower || null}
        onCreated={(createdTag) => {
          setBaselineTagData((prev) => ({
            ...prev,
            myTags: [createdTag, ...prev.myTags.filter((t) => t.id !== createdTag.id)],
          }))
          const pendingTrigger = savedTagTriggerRef.current
          savedTagTriggerRef.current = null
          setCreateTagModalSlug(null)
          if (pendingTrigger) {
            handleSelectTagCandidate(createdTag, pendingTrigger)
          }
        }}
        onClose={() => {
          savedTagTriggerRef.current = null
          setCreateTagModalSlug(null)
        }}
      />

      {/* Живой счётчик символов и раскладывание остатка (CONTRACT Шаг 05 & Шаг 11) */}
      {showCharCounter && (
        <div className="flex items-center justify-between -mt-2 mb-2 px-1">
          {isOverLimit ? (
            <button
              type="button"
              id="composer-split-remainder-btn"
              onClick={handleSplitRemainder}
              className="text-[11px] text-[var(--accent)] hover:underline font-semibold flex items-center gap-1 transition-colors cursor-pointer"
              title="Разложить превышающий остаток в следующую запись"
            >
              <span>
                Разложить остаток в следующую {tab === 'pride' ? 'гордость' : 'благодарность'} →
              </span>
            </button>
          ) : (
            <div />
          )}
          <span
            id="composer-char-counter"
            className={`text-[11px] font-mono transition-colors ${
              isCharLimitDanger
                ? 'text-rose-500 font-bold'
                : 'text-[var(--text-3)]'
            }`}
            aria-live="polite"
            title={isOverLimit ? `Превышен лимит тарифа (${maxChars} симв.)` : undefined}
          >
            {formatCharCount(currentLength, maxChars)}
          </span>
        </div>
      )}

      {/* Компактная ручная шкала оценки 1–10 для Базового тарифа (без ИИ-оценки) */}
      {tab === 'pride' && !hasAiEvaluation && (
        <div
          id="composer-manual-rating"
          className="mb-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-2.5 py-2"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[12px] font-medium text-white/65">
              Оцени гордость:
            </span>
            <span
              className={`text-[12px] font-bold font-mono tabular-nums ${
                manualSlotRating !== null ? 'text-[#d76737]' : 'text-white/40'
              }`}
            >
              {manualSlotRating !== null ? `${manualSlotRating} / 10` : '— / 10'}
            </span>
          </div>
          <div
            className="grid grid-cols-10 gap-1 w-full"
            role="radiogroup"
            aria-label={`Самооценка гордости ${activeSlot + 1} от 1 до 10`}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
              const isSelected = manualSlotRating === val
              return (
                <button
                  key={val}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectManualRating(val)}
                  className={`h-7 sm:h-8 min-w-0 rounded-lg text-[12px] font-mono transition-all flex items-center justify-center cursor-pointer ${
                    isSelected
                      ? 'bg-[#d76737] text-black font-bold border border-[#d76737]'
                      : 'bg-white/[0.04] hover:bg-white/[0.09] text-white/75 border border-white/[0.08]'
                  }`}
                >
                  {val}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Превью фото дня — показываем ТОЛЬКО если URL валидный, не протух и изображение загрузилось */}
      {preview && !previewBroken && (
        <div
          data-testid="composer-day-photo-preview"
          className="relative w-full my-3 rounded-2xl overflow-hidden bg-black/60 border border-[#2f3336]"
        >
          <div className="relative w-full min-h-[220px] max-h-[320px] flex items-center justify-center overflow-hidden bg-black/40">
            <img
              src={preview}
              onError={() => {
                setPreviewBroken(true)
                handleRemovePhoto()
              }}
              className="max-h-[320px] w-full object-cover rounded-xl"
              alt="Фото дня"
            />
            {/* Аккуратный парящий крестик (✕) */}
            <button
              type="button"
              onClick={handleRemovePhoto}
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-black/70 hover:bg-black text-white/80 hover:text-white border border-white/20 backdrop-blur-md flex items-center justify-center transition z-20"
              aria-label="Удалить фото"
            >
              ✕
            </button>

            {/* Мягкий градиент затемнения снизу фото */}
            <div className="absolute inset-x-0 bottom-0 pt-14 pb-3 px-3 bg-gradient-to-t from-black via-black/85 to-transparent z-10 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#71767b] font-medium">К чему относится это фото?</span>
                <span className="text-[10px] text-zinc-400 font-mono">мультивыбор</span>
              </div>

              {/* Строка 1: Гордости */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-[#d76737] flex items-center gap-1 w-24 shrink-0">
                  🔥 Гордости:
                </span>
                <div className="flex items-center gap-1.5" role="group" aria-label="Привязка к гордостям">
                  {Array.from({ length: prideVisibleSlots }, (_, i) => i + 1).map((num) => {
                    const active = isTargetActive('pride', num)
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => handleToggleTarget('pride', num)}
                        className={`w-6 h-6 rounded-full text-xs flex items-center justify-center transition ${
                          active
                            ? 'bg-[#d76737] text-black font-bold ring-2 ring-[#d76737]/40'
                            : 'bg-white/10 text-white/70 hover:bg-white/20 border border-white/10'
                        }`}
                        title={`Привязать к Гордости #${num}`}
                        aria-pressed={active}
                      >
                        {num}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Строка 2: Благодарности */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-white/75 flex items-center gap-1 w-24 shrink-0">
                  ❤️ Благ-сти:
                </span>
                <div className="flex items-center gap-1.5" role="group" aria-label="Привязка к благодарностям">
                  {Array.from({ length: gratitudeVisibleSlots }, (_, i) => i + 1).map((num) => {
                    const active = isTargetActive('gratitude', num)
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => handleToggleTarget('gratitude', num)}
                        className={`w-6 h-6 rounded-full text-xs flex items-center justify-center transition ${
                          active
                            ? 'bg-[#d76737] text-black font-bold ring-2 ring-[#d76737]/40'
                            : 'bg-white/10 text-white/70 hover:bg-white/20 border border-white/10'
                        }`}
                        title={`Привязать к Благодарности #${num}`}
                        aria-pressed={active}
                      >
                        {num}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Короткая памятка «Как записывать гордости» при клике по ? */}
      {showHelpGuide && (
        <div
          id="composer-help-guide"
          className="mb-2.5 rounded-xl border border-white/[0.12] bg-[#0a0a0c] p-3 text-xs text-white/80 flex items-start justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-semibold text-white">Как записывать гордости</p>
            <p className="text-white/65 leading-relaxed">
              Запиши 1–5 конкретных преодолений или побед дня и 1–5 благодарностей. Слот выбирается сверху, а видимость каждой записи можно задать кнопкой аудитории («Лично», «Друзьям» или «Всем»).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowHelpGuide(false)}
            aria-label="Скрыть подсказку"
            className="w-6 h-6 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.08] shrink-0 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Компактное уведомление тарифа для фото (Pure Black) */}
      {photoUpgradeNotice && !canUploadPhotosTier && (
        <div
          data-testid="composer-photo-upgrade-banner"
          className="mb-2.5 rounded-xl border border-white/[0.1] bg-[#060608] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="w-7 h-7 rounded-lg bg-[#d76737]/15 border border-[#d76737]/35 flex items-center justify-center shrink-0">
              <Lock size={13} className="text-[#d76737]" />
            </span>
            <span className="text-[12.5px] font-medium text-white/90 leading-snug">
              {photoUpgradeNotice.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <a
              href="/premium"
              data-testid="composer-photo-upgrade-link"
              className="px-3 py-1.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[12px] font-bold transition-colors whitespace-nowrap"
            >
              Премиум / Ultra
            </a>
            <button
              type="button"
              onClick={() => setPhotoUpgradeNotice(null)}
              aria-label="Скрыть уведомление"
              className="w-6 h-6 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* 3. Нижняя панель: слева только фото, справа компактная ?-подсказка и 1/5 */}
      <div className="flex items-center justify-between pt-2.5 border-t border-[var(--border)] w-full max-w-[100vw] overflow-x-hidden box-border">
        <div className="flex items-center gap-1.5" role="group" aria-label="Инструменты записи">
          {/* Фото / Вставить изображение в текст */}
          <button
            type="button"
            id="composer-attach-photo-btn"
            data-testid="composer-attach-photo-btn"
            data-locked={canUploadPhotosTier && dayPhotoPolicy.allowed ? undefined : 'true'}
            onClick={() => {
              if (!canUploadPhotosTier) {
                handleBlockedPhotoAttempt('footer')
                return
              }
              if (!dayPhotoPolicy.allowed) {
                handleBlockedPhotoAttempt('limit')
                return
              }
              playClick(soundEnabled)
              richEditorRef.current?.openImagePicker()
            }}
            className={`relative w-9 h-9 min-w-[36px]! min-h-[36px]! rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              canUploadPhotosTier && dayPhotoPolicy.allowed
                ? 'text-white/60 hover:text-white hover:bg-white/[0.06]'
                : 'text-white/35 hover:text-white/70 hover:bg-white/[0.06]'
            }`}
            title={
              canUploadPhotosTier
                ? dayPhotoPolicy.allowed
                  ? 'Вставить фото в текст'
                  : dayPhotoPolicy.error || 'Достигнут лимит фото'
                : 'Вставка фото доступна на тарифе Премиум и Ultra'
            }
            aria-label={
              canUploadPhotosTier
                ? 'Вставить фото в текст'
                : 'Вставить фото (доступно на Премиум и Ultra)'
            }
          >
            <ImagePlus size={18} />
            {!canUploadPhotosTier && (
              <Lock
                data-testid="composer-footer-photo-lock"
                size={10}
                className="text-[#d76737] absolute bottom-1 right-1 bg-[#060608] rounded-full"
                aria-hidden="true"
              />
            )}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="sr-only"
          />

          {/* Упомянуть друга (@) */}
          <Tooltip content="Упомянуть друга">
            <button
              type="button"
              id="composer-mention-btn"
              data-testid="composer-mention-btn"
              onClick={handleInsertMentionTrigger}
              title="Упомянуть друга"
              aria-label="Упомянуть друга"
              aria-expanded={mentionMenuOpen}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                mentionMenuOpen
                  ? 'bg-[#d76737]/15 text-[#d76737]'
                  : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <AtSign size={18} />
            </button>
          </Tooltip>

          {/* Добавить #тег или проект (#) */}
          <Tooltip content="Добавить #тег или проект">
            <button
              type="button"
              id="composer-tag-btn"
              data-testid="composer-tag-btn"
              onClick={handleInsertTagTrigger}
              title="Добавить #тег или проект"
              aria-label="Добавить #тег или проект"
              aria-expanded={tagMenuOpen}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                tagMenuOpen
                  ? 'bg-[#d76737]/15 text-[#d76737]'
                  : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Hash size={18} />
            </button>
          </Tooltip>
        </div>

        {/* Справа компактная подсказка ? + статус темпа */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <Tooltip content="Как записывать гордости">
            <button
              type="button"
              data-tour="composer-help"
              id="composer-help-btn"
              onClick={() => {
                playClick(soundEnabled)
                setShowHelpGuide((prev) => !prev)
              }}
              aria-expanded={showHelpGuide}
              aria-label="Как записывать гордости"
              className={`w-7 h-7 min-w-[28px]! min-h-[28px]! rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                showHelpGuide
                  ? 'bg-white/[0.12] text-white'
                  : 'text-white/45 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </Tooltip>
          <span
            data-testid="composer-pace-status"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] sm:text-xs font-semibold font-mono tabular-nums whitespace-nowrap border ${
              currentFilledCount > targetLevel
                ? 'bg-[#d76737]/15 text-[#ff8b5c] border-[#d76737]/35'
                : currentFilledCount >= targetLevel
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : 'bg-white/[0.04] text-white/65 border-white/[0.1]'
            }`}
          >
            {currentFilledCount < targetLevel
              ? `${currentFilledCount} / ${targetLevel} по темпу`
              : currentFilledCount === targetLevel
                ? `${currentFilledCount} / ${targetLevel} · темп выполнен`
                : `${currentFilledCount} / ${targetLevel} · сверх темпа`}
          </span>
        </div>
      </div>

      {storyModalIndex !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <PublishPrideStoryModal
            prideText={prides[storyModalIndex] ?? ''}
            prideIndex={storyModalIndex}
            scale={evaluations[storyModalIndex]?.scale}
            dayId={activeEditingDay?.id ?? null}
            dayLabel={storyDayLabel}
            displayName={storeState.profile.displayName}
            username={storeState.profile.username}
            avatarColor={storeState.profile.avatarColor}
            avatarSrc={myAvatarSrc}
            verified={storeState.profile.verified}
            defaultVisibility={normalizeVisibility(prideVis[storyModalIndex] ?? dayVisibility)}
            onPublish={postMyStory}
            onClose={() => setStoryModalIndex(null)}
            onNotify={(msg) => onNotify?.(msg)}
            soundEnabled={soundEnabled}
          />,
          document.body
        )}

      {showCeremonyModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <EvaluationCeremonyModal
            isOpen={showCeremonyModal}
            prides={filledPrides.map((p) => richTextToPlainText(p) || 'Фото дня')}
            gratitudes={filledGratitudes.map((g) => richTextToPlainText(g))}
            dayNumber={activeEditingDay?.id ?? displayDayId ?? 1}
            soundEnabled={soundEnabled}
            onClose={() => setShowCeremonyModal(false)}
            onAccept={handleCeremonyComplete}
            onNotify={onNotify}
          />,
          document.body
        )}
      {/* Мягкое предупреждение при выборе «Всем» (CONTRACT Шаг 09) */}
      {showPublicWarning && (
        <div
          id="composer-public-warning-modal"
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/85 backdrop-blur-[4px]"
          onClick={() => setShowPublicWarning(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl p-5 shadow-[0_24px_80px_rgba(0,0,0,0.95)] flex flex-col gap-3 border"
            style={{ background: '#060608', borderColor: 'rgba(255,255,255,0.14)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-white font-bold text-sm">
              <Globe size={18} className="text-[#d76737]" />
              <span>Публичная запись</span>
            </div>
            <p className="text-xs text-[var(--text-2)] leading-relaxed">
              Эта запись появится в общей глобальной ленте и будет видна всем пользователям сервиса.
              Убедись, что текст не содержит конфиденциальных личных данных.
            </p>
            <label className="flex items-center gap-2 text-xs text-white/75 cursor-pointer select-none pt-0.5">
              <input
                id="composer-public-warning-skip"
                type="checkbox"
                checked={dontShowPublicWarningAgain}
                onChange={(e) => setDontShowPublicWarningAgain(e.target.checked)}
                className="w-4 h-4 rounded border-white/25 bg-black accent-[#d76737] cursor-pointer"
              />
              <span>Не показывать больше</span>
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPublicWarning(false)}
                className="px-3.5 py-1.5 rounded-full text-xs font-medium text-[var(--muted)] hover:text-white cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                id="composer-public-warning-confirm"
                onClick={() => {
                  if (dontShowPublicWarningAgain && typeof window !== 'undefined') {
                    try {
                      window.localStorage.setItem(SKIP_PUBLIC_WARNING_STORAGE_KEY, '1')
                    } catch {}
                  }
                  confirmPublicAudience()
                  setShowPublicWarning(false)
                }}
                className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black transition-colors cursor-pointer"
              >
                Понятно, открыть всем
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Интерактивный тост умной вставки (CONTRACT Шаг 11) */}
      {smartToast && (
        <Toast
          id="composer-smart-toast"
          message={smartToast.message}
          toastKey={smartToast.id}
          actionLabel={smartToast.undoAction ? 'Отменить' : undefined}
          actionId="composer-smart-toast-undo"
          onAction={
            smartToast.undoAction
              ? () => {
                  playClick(soundEnabled)
                  smartToast.undoAction!()
                }
              : undefined
          }
          onClose={() => setSmartToast(null)}
        />
      )}

      {/* Модальное окно предложения апгрейда при вставке фото на Free тарифе (CONTRACT Шаг 11) */}
      {showPhotoUpsell && (
        <div
          id="composer-photo-upsell-modal"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-[4px]"
          onClick={() => setShowPhotoUpsell(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl p-5 shadow-[0_24px_80px_rgba(0,0,0,0.95)] flex flex-col gap-3 border"
            style={{ background: '#060608', borderColor: 'rgba(255,255,255,0.14)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-amber-400 font-bold text-sm">
              <Sparkles size={18} className="text-amber-400" />
              <span>Прикрепление фото</span>
            </div>
            <p className="text-xs text-[var(--text-2)] leading-relaxed">
              Прикрепление фотографий к записям доступно на тарифах <strong>Премиум</strong> и <strong>Ultra</strong> (на тарифе Базовый лимит — 0 фото в день).
            </p>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Обновите тариф в профиле или настройках, чтобы добавлять фотографии к вашим победам!
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                id="composer-photo-upsell-close"
                onClick={() => setShowPhotoUpsell(false)}
                className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#d76737] hover:bg-[#e0784b] text-black transition-colors cursor-pointer"
              >
                Понятно
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </ModalShell>
  )
}
