'use client'

import {
  ArrowLeft,
  Check,
  ChevronRight,
  Crown,
  Heart,
  Lock,
  Pencil,
  Pin,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { normalizeTier } from '@/lib/ogonek/permissions'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { Day, EvidenceItem, ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import {
  VAULT_FILTERS,
  VAULT_SORT_OPTIONS,
  buildVaultEntries,
  filterAndSortVaultEntries,
  findMatchedGratitude,
  pickRandomStrongProof,
  selectHallOfFame,
  type VaultEntry,
  type VaultFilterId,
  type VaultSortId,
} from '@/lib/ogonek/vault-2'
import { richTextToPlainText } from '@/lib/ogonek/rich-text'
import { DayDetailModal } from '../analytics/day-detail-modal'
import { RichTextContent } from '../rich-text-content'
import { Lightbox } from '../lightbox'
import { HallOfFame, RandomProofModal, VaultPhotoThumb } from '../vault'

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

const PAGE_SIZE = 24
const BUILTIN_CATEGORIES = ['Сомнения', 'Спорт', 'Работа', 'Учёба', 'Характер']

function formatTodayRu(): string {
  return new Date()
    .toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    .toUpperCase()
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
  const { state } = useOgonekStore()
  const activeAccountId = state.auth?.activeAccountId

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<VaultFilterId>('all')
  const [sort, setSort] = useState<VaultSortId>('newest')
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  const [isAdding, setIsAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [randomProof, setRandomProof] = useState<VaultEntry | null>(null)
  const [openedDay, setOpenedDay] = useState<Day | null>(null)
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)

  // Manual add/edit form state
  const [newTitle, setNewTitle] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newCategory, setNewCategory] = useState<string>('Сомнения')
  const [newTagsInput, setNewTagsInput] = useState('')
  const [newDate, setNewDate] = useState(formatTodayRu)

  useEffect(() => {
    setSearch('')
    setFilter('all')
    setSort('newest')
    setVisibleLimit(PAGE_SIZE)
    setIsAdding(false)
    setEditingId(null)
    setRandomProof(null)
    setOpenedDay(null)
    setNewTitle('')
    setNewDescription('')
    setNewCategory('Сомнения')
    setNewTagsInput('')
    setNewDate(formatTodayRu())
  }, [activeAccountId])

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE)
  }, [search, filter, sort])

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

  const daysList = state.days ?? []

  const allEntries = useMemo(
    () => buildVaultEntries(daysList, evidenceItems),
    [daysList, evidenceItems]
  )

  const hallOfFame = useMemo(() => selectHallOfFame(allEntries, 3), [allEntries])

  const filteredEntries = useMemo(
    () => filterAndSortVaultEntries(allEntries, { query: search, filter, sort }),
    [allEntries, search, filter, sort]
  )

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleLimit),
    [filteredEntries, visibleLimit]
  )

  const filterCounts = useMemo(() => {
    let top = 0
    let photos = 0
    let milestones = 0
    for (const e of allEntries) {
      if (e.score !== null && e.score >= 9) top += 1
      if (e.photos.length > 0) photos += 1
      if (e.isMilestone) milestones += 1
    }
    return { all: allEntries.length, top, photos, milestones }
  }, [allEntries])

  const handleOpenDay = (dayId: number) => {
    const match = daysList.find((d) => d.id === dayId)
    if (match) {
      playClick(soundEnabled)
      setOpenedDay(match)
    }
  }

  const handleOpenRandomProof = () => {
    playClick(soundEnabled)
    const picked = pickRandomStrongProof(allEntries, randomProof?.id ?? null)
    if (!picked) {
      onNotify?.('Добавь хотя бы одну запись, чтобы открыть случайное доказательство')
      return
    }
    setRandomProof(picked)
  }

  const openCreateForm = () => {
    setEditingId(null)
    setNewTitle('')
    setNewDescription('')
    setNewCategory('Сомнения')
    setNewTagsInput('')
    setNewDate(formatTodayRu())
    setIsAdding(true)
  }

  const openEditForm = (entry: VaultEntry) => {
    const manualRaw = evidenceItems.find((m) => m.id === entry.id)
    const cat = manualRaw?.category || entry.category || 'Сомнения'
    const extraTags = (manualRaw?.tags || entry.tags)
      .filter((t) => t.toLowerCase() !== cat.toLowerCase())
      .map((t) => `#${t}`)
      .join(' ')
    playClick(soundEnabled)
    setEditingId(entry.id)
    setNewTitle(manualRaw?.title || entry.text)
    setNewDescription(manualRaw?.description || entry.description || '')
    setNewCategory(cat)
    setNewTagsInput(extraTags)
    setNewDate(manualRaw?.date || entry.dateLabel || formatTodayRu())
    setIsAdding(true)
  }

  const handleSaveFact = () => {
    if (!newTitle.trim()) {
      onNotify?.('Введите название факта силы')
      return
    }

    const parsedExtraTags = newTagsInput
      .split(/[,\s]+/)
      .map((t) => t.trim().replace(/^#+/, ''))
      .filter(Boolean)
    const finalTags = Array.from(new Set([newCategory, ...parsedExtraTags]))

    const payload = {
      title: newTitle.trim(),
      description:
        newDescription.trim() ||
        'Ты продолжил, когда было проще остановиться. Характер стал сильнее.',
      date: newDate.trim() || formatTodayRu(),
      category: newCategory,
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
    setNewTagsInput('')
    setEditingId(null)
    setIsAdding(false)
  }

  const isNewUserArchive = daysList.length <= 1 && allEntries.length <= 5
  const hasFiltersActive = Boolean(search.trim()) || filter !== 'all'

  return (
    <div className="view-vault min-h-screen bg-black pb-24">
      {/* Sticky Pure Black Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-3 bg-black/90 backdrop-blur-md border-b border-white/[0.11]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            className="w-9 h-9 min-w-[36px] min-h-[36px] -ml-1 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
            onClick={() => {
              playClick(soundEnabled)
              onNavigate('home')
            }}
            aria-label="Вернуться на главную"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="text-[18px] sm:text-[20px] font-bold tracking-tight text-white truncate leading-tight">
              Evidence Vault
            </h1>
            <p className="text-[13px] text-white/60 truncate tabular-nums">
              {allEntries.length} фактов
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playClick(soundEnabled)
            if (isAdding) {
              setIsAdding(false)
              setEditingId(null)
            } else {
              openCreateForm()
            }
          }}
          className="min-h-[36px] px-3.5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
        >
          {isAdding ? <X size={15} /> : <Plus size={15} />}
          <span>{isAdding ? 'Отмена' : 'Добавить факт'}</span>
        </button>
      </header>

      <div className="p-4 sm:p-5 flex flex-col gap-4 max-w-full">
        {/* 1. Hall of Fame (Top 3 Strongest Victories) */}
        <HallOfFame items={hallOfFame} onOpenDay={handleOpenDay} />

        {/* 2. Random Proof Spotlight Button + Search & Filter Toolbar */}
        <section
          className="rounded-2xl bg-[#060608] border border-white/[0.11] p-3.5 flex flex-col gap-3"
          aria-label="Поиск и фильтры Evidence Vault"
        >
          {/* Random Proof CTA */}
          <button
            type="button"
            data-testid="vault-random-proof-btn"
            onClick={handleOpenRandomProof}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#d76737]/12 hover:bg-[#d76737]/20 border border-[#d76737]/35 flex items-center justify-between gap-3 text-left transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-[#d76737] text-black flex items-center justify-center shrink-0">
                <Shuffle size={15} />
              </span>
              <div className="min-w-0">
                <span className="block text-[14px] font-bold text-white leading-tight truncate">
                  Случайное доказательство
                </span>
                <span className="block text-[13px] text-white/65 truncate">
                  Напомни, на что я способен
                </span>
              </div>
            </div>
            <ChevronRight size={16} className="text-[#d76737] shrink-0" />
          </button>

          {/* Search Input */}
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-black border border-white/[0.12] focus-within:border-[#d76737]/80 transition-colors">
            <Search size={16} className="text-white/55 flex-none" />
            <input
              type="search"
              data-testid="vault-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск гордостей, благодарностей и #тегов..."
              aria-label="Поиск по доказательствам"
              className="flex-1 bg-transparent border-0 outline-none text-[14px] text-white placeholder:text-white/50 min-w-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="w-7 h-7 min-w-[28px] rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors"
                aria-label="Очистить поиск"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Фильтры доказательств">
            {VAULT_FILTERS.map((f) => {
              const active = filter === f.id
              const count = filterCounts[f.id]
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  data-testid={`vault-filter-${f.id}`}
                  aria-selected={active}
                  onClick={() => {
                    playClick(soundEnabled)
                    setFilter(f.id)
                  }}
                  className={`min-h-[34px] px-3 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#d76737] text-black'
                      : 'bg-[#0a0a0c] text-white/70 hover:text-white border border-white/[0.12]'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className={`tabular-nums ${active ? 'text-black/75' : 'text-white/45'}`}>
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Sort Pills */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.08]"
            role="group"
            aria-label="Сортировка доказательств"
          >
            <span className="text-[13px] text-white/60">Сортировка:</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {VAULT_SORT_OPTIONS.map((opt) => {
                const active = sort === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`vault-sort-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => {
                      playClick(soundEnabled)
                      setSort(opt.id)
                    }}
                    className={`min-h-[32px] px-3 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-black font-semibold'
                        : 'bg-black text-white/65 hover:text-white border border-white/[0.1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Compact Add / Edit Form (manual facts) */}
        {isAdding && (
          <div className="p-4 rounded-2xl bg-[#060608] border border-white/[0.14] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-bold text-white">
                {editingId ? 'Редактировать факт силы' : 'Новый факт силы'}
              </span>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="text-[13px] px-3 py-1.5 rounded-full bg-black border border-white/[0.14] text-white font-semibold outline-none focus:border-[#d76737]"
                aria-label="Категория победы"
              >
                {BUILTIN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[13px] text-white/65 font-medium block mb-1">
                Что ты совершил?
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Например: Проехал 130 км, хотя хотел остановиться"
                className="w-full px-3 py-2 rounded-xl bg-black border border-white/[0.14] text-white text-[14px] outline-none focus:border-[#d76737]"
                aria-label="Название факта силы"
              />
            </div>

            <div>
              <label className="text-[13px] text-white/65 font-medium block mb-1">
                Почему это доказывает силу
              </label>
              <textarea
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                rows={2}
                placeholder="Ты продолжил, когда было проще сдаться..."
                className="w-full px-3 py-2 rounded-xl bg-black border border-white/[0.14] text-white text-[13px] outline-none focus:border-[#d76737] resize-none"
                aria-label="Цитата преодоления"
              />
            </div>

            <div>
              <label className="text-[13px] text-white/65 font-medium flex items-center gap-1.5 mb-1">
                <Tag size={13} className="text-[#d76737]" />
                <span>Теги (необязательно)</span>
              </label>
              <input
                type="text"
                value={newTagsInput}
                onChange={(e) => setNewTagsInput(e.target.value)}
                placeholder="#дисциплина #фокус"
                className="w-full px-3 py-2 rounded-xl bg-black border border-white/[0.14] text-white text-[13px] outline-none focus:border-[#d76737]"
                aria-label="Дополнительные теги"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false)
                  setEditingId(null)
                }}
                className="min-h-[36px] px-4 rounded-full text-[13px] font-semibold text-white/65 hover:text-white hover:bg-white/[0.08] transition-colors"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSaveFact}
                className="min-h-[36px] px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Check size={14} /> {editingId ? 'Обновить' : 'Сохранить факт'}
              </button>
            </div>
          </div>
        )}

        {/* 3. Evidence Feed / Grid */}
        {visibleEntries.length > 0 ? (
          <div className="flex flex-col gap-3">
            {visibleEntries.map((item, idx) => {
              const isItemLocked = isFree && idx > 0
              const matchedGrat = search.trim() ? findMatchedGratitude(item, search) : null
              const isTopScore = item.score !== null && item.score >= 9
              const extraTags = item.tags.filter(
                (t) => !item.category || t.toLowerCase() !== item.category.toLowerCase()
              )

              return (
                <article
                  key={item.id}
                  data-testid="vault-entry-card"
                  className={`relative rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex flex-col gap-2.5 transition-colors hover:border-white/[0.2] ${
                    isItemLocked ? 'select-none' : ''
                  }`}
                >
                  {isItemLocked && (
                    <div
                      onClick={handleUnlockVault}
                      className="absolute inset-0 rounded-2xl bg-black/65 backdrop-blur-[3px] flex items-center justify-center p-3 cursor-pointer z-10 hover:bg-black/75 transition-colors"
                    >
                      <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0a0a0c] border border-white/[0.14] shadow-lg text-[13px] font-semibold text-white">
                        <Lock size={14} className="text-[#d76737]" />
                        <span>Разблокировать в Ultra</span>
                      </div>
                    </div>
                  )}

                  {/* Top metadata row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-[13px] font-medium text-white/60">
                        {item.dateLabel}
                      </span>
                      {item.dayId !== null && (
                        <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-white/85 text-[13px] font-semibold tabular-nums">
                          День #{item.dayId}
                        </span>
                      )}
                      {item.score !== null && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[13px] font-bold tabular-nums ${
                            isTopScore
                              ? 'bg-[#d76737]/15 border border-[#d76737]/40 text-[#d76737]'
                              : 'bg-white/[0.06] border border-white/[0.1] text-white'
                          }`}
                        >
                          ★ {item.score.toFixed(1)}
                        </span>
                      )}
                      {item.isMilestone && (
                        <span className="px-2 py-0.5 rounded-full bg-[#d76737] text-black text-[13px] font-bold">
                          Веха
                        </span>
                      )}
                      {item.category && (
                        <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-white/75 text-[13px]">
                          {item.category}
                        </span>
                      )}
                      {extraTags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            playClick(soundEnabled)
                            setSearch(`#${tag}`)
                          }}
                          className="px-2 py-0.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.1] text-white/70 hover:text-white text-[13px] transition-colors"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>

                    {/* Actions for manual items or day shortcut */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.source === 'manual' && (
                        <>
                          {onUpdateEvidence && (
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              aria-label="Редактировать факт силы"
                              className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors"
                            >
                              <Pencil size={15} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              playClick(soundEnabled)
                              onTogglePin?.(item.id)
                            }}
                            aria-label={item.pinned ? 'Открепить факт силы' : 'Закрепить факт силы'}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-[#d76737] hover:bg-white/[0.08] transition-colors"
                          >
                            <Pin
                              size={15}
                              fill={item.pinned ? 'currentColor' : 'none'}
                              className={item.pinned ? 'text-[#d76737]' : ''}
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
                              aria-label="Удалить факт силы"
                              className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </>
                      )}

                      {item.dayId !== null && (
                        <button
                          type="button"
                          data-testid="vault-to-day-btn"
                          onClick={() => handleOpenDay(item.dayId!)}
                          className="min-h-[34px] px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-white text-[13px] font-semibold inline-flex items-center gap-1 transition-colors"
                        >
                          <span>К дню</span>
                          <ChevronRight size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Main pride text */}
                  <div className="text-[15px] font-medium text-white leading-relaxed break-words w-full min-w-0">
                    {isItemLocked ? (
                      richTextToPlainText(item.text)
                    ) : (
                      <RichTextContent
                        text={item.text}
                        highlightQuery={search}
                        onImageClick={(src) => setLightboxSrc(src)}
                      />
                    )}
                  </div>

                  {item.description && (
                    <div className="text-[14px] text-white/65 leading-normal break-words w-full min-w-0">
                      {isItemLocked ? (
                        richTextToPlainText(item.description)
                      ) : (
                        <RichTextContent
                          text={item.description}
                          highlightQuery={search}
                          onImageClick={(src) => setLightboxSrc(src)}
                        />
                      )}
                    </div>
                  )}

                  {/* Gratitude match snippet when searching */}
                  {matchedGrat && (
                    <div className="rounded-xl bg-black border border-white/[0.08] px-3 py-2 flex items-start gap-2 text-[13px] text-white/75">
                      <Heart size={14} className="text-rose-400 fill-rose-400 shrink-0 mt-0.5" />
                      <div className="break-words min-w-0 flex-1">
                        {isItemLocked ? (
                          richTextToPlainText(matchedGrat)
                        ) : (
                          <RichTextContent
                            text={matchedGrat}
                            highlightQuery={search}
                            onImageClick={(src) => setLightboxSrc(src)}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Attached photos (open fullscreen lightbox on click) */}
                  {item.photos.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                      {item.photos.map((photoRef, photoIdx) => (
                        <VaultPhotoThumb
                          key={`${item.id}-ph-${photoIdx}`}
                          source={photoRef}
                          alt={item.text}
                          onOpen={(resolvedUrl) => setLightboxSrc(resolvedUrl)}
                          className="h-28 sm:h-32 w-full"
                        />
                      ))}
                    </div>
                  )}
                </article>
              )
            })}

            {filteredEntries.length > visibleLimit && (
              <button
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  setVisibleLimit((prev) => prev + PAGE_SIZE)
                }}
                className="min-h-[42px] w-full rounded-full bg-[#0a0a0c] hover:bg-white/[0.06] border border-white/[0.12] text-white text-[14px] font-semibold transition-colors"
              >
                Показать ещё ({filteredEntries.length - visibleLimit})
              </button>
            )}

            {/* Gentle onboarding helper for users with only 1 day / early archive */}
            {isNewUserArchive && !hasFiltersActive && (
              <div
                data-testid="vault-new-user-hint"
                className="rounded-2xl bg-[#060608] border border-white/[0.11] p-4 flex items-start gap-3"
              >
                <Sparkles size={18} className="text-[#d76737] shrink-0 mt-0.5" />
                <div className="text-[13px] leading-relaxed text-white/70">
                  <strong className="text-white font-semibold block mb-0.5">
                    Как наполняется Хранилище
                  </strong>
                  Все твои гордости с высокими оценками (9–10★), прикреплённые фото и юбилейные вехи
                  каждые 50 и 100 дней автоматически собираются сюда как факты твоей силы.
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Empty State: filter empty OR brand new user with 0 entries */
          <div
            data-testid="vault-empty-state"
            className="rounded-2xl bg-[#060608] border border-white/[0.11] px-5 py-12 text-center flex flex-col items-center gap-3"
          >
            <div className="w-12 h-12 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#d76737]">
              <Sparkles size={20} />
            </div>
            <h2 className="text-[17px] font-bold text-white">
              {hasFiltersActive
                ? 'По этому фильтру пока пусто'
                : 'Твоё Хранилище доказательств готово'}
            </h2>
            <p className="text-[14px] text-white/65 max-w-md leading-relaxed">
              {hasFiltersActive
                ? 'Попробуй изменить поисковый запрос или переключить фильтр на «Все».'
                : 'Записи с высокими оценками (8–10★), фотографии побед и вехи каждые 50/100 дней автоматически собираются в Evidence Vault.'}
            </p>
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                if (hasFiltersActive) {
                  setSearch('')
                  setFilter('all')
                } else {
                  openCreateForm()
                }
              }}
              className="mt-1 min-h-[40px] px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[14px] font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              {hasFiltersActive ? (
                <span>Сбросить фильтры</span>
              ) : (
                <>
                  <Plus size={16} />
                  <span>Добавить факт силы</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Free tier banner (preserves Step 12 E2E contract #vault-unlock-btn) */}
        {isFree && (
          <div
            id="vault-free-upgrade-banner"
            className="p-4 rounded-2xl bg-[#060608] border border-white/[0.11] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#d76737]/15 text-[#d76737] flex items-center justify-center shrink-0">
                <Crown size={16} />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-[14px] text-white truncate">
                  Неограниченный Evidence Vault
                </h4>
                <p className="text-[13px] text-white/60 mt-0.5 truncate">
                  Доступен на тарифе Основатель Ultra
                </p>
              </div>
            </div>
            <button
              type="button"
              id="vault-unlock-btn"
              onClick={handleUnlockVault}
              className="min-h-[36px] px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black font-semibold text-[13px] transition-colors shrink-0"
            >
              Разблокировать
            </button>
          </div>
        )}
      </div>

      {/* Random Proof Modal */}
      {randomProof && (
        <RandomProofModal
          entry={randomProof}
          canReroll={allEntries.length > 1}
          onReroll={handleOpenRandomProof}
          onOpenDay={handleOpenDay}
          onOpenPhoto={(resolvedUrl) => setLightboxSrc(resolvedUrl)}
          onClose={() => setRandomProof(null)}
        />
      )}

      {/* Day Detail Modal */}
      {openedDay && (
        <DayDetailModal
          day={openedDay}
          onClose={() => setOpenedDay(null)}
          onOpenPhoto={(src) => setLightboxSrc(src)}
        />
      )}

      {/* Fullscreen Lightbox */}
      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
    </div>
  )
}
