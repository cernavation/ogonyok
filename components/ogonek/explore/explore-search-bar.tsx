'use client'

import { Clock, Hash, Search, Sparkles, User as UserIcon, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { playClick } from '@/lib/ogonek/sound'
import {
  SMART_TOPICS,
  resolveSearchExpansion,
  type SmartTopicId,
} from '@/lib/ogonek/smart-search'
import type { ExplorePersonItem, ExploreTopicSummary } from '@/lib/server/explore-search'
import { UserAvatar } from '../ui'

export type QuickScenario = {
  id: 'top9' | 'milestones' | 'photo' | 'sport' | 'business'
  label: string
}

export const QUICK_SEARCH_SCENARIOS: readonly QuickScenario[] = [
  { id: 'top9', label: '🔥 Топ 9–10★' },
  { id: 'milestones', label: '🏆 Вехи и сотые дни' },
  { id: 'photo', label: '📸 С фото' },
  { id: 'sport', label: '💪 Про спорт' },
  { id: 'business', label: '🚀 Про бизнес' },
]

type Props = {
  value: string
  onChange: (value: string) => void
  onCommit: (value: string) => void
  onPickTopic: (topicId: SmartTopicId) => void
  onPickUser: (id: string, isMe?: boolean) => void
  onPickScenario: (id: QuickScenario['id']) => void
  topics?: ExploreTopicSummary[]
  suggestedUsers?: ExplorePersonItem[]
  recentSearches: string[]
  onRemoveRecent: (query: string) => void
  onClearRecent: () => void
  activeScenarios?: Partial<Record<QuickScenario['id'], boolean>>
  soundEnabled?: boolean
}

export function ExploreSearchBar({
  value,
  onChange,
  onCommit,
  onPickTopic,
  onPickUser,
  onPickScenario,
  topics = [],
  suggestedUsers = [],
  recentSearches,
  onRemoveRecent,
  onClearRecent,
  activeScenarios = {},
  soundEnabled = true,
}: Props) {
  const [focused, setFocused] = useState(false)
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
        return byId.get(id) ?? { ...meta, count: 0 }
      })
      .slice(0, 4)
  }, [hasQuery, expansion, topics])

  const topUsers = useMemo(() => {
    if (!hasQuery) return []
    return suggestedUsers.slice(0, 4)
  }, [hasQuery, suggestedUsers])

  const showDropdown =
    focused &&
    (hasQuery
      ? matchingTopics.length > 0 || topUsers.length > 0
      : trimmedRecent.length > 0)

  useEffect(() => {
    if (!focused) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setFocused(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [focused])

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
    <div className="flex flex-col gap-3 min-w-0" ref={wrapRef}>
      {/* Строка поиска в стиле Apple Spotlight × X Pure Black */}
      <div className="relative z-20">
        <div
          className={`flex items-center gap-2.5 rounded-full px-4 h-12 bg-[#0a0a0d] border transition-colors ${
            focused ? 'border-[#d76737] bg-[#0d0d12]' : 'border-white/[0.08] hover:border-white/[0.16]'
          }`}
        >
          <Search size={18} className="text-white/45 shrink-0" aria-hidden="true" />
          <input
            type="text"
            inputMode="search"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => setFocused(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commit(value)
                setFocused(false)
              }
              if (e.key === 'Escape') setFocused(false)
            }}
            placeholder="Поиск по темам, записям, #Спорт или @нику..."
            aria-label="Умный глобальный поиск по Winlog"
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
              <X size={15} />
            </button>
          )}
        </div>

        {/* Выпадающая панель подсказок или недавних поисков */}
        {showDropdown && (
          <div
            role="listbox"
            aria-label="Подсказки поиска"
            className="absolute left-0 right-0 top-[calc(100%+8px)] max-h-[380px] overflow-y-auto rounded-2xl bg-[#0a0a0d] border border-white/[0.1] p-2 shadow-2xl"
          >
            {hasQuery ? (
              <div className="flex flex-col gap-1">
                {matchingTopics.length > 0 && (
                  <div className="py-1">
                    <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                      <Sparkles size={12} className="text-[#d76737]" />
                      <span>Темы и синонимы</span>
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
                        className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-3 text-left transition-colors cursor-pointer"
                      >
                        <span className="w-8 h-8 rounded-lg bg-white/[0.05] flex items-center justify-center text-base shrink-0">
                          {topic.emoji}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-white truncate">
                            {topic.tag}
                          </span>
                          <span className="block text-[11px] text-white/50 truncate">
                            {topic.count} доступных записей · {topic.description}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {topUsers.length > 0 && (
                  <div className="py-1 border-t border-white/[0.06]">
                    <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                      <UserIcon size={12} />
                      <span>Участники</span>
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
                        className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-3 text-left transition-colors cursor-pointer"
                      >
                        <UserAvatar
                          avatarUrl={user.avatarUrl}
                          avatarColor={user.avatarColor || '#d76737'}
                          displayName={user.displayName}
                          username={user.username}
                          size={32}
                          bordered={false}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-white truncate">
                            {user.displayName}
                          </span>
                          <span className="block text-[11px] text-white/50 truncate">
                            @{user.username}
                            {!user.streakHidden && user.streak > 0 ? ` · 🔥 ${user.streak}` : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div>
                <div className="px-3 py-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-white/45">
                  <span className="flex items-center gap-1.5">
                    <Clock size={12} />
                    <span>Недавние поиски</span>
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
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left text-[13px] text-white cursor-pointer"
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

      {/* Быстрые чипы-сценарии */}
      <div
        className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible pb-0.5 min-w-0"
        aria-label="Быстрые сценарии поиска"
      >
        {QUICK_SEARCH_SCENARIOS.map((sc) => {
          const isActive = Boolean(activeScenarios[sc.id])
          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                onPickScenario(sc.id)
              }}
              className={`px-3 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#d76737] text-black border-[#d76737] font-bold'
                  : 'bg-[#0a0a0d] text-white/80 border-white/[0.08] hover:border-white/20 hover:text-white'
              }`}
            >
              {sc.label}
            </button>
          )
        })}
      </div>

      {/* Недавние поиски (компактно видны и при пустой строке, если есть история) */}
      {!hasQuery && trimmedRecent.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px]">
          <span className="text-white/40 flex items-center gap-1 shrink-0">
            <Hash size={11} /> Недавние:
          </span>
          {trimmedRecent.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                playClick(soundEnabled)
                onChange(item)
                onCommit(item)
              }}
              className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white/75 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              playClick(soundEnabled)
              onClearRecent()
            }}
            className="text-white/45 hover:text-[#d76737] px-1.5 py-1 shrink-0 cursor-pointer"
          >
            Очистить
          </button>
        </div>
      )}
    </div>
  )
}
