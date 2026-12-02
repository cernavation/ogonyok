'use client'

import React, { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  Link2,
  Link2Off,
  Loader2,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react'
import { buildGroupInviteUrl } from '@/lib/ogonek/profile-share'
import { buildLinkPreview, isPridayChat } from '@/lib/ogonek/messenger'
import { writeTextToClipboard } from '@/lib/ogonek/invite-client'
import {
  fetchGroupInviteCode,
  generateOrResetGroupInviteCode,
  revokeGroupInviteCode,
} from '@/lib/ogonek/group-invite-client'
import { canMessageUser } from '@/lib/ogonek/privacy'
import {
  getCachedProfileSync,
  getMutualFriendProfiles,
  getProfilesByIds,
  searchProfiles,
  type ProfileRecord,
} from '@/lib/supabase/api'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { UserAvatar, VerifiedBadge } from '../ui'
import { GroupAvatar } from './chat-avatar'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function extractUuid(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null
  const clean = raw.trim().replace(/^group:(group-)?/i, '').replace(/^group-/i, '').toLowerCase()
  return UUID_REGEX.test(clean) ? clean : null
}

type ShareTarget = {
  threadId: string
  kind: 'direct' | 'group'
  name: string
  subtitle: string
  avatarUrl?: string | null
  avatarColor?: string | null
  avatarEmoji?: string | null
  verified?: boolean
  canSend: boolean
  disabledReason?: string
}

interface Props {
  groupId: string
  groupDbId?: string | null
  groupTitle: string
  initialInviteCode?: string | null
  canManage: boolean
  onInviteCodeChange?: (code: string | null) => void
  onNotify: (message: string) => void
  soundEnabled?: boolean
  compact?: boolean
  /** Автооткрыть форму выбора чата для отправки (например, из панели «+ Добавить друзей») */
  defaultShareOpen?: boolean
}

export function GroupInviteLinkCard({
  groupId,
  groupDbId,
  groupTitle,
  initialInviteCode,
  canManage,
  onInviteCodeChange,
  onNotify,
  soundEnabled = true,
  compact = false,
  defaultShareOpen = false,
}: Props) {
  const { state, currentUser, sendChatMessage, setGroupInviteCode } = useOgonekStore()
  const myUserId = state.auth?.activeAccountId || currentUser?.id || null
  const isGuest =
    !state.auth?.signedIn ||
    !myUserId ||
    myUserId.startsWith('anon-') ||
    myUserId.startsWith('acct-guest')

  const dbUuid = extractUuid(groupDbId) || extractUuid(groupId)

  const [inviteCode, setInviteCode] = useState<string | null>(initialInviteCode ?? null)
  const [loadingCode, setLoadingCode] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [copied, setCopied] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [shareOpen, setShareOpen] = useState(defaultShareOpen)
  const [shareQuery, setShareQuery] = useState('')
  const [selectedTargets, setSelectedTargets] = useState<string[]>([])
  const [mutualFriends, setMutualFriends] = useState<ProfileRecord[]>([])
  const [dmProfilesMap, setDmProfilesMap] = useState<Record<string, ProfileRecord>>({})
  const [searchResults, setSearchResults] = useState<ProfileRecord[]>([])
  const [searchingGlobal, setSearchingGlobal] = useState(false)

  useEffect(() => {
    setInviteCode(initialInviteCode ?? null)
  }, [initialInviteCode])

  useEffect(() => {
    if (!canManage || isGuest || !dbUuid) return
    let cancelled = false
    setLoadingCode(true)
    setLoadError(null)

    fetchGroupInviteCode(dbUuid)
      .then((res) => {
        if (cancelled) return
        if (res.ok) {
          const next = res.inviteCode ?? null
          setInviteCode(next)
          setGroupInviteCode(groupId, next)
          onInviteCodeChange?.(next)
        } else if (res.error) {
          setLoadError(res.error)
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false)
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage, isGuest, dbUuid])

  // Загружаем друзей и собеседников из чатов, когда открыт блок «Отправить в чат»
  useEffect(() => {
    if (!shareOpen || isGuest || !myUserId || !UUID_REGEX.test(myUserId)) return
    let cancelled = false

    getMutualFriendProfiles(myUserId)
      .then((list) => {
        if (!cancelled) setMutualFriends(list)
      })
      .catch(() => {})

    const dmIds = Object.keys(state.chatThreads ?? {}).filter(
      (tid) =>
        tid !== 'saved-messages' &&
        !tid.startsWith('group-') &&
        !tid.startsWith('req:') &&
        !isPridayChat(tid) &&
        UUID_REGEX.test(tid)
    )
    if (dmIds.length > 0) {
      getProfilesByIds(dmIds)
        .then((map) => {
          if (!cancelled) setDmProfilesMap(map)
        })
        .catch(() => {})
    }

    return () => {
      cancelled = true
    }
  }, [shareOpen, isGuest, myUserId, state.chatThreads])

  // Глобальный поиск пользователей для отправки ссылки, если введен запрос
  useEffect(() => {
    const clean = shareQuery.trim()
    if (!shareOpen || clean.length < 2 || isGuest || !myUserId) {
      setSearchResults([])
      setSearchingGlobal(false)
      return
    }
    let cancelled = false
    setSearchingGlobal(true)
    const timer = setTimeout(() => {
      searchProfiles(clean, myUserId)
        .then((list) => {
          if (!cancelled) setSearchResults(list)
        })
        .catch(() => {
          if (!cancelled) setSearchResults([])
        })
        .finally(() => {
          if (!cancelled) setSearchingGlobal(false)
        })
    }, 220)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [shareOpen, shareQuery, isGuest, myUserId])

  const friendIdSet = useMemo(() => new Set(state.friendIds ?? []), [state.friendIds])

  const shareTargets = useMemo<ShareTarget[]>(() => {
    const q = shareQuery.trim().toLowerCase().replace(/^@/, '')
    const currentGroupUuid = extractUuid(groupId) || dbUuid
    const targetsMap = new Map<string, ShareTarget>()

    // 1. Существующие чаты (личные и другие группы)
    for (const [tid, thread] of Object.entries(state.chatThreads ?? {})) {
      if (!tid || tid === 'saved-messages' || tid.startsWith('req:') || isPridayChat(tid)) {
        continue
      }
      if (tid === groupId) continue
      const tGroupUuid = extractUuid(thread?.groupMeta?.dbId) || extractUuid(tid)
      if (currentGroupUuid && tGroupUuid && currentGroupUuid === tGroupUuid) continue

      if (thread?.groupMeta) {
        targetsMap.set(tid, {
          threadId: tid,
          kind: 'group',
          name: thread.groupMeta.title || 'Группа',
          subtitle: `${thread.groupMeta.memberIds?.length ?? 1} уч. · Группа`,
          avatarUrl: thread.groupMeta.avatarImage ?? null,
          avatarColor: thread.groupMeta.avatarColor,
          avatarEmoji: thread.groupMeta.avatarEmoji,
          canSend: true,
        })
      } else if (UUID_REGEX.test(tid)) {
        const prof = dmProfilesMap[tid] || getCachedProfileSync(tid)
        const name =
          prof?.display_name ||
          thread?.peerMeta?.name ||
          (prof?.username ? `@${prof.username}` : 'Собеседник')
        const uname = (prof?.username || thread?.peerMeta?.username || '').replace(/^@/, '')
        targetsMap.set(tid, {
          threadId: tid,
          kind: 'direct',
          name,
          subtitle: uname ? `@${uname}` : 'Личный чат',
          avatarUrl: prof?.avatar_image || prof?.avatar_url || thread?.peerMeta?.avatarUrl || null,
          avatarColor: prof?.avatar_color || thread?.peerMeta?.avatarColor,
          verified: Boolean(prof?.verified ?? thread?.peerMeta?.verified),
          canSend: true,
        })
      }
    }

    // 2. Взаимные друзья
    for (const friend of mutualFriends) {
      if (!friend?.id || friend.id === myUserId || targetsMap.has(friend.id)) continue
      targetsMap.set(friend.id, {
        threadId: friend.id,
        kind: 'direct',
        name: friend.display_name || `@${friend.username}`,
        subtitle: `@${friend.username} · друг`,
        avatarUrl: friend.avatar_image || friend.avatar_url || null,
        avatarColor: friend.avatar_color,
        verified: Boolean(friend.verified),
        canSend: true,
      })
    }

    // 3. Результаты глобального поиска (если пользователь ещё не в чатах/друзьях)
    for (const prof of searchResults) {
      if (!prof?.id || prof.id === myUserId || targetsMap.has(prof.id)) continue
      const isMutual = friendIdSet.has(prof.id)
      const dmPerm = canMessageUser({
        viewerId: myUserId,
        targetProfile: prof,
        isMutualFriend: isMutual,
      })
      targetsMap.set(prof.id, {
        threadId: prof.id,
        kind: 'direct',
        name: prof.display_name || `@${prof.username}`,
        subtitle: `@${prof.username}`,
        avatarUrl: prof.avatar_image || prof.avatar_url || null,
        avatarColor: prof.avatar_color,
        verified: Boolean(prof.verified),
        canSend: dmPerm.allowed,
        disabledReason: dmPerm.allowed ? undefined : 'ЛС закрыты',
      })
    }

    const list = Array.from(targetsMap.values()).filter((item) => {
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
      )
    })

    return list.sort((a, b) => {
      if (a.canSend !== b.canSend) return a.canSend ? -1 : 1
      return a.name.localeCompare(b.name, 'ru')
    })
  }, [
    shareQuery,
    groupId,
    dbUuid,
    state.chatThreads,
    dmProfilesMap,
    mutualFriends,
    searchResults,
    myUserId,
    friendIdSet,
  ])

  if (!canManage) return null

  const inviteUrl = inviteCode ? buildGroupInviteUrl(inviteCode) : null
  const displayUrl = inviteUrl
    ? inviteUrl.replace(/^https?:\/\//i, '')
    : 'winlog.life/invite/g/...'

  const applyCodeUpdate = (nextCode: string | null) => {
    setInviteCode(nextCode)
    setGroupInviteCode(groupId, nextCode)
    onInviteCodeChange?.(nextCode)
  }

  const handleGenerateOrReset = async (isReset: boolean) => {
    if (isGuest || !dbUuid || mutating) return
    playClick(soundEnabled)
    setMutating(true)
    setLoadError(null)
    const res = await generateOrResetGroupInviteCode(dbUuid)
    setMutating(false)

    if (res.ok && res.inviteCode) {
      applyCodeUpdate(res.inviteCode)
      setCopied(false)
      playSuccess(soundEnabled)
      onNotify(
        isReset
          ? 'Создана новая ссылка-приглашение в группу. Старая больше не работает.'
          : 'Ссылка-приглашение в группу создана!'
      )
    } else {
      const msg = res.error || 'Не удалось создать ссылку-приглашение'
      setLoadError(msg)
      onNotify(msg)
    }
  }

  const handleCopy = async () => {
    if (isGuest || !dbUuid) {
      onNotify('Войди в аккаунт Winlog, чтобы делиться ссылкой на группу')
      return
    }
    playClick(soundEnabled)
    setLoadError(null)

    let activeCode = inviteCode
    if (!activeCode) {
      setMutating(true)
      const res = await generateOrResetGroupInviteCode(dbUuid)
      setMutating(false)
      if (!res.ok || !res.inviteCode) {
        const msg = res.error || 'Не удалось сгенерировать ссылку'
        setLoadError(msg)
        onNotify(msg)
        return
      }
      activeCode = res.inviteCode
      applyCodeUpdate(activeCode)
    }

    const url = buildGroupInviteUrl(activeCode)
    const ok = await writeTextToClipboard(url)
    if (ok) {
      setCopied(true)
      playSuccess(soundEnabled)
      onNotify('Ссылка на группу скопирована!')
      setTimeout(() => setCopied(false), 2200)
    } else {
      onNotify('Не удалось скопировать ссылку. Скопируй вручную из поля.')
    }
  }

  const handleRevoke = async () => {
    if (isGuest || !dbUuid || mutating || !inviteCode) return
    playClick(soundEnabled)
    setMutating(true)
    setLoadError(null)
    const res = await revokeGroupInviteCode(dbUuid)
    setMutating(false)
    if (res.ok) {
      applyCodeUpdate(null)
      setShareOpen(false)
      setSelectedTargets([])
      onNotify('Ссылка-приглашение в группу отключена')
    } else {
      const msg = res.error || 'Не удалось отключить ссылку'
      setLoadError(msg)
      onNotify(msg)
    }
  }

  const handleOpenShare = async () => {
    if (isGuest || !dbUuid) return
    playClick(soundEnabled)
    if (!inviteCode) {
      setMutating(true)
      const res = await generateOrResetGroupInviteCode(dbUuid)
      setMutating(false)
      if (!res.ok || !res.inviteCode) {
        onNotify(res.error || 'Не удалось сгенерировать ссылку')
        return
      }
      applyCodeUpdate(res.inviteCode)
    }
    setShareOpen((prev) => !prev)
  }

  const handleSendToSelectedChats = () => {
    if (!inviteUrl || selectedTargets.length === 0) return
    playClick(soundEnabled)
    const messageText = `Присоединяйся к группе «${groupTitle}» в Winlog:\n${inviteUrl}`
    const preview = buildLinkPreview(inviteUrl)

    let sentCount = 0
    for (const targetId of selectedTargets) {
      const sent = sendChatMessage(targetId, messageText, null, { linkPreview: preview })
      if (sent) sentCount += 1
    }

    if (sentCount > 0) {
      playSuccess(soundEnabled)
      onNotify(
        sentCount === 1
          ? 'Приглашение в группу отправлено в чат ✓'
          : `Приглашение в группу отправлено в чаты (${sentCount}) ✓`
      )
      setSelectedTargets([])
      setShareOpen(false)
      setShareQuery('')
    } else {
      onNotify('Не удалось отправить приглашение в выбранный чат')
    }
  }

  return (
    <div
      className={`rounded-2xl border border-white/[0.12] bg-black ${
        compact ? 'p-3.5' : 'p-4'
      } space-y-3`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-white flex items-center gap-2">
            <Link2 size={14} className="text-[var(--accent,#d76737)] shrink-0" />
            <span>Ссылка-приглашение в группу</span>
          </p>
          <p className="text-[11.5px] text-[#71767b] mt-0.5 leading-relaxed">
            Если человека нет в поиске или в друзьях, отправь ему ссылку — по ней можно сразу вступить в группу.
          </p>
        </div>
      </div>

      {isGuest || !dbUuid ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#060608] px-3 py-2.5 text-[11.5px] text-white/60">
          {isGuest
            ? 'Войди в аккаунт Winlog, чтобы создавать ссылки-приглашения в группу.'
            : 'Ссылки-приглашения доступны для синхронизированных групп Winlog.'}
        </div>
      ) : loadingCode && !inviteCode ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#060608] px-3 py-2.5 text-xs text-white/70">
          <Loader2 size={14} className="text-[var(--accent,#d76737)] animate-spin shrink-0" />
          <span>Загружаем ссылку группы…</span>
        </div>
      ) : !inviteCode ? (
        <div className="space-y-2">
          {loadError && <p className="text-xs text-[var(--danger,#f4212e)]">{loadError}</p>}
          <button
            type="button"
            onClick={() => void handleGenerateOrReset(false)}
            disabled={mutating}
            className="w-full h-10 px-4 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e0784b)] disabled:opacity-55 text-[var(--accent-contrast,#000)] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {mutating ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
            <span>{mutating ? 'Создаём ссылку…' : 'Сгенерировать ссылку-приглашение'}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#060608] px-3 py-2.5">
            <span
              className="flex-1 min-w-0 truncate font-mono text-[12px] text-white/90 select-all"
              title={inviteUrl || undefined}
            >
              {displayUrl}
            </span>
          </div>

          {loadError && <p className="text-xs text-[var(--danger,#f4212e)]">{loadError}</p>}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={mutating}
              className="flex-1 min-w-[120px] h-9 px-3.5 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e0784b)] disabled:opacity-55 text-[var(--accent-contrast,#000)] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? <Check size={14} strokeWidth={2.8} /> : <Copy size={14} />}
              <span>{copied ? 'Скопировано!' : 'Скопировать'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleOpenShare()}
              disabled={mutating}
              className={`flex-1 min-w-[130px] h-9 px-3.5 rounded-full border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                shareOpen
                  ? 'border-[var(--accent,#d76737)] bg-[var(--accent-soft,rgba(215,103,55,0.14))] text-[var(--accent,#d76737)]'
                  : 'border-white/[0.16] bg-[#060608] hover:bg-white/[0.06] text-white'
              }`}
            >
              <Send size={13} />
              <span>Отправить в чат</span>
            </button>

            <button
              type="button"
              onClick={() => void handleGenerateOrReset(true)}
              disabled={mutating}
              title="Создать новую ссылку (старая перестанет работать)"
              className="h-9 px-3 rounded-full border border-white/[0.14] bg-[#060608] hover:bg-white/[0.06] disabled:opacity-55 text-white/85 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw size={13} className={mutating ? 'animate-spin' : ''} />
              <span>Сбросить</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRevoke()}
              disabled={mutating}
              title="Отключить ссылку-приглашение"
              aria-label="Отключить ссылку-приглашение"
              className="w-9 h-9 rounded-full border border-white/[0.14] bg-[#060608] hover:border-rose-500/40 hover:text-rose-400 text-[#71767b] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Link2Off size={14} />
            </button>
          </div>

          {/* Выбор друга или чата для отправки ссылки */}
          {shareOpen && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2.5 animate-in fade-in">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-bold text-white">
                  Кому отправить приглашение:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShareOpen(false)
                    setSelectedTargets([])
                  }}
                  className="text-[#71767b] hover:text-white p-0.5 cursor-pointer"
                  aria-label="Закрыть выбор чата"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#71767b] pointer-events-none"
                />
                <input
                  type="search"
                  value={shareQuery}
                  onChange={(e) => setShareQuery(e.target.value)}
                  placeholder="Найти друга, @username или чат…"
                  className="w-full h-9 rounded-xl border border-white/[0.12] bg-[#060608] pl-8 pr-3 text-xs text-white placeholder:text-[#71767b] outline-none focus:border-[var(--accent,#d76737)]"
                />
              </div>

              <div className="max-h-44 overflow-y-auto space-y-1.5 no-scrollbar">
                {searchingGlobal && shareTargets.length === 0 ? (
                  <div className="py-4 flex items-center justify-center gap-2 text-xs text-[#71767b]">
                    <Loader2 size={13} className="animate-spin text-[var(--accent,#d76737)]" />
                    <span>Ищем…</span>
                  </div>
                ) : shareTargets.length === 0 ? (
                  <p className="py-4 text-center text-[11.5px] text-[#71767b]">
                    {shareQuery.trim()
                      ? 'Подходящих чатов не найдено — скопируй ссылку кнопкой выше и отправь любым способом.'
                      : 'Нет активных чатов. Скопируй ссылку кнопкой выше и поделись ей напрямую.'}
                  </p>
                ) : (
                  shareTargets.map((target) => {
                    const checked = selectedTargets.includes(target.threadId)
                    return (
                      <button
                        key={target.threadId}
                        type="button"
                        disabled={!target.canSend}
                        onClick={() => {
                          if (!target.canSend) return
                          playClick(soundEnabled)
                          setSelectedTargets((prev) =>
                            checked
                              ? prev.filter((id) => id !== target.threadId)
                              : [...prev, target.threadId]
                          )
                        }}
                        className={`w-full flex items-center justify-between p-2 rounded-xl border text-left transition-colors ${
                          !target.canSend
                            ? 'opacity-45 border-white/[0.06] bg-[#060608] cursor-not-allowed'
                            : checked
                            ? 'border-[var(--accent,#d76737)] bg-[var(--accent-soft,rgba(215,103,55,0.14))] cursor-pointer'
                            : 'border-white/[0.1] bg-[#060608] hover:bg-white/[0.04] cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {target.kind === 'group' ? (
                            <GroupAvatar
                              group={{
                                title: target.name,
                                avatarColor: target.avatarColor || '#16181c',
                                avatarEmoji: target.avatarEmoji || '👥',
                                avatarImage: target.avatarUrl,
                              }}
                              size={30}
                            />
                          ) : (
                            <UserAvatar
                              avatarUrl={target.avatarUrl}
                              avatarColor={target.avatarColor}
                              displayName={target.name}
                              size={30}
                              bordered={false}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-xs font-semibold text-white truncate">
                                {target.name}
                              </span>
                              {target.verified && <VerifiedBadge size="xs" />}
                            </div>
                            <p className="text-[10.5px] text-[#71767b] truncate">
                              {target.disabledReason ? target.disabledReason : target.subtitle}
                            </p>
                          </div>
                        </div>

                        {target.canSend && (
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'border-[var(--accent,#d76737)] bg-[var(--accent,#d76737)] text-[var(--accent-contrast,#000)]'
                                : 'border-white/25'
                            }`}
                          >
                            {checked && <Check size={10} strokeWidth={3} />}
                          </div>
                        )}
                      </button>
                    )
                  })
                )}
              </div>

              <button
                type="button"
                onClick={handleSendToSelectedChats}
                disabled={selectedTargets.length === 0}
                className="w-full h-9 rounded-full bg-[var(--accent,#d76737)] hover:bg-[var(--accent-hover,#e0784b)] disabled:opacity-40 text-[var(--accent-contrast,#000)] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Send size={13} />
                <span>
                  {selectedTargets.length > 0
                    ? `Отправить (${selectedTargets.length})`
                    : 'Выбери чат для отправки'}
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
