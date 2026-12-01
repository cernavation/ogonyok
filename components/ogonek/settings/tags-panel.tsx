'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ExternalLink,
  Globe,
  Hash,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Search,
  User,
  Users,
} from 'lucide-react'
import { TagAvatar } from '@/components/ui/inline-mention'
import { playClick } from '@/lib/ogonek/sound'
import { safeHref } from '@/lib/ogonek/safe-url'
import type { WinlogTag } from '@/lib/ogonek/tags'
import { fetchTagsAutocomplete, TAGS_UPDATED_EVENT } from '@/lib/ogonek/tags-client'
import type { OgonekProfile, ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { TagEditorForm } from '../tags/tag-editor-form'

type Props = {
  profile: OgonekProfile
  soundEnabled?: boolean
  onNavigate?: (view: ViewId, targetUserId?: string | null, opts?: Record<string, unknown>) => void
  onNotify?: (msg: string) => void
}

export function TagsPanel({ profile, soundEnabled = true, onNavigate, onNotify }: Props) {
  const { currentUser, state } = useOgonekStore()
  const viewerId = currentUser?.id || state.auth?.activeAccountId || null
  const viewerUsername = currentUser?.username || profile.username || null

  const [tags, setTags] = useState<WinlogTag[]>([])
  const [loading, setLoading] = useState(true)
  const [filterText, setFilterText] = useState('')
  const [editorMode, setEditorMode] = useState<'list' | 'create' | 'edit'>('list')
  const [editingTag, setEditingTag] = useState<WinlogTag | null>(null)

  const loadMyTags = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchTagsAutocomplete('')
      setTags(res.myTags)
    } catch {
      setTags([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMyTags()
  }, [loadMyTags, viewerId])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onUpdated = () => {
      void loadMyTags()
    }
    window.addEventListener(TAGS_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(TAGS_UPDATED_EVENT, onUpdated)
  }, [loadMyTags])

  const filteredTags = useMemo(() => {
    const q = filterText.trim().toLowerCase().replace(/^#+/, '')
    if (!q) return tags
    return tags.filter(
      (t) =>
        t.slugNormalized.includes(q) ||
        t.displayName.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.location.toLowerCase().includes(q),
    )
  }, [tags, filterText])

  const openTagInExplore = (slug: string) => {
    playClick(soundEnabled)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ogonek:navigate-view', {
          detail: {
            view: 'explore',
            exploreQuery: `#${slug}`,
            exploreTab: 'posts',
          },
        }),
      )
      return
    }
    onNavigate?.('explore')
  }

  if (editorMode !== 'list') {
    return (
      <div className="p-4 sm:p-5 space-y-4 bg-[#060608] text-white">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              setEditorMode('list')
              setEditingTag(null)
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#0d0d11] hover:bg-white/[0.08] px-3.5 py-2 text-[13px] font-medium text-white/85 transition-colors cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>К списку тегов</span>
          </button>
          <span className="text-[13px] font-semibold text-white/60">
            {editorMode === 'edit' && editingTag
              ? `Редактирование #${editingTag.slug}`
              : 'Новый #тег или проект'}
          </span>
        </div>

        <TagEditorForm
          initialTag={editorMode === 'edit' ? editingTag : null}
          viewerId={viewerId}
          viewerUsername={viewerUsername}
          onSaved={(saved) => {
            setTags((prev) => {
              const filtered = prev.filter((t) => t.id !== saved.id)
              return [saved, ...filtered]
            })
            onNotify?.(
              editorMode === 'edit'
                ? `Тег #${saved.slug} обновлён`
                : `Тег #${saved.slug} создан`,
            )
            setEditorMode('list')
            setEditingTag(null)
          }}
          onDeleted={(deleted) => {
            setTags((prev) => prev.filter((t) => t.id !== deleted.id))
            onNotify?.(`Тег #${deleted.slug} удалён`)
            setEditorMode('list')
            setEditingTag(null)
          }}
          onCancel={() => {
            setEditorMode('list')
            setEditingTag(null)
          }}
        />
      </div>
    )
  }

  return (
    <div data-testid="settings-tags-panel" className="p-4 sm:p-5 space-y-4 bg-[#060608] text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold text-white flex items-center gap-2">
            <Hash size={16} className="text-[#d76737]" />
            <span>Твои #теги и карточки проектов</span>
          </h3>
          <p className="text-[12px] text-white/55 mt-0.5 leading-snug">
            Вставляй <span className="text-[#d76737] font-medium">#слаг</span> в записях — при наведении откроется карточка с логотипом, описанием и ссылками.
          </p>
        </div>

        <button
          type="button"
          data-testid="settings-create-tag-btn"
          onClick={() => {
            playClick(soundEnabled)
            setEditingTag(null)
            setEditorMode('create')
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black font-semibold text-[13px] px-4 py-2 min-h-[38px] transition-colors cursor-pointer shrink-0"
        >
          <Plus size={15} />
          <span>Создать тег</span>
        </button>
      </div>

      {tags.length > 2 && (
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40 pointer-events-none"
          />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Фильтр по названию, #слагу или описанию…"
            className="w-full rounded-xl border border-white/[0.12] bg-[#0d0d11] pl-9 pr-3 py-2 text-[13px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#d76737]"
          />
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-6 flex items-center justify-center gap-2 text-[13px] text-white/55">
          <Loader2 size={16} className="animate-spin text-[#d76737]" />
          <span>Загружаем теги…</span>
        </div>
      ) : filteredTags.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.1] bg-[#0d0d11] p-6 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-full bg-[#d76737]/15 border border-[#d76737]/30 flex items-center justify-center mx-auto text-[#d76737]">
            <Hash size={18} />
          </div>
          <p className="text-[14px] font-semibold text-white">
            {tags.length === 0 ? 'Пока нет созданных тегов' : 'Ничего не найдено'}
          </p>
          <p className="text-[12px] text-white/50 max-w-sm mx-auto">
            {tags.length === 0
              ? 'Создай карточку своего проекта, зала или привычки (например #memernity) — и используй её в любой записи.'
              : 'Попробуй другой запрос для фильтрации.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredTags.map((tag) => {
            const safeLinks = (tag.links || [])
              .map((l) => ({ label: l.label, href: safeHref(l.url) }))
              .filter((l): l is { label: string; href: string } => Boolean(l.href))

            return (
              <div
                key={tag.id}
                data-testid={`settings-tag-item-${tag.slugNormalized}`}
                className="rounded-2xl border border-white/[0.12] bg-[#0d0d11] p-4 flex flex-col gap-3 hover:border-white/[0.2] transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <TagAvatar
                      src={tag.avatarUrl}
                      displayName={tag.displayName}
                      size={44}
                      className="ring-1 ring-white/15"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <p className="truncate font-semibold text-[15px] text-white">
                          {tag.displayName}
                        </p>
                        <span className="text-[12px] font-medium text-[#d76737]">
                          #{tag.slug}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5">
                          {tag.isPublic ? (
                            <>
                              <Globe size={10} className="text-emerald-400" />
                              <span>Публичный</span>
                            </>
                          ) : (
                            <>
                              <Lock size={10} className="text-white/55" />
                              <span>Скрытый</span>
                            </>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5">
                          {tag.usageScope === 'everyone' ? (
                            <>
                              <Users size={10} className="text-[#d76737]" />
                              <span>Все пользователи</span>
                            </>
                          ) : (
                            <>
                              <User size={10} className="text-white/55" />
                              <span>Только я</span>
                            </>
                          )}
                        </span>
                        <span className="tabular-nums text-white/40">
                          · Использован {tag.usageCount} раз
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openTagInExplore(tag.slug)}
                      className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.1] px-3 py-1.5 text-[12px] font-medium text-white/80 transition-colors cursor-pointer"
                    >
                      <span>Записи</span>
                      <ArrowUpRight size={12} />
                    </button>
                    <button
                      type="button"
                      data-testid={`settings-edit-tag-${tag.slugNormalized}`}
                      onClick={() => {
                        playClick(soundEnabled)
                        setEditingTag(tag)
                        setEditorMode('edit')
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] hover:bg-[#d76737] hover:text-black text-white px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      <Pencil size={12} />
                      <span>Изменить</span>
                    </button>
                  </div>
                </div>

                {tag.location?.trim() && (
                  <p className="text-[12px] text-white/55 inline-flex items-center gap-1.5">
                    <MapPin size={12} className="text-white/40 shrink-0" />
                    <span className="truncate">{tag.location.trim()}</span>
                  </p>
                )}

                {tag.description?.trim() && (
                  <p className="text-[13px] text-white/75 leading-relaxed break-words">
                    {tag.description.trim()}
                  </p>
                )}

                {safeLinks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {safeLinks.map((link, i) => (
                      <a
                        key={`${link.href}-${i}`}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#060608] hover:border-[#d76737]/50 px-2.5 py-1 text-[12px] text-white/80 transition-colors"
                      >
                        <span className="truncate max-w-[160px]">{link.label}</span>
                        <ExternalLink size={10} className="text-white/45 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
