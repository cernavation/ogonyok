'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Globe,
  Hash,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react'
import { TagAvatar, TagProjectCard } from '@/components/ui/inline-mention'
import { isSafeUrl } from '@/lib/ogonek/safe-url'
import {
  cleanTagSlugInput,
  isLikelyHexColor,
  isValidTagSlug,
  normalizeTagSlug,
  normalizeUrlForTagInput,
  sanitizeTagDescription,
  sanitizeTagDisplayName,
  sanitizeTagLinks,
  sanitizeTagLocation,
  TAG_DESCRIPTION_MAX_LENGTH,
  TAG_DISPLAY_NAME_MAX_LENGTH,
  TAG_LINK_LABEL_MAX_LENGTH,
  TAG_LOCATION_MAX_LENGTH,
  TAG_MAX_LINKS,
  TAG_SLUG_MIN_LENGTH,
  type TagUsageScope,
  type WinlogTag,
  type WinlogTagLink,
} from '@/lib/ogonek/tags'
import {
  checkTagSlugAvailability,
  createTagClient,
  deleteTagClient,
  updateTagClient,
  uploadTagAvatarClient,
} from '@/lib/ogonek/tags-client'

type LinkDraft = {
  id: string
  label: string
  url: string
}

type Props = {
  initialTag?: WinlogTag | null
  initialSlug?: string
  viewerId?: string | null
  viewerUsername?: string | null
  compact?: boolean
  onSaved?: (tag: WinlogTag) => void
  onDeleted?: (tag: WinlogTag) => void
  onCancel?: () => void
}

function makeLinkDrafts(links?: WinlogTagLink[]): LinkDraft[] {
  if (!Array.isArray(links) || links.length === 0) return []
  return links.slice(0, TAG_MAX_LINKS).map((l, idx) => ({
    id: `link-${idx}-${Math.random().toString(36).slice(2, 7)}`,
    label: l.label || '',
    url: l.url || '',
  }))
}

export function TagEditorForm({
  initialTag = null,
  initialSlug = '',
  viewerId = null,
  viewerUsername = null,
  compact = false,
  onSaved,
  onDeleted,
  onCancel,
}: Props) {
  const formId = useId()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const isEditing = Boolean(initialTag?.id)

  const seedSlug = initialTag?.slug || cleanTagSlugInput(initialSlug)
  const [slug, setSlug] = useState(seedSlug)
  const [displayName, setDisplayName] = useState(
    initialTag?.displayName ||
      (seedSlug ? seedSlug.charAt(0).toUpperCase() + seedSlug.slice(1) : ''),
  )
  const [displayNameTouched, setDisplayNameTouched] = useState(Boolean(initialTag?.id))
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialTag?.avatarUrl ?? null)
  const [description, setDescription] = useState(initialTag?.description ?? '')
  const [location, setLocation] = useState(initialTag?.location ?? '')
  const [linkDrafts, setLinkDrafts] = useState<LinkDraft[]>(() =>
    makeLinkDrafts(initialTag?.links),
  )
  const [isPublic, setIsPublic] = useState(initialTag ? initialTag.isPublic : true)
  const [usageScope, setUsageScope] = useState<TagUsageScope>(
    initialTag?.usageScope || 'owner_only',
  )

  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [slugStatus, setSlugStatus] = useState<{
    checking: boolean
    valid: boolean
    available: boolean
    reason?: string
  }>({
    checking: false,
    valid: isValidTagSlug(seedSlug),
    available: true,
  })

  // Sync form if initialTag changes (e.g. clicking another tag in Settings)
  useEffect(() => {
    const nextSlug = initialTag?.slug || cleanTagSlugInput(initialSlug)
    setSlug(nextSlug)
    setDisplayName(
      initialTag?.displayName ||
        (nextSlug ? nextSlug.charAt(0).toUpperCase() + nextSlug.slice(1) : ''),
    )
    setDisplayNameTouched(Boolean(initialTag?.id))
    setAvatarUrl(initialTag?.avatarUrl ?? null)
    setDescription(initialTag?.description ?? '')
    setLocation(initialTag?.location ?? '')
    setLinkDrafts(makeLinkDrafts(initialTag?.links))
    setIsPublic(initialTag ? initialTag.isPublic : true)
    setUsageScope(initialTag?.usageScope || 'owner_only')
    setErrorMsg(null)
    setConfirmDelete(false)
  }, [initialTag, initialSlug])

  // Debounced server uniqueness & validation check for #slug
  useEffect(() => {
    const clean = normalizeTagSlug(slug)
    if (!clean) {
      setSlugStatus({
        checking: false,
        valid: false,
        available: false,
        reason: 'Введи #слаг',
      })
      return
    }
    if (clean.length < TAG_SLUG_MIN_LENGTH) {
      setSlugStatus({
        checking: false,
        valid: false,
        available: false,
        reason: `Минимум ${TAG_SLUG_MIN_LENGTH} символа`,
      })
      return
    }
    if (!/\p{L}/u.test(clean)) {
      setSlugStatus({
        checking: false,
        valid: false,
        available: false,
        reason: 'Нужна хотя бы одна буква',
      })
      return
    }
    if (isLikelyHexColor(slug) || !isValidTagSlug(slug)) {
      setSlugStatus({
        checking: false,
        valid: false,
        available: false,
        reason: 'Допустимы буквы, цифры, _ и - (не hex-цвет)',
      })
      return
    }

    const controller = new AbortController()
    setSlugStatus((prev) => ({ ...prev, checking: true, valid: true }))

    const timer = window.setTimeout(async () => {
      try {
        const res = await checkTagSlugAvailability(
          clean,
          initialTag?.id,
          controller.signal,
        )
        if (controller.signal.aborted) return
        // Hidden personal tag can coexist with another person's public tag (different owners),
        // only public tags require global uniqueness.
        const availableForVisibility = isPublic ? res.available : !res.reason?.includes('У тебя уже')
        setSlugStatus({
          checking: false,
          valid: res.valid,
          available: res.valid && availableForVisibility,
          reason: availableForVisibility
            ? undefined
            : res.reason || 'Этот #слаг уже занят',
        })
      } catch {
        if (!controller.signal.aborted) {
          setSlugStatus({ checking: false, valid: true, available: true })
        }
      }
    }, 220)

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [slug, isPublic, initialTag?.id])

  const previewTag = useMemo<WinlogTag>(() => {
    const clean = cleanTagSlugInput(slug) || 'project'
    const normalized = normalizeTagSlug(clean) || 'project'
    return {
      id: initialTag?.id || 'preview',
      ownerId: viewerId || initialTag?.ownerId || 'me',
      ownerUsername: viewerUsername || initialTag?.ownerUsername || null,
      ownerDisplayName: null,
      slug: clean,
      slugNormalized: normalized,
      displayName: sanitizeTagDisplayName(displayName, clean),
      avatarUrl,
      description: sanitizeTagDescription(description),
      location: sanitizeTagLocation(location),
      links: sanitizeTagLinks(
        linkDrafts.map((l) => ({ label: l.label, url: l.url })),
        true,
      ),
      isPublic,
      usageScope: isPublic ? usageScope : 'owner_only',
      usageCount: initialTag?.usageCount ?? 0,
      postsCount: initialTag?.postsCount ?? 0,
      lastUsedAt: initialTag?.lastUsedAt ?? null,
    }
  }, [
    slug,
    displayName,
    avatarUrl,
    description,
    location,
    linkDrafts,
    isPublic,
    usageScope,
    initialTag,
    viewerId,
    viewerUsername,
  ])

  const handleSlugInput = (rawVal: string) => {
    const cleaned = cleanTagSlugInput(rawVal)
    setSlug(cleaned)
    setErrorMsg(null)
    if (!displayNameTouched) {
      setDisplayName(cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '')
    }
  }

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setUploadingAvatar(true)
    setErrorMsg(null)
    const { url, error } = await uploadTagAvatarClient(file, viewerId)
    setUploadingAvatar(false)

    if (error || !url) {
      setErrorMsg(error || 'Не удалось загрузить логотип')
      return
    }
    setAvatarUrl(url)
  }

  const handleAddLink = () => {
    if (linkDrafts.length >= TAG_MAX_LINKS) return
    setLinkDrafts((prev) => [
      ...prev,
      {
        id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: '',
        url: '',
      },
    ])
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving || uploadingAvatar) return
    setErrorMsg(null)

    const cleanSlug = cleanTagSlugInput(slug)
    if (!isValidTagSlug(cleanSlug)) {
      setErrorMsg('Проверь #слаг: 2–32 символа, буквы, цифры, _ или -')
      return
    }
    if (!slugStatus.available && slugStatus.reason) {
      setErrorMsg(slugStatus.reason)
      return
    }

    // Validate all non-empty links strictly (http:// or https:// only via safe-url.ts)
    const normalizedLinksInput: WinlogTagLink[] = []
    for (const draft of linkDrafts) {
      const rawUrl = draft.url.trim()
      if (!rawUrl) continue
      const normalizedCandidate = normalizeUrlForTagInput(rawUrl)
      if (!isSafeUrl(normalizedCandidate)) {
        setErrorMsg(
          `Некорректная ссылка «${draft.label || rawUrl}»: разрешены только http:// и https://`,
        )
        return
      }
      normalizedLinksInput.push({
        label: draft.label.trim().slice(0, TAG_LINK_LABEL_MAX_LENGTH),
        url: normalizedCandidate,
      })
    }

    const sanitizedLinks = sanitizeTagLinks(normalizedLinksInput, false)
    const payload = {
      slug: cleanSlug,
      displayName: sanitizeTagDisplayName(displayName, cleanSlug),
      avatarUrl,
      description: sanitizeTagDescription(description),
      location: sanitizeTagLocation(location),
      links: sanitizedLinks,
      isPublic,
      usageScope: isPublic ? usageScope : 'owner_only',
    }

    setSaving(true)
    const result = isEditing && initialTag
      ? await updateTagClient(initialTag.id, payload, initialTag.slug, viewerId)
      : await createTagClient(payload, viewerId)
    setSaving(false)

    if (result.error || !result.tag) {
      setErrorMsg(result.error || 'Не удалось сохранить тег')
      return
    }
    onSaved?.(result.tag)
  }

  const handleDelete = async () => {
    if (!initialTag?.id || deleting) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setDeleting(true)
    setErrorMsg(null)
    const res = await deleteTagClient(initialTag.id, initialTag.slug, viewerId)
    setDeleting(false)
    if (!res.ok) {
      setErrorMsg(res.error || 'Не удалось удалить тег')
      return
    }
    onDeleted?.(initialTag)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-4">
        {/* Avatar + Handle */}
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3.5">
            <div className="relative shrink-0">
              <TagAvatar
                src={avatarUrl}
                displayName={previewTag.displayName}
                size={54}
                className="ring-1 ring-white/15"
              />
              {uploadingAvatar && (
                <span className="absolute inset-0 rounded-full bg-black/70 flex items-center justify-center">
                  <Loader2 size={18} className="animate-spin text-[#d76737]" />
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-2 text-[13px] font-medium text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                <ImagePlus size={14} className="text-[#d76737]" />
                <span>{avatarUrl ? 'Заменить лого' : 'Загрузить лого'}</span>
              </button>

              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl(null)}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-transparent hover:bg-white/[0.06] px-3 py-2 text-[12px] text-white/60 hover:text-white transition-colors cursor-pointer"
                >
                  <X size={13} />
                  <span>Убрать</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor={`${formId}-slug`}
                className="block text-[12px] font-medium text-white/65 mb-1.5"
              >
                Технический хендл (#слаг)
              </label>
              <div className="relative flex items-center">
                <Hash
                  size={15}
                  className="absolute left-3 text-[#d76737] pointer-events-none"
                />
                <input
                  id={`${formId}-slug`}
                  data-testid="tag-editor-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => handleSlugInput(e.target.value)}
                  placeholder="memernity"
                  maxLength={32}
                  className="w-full rounded-xl border border-white/[0.12] bg-[#060608] pl-8 pr-3 py-2.5 text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-[#d76737] transition-colors"
                />
              </div>
              <div className="mt-1.5 min-h-[18px] flex items-center gap-1.5 text-[12px]">
                {slugStatus.checking ? (
                  <span className="text-white/50 inline-flex items-center gap-1">
                    <Loader2 size={12} className="animate-spin" />
                    Проверяем доступность…
                  </span>
                ) : slug && slugStatus.valid && slugStatus.available ? (
                  <span className="text-emerald-400 inline-flex items-center gap-1">
                    <Check size={12} />
                    #{normalizeTagSlug(slug)} свободен
                  </span>
                ) : slugStatus.reason ? (
                  <span className="text-amber-400 inline-flex items-center gap-1">
                    <AlertCircle size={12} />
                    {slugStatus.reason}
                  </span>
                ) : null}
              </div>
            </div>

            <div>
              <label
                htmlFor={`${formId}-display`}
                className="block text-[12px] font-medium text-white/65 mb-1.5"
              >
                Отображаемое имя
              </label>
              <input
                id={`${formId}-display`}
                data-testid="tag-editor-display-name"
                type="text"
                value={displayName}
                onChange={(e) => {
                  setDisplayNameTouched(true)
                  setDisplayName(e.target.value.slice(0, TAG_DISPLAY_NAME_MAX_LENGTH))
                }}
                placeholder="Memernity"
                maxLength={TAG_DISPLAY_NAME_MAX_LENGTH}
                className="w-full rounded-xl border border-white/[0.12] bg-[#060608] px-3 py-2.5 text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-[#d76737] transition-colors"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor={`${formId}-desc`}
                className="text-[12px] font-medium text-white/65"
              >
                Описание проекта или темы
              </label>
              <span className="text-[11px] text-white/40 tabular-nums">
                {description.length} / {TAG_DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id={`${formId}-desc`}
              data-testid="tag-editor-description"
              rows={compact ? 2 : 3}
              value={description}
              onChange={(e) =>
                setDescription(e.target.value.slice(0, TAG_DESCRIPTION_MAX_LENGTH))
              }
              placeholder="Коротко расскажи о проекте, зале, цели или привычке…"
              className="w-full rounded-xl border border-white/[0.12] bg-[#060608] px-3 py-2.5 text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-[#d76737] transition-colors resize-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${formId}-loc`}
              className="block text-[12px] font-medium text-white/65 mb-1.5"
            >
              Локация (необязательно)
            </label>
            <div className="relative flex items-center">
              <MapPin
                size={14}
                className="absolute left-3 text-white/40 pointer-events-none"
              />
              <input
                id={`${formId}-loc`}
                data-testid="tag-editor-location"
                type="text"
                value={location}
                onChange={(e) =>
                  setLocation(e.target.value.slice(0, TAG_LOCATION_MAX_LENGTH))
                }
                placeholder="Кишинёв, Молдова"
                maxLength={TAG_LOCATION_MAX_LENGTH}
                className="w-full rounded-xl border border-white/[0.12] bg-[#060608] pl-8 pr-3 py-2.5 text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-[#d76737] transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Links */}
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-semibold text-white">Ссылки</p>
              <p className="text-[12px] text-white/45">
                До {TAG_MAX_LINKS} внешних ссылок (только http:// или https://)
              </p>
            </div>
            {linkDrafts.length < TAG_MAX_LINKS && (
              <button
                type="button"
                data-testid="tag-editor-add-link"
                onClick={handleAddLink}
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] px-3 py-1.5 text-[12px] font-medium text-white transition-colors cursor-pointer shrink-0"
              >
                <Plus size={13} className="text-[#d76737]" />
                <span>Добавить</span>
              </button>
            )}
          </div>

          {linkDrafts.length > 0 && (
            <div className="space-y-2">
              {linkDrafts.map((item, idx) => (
                <div
                  key={item.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                >
                  <input
                    type="text"
                    value={item.label}
                    onChange={(e) =>
                      setLinkDrafts((prev) =>
                        prev.map((row) =>
                          row.id === item.id
                            ? {
                                ...row,
                                label: e.target.value.slice(0, TAG_LINK_LABEL_MAX_LENGTH),
                              }
                            : row,
                        ),
                      )
                    }
                    placeholder={`Название #${idx + 1} (Сайт)`}
                    className="sm:col-span-4 rounded-xl border border-white/[0.12] bg-[#060608] px-3 py-2 text-[13px] text-white placeholder:text-white/30 focus:outline-none focus:border-[#d76737]"
                  />
                  <div className="sm:col-span-8 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={item.url}
                      onChange={(e) =>
                        setLinkDrafts((prev) =>
                          prev.map((row) =>
                            row.id === item.id ? { ...row, url: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder="https://memernity.com"
                      className="flex-1 min-w-0 rounded-xl border border-white/[0.12] bg-[#060608] px-3 py-2 text-[13px] text-white placeholder:text-white/30 focus:outline-none focus:border-[#d76737]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setLinkDrafts((prev) => prev.filter((row) => row.id !== item.id))
                      }
                      aria-label="Удалить ссылку"
                      className="w-9 h-9 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-red-500/15 hover:border-red-500/40 text-white/55 hover:text-red-300 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Privacy & Scope */}
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-4 space-y-3.5">
          <div>
            <p className="text-[12px] font-medium text-white/65 mb-2">Видимость карточки</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="tag-visibility-public"
                onClick={() => setIsPublic(true)}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  isPublic
                    ? 'border-[#d76737] bg-[#d76737]/15 text-white'
                    : 'border-white/[0.12] bg-[#060608] text-white/60 hover:text-white'
                }`}
              >
                <Globe size={14} className={isPublic ? 'text-[#d76737]' : ''} />
                <span>Публичный</span>
              </button>
              <button
                type="button"
                data-testid="tag-visibility-private"
                onClick={() => {
                  setIsPublic(false)
                  setUsageScope('owner_only')
                }}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  !isPublic
                    ? 'border-[#d76737] bg-[#d76737]/15 text-white'
                    : 'border-white/[0.12] bg-[#060608] text-white/60 hover:text-white'
                }`}
              >
                <Lock size={14} className={!isPublic ? 'text-[#d76737]' : ''} />
                <span>Скрытый</span>
              </button>
            </div>
          </div>

          <div>
            <p className="text-[12px] font-medium text-white/65 mb-2">Кто может использовать тег</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="tag-scope-owner"
                onClick={() => setUsageScope('owner_only')}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  usageScope === 'owner_only' || !isPublic
                    ? 'border-[#d76737] bg-[#d76737]/15 text-white'
                    : 'border-white/[0.12] bg-[#060608] text-white/60 hover:text-white'
                }`}
              >
                <User size={14} className={usageScope === 'owner_only' || !isPublic ? 'text-[#d76737]' : ''} />
                <span>Только я</span>
              </button>
              <button
                type="button"
                data-testid="tag-scope-everyone"
                disabled={!isPublic}
                onClick={() => {
                  if (isPublic) setUsageScope('everyone')
                }}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  !isPublic
                    ? 'opacity-40 cursor-not-allowed border-white/[0.08] bg-[#060608] text-white/40'
                    : usageScope === 'everyone'
                      ? 'border-[#d76737] bg-[#d76737]/15 text-white cursor-pointer'
                      : 'border-white/[0.12] bg-[#060608] text-white/60 hover:text-white cursor-pointer'
                }`}
              >
                <Users size={14} className={usageScope === 'everyone' && isPublic ? 'text-[#d76737]' : ''} />
                <span>Все пользователи</span>
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-white/45">
              {!isPublic
                ? 'Скрытый тег отображается только тебе и не попадает в публичный поиск.'
                : usageScope === 'owner_only'
                  ? 'Другие видят твою красивую карточку, но не могут ставить этот #слаг в автокомплите.'
                  : 'Любой участник Winlog сможет вставлять этот #тег в свои дни.'}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-200 flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0 text-red-300" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="submit"
              data-testid="tag-editor-save"
              disabled={saving || uploadingAvatar}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black font-semibold text-[13px] px-5 py-2.5 min-h-[40px] transition-colors cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              <span>{isEditing ? 'Сохранить изменения' : 'Создать тег'}</span>
            </button>

            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] text-white text-[13px] font-medium px-4 py-2.5 min-h-[40px] transition-colors cursor-pointer"
              >
                Отмена
              </button>
            )}
          </div>

          {isEditing && onDeleted && (
            <button
              type="button"
              data-testid="tag-editor-delete"
              disabled={deleting}
              onClick={handleDelete}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-medium transition-colors cursor-pointer ${
                confirmDelete
                  ? 'border-red-500 bg-red-500 text-black font-semibold'
                  : 'border-white/[0.12] bg-transparent hover:border-red-500/50 hover:text-red-300 text-white/60'
              }`}
            >
              {deleting ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Trash2 size={13} />
              )}
              <span>{confirmDelete ? 'Точно удалить?' : 'Удалить'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live preview section */}
      {!compact && (
        <div className="space-y-3 pt-1">
          <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-4 space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-white/45">
              Предпросмотр в тексте
            </p>
            <div className="rounded-xl border border-white/[0.08] bg-[#060608] p-3.5 text-[14px] leading-relaxed text-white/90">
              <span>Сегодня закрыл задачу по </span>
              <span className="mx-[0.12em] inline-flex items-center gap-[0.32em] align-middle font-medium text-white">
                <TagAvatar
                  src={previewTag.avatarUrl}
                  displayName={previewTag.displayName}
                  size={19}
                  className="ring-1 ring-[#d76737]/70"
                />
                <span className="border-b-[1.5px] border-[#d76737] pb-[0.06em] leading-none">
                  {previewTag.displayName}
                </span>
              </span>
              <span> — продолжаем серию!</span>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-white/45 px-1">
              Карточка при наведении
            </p>
            <TagProjectCard
              cardId={`${formId}-preview-card`}
              tag={previewTag}
            />
          </div>
        </div>
      )}
    </form>
  )
}
