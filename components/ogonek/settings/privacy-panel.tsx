'use client'

import React, { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react'
import {
  BadgeCheck,
  Flame,
  Globe,
  Lock,
  MessageSquare,
  Radio,
  Search,
  Trophy,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { getBlockedProfiles, type BlockedProfile } from '@/lib/supabase/api'
import { InviteLinkCard } from '../friends/invite-link-card'
import type { InteractionAudience, PrivacySettings, VisibilityLevel } from '@/lib/ogonek/types'

type Props = {
  onNotify: (message: string) => void
}

type AudienceSegmentProps<T extends string> = {
  title: string
  description: string
  icon: ComponentType<{ size?: number; className?: string }>
  value: T
  options: { id: T; label: string }[]
  onChange: (next: T) => void
}

function AudienceSegment<T extends string>({
  title,
  description,
  icon: Icon,
  value,
  options,
  onChange,
}: AudienceSegmentProps<T>) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div>
        <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
          <Icon size={15} className="text-[#d76737] shrink-0" />
          <span>{title}</span>
        </h3>
        <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">{description}</p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {options.map((opt) => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`min-h-[38px] px-2.5 py-2 rounded-xl border text-[12px] font-bold transition-all text-center cursor-pointer ${
                active
                  ? 'bg-[#d76737] border-[#d76737] text-black'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

type ToggleKey =
  | 'showStreakPublicly'
  | 'showDifficultyLevelPublicly'
  | 'showBadgesPublicly'

const TOGGLES: {
  key: ToggleKey
  icon: ComponentType<{ size?: number; className?: string }>
  label: string
  hint: string
}[] = [
  {
    key: 'showStreakPublicly',
    icon: Flame,
    label: 'Показывать стрик публично',
    hint: 'Другие пользователи видят длину твоей серии в профиле',
  },
  {
    key: 'showDifficultyLevelPublicly',
    icon: Flame,
    label: 'Показывать свой уровень сложности',
    hint: 'Дневной темп (1–5) отображается в твоей визитке',
  },
  {
    key: 'showBadgesPublicly',
    icon: BadgeCheck,
    label: 'Показывать верифицированные бейджи',
    hint: 'Значки и подтверждённые достижения видны в профиле',
  },
]

const AUDIENCE_3: { id: InteractionAudience; label: string }[] = [
  { id: 'everyone', label: 'Все' },
  { id: 'friends', label: 'Только друзья' },
  { id: 'nobody', label: 'Никто' },
]

const LEADERBOARD_OPTIONS: { id: InteractionAudience; label: string }[] = [
  { id: 'everyone', label: 'Все' },
  { id: 'friends', label: 'Только друзья' },
  { id: 'nobody', label: 'Скрыть меня из рейтинга' },
]

const DAY_VISIBILITY_OPTIONS: { id: VisibilityLevel; label: string; icon: ComponentType<{ size?: number; className?: string }> }[] = [
  { id: 'private', label: 'Лично', icon: Lock },
  { id: 'friends', label: 'Друзьям', icon: Users },
  { id: 'group', label: 'Группе', icon: Users },
  { id: 'public', label: 'Публично', icon: Globe },
]

export function PrivacyPanel({ onNotify }: Props) {
  const { state, updatePrivacy } = useOgonekStore()
  const privacy = state.privacy
  const soundEnabled = state.soundEnabled

  const [blockedUsers, setBlockedUsers] = useState<BlockedProfile[]>([])
  const [loadingBlocked, setLoadingBlocked] = useState(true)
  const [unblockingId, setUnblockingId] = useState<string | null>(null)

  const userGroups = useMemo(() => {
    return Object.values(state.chatThreads || {})
      .filter((t) => Boolean(t.groupMeta))
      .map((t) => t.groupMeta!)
  }, [state.chatThreads])

  const loadBlocked = useCallback(async () => {
    setLoadingBlocked(true)
    try {
      const res = await getBlockedProfiles()
      setBlockedUsers(res.profiles ?? [])
    } catch {
      setBlockedUsers([])
    } finally {
      setLoadingBlocked(false)
    }
  }, [])

  useEffect(() => {
    void loadBlocked()
  }, [loadBlocked])

  const handleUnblock = async (user: BlockedProfile) => {
    setUnblockingId(user.id)
    playClick(soundEnabled)
    try {
      const res = await fetch('/api/friends/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId: user.id, action: 'unblock' }),
      })
      if (res.ok) {
        setBlockedUsers((prev) => prev.filter((b) => b.id !== user.id))
        playSuccess(soundEnabled)
        onNotify(`Пользователь @${user.username} разблокирован`)
      } else {
        onNotify('Не удалось разблокировать пользователя')
      }
    } catch {
      onNotify('Ошибка соединения при разблокировке')
    } finally {
      setUnblockingId(null)
    }
  }

  const currentSearchPolicy: InteractionAudience =
    privacy.whoCanFind || (privacy.isHiddenFromSearch ? 'nobody' : 'everyone')

  const currentLeaderboardPolicy: InteractionAudience =
    privacy.showInLeaderboard || (privacy.hideFromLeaderboards ? 'nobody' : 'everyone')

  const currentMessagesPolicy: InteractionAudience =
    privacy.allowMessagesFrom || privacy.whoCanMessage || 'everyone'

  const currentGroupsPolicy: InteractionAudience =
    privacy.allowGroupInvitesFrom || 'friends'

  const currentOnlinePolicy: InteractionAudience =
    privacy.whoCanSeeOnline || 'friends'

  const currentDayVis: VisibilityLevel = privacy.defaultDayVisibility || 'public'

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-4">
      {/* Персональная ссылка-приглашение в друзья */}
      <InviteLinkCard onNotify={onNotify} soundEnabled={soundEnabled} />

      {/* 1. Поиск */}
      <AudienceSegment
        title="Кто может находить меня в поиске"
        description="При выборе «Никто» профиль полностью скрывается из глобального поиска"
        icon={Search}
        value={currentSearchPolicy}
        options={AUDIENCE_3}
        onChange={(next) => {
          playClick(soundEnabled)
          updatePrivacy({
            whoCanFind: next,
            isHiddenFromSearch: next === 'nobody',
            searchableByUsername: next !== 'nobody',
          })
          onNotify(
            next === 'nobody'
              ? 'Профиль скрыт из поиска'
              : next === 'friends'
              ? 'В поиске вас видят только друзья'
              : 'Профиль открыт для поиска'
          )
        }}
      />

      {/* 2. Рейтинг */}
      <AudienceSegment
        title="Участие в рейтинге"
        description="Управляй видимостью своего результата и стрика в таблице лидеров"
        icon={Trophy}
        value={currentLeaderboardPolicy}
        options={LEADERBOARD_OPTIONS}
        onChange={(next) => {
          playClick(soundEnabled)
          updatePrivacy({
            showInLeaderboard: next,
            hideFromLeaderboards: next === 'nobody',
          })
          onNotify(
            next === 'nobody'
              ? 'Ты скрыт из рейтинга'
              : next === 'friends'
              ? 'В рейтинге тебя видят только друзья'
              : 'Ты участвуешь в общем рейтинге'
          )
        }}
      />

      {/* 3. Личные сообщения */}
      <AudienceSegment
        title="Кто может писать мне сообщения"
        description="При ограничении незнакомцы не смогут отправлять тебе личные сообщения"
        icon={MessageSquare}
        value={currentMessagesPolicy}
        options={AUDIENCE_3}
        onChange={(next) => {
          playClick(soundEnabled)
          updatePrivacy({
            allowMessagesFrom: next,
            whoCanMessage: next,
            chatPolicy: next,
          })
          onNotify(`Личные сообщения: ${next === 'everyone' ? 'Все' : next === 'friends' ? 'Только друзья' : 'Никто'}`)
        }}
      />

      {/* 4. Приглашения в группы */}
      <AudienceSegment
        title="Кто может добавлять меня в группы"
        description="Контролируй, кто может приглашать тебя в совместные групповые чаты"
        icon={Users}
        value={currentGroupsPolicy}
        options={AUDIENCE_3}
        onChange={(next) => {
          playClick(soundEnabled)
          updatePrivacy({ allowGroupInvitesFrom: next })
          onNotify(`Добавление в группы: ${next === 'everyone' ? 'Все' : next === 'friends' ? 'Только друзья' : 'Никто'}`)
        }}
      />

      {/* 5. Статус «в сети» */}
      <AudienceSegment
        title="Кто видит мой статус «в сети»"
        description="При выборе «Никто» твой онлайн-статус и время входа не транслируются"
        icon={Radio}
        value={currentOnlinePolicy}
        options={AUDIENCE_3}
        onChange={(next) => {
          playClick(soundEnabled)
          updatePrivacy({ whoCanSeeOnline: next })
          onNotify(`Статус «в сети»: ${next === 'everyone' ? 'Все' : next === 'friends' ? 'Только друзья' : 'Никто'}`)
        }}
      />

      {/* 6. Приватность новых записей по умолчанию */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div>
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Lock size={15} className="text-[#d76737] shrink-0" />
            <span>Приватность новых записей по умолчанию</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
            Автоматически подставляется при открытии окна новой записи дня
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {DAY_VISIBILITY_OPTIONS.map((opt) => {
            const Icon = opt.icon
            const active = currentDayVis === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  playClick(soundEnabled)
                  updatePrivacy({
                    defaultDayVisibility: opt.id,
                    defaultGroupId:
                      opt.id === 'group'
                        ? privacy.defaultGroupId || userGroups[0]?.id || null
                        : null,
                  })
                  onNotify(`Аудитория новых записей: ${opt.label}`)
                }}
                className={`min-h-[38px] px-3 py-2 rounded-xl border text-[12px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-[#d76737] border-[#d76737] text-black'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Icon size={13} />
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>

        {currentDayVis === 'group' && (
          <div className="pt-1">
            {userGroups.length > 0 ? (
              <select
                value={privacy.defaultGroupId || userGroups[0]?.id || ''}
                onChange={(e) => {
                  playClick(soundEnabled)
                  updatePrivacy({ defaultGroupId: e.target.value || null })
                  onNotify('Группа по умолчанию обновлена')
                }}
                className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none focus:border-[#d76737]"
              >
                {userGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.avatarEmoji || '👥'} {g.title}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-[11px] text-[var(--text-secondary)]">
                У тебя пока нет групп — создай первую в разделе «Чаты», чтобы выбирать её по умолчанию.
              </p>
            )}
          </div>
        )}
      </div>

      {/* 7. Видимость элементов профиля (чистые flex-строки без наложений) */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 divide-y divide-[var(--border-subtle)]">
        {TOGGLES.map((item) => {
          const Icon = item.icon
          const checked = Boolean(privacy[item.key])
          return (
            <div
              key={item.key}
              className="py-3 gap-4 flex items-center justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Icon size={14} className="text-[#d76737] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </div>
                <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                  {item.hint}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={item.label}
                onClick={() => {
                  const next = !checked
                  playClick(soundEnabled)
                  updatePrivacy({ [item.key]: next } as Partial<PrivacySettings>)
                  onNotify(next ? `${item.label}: включено` : `${item.label}: выключено`)
                }}
                className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
                  checked ? 'bg-[#d76737]' : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full transition-transform ${
                    checked ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[var(--text-secondary)]'
                  }`}
                />
              </button>
            </div>
          )
        })}
      </div>

      {/* 8. Список заблокированных пользователей */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div>
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <UserX size={15} className="text-rose-500 shrink-0" />
            <span>Заблокированные пользователи</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Заблокированные пользователи не могут писать тебе и находить твой профиль в поиске
          </p>
        </div>

        {loadingBlocked ? (
          <div className="py-3 text-center text-xs text-[var(--text-secondary)]">Загрузка списка…</div>
        ) : blockedUsers.length === 0 ? (
          <div className="py-4 px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-center">
            <UserCheck size={18} className="mx-auto text-[var(--text-secondary)] mb-1" />
            <p className="text-xs font-medium text-[var(--text-primary)]">Чёрный список пуст</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {blockedUsers.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[#d76737] text-black flex items-center justify-center font-bold text-xs uppercase shrink-0">
                    {(b.display_name || b.username).slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--text-primary)] truncate">{b.display_name}</p>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">@{b.username}</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={unblockingId === b.id}
                  onClick={() => handleUnblock(b)}
                  className="px-3 py-1 rounded-full text-xs font-bold border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0 cursor-pointer"
                >
                  {unblockingId === b.id ? 'Снятие…' : 'Разблокировать'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
