'use client'

import { ArrowLeft, Check, Crown, Lock, Pencil, Pin, Plus, Search, Tag, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { EVIDENCE_CATEGORIES } from '@/lib/ogonek/data'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { EvidenceItem, ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { normalizeTier } from '@/lib/ogonek/permissions'

type Props = {
  evidenceItems?: EvidenceItem[]
  onNavigate: (view: ViewId) => void
  onTogglePin?: (id: string) => void
  onAddEvidence?: (item: Omit<EvidenceItem, 'id'>) => void
  onUpdateEvidence?: (id: string, patch: Partial<Omit<EvidenceItem, 'id'>>) => void
  onDeleteEvidence?: (id: string) => void
  onNotify?: (msg: string) => void
  soundEnabled?: boolean
}

const CUSTOM_TAGS_STORAGE_KEY = 'winlog.vault.customTags.v1'
const BUILTIN_CATEGORIES = EVIDENCE_CATEGORIES.filter((c) => c !== 'Все')

function sanitizeVaultTag(raw?: string | null): string {
  if (!raw) return ''
  const cleaned = raw.trim().replace(/^#+/, '').trim()
  if (!cleaned) return ''
  if (cleaned.toLowerCase() === 'memernity') return 'Работа'
  return cleaned
}

function getItemTags(item: EvidenceItem): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const pushTag = (raw?: string | null) => {
    const clean = sanitizeVaultTag(raw)
    if (!clean) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(clean)
  }
  pushTag(item.category)
  if (Array.isArray(item.tags)) {
    for (const tag of item.tags) pushTag(tag)
  }
  return out
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const cleanQuery = query.trim().replace(/^#+/, '')
  if (!cleanQuery) return <>{text}</>
  const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!escaped) return <>{text}</>
  const regex = new RegExp(`(${escaped})`, 'gi')
  const parts = text.split(regex)
  if (parts.length === 1) return <>{text}</>
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="rounded bg-[#d76737]/30 px-0.5 text-[#ffb48f] font-semibold"
          >
            {part}
          </mark>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        )
      )}
    </>
  )
}

export function VaultView({
  evidenceItems = [],
  onNavigate,
  onTogglePin,
  onAddEvidence,
  onUpdateEvidence,
  onDeleteEvidence,
  onNotify,
  soundEnabled = true,
}: Props) {
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('Все')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [customTags, setCustomTags] = useState<string[]>([])
  const [tagDraft, setTagDraft] = useState('')

  const { state } = useOgonekStore()
  const activeAccountId = state.auth?.activeAccountId

  const customTagsKey = `${CUSTOM_TAGS_STORAGE_KEY}.${activeAccountId || 'default'}`

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = window.localStorage.getItem(customTagsKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          const valid = parsed
            .map((t) => sanitizeVaultTag(typeof t === 'string' ? t : ''))
            .filter(
              (t): t is string =>
                Boolean(t) &&
                !BUILTIN_CATEGORIES.some((b) => b.toLowerCase() === t.toLowerCase()) &&
                t.toLowerCase() !== 'все'
            )
          setCustomTags(Array.from(new Set(valid)))
          return
        }
      }
    } catch {}
    setCustomTags([])
  }, [customTagsKey])

  const persistCustomTags = (next: string[]) => {
    setCustomTags(next)
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(customTagsKey, JSON.stringify(next))
    } catch {}
  }

  const formatDefaultDate = () =>
    new Date()
      .toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
      .toUpperCase()

  const [newTitle, setNewTitle] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [selectedFormTags, setSelectedFormTags] = useState<string[]>(['Характер'])
  const [newDate, setNewDate] = useState(formatDefaultDate)

  useEffect(() => {
    setSearch('')
    setSelectedCategory('Все')
    setIsFormOpen(false)
    setEditingId(null)
    setNewTitle('')
    setNewDescription('')
    setSelectedFormTags(['Характер'])
    setNewDate(formatDefaultDate())
    setTagDraft('')
  }, [activeAccountId])

  const username = state.profile?.username
  const isCerna = (username || '').toLowerCase() === 'cernavation'
  const effectiveTier = normalizeTier(
    state.profile?.subscription_tier,
    state.profile?.subscription_expires_at || (state.profile as any)?.subscription_valid_until,
    username
  )
  const isUltra = effectiveTier === 'ultra' || isCerna
  const isFree = !isUltra && effectiveTier === 'free'

  const handleUnlockVault = () => {
    playClick(soundEnabled)
    window.dispatchEvent(
      new CustomEvent('ogonek:open-upgrade', {
        detail: { feature: 'vault', requiredTier: 'ultra', force: true },
      })
    )
    onNotify?.('Полный сейф Evidence Vault доступен на тарифе Ultra')
  }

  // Merge built-in categories + persisted custom tags + any custom tags from existing items
  const allCustomTags = useMemo(() => {
    const map = new Map<string, string>()
    const add = (tag: string) => {
      const clean = sanitizeVaultTag(tag)
      if (!clean) return
      const key = clean.toLowerCase()
      if (key === 'все' || BUILTIN_CATEGORIES.some((b) => b.toLowerCase() === key)) return
      if (!map.has(key)) map.set(key, clean)
    }
    customTags.forEach(add)
    evidenceItems.forEach((item) => getItemTags(item).forEach(add))
    return Array.from(map.values())
  }, [customTags, evidenceItems])

  const allFilterTabs = useMemo(
    () => [...EVIDENCE_CATEGORIES, ...allCustomTags],
    [allCustomTags]
  )

  const selectableTags = useMemo(
    () => [...BUILTIN_CATEGORIES, ...allCustomTags],
    [allCustomTags]
  )

  const query = search.trim().toLowerCase()
  const normalizedQuery = query.replace(/^#+/, '')

  const filteredItems = useMemo(() => {
    return evidenceItems
      .filter((item) => {
        const itemTags = getItemTags(item)
        const matchesCategory =
          selectedCategory === 'Все' ||
          itemTags.some((t) => t.toLowerCase() === selectedCategory.toLowerCase())

        if (!matchesCategory) return false
        if (!normalizedQuery) return true

        const matchTitle = item.title.toLowerCase().includes(normalizedQuery)
        const matchDesc = item.description.toLowerCase().includes(normalizedQuery)
        const matchDate = item.date.toLowerCase().includes(normalizedQuery)
        const matchTags = itemTags.some((t) => t.toLowerCase().includes(normalizedQuery))
        return matchTitle || matchDesc || matchDate || matchTags
      })
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
  }, [evidenceItems, selectedCategory, normalizedQuery])

  const openCreateForm = () => {
    setEditingId(null)
    setNewTitle('')
    setNewDescription('')
    setNewDate(formatDefaultDate())
    setSelectedFormTags(
      selectedCategory !== 'Все' ? [selectedCategory] : ['Характер']
    )
    setTagDraft('')
    setIsFormOpen(true)
  }

  const openEditForm = (item: EvidenceItem) => {
    playClick(soundEnabled)
    const tags = getItemTags(item)
    setEditingId(item.id)
    setNewDate(item.date || formatDefaultDate())
    setNewTitle(item.title || '')
    setNewDescription(item.description || '')
    setSelectedFormTags(tags.length > 0 ? tags : ['Характер'])
    setTagDraft('')
    setIsFormOpen(true)
  }

  const closeForm = () => {
    setIsFormOpen(false)
    setEditingId(null)
    setTagDraft('')
  }

  const toggleFormTag = (tag: string) => {
    playClick(soundEnabled)
    setSelectedFormTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === tag.toLowerCase())
      if (exists) {
        if (prev.length === 1) return prev
        return prev.filter((t) => t.toLowerCase() !== tag.toLowerCase())
      }
      return [...prev, tag]
    })
  }

  const handleCreateCustomTag = () => {
    const clean = sanitizeVaultTag(tagDraft)
    if (!clean) return
    const existingBuiltin = BUILTIN_CATEGORIES.find(
      (b) => b.toLowerCase() === clean.toLowerCase()
    )
    if (existingBuiltin) {
      if (!selectedFormTags.some((t) => t.toLowerCase() === existingBuiltin.toLowerCase())) {
        setSelectedFormTags((prev) => [...prev, existingBuiltin])
      }
      setTagDraft('')
      return
    }
    const existingCustom = allCustomTags.find(
      (c) => c.toLowerCase() === clean.toLowerCase()
    )
    const finalTag = existingCustom || clean
    if (!existingCustom) {
      persistCustomTags([...customTags, finalTag])
    }
    if (!selectedFormTags.some((t) => t.toLowerCase() === finalTag.toLowerCase())) {
      setSelectedFormTags((prev) => [...prev, finalTag])
    }
    playClick(soundEnabled)
    setTagDraft('')
  }

  const handleDeleteCustomTag = (tagToDelete: string) => {
    playClick(soundEnabled)
    const lower = tagToDelete.toLowerCase()
    persistCustomTags(customTags.filter((t) => t.toLowerCase() !== lower))
    setSelectedFormTags((prev) => {
      const next = prev.filter((t) => t.toLowerCase() !== lower)
      return next.length > 0 ? next : ['Характер']
    })
    if (selectedCategory.toLowerCase() === lower) {
      setSelectedCategory('Все')
    }
    if (onUpdateEvidence) {
      evidenceItems.forEach((item) => {
        const currentTags = getItemTags(item)
        if (currentTags.some((t) => t.toLowerCase() === lower)) {
          const remaining = currentTags.filter((t) => t.toLowerCase() !== lower)
          onUpdateEvidence(item.id, {
            category: remaining[0] || 'Характер',
            tags: remaining.length > 0 ? remaining : ['Характер'],
          })
        }
      })
    }
    onNotify?.(`Тег «${tagToDelete}» удалён`)
  }

  const handleSaveFact = () => {
    if (!newTitle.trim()) {
      onNotify?.('Введите название факта силы')
      return
    }

    const cleanTags = Array.from(
      new Set(selectedFormTags.map((t) => sanitizeVaultTag(t)).filter(Boolean))
    )
    const finalTags = cleanTags.length > 0 ? cleanTags : ['Характер']
    const primaryCategory = finalTags[0]

    const payload = {
      title: newTitle.trim(),
      description:
        newDescription.trim() ||
        'Ты продолжил, когда было проще остановиться. Характер стал сильнее.',
      date: newDate.trim() || formatDefaultDate(),
      category: primaryCategory,
      tags: finalTags,
      pinned: true,
    }

    if (editingId && onUpdateEvidence) {
      onUpdateEvidence(editingId, {
        title: payload.title,
        description: payload.description,
        date: payload.date,
        category: payload.category,
        tags: payload.tags,
      })
      playSuccess(soundEnabled)
      onNotify?.('Факт силы обновлён')
    } else if (onAddEvidence) {
      onAddEvidence(payload)
      playSuccess(soundEnabled)
      onNotify?.('Факт силы добавлен в Evidence Vault')
    }

    setNewTitle('')
    setNewDescription('')
    closeForm()
  }

  return (
    <div className="view-vault min-h-screen pb-24 overflow-x-clip">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-3 bg-[var(--bg)]/90 backdrop-blur-md border-b border-[var(--line)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
            onClick={() => onNavigate('home')}
            aria-label="Вернуться на главную"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--text)] truncate">
              Evidence Vault
            </h1>
            <p className="text-[13px] text-[var(--muted)] font-normal truncate">
              {evidenceItems.length} фактов силы
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            if (isFormOpen) closeForm()
            else openCreateForm()
          }}
          className="min-h-[36px] px-3.5 sm:px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text)] text-[13px] font-extrabold inline-flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
          data-testid="vault-add-btn"
        >
          {isFormOpen ? <X size={15} /> : <Plus size={15} />}
          <span>{isFormOpen ? 'Отмена' : 'Добавить факт'}</span>
        </button>
      </header>

      {/* Search Pill + Category & Tag Pills */}
      <div className="p-4 border-b border-[var(--line)] flex flex-col gap-3">
        <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-[var(--bg-elev)] border border-[var(--line)] focus-within:border-[var(--accent)] transition-colors">
          <Search size={16} className="text-[var(--text-2)] flex-none" />
          <input
            type="text"
            inputMode="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по тексту и тегам..."
            aria-label="Поиск по доказательствам и тегам"
            data-testid="vault-search-input"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[15px] sm:text-[14px] text-[var(--text)] placeholder:text-[var(--text-2)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="w-7 h-7 min-w-[28px] rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
              aria-label="Очистить поиск"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5" role="tablist">
          {allFilterTabs.map((cat) => {
            const active = selectedCategory.toLowerCase() === cat.toLowerCase()
            const isCustom = !EVIDENCE_CATEGORIES.some(
              (b) => b.toLowerCase() === cat.toLowerCase()
            )
            return (
              <div
                key={cat}
                className={`inline-flex items-center rounded-full shrink-0 border transition-colors overflow-hidden ${
                  active
                    ? 'bg-[var(--text)] text-[var(--bg)] border-transparent'
                    : 'bg-[var(--bg-elev)] text-[var(--text-2)] border-[var(--border)]'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  onClick={() => {
                    playClick(soundEnabled)
                    setSelectedCategory(cat)
                  }}
                  className={`min-h-[34px] py-1 text-[13px] font-bold whitespace-nowrap transition-colors ${
                    isCustom ? 'pl-3.5 pr-1.5' : 'px-3.5'
                  } ${active ? 'text-[var(--bg)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'}`}
                  aria-pressed={active}
                >
                  {isCustom ? `#${cat}` : cat}
                </button>
                {isCustom && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomTag(cat)}
                    aria-label={`Удалить тег ${cat}`}
                    title={`Удалить тег «${cat}»`}
                    className={`pr-2.5 pl-1 py-1 inline-flex items-center justify-center transition-colors ${
                      active
                        ? 'text-[var(--bg)]/70 hover:text-[var(--bg)]'
                        : 'text-[var(--text-2)] hover:text-red-400'
                    }`}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Add / Edit Fact Form */}
      {isFormOpen && (
        <div
          className="p-4 m-4 rounded-2xl bg-[var(--bg-elev)] border border-[var(--border)] flex flex-col gap-3"
          data-testid="vault-fact-form"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-extrabold text-[var(--accent)]">
              {editingId ? '✎ Редактировать факт силы' : '✦ Новый факт силы'}
            </span>
            <span className="text-[11px] text-[var(--text-3)]">
              Сохраняется в сейфе
            </span>
          </div>

          <div>
            <label className="text-[11px] text-[var(--text-2)] font-semibold block mb-1">
              Дата победы
            </label>
            <input
              type="text"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] text-[14px] outline-none focus:border-[var(--accent)]"
              aria-label="Дата победы"
            />
          </div>

          {/* Categories & Custom Tags Selector */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] text-[var(--text-2)] font-semibold flex items-center gap-1.5">
              <Tag size={12} className="text-[#d76737]" />
              <span>Категория и теги</span>
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {selectableTags.map((tag) => {
                const isSelected = selectedFormTags.some(
                  (t) => t.toLowerCase() === tag.toLowerCase()
                )
                const isCustom = !BUILTIN_CATEGORIES.some(
                  (b) => b.toLowerCase() === tag.toLowerCase()
                )
                return (
                  <div
                    key={tag}
                    className={`inline-flex items-center rounded-full border transition-colors overflow-hidden ${
                      isSelected
                        ? 'bg-[#d76737] text-black border-[#d76737]'
                        : 'bg-[var(--bg)] text-[var(--text-2)] border-[var(--border)] hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFormTag(tag)}
                      className={`py-1 text-[13px] font-bold whitespace-nowrap transition-colors ${
                        isCustom ? 'pl-3 pr-1.5' : 'px-3'
                      }`}
                      aria-pressed={isSelected}
                    >
                      {isCustom ? `#${tag}` : tag}
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomTag(tag)}
                        aria-label={`Удалить свой тег ${tag}`}
                        className={`pr-2.5 pl-1 py-1 inline-flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'text-black/75 hover:text-black'
                            : 'text-[var(--text-2)] hover:text-red-400'
                        }`}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleCreateCustomTag()
                  }
                }}
                placeholder="Новый свой тег (например: Бизнес)"
                aria-label="Новый свой тег"
                data-testid="vault-custom-tag-input"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] text-[14px] outline-none focus:border-[var(--accent)] placeholder:text-[var(--text-2)]"
              />
              <button
                type="button"
                onClick={handleCreateCustomTag}
                disabled={!tagDraft.trim()}
                data-testid="vault-custom-tag-add-btn"
                className="px-3.5 py-2 rounded-xl border border-white/[0.14] bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-[13px] font-bold text-white whitespace-nowrap shrink-0 transition-colors"
              >
                + Тег
              </button>
            </div>
          </div>

          <div>
            <label className="text-[11px] text-[var(--text-2)] font-semibold block mb-1">
              Что ты совершил? (Факт)
            </label>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Например: Проехал 130 км, хотя хотел остановиться"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] text-[15px] sm:text-[13px] outline-none focus:border-[var(--accent)]"
              aria-label="Название факта силы"
            />
          </div>

          <div>
            <label className="text-[11px] text-[var(--text-2)] font-semibold block mb-1">
              Цитата преодоления (почему это доказывает силу)
            </label>
            <textarea
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              rows={2}
              placeholder="Ты продолжил, когда было проще сдаться..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] text-[15px] sm:text-[13px] outline-none focus:border-[var(--accent)] resize-none"
              aria-label="Цитата преодоления"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeForm}
              className="px-3.5 py-1.5 rounded-full text-[13px] font-bold text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleSaveFact}
              data-testid="vault-save-fact-btn"
              className="px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text)] text-[13px] font-extrabold inline-flex items-center gap-1.5 transition-colors"
            >
              <Check size={14} /> {editingId ? 'Сохранить изменения' : 'Сохранить факт'}
            </button>
          </div>
        </div>
      )}

      {/* Flat List like X Feed */}
      {filteredItems.length > 0 ? (
        <div className="divide-y divide-[var(--border)]">
          {filteredItems.map((item, idx) => {
            const isPinned = Boolean(item.pinned)
            const isItemLocked = isFree && idx > 0
            const tags = getItemTags(item)
            return (
              <article
                key={item.id || item.title}
                className={`px-4 py-3.5 hover:bg-[var(--bg-hover)] transition-colors relative ${
                  isItemLocked ? 'select-none' : ''
                }`}
                data-testid={`vault-item-${item.id}`}
              >
                {isItemLocked && (
                  <div
                    onClick={handleUnlockVault}
                    className="absolute inset-0 bg-black/50 backdrop-blur-[2.5px] flex items-center justify-center p-3 cursor-pointer z-10 hover:bg-black/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--surface2,#202327)] border border-[var(--line,#2f3336)] shadow-lg text-xs font-bold text-[var(--text,#e7e9ea)]">
                      <Lock size={13} className="text-amber-400" />
                      <span>Разблокировать в Ultra</span>
                    </div>
                  </div>
                )}
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span className="text-[13px] font-bold text-[var(--text-2)] uppercase tracking-wider">
                      <HighlightMatch text={item.date} query={normalizedQuery} />
                    </span>
                    {tags.map((tag) => {
                      const isBuiltin = BUILTIN_CATEGORIES.some(
                        (b) => b.toLowerCase() === tag.toLowerCase()
                      )
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            playClick(soundEnabled)
                            setSelectedCategory(tag)
                          }}
                          className="text-[13px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-elev)] border border-[var(--border)] text-[var(--text-2)] hover:text-white hover:border-white/25 transition-colors"
                        >
                          {isBuiltin ? '' : '#'}
                          <HighlightMatch text={tag} query={normalizedQuery} />
                        </button>
                      )
                    })}
                    {isPinned && (
                      <span className="text-[13px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--text)] dark:text-[var(--accent)]">
                        Закреплено
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onUpdateEvidence && (
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        title="Редактировать факт силы и теги"
                        aria-label="Редактировать факт силы"
                        className="w-9 h-9 min-w-[34px] min-h-[34px] rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-white hover:bg-white/[0.08] transition-colors"
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        playClick(soundEnabled)
                        if (onTogglePin) onTogglePin(item.id)
                      }}
                      title={isPinned ? 'Открепить факт силы' : 'Закрепить факт силы'}
                      aria-label={isPinned ? 'Открепить факт силы' : 'Закрепить факт силы'}
                      className="w-9 h-9 min-w-[34px] min-h-[34px] rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
                    >
                      <Pin
                        size={15}
                        fill={isPinned ? 'currentColor' : 'none'}
                        className={isPinned ? 'text-[var(--accent)]' : ''}
                      />
                    </button>
                    {onDeleteEvidence && (
                      <button
                        type="button"
                        onClick={() => {
                          playClick(soundEnabled)
                          onDeleteEvidence(item.id)
                          onNotify?.('Факт силы удалён')
                        }}
                        title="Удалить факт силы"
                        aria-label="Удалить факт силы"
                        className="w-9 h-9 min-w-[34px] min-h-[34px] rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
                <h2 className="text-[15px] font-bold text-[var(--text)] leading-snug break-words">
                  <HighlightMatch text={item.title} query={normalizedQuery} />
                </h2>
                <p className="text-[14px] text-[var(--text-2)] leading-normal mt-1 break-words">
                  <HighlightMatch text={item.description} query={normalizedQuery} />
                </p>
              </article>
            )
          })}

          {isFree && (
            <div
              id="vault-free-upgrade-banner"
              className="m-4 p-4 rounded-2xl bg-[var(--surface2,#202327)] border border-[var(--line,#2f3336)] flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                  <Crown size={16} />
                </div>
                <div>
                  <h4 className="font-bold text-[var(--text,#e7e9ea)]">Неограниченный Evidence Vault</h4>
                  <p className="text-[var(--muted,#71767b)] mt-0.5">Доступен на тарифе Основатель Ultra</p>
                </div>
              </div>
              <button
                type="button"
                id="vault-unlock-btn"
                onClick={handleUnlockVault}
                className="px-3.5 py-1.5 rounded-full bg-amber-500 hover:bg-amber-600 text-black font-extrabold text-xs transition-colors shrink-0 shadow-sm"
              >
                Разблокировать
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Empty State */
        <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
          <div className="w-12 h-12 rounded-full bg-[var(--bg-elev)] border border-[var(--border)] flex items-center justify-center text-[var(--text-2)] mb-3">
            <Pin size={20} className="rotate-45" />
          </div>
          <p className="text-[16px] font-bold text-[var(--text)] mb-3">
            {query ? 'Ничего не найдено' : 'В Evidence Vault пока пусто'}
          </p>
          <button
            type="button"
            onClick={() => {
              if (query) setSearch('')
              else openCreateForm()
            }}
            className="h-9 px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text)] text-[14px] font-extrabold transition-colors inline-flex items-center gap-1.5"
          >
            <Plus size={16} />
            <span>{query ? 'Сбросить поиск' : 'Добавить факт силы'}</span>
          </button>
        </div>
      )}
    </div>
  )
}
