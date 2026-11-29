'use client'

import {
  BadgeCheck,
  BarChart2,
  ChevronRight,
  Flame,
  Heart,
  Home,
  MessageCircle,
  Plus,
  Search,
  Settings,
  Target,
  Trophy,
  User,
  UserPlus,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { PRIDAY_CHAT_ID, totalUnread } from '@/lib/ogonek/messenger'
import { buildChatUrl, buildFeedUrl, parseAppRoute } from '@/lib/ogonek/routes'
import { getFeedUnreadSummary } from '@/lib/ogonek/social'
import { playClick } from '@/lib/ogonek/sound'
import type { ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { useMessageRequests } from '@/lib/ogonek/message-requests-client'
import { ExpandableTabs, type ExpandableTabsItem } from '@/components/ui/be-ui-expandable-tabs'

type FeedTab = 'Мои гордости' | 'Друзья' | 'Подписки'

type DockMenuRowProps = {
  icon: LucideIcon
  label: string
  active?: boolean
  badge?: number
  dataTour?: string
  onClick: () => void
}

function DockMenuRow({
  icon: Icon,
  label,
  active = false,
  badge = 0,
  dataTour,
  onClick,
}: DockMenuRowProps) {
  const badgeText = badge > 99 ? '99+' : String(badge)

  return (
    <button
      type="button"
      data-tour={dataTour}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
        active
          ? 'bg-white/[0.08] text-white'
          : 'text-white/85 hover:bg-white/[0.06] hover:text-white active:bg-white/[0.1]'
      }`}
    >
      <Icon
        className={`h-4 w-4 shrink-0 ${active ? 'text-[#d76737]' : 'text-white/60'}`}
      />
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {badge > 0 && (
        <span className="inline-flex min-w-[20px] h-[20px] px-1.5 items-center justify-center rounded-full bg-[#d76737] text-black text-[11px] font-bold leading-none tabular-nums shrink-0">
          {badgeText}
        </span>
      )}
      {active && (
        <span
          className="h-2 w-2 rounded-full bg-[#d76737] shrink-0"
          aria-label="Текущий раздел"
        />
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-white/40" />
    </button>
  )
}

function DockMenu({ children }: { children: ReactNode }) {
  return <div className="flex w-full flex-col gap-0.5">{children}</div>
}

type Props = {
  view: ViewId
  onNavigate: (view: ViewId, targetUserId?: string | null) => void
  onFocusIntentions: () => void
  onCompose: () => void
  onOpenFriends?: (tab?: 'friends' | 'groups' | string) => void
  hidden?: boolean
}

export function MobileBottomDock({
  view,
  onNavigate,
  onFocusIntentions,
  onCompose,
  onOpenFriends,
  hidden = false,
}: Props) {
  const { state, currentUser, setActiveChatFriend, markFeedTabViewed } = useOgonekStore()
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const [activeFeedTab, setActiveFeedTab] = useState<FeedTab>('Мои гордости')
  const [friendsUnread, setFriendsUnread] = useState(0)

  const currentUserId = currentUser?.id || state.auth?.activeAccountId || null
  const msgRequests = useMessageRequests(currentUserId)
  const unreadChats =
    Math.max(
      state.unreadChatCount ?? 0,
      totalUnread(state.chatThreads ?? {})
    ) + msgRequests.incoming.length
  const activeChatId = state.chatActiveFriendId ?? null

  // Collapse island whenever dock becomes hidden
  useEffect(() => {
    if (hidden) {
      setActiveGroup(null)
    }
  }, [hidden])

  // Support onboarding tour drawer toggle event cleanly
  useEffect(() => {
    const handleToggleDrawer = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean }>).detail
      if (typeof detail?.open === 'boolean') {
        setActiveGroup(detail.open ? 'growth' : null)
      }
    }
    window.addEventListener('ogonek:toggle-mobile-drawer', handleToggleDrawer)
    return () => window.removeEventListener('ogonek:toggle-mobile-drawer', handleToggleDrawer)
  }, [])

  // Sync active HomeView feed tab from URL & HomeView events
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const parsed = parseAppRoute(window.location.pathname, window.location.search)
      if (parsed.feedTab === 'friends') setActiveFeedTab('Друзья')
      else if (parsed.feedTab === 'following') setActiveFeedTab('Подписки')
      else setActiveFeedTab('Мои гордости')
    }

    const onFeedState = (e: Event) => {
      const detail = (e as CustomEvent<{
        filter?: string
        friendsUnread?: number
      }>).detail
      if (!detail) return
      if (
        detail.filter === 'Мои гордости' ||
        detail.filter === 'Друзья' ||
        detail.filter === 'Подписки'
      ) {
        setActiveFeedTab(detail.filter)
      }
      if (typeof detail.friendsUnread === 'number') {
        setFriendsUnread(detail.friendsUnread)
      }
    }

    window.addEventListener('ogonek:feed-state', onFeedState)
    return () => window.removeEventListener('ogonek:feed-state', onFeedState)
  }, [])

  // Refresh friends unread badge count even when outside HomeView
  useEffect(() => {
    if (!currentUserId || currentUserId.startsWith('anon-') || currentUserId.startsWith('acct-guest')) {
      setFriendsUnread(0)
      return
    }
    let cancelled = false
    const refresh = async () => {
      try {
        const summary = await getFeedUnreadSummary({
          viewerId: currentUserId,
          sinceFriendsAt: state.lastViewedFriendsFeedAt ?? null,
          sinceFollowingAt: state.lastViewedFollowingFeedAt ?? null,
        })
        if (!cancelled) {
          setFriendsUnread(
            view === 'home' && activeFeedTab === 'Друзья' ? 0 : summary.friendsUnread
          )
        }
      } catch {}
    }
    void refresh()
    const onRefresh = () => void refresh()
    window.addEventListener('ogonek:refresh-feed-badges', onRefresh)
    return () => {
      cancelled = true
      window.removeEventListener('ogonek:refresh-feed-badges', onRefresh)
    }
  }, [
    currentUserId,
    view,
    activeFeedTab,
    state.lastViewedFriendsFeedAt,
    state.lastViewedFollowingFeedAt,
  ])

  const openFeedTab = useCallback(
    (tab: FeedTab) => {
      playClick(state.soundEnabled)
      setActiveFeedTab(tab)
      setActiveGroup(null)

      const urlTab =
        tab === 'Друзья' ? 'friends' : tab === 'Подписки' ? 'following' : 'mine'

      if (tab === 'Друзья') {
        setFriendsUnread(0)
        markFeedTabViewed?.('friends')
      } else if (tab === 'Подписки') {
        markFeedTabViewed?.('following')
      }

      if (view !== 'home') {
        onNavigate('home')
      }

      if (typeof window !== 'undefined') {
        const targetUrl = buildFeedUrl({ tab: urlTab })
        if (view === 'home') {
          window.history.pushState(null, '', targetUrl)
        } else {
          window.history.replaceState(null, '', targetUrl)
        }
        window.dispatchEvent(
          new CustomEvent('ogonek:focus-feed-day', { detail: { tab: urlTab } })
        )
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('ogonek:focus-feed-day', { detail: { tab: urlTab } })
          )
        }, 40)
      }
    },
    [state.soundEnabled, view, onNavigate, markFeedTabViewed]
  )

  const openChatsRoot = useCallback(() => {
    playClick(state.soundEnabled)
    setActiveGroup(null)
    setActiveChatFriend(null)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ogonek:chats-back-to-list'))
    }
    onNavigate('messages')
  }, [state.soundEnabled, setActiveChatFriend, onNavigate])

  const openOfficialChat = useCallback(() => {
    playClick(state.soundEnabled)
    setActiveGroup(null)
    setActiveChatFriend(PRIDAY_CHAT_ID)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ogonek:navigate-view', {
          detail: { view: 'messages', chatId: PRIDAY_CHAT_ID },
        })
      )
      return
    }
    onNavigate('messages')
  }, [state.soundEnabled, setActiveChatFriend, onNavigate])

  const openFriendsList = useCallback(() => {
    playClick(state.soundEnabled)
    setActiveGroup(null)
    if (onOpenFriends) {
      onOpenFriends('friends')
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ogonek:open-friends', { detail: { tab: 'friends' } })
      )
    }
  }, [state.soundEnabled, onOpenFriends])

  const openGroupCreator = useCallback(() => {
    playClick(state.soundEnabled)
    setActiveGroup(null)
    setActiveChatFriend(null)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ogonek:chats-back-to-list'))
    }
    if (view === 'messages') {
      window.dispatchEvent(new CustomEvent('ogonek:open-group-creator'))
    } else {
      if (typeof window !== 'undefined') {
        ;(window as unknown as { __ogonekOpenGroupCreator?: boolean }).__ogonekOpenGroupCreator = true
      }
      onNavigate('messages')
    }
  }, [state.soundEnabled, setActiveChatFriend, view, onNavigate])

  const currentGroupId: string | null =
    view === 'home' || view === 'explore'
      ? 'feed'
      : view === 'messages'
      ? 'chats'
      : view === 'analytics' || view === 'vault' || view === 'intentions' || view === 'leaderboard'
      ? 'growth'
      : view === 'profile' || view === 'settings' || view === 'premium'
      ? 'profile'
      : null

  const items: ExpandableTabsItem[] = useMemo(
    () => [
      {
        id: 'feed',
        label: 'Лента',
        icon: (
          <span className="relative inline-flex items-center justify-center">
            <Home className="h-[18px] w-[18px]" />
            {currentGroupId === 'feed' && activeGroup === null && (
              <span
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#d76737]"
                aria-hidden="true"
              />
            )}
          </span>
        ),
        content: (
          <DockMenu>
            <DockMenuRow
              icon={Flame}
              label="Мои гордости"
              active={view === 'home' && activeFeedTab === 'Мои гордости'}
              onClick={() => openFeedTab('Мои гордости')}
            />
            <DockMenuRow
              icon={Users}
              label="Лента друзей"
              active={view === 'home' && activeFeedTab === 'Друзья'}
              badge={friendsUnread}
              onClick={() => openFeedTab('Друзья')}
            />
            <DockMenuRow
              icon={Heart}
              label="Подписки"
              active={view === 'home' && activeFeedTab === 'Подписки'}
              onClick={() => openFeedTab('Подписки')}
            />
            <DockMenuRow
              icon={Search}
              label="Поиск людей"
              active={view === 'explore'}
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('explore')
              }}
            />
          </DockMenu>
        ),
      },
      {
        id: 'chats',
        label: 'Чаты',
        dataTour: 'nav-messages',
        icon: (
          <span className="relative inline-flex items-center justify-center">
            <MessageCircle className="h-[18px] w-[18px]" />
            {unreadChats > 0 && (
              <span
                data-testid="mobile-dock-chats-unread"
                className="absolute -top-2 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#d76737] text-black text-[11px] font-bold flex items-center justify-center leading-none ring-1 ring-[#09090b] pointer-events-none"
                aria-label={`${unreadChats} непрочитанных`}
              >
                {unreadChats > 9 ? '9+' : unreadChats}
              </span>
            )}
            {currentGroupId === 'chats' && activeGroup === null && unreadChats === 0 && (
              <span
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#d76737]"
                aria-hidden="true"
              />
            )}
          </span>
        ),
        content: (
          <DockMenu>
            <DockMenuRow
              icon={MessageCircle}
              label="Все чаты"
              active={view === 'messages' && activeChatId !== PRIDAY_CHAT_ID}
              badge={unreadChats}
              onClick={openChatsRoot}
            />
            <DockMenuRow
              icon={Flame}
              label="Официальный чат Winlog"
              active={view === 'messages' && activeChatId === PRIDAY_CHAT_ID}
              onClick={openOfficialChat}
            />
            <DockMenuRow
              icon={Users}
              label="Друзья"
              onClick={openFriendsList}
            />
            <DockMenuRow
              icon={UserPlus}
              label="Создать группу"
              onClick={openGroupCreator}
            />
          </DockMenu>
        ),
      },
      {
        id: 'growth',
        label: 'Рост',
        icon: (
          <span className="relative inline-flex items-center justify-center">
            <Flame className="h-[18px] w-[18px]" />
            {currentGroupId === 'growth' && activeGroup === null && (
              <span
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#d76737]"
                aria-hidden="true"
              />
            )}
          </span>
        ),
        content: (
          <DockMenu>
            <DockMenuRow
              icon={BarChart2}
              label="Статистика и ритм"
              active={view === 'analytics'}
              dataTour="nav-analytics"
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('analytics')
              }}
            />
            <DockMenuRow
              icon={Zap}
              label="Evidence Vault"
              active={view === 'vault'}
              dataTour="nav-vault"
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('vault')
              }}
            />
            <DockMenuRow
              icon={Target}
              label="Намерения и фокус"
              active={view === 'intentions'}
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onFocusIntentions()
              }}
            />
            <DockMenuRow
              icon={Trophy}
              label="Рейтинг"
              active={view === 'leaderboard'}
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('leaderboard')
              }}
            />
          </DockMenu>
        ),
      },
      {
        id: 'profile',
        label: 'Профиль',
        icon: (
          <span className="relative inline-flex items-center justify-center">
            <User className="h-[18px] w-[18px]" />
            {currentGroupId === 'profile' && activeGroup === null && (
              <span
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#d76737]"
                aria-hidden="true"
              />
            )}
          </span>
        ),
        content: (
          <DockMenu>
            <DockMenuRow
              icon={User}
              label="Мой профиль"
              active={view === 'profile'}
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('profile', null)
              }}
            />
            <DockMenuRow
              icon={Settings}
              label="Настройки"
              active={view === 'settings'}
              dataTour="nav-settings"
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('settings')
              }}
            />
            <DockMenuRow
              icon={BadgeCheck}
              label="Премиум"
              active={view === 'premium'}
              dataTour="nav-premium"
              onClick={() => {
                playClick(state.soundEnabled)
                setActiveGroup(null)
                onNavigate('premium')
              }}
            />
          </DockMenu>
        ),
      },
    ],
    [
      activeGroup,
      activeFeedTab,
      activeChatId,
      currentGroupId,
      friendsUnread,
      unreadChats,
      view,
      state.soundEnabled,
      openFeedTab,
      openChatsRoot,
      openOfficialChat,
      openFriendsList,
      openGroupCreator,
      onNavigate,
      onFocusIntentions,
    ]
  )

  if (hidden) return null

  const isExpanded = activeGroup !== null

  return (
    <div
      data-testid="mobile-bottom-dock"
      className="fixed bottom-0 inset-x-0 z-50 md:hidden pb-[max(12px,env(safe-area-inset-bottom))] px-3 pointer-events-none"
    >
      <div
        className={`flex items-end justify-center pointer-events-none transition-[gap] duration-200 ${
          isExpanded ? 'gap-0' : 'gap-2.5'
        }`}
      >
        <div className="pointer-events-auto">
          <ExpandableTabs
            items={items}
            value={activeGroup}
            onValueChange={setActiveGroup}
            classNames={{
              panel: 'w-[min(17.5rem,calc(100vw-28px))] max-w-[calc(100vw-24px)]',
            }}
          />
        </div>

        <button
          type="button"
          data-testid="mobile-dock-compose-btn"
          aria-label="Записать день"
          aria-hidden={isExpanded}
          tabIndex={isExpanded ? -1 : 0}
          onClick={() => {
            playClick(state.soundEnabled)
            setActiveGroup(null)
            onCompose()
          }}
          className={`pointer-events-auto shrink-0 flex items-center justify-center rounded-full bg-[#d76737] text-black shadow-[0_10px_30px_rgba(215,103,55,0.32)] active:scale-95 transition-all duration-200 cursor-pointer ${
            isExpanded
              ? 'scale-0 opacity-0 w-0 h-14 min-w-0 overflow-hidden pointer-events-none border-0 p-0'
              : 'w-14 h-14 scale-100 opacity-100'
          }`}
        >
          <Plus size={24} strokeWidth={2.5} className="text-black shrink-0" />
        </button>
      </div>
    </div>
  )
}
