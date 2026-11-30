'use client'

import { Check, Clock, Search, SlidersHorizontal, Sparkles, User as UserIcon, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { playClick } from '@/lib/ogonek/sound'
import {
  SMART_TOPICS,
  resolveSearchExpansion,
  type SmartTopicId,
} from '@/lib/ogonek/smart-search'
import type {
  ExplorePersonItem,
  ExploreSort,
  ExploreTopicSummary,
  ExploreUiScope,
} from '@/lib/server/explore-search'
import { UserAvatar } from '../ui'

export type ExploreFilterState = {
  scope: ExploreUiScope
  minScore9: boolean
  hasPhoto: boolean
  milestonesOnly: boolean
  sort: ExploreSort
}

type Props = {
  value: string
  onChange: (value: string) => void
  onCommit: (value: string) => void
  onPickTopic: (topicId: SmartTopicId) => void
  onPickUser: (id: string, isMe?: boolean) => void
  filters: ExploreFilterState
  onChangeFilters: (patch: Partial<ExploreFilterState>) => void
  onResetFilters: () => void
  hasActiveFilters: boolean
  topics?: ExploreTopicSummary[]
  suggestedUsers?: ExplorePersonItem[]
  recentSearches: string[]
  onRemoveRecent: (query: string) => void
  onClearRecent: () => void
  soundEnabled?: boolean
}

const SCOPE_OPTIONS: Array<{ id: ExploreUiScope; label: string }> = [
  { id: 'community', label: 'Сообщество (без моих)' },
  { id: 'all', label: 'Все' },
  { id: 'friends', label: 'Только друзья' },
  { id: 'mine', label: 'Только мои' },
]

export function ExploreSearchBar({
  value,
  onChange,
  onCommit,
  onPickTopic,
  onPickUser,
  filters,
  onChangeFilters,
  onResetFilters,
  hasActiveFilters,
  topics = [],
  suggestedUsers = [],
  recentSearches,
  onRemoveRecent,
  onClearRecent,
  soundEnabled = true,
}: Props) {
  const [focused, setFocused] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  const hasQuery = value.trim().length > 0
  const trimmedRecent = recentSearches.slice(0, 5)
  const expansion = useMemo(() => resolveSearchExpansion(value), [value])

  const matchingTopics = useMemo(() => {
    if (!hasQuery) return []
    const norm = expansion.normalizedQuery
    const byId = new Map(topics.map((t) => [t.id, t]))
    const matchedIds = new Set<SmartTopicId>(expansion.matchedTopics.map((t) => t.id))
    for (const topic of SMART_TOPICS) {
      if (
        topic.label.toLowerCase().replace(/ё/g, 'е').includes(norm) ||
        topic.tag.toLowerCase().replace(/ё/g, 'е').includes(norm)
      ) {
        matchedIds.add(topic.id)
      }
    }
    return Array.from(matchedIds)
      .map((id) => {
        const meta = SMART_TOPICS.find((t) => t.id === id)!
        return byId.get(id) ?? { ...meta, shortTag: meta.tag, count: 0 }
      })
      .slice(0, 3)
  }, [hasQuery, expansion, topics])

  const topUsers = useMemo(() => {
    if (!hasQuery) return []
    return suggestedUsers.slice(0, 4)
  }, [hasQuery, suggestedUsers])

  const showSuggestions =
    focused &&
    !filtersOpen &&
    (hasQuery ? matchingTopics.length > 0 || topUsers.length > 0 : trimmedRecent.length > 0)

  useEffect(() => {
    if (!focused && !filtersOpen) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setFocused(false)
        setFiltersOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFocused(false)
        setFiltersOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [focused, filtersOpen])

  const pick = (fn: () => void) => {
    playClick(soundEnabled)
    fn()
    setFocused(false)
  }

  const commit = (query: string) => {
    const clean = query.trim()
    if (clean) onCommit(clean)
  }

  return (
    <div className="relative z-30 min-w-0" ref={wrapRef}>
      {/* Единственная строка поиска + кнопка «Фильтры» */}
      <div
        className={`flex items-center gap-2 rounded-full pl-4 pr-2 h-11 bg-[#0a0a0d] border transition-colors ${
          focused || filtersOpen
            ? 'border-[#d76737] bg-[#0c0c10]'
            : 'border-white/[0.08] hover:border-white/[0.16]'
        }`}
      >
        <Search size={17} className="text-white/45 shrink-0" aria-hidden="true" />
        <input
          type="text"
          inputMode="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => {
            setFocused(true)
            setFiltersOpen(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit(value)
              setFocused(false)
            }
          }}
          placeholder="Поиск по людям, @нику или темам..."
          aria-label="Поиск по людям, @нику или темам"
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] text-white placeholder:text-white/40"
        />

        {hasQuery && (
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              onChange('')
            }}
            aria-label="Очистить поиск"
            className="w-7 h-7 rounded-full flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.12] text-white/65 hover:text-white shrink-0 cursor-pointer transition-colors"
          >
            <X size={14} />
          </button>
        )}

        <button
          type="button"
          data-testid="explore-filters-btn"
          aria-label="Фильтры"
          aria-expanded={filtersOpen}
          onClick={() => {
            playClick(soundEnabled)
            setFocused(false)
            setFiltersOpen((prev) => !prev)
          }}
          className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
            filtersOpen
              ? 'bg-[#d76737] text-black'
              : hasActiveFilters
                ? 'bg-white/[0.08] text-white hover:bg-white/[0.14]'
                : 'text-white/60 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <SlidersHorizontal size={15} />
          {hasActiveFilters && !filtersOpen && (
            <span
              data-testid="explore-filters-dot"
              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#d76737]"
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {/* Выпадающий поповер «Фильтры» */}
      {filtersOpen && (
        <div
          data-testid="explore-filters-popover"
          role="dialog"
          aria-label="Фильтры поиска"
          className="absolute right-0 left-0 sm:left-auto sm:w-[360px] top-[calc(100%+8px)] rounded-2xl bg-[#0a0a0d] border border-white/[0.12] p-4 shadow-2xl flex flex-col gap-4 z-40"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-bold text-white">Фильтры записей</span>
            <button
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                onResetFilters()
              }}
              className="text-xs font-semibold text-[#d76737] hover:underline cursor-pointer"
            >
              Сбросить
            </button>
          </div>

          {/* Чьи записи */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-white/45">
              Чьи записи
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {SCOPE_OPTIONS.map((opt) => {
                const active = filters.scope === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`filter-scope-${opt.id}`}
                    onClick={() => {
                      playClick(soundEnabled)
                      onChangeFilters({ scope: opt.id })
                    }}
                    className={`px-2.5 py-2 rounded-xl text-[12px] font-semibold text-left border transition-colors cursor-pointer truncate ${
                      active
                        ? 'bg-[#d76737] text-black border-[#d76737] font-bold'
                        : 'bg-[#060608] text-white/75 border-white/[0.08] hover:border-white/20 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Отбор */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-white/45">
              Отбор
            </span>
            <div className="flex flex-col gap-1.5">
              {(
                [
                  { key: 'minScore9', label: 'Топ 9–10★', active: filters.minScore9 },
                  { key: 'hasPhoto', label: 'С фото', active: filters.hasPhoto },
                  { key: 'milestonesOnly', label: 'Только вехи (сотые дни)', active: filters.milestonesOnly },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  data-testid={`filter-toggle-${item.key}`}
                  onClick={() => {
                    playClick(soundEnabled)
                    onChangeFilters({ [item.key]: !item.active })
                  }}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#060608] border border-white/[0.08] hover:border-white/20 text-[12px] text-white/85 cursor-pointer"
                >
                  <span>{item.label}</span>
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                      item.active
                        ? 'bg-[#d76737] border-[#d76737] text-black'
                        : 'border-white/25 bg-transparent'
                    }`}
                  >
                    {item.active && <Check size={11} strokeWidth={3} />}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Сортировка */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-white/45">
              Сортировка
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'recent', label: 'Свежие' },
                  { id: 'top', label: 'Сильные' },
                ] as Array<{ id: ExploreSort; label: string }>
              ).map((s) => {
                const active = filters.sort === s.id
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      onChangeFilters({ sort: s.id })
                    }}
                    className={`py-1.5 rounded-xl text-[12px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#d76737] text-black border-[#d76737]'
                        : 'bg-[#060608] text-white/75 border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              setFiltersOpen(false)
            }}
            className="w-full h-9 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 transition-colors cursor-pointer"
          >
            Готово
          </button>
        </div>
      )}

      {/* Подсказки поиска / Недавние */}
      {showSuggestions && (
        <div
          role="listbox"
          aria-label="Подсказки поиска"
          className="absolute left-0 right-0 top-[calc(100%+8px)] max-h-[320px] overflow-y-auto rounded-2xl bg-[#0a0a0d] border border-white/[0.1] p-2 shadow-2xl z-30"
        >
          {hasQuery ? (
            <div className="flex flex-col gap-1">
              {matchingTopics.length > 0 && (
                <div className="py-1">
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                    <Sparkles size={11} className="text-[#d76737]" />
                    <span>Темы</span>
                  </div>
                  {matchingTopics.map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() =>
                        pick(() => {
                          commit(topic.tag)
                          onPickTopic(topic.id)
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      <span className="text-sm shrink-0">{topic.emoji}</span>
                      <span className="text-[13px] font-bold text-white truncate">
                        {topic.shortTag}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {topUsers.length > 0 && (
                <div className="py-1 border-t border-white/[0.06]">
                  <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                    <UserIcon size={11} />
                    <span>Люди</span>
                  </div>
                  {topUsers.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() =>
                        pick(() => {
                          commit(user.displayName || user.username)
                          onPickUser(user.id, user.isMe)
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      <UserAvatar
                        avatarUrl={user.avatarUrl}
                        avatarColor={user.avatarColor || '#d76737'}
                        displayName={user.displayName}
                        username={user.username}
                        size={30}
                        bordered={false}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-bold text-white truncate">
                          {user.displayName}
                        </span>
                        <span className="block text-[11px] text-white/50 truncate">
                          @{user.username}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="px-3 py-1 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-white/45">
                <span className="flex items-center gap-1.5">
                  <Clock size={11} />
                  <span>Недавние</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playClick(soundEnabled)
                    onClearRecent()
                  }}
                  className="text-[#d76737] hover:underline normal-case tracking-normal font-semibold cursor-pointer"
                >
                  Очистить
                </button>
              </div>
              {trimmedRecent.map((item) => (
                <div key={item} className="flex items-center gap-1 px-1">
                  <button
                    type="button"
                    onClick={() =>
                      pick(() => {
                        onChange(item)
                        onCommit(item)
                      })
                    }
                    className="flex-1 min-w-0 px-2.5 py-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2 text-left text-[13px] text-white cursor-pointer"
                  >
                    <Clock size={13} className="text-white/40 shrink-0" />
                    <span className="truncate">{item}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      onRemoveRecent(item)
                    }}
                    aria-label={`Удалить «${item}»`}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.08] cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
