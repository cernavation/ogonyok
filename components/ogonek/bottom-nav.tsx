'use client'

import { Home, MessageCircle, Plus, Search } from 'lucide-react'
import { getInitials } from '@/lib/ogonek/initials'
import { totalUnread } from '@/lib/ogonek/messenger'
import { playClick } from '@/lib/ogonek/sound'
import type { ViewId } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { useMessageRequests } from '@/lib/ogonek/message-requests-client'
import { UserAvatar } from './ui'

const ITEMS = [
  { id: 'home' as ViewId, icon: Home, label: 'Главная' },
  { id: 'explore' as ViewId, icon: Search, label: 'Поиск' },
  { id: 'messages' as ViewId, icon: MessageCircle, label: 'Чаты' },
] as const

type Props = {
  view: ViewId
  onNavigate: (view: ViewId) => void
  onCompose: () => void
}

export function BottomNav({ view, onNavigate, onCompose }: Props) {
  const { state, currentUser } = useOgonekStore()
  const activeId_ = currentUser?.id || state.auth?.activeAccountId || null
  const msgRequests = useMessageRequests(activeId_)
  const unread =
    Math.max(state.unreadChatCount ?? 0, totalUnread(state.chatThreads ?? {})) +
    msgRequests.incoming.length

  // Determine active state: profile/vault/intentions/analytics/leaderboard/settings/premium map to closest or none
  const activeId: ViewId =
    view === 'vault' || view === 'intentions' || view === 'analytics' || view === 'leaderboard' || view === 'premium'
      ? 'home'
      : view === 'settings'
      ? 'profile'
      : view

  const displayName = currentUser?.displayName || state.profile.displayName || 'Пользователь'
  const username = currentUser?.username || state.profile.username || 'user'
  const avatarImage = currentUser?.avatarImage || state.profile.avatarImage
  const initials = getInitials(displayName, username)

  return (
    <>
      {/* Bottom navigation bar — fixed, glass, X.com style */}
      <nav
        className="fixed bottom-0 left-0 right-0 h-[53px] bg-[var(--surface)]/90 backdrop-blur-md border-t border-[var(--line)] flex items-center justify-around z-50 md:hidden bottom-nav"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        aria-label="Основная навигация"
      >
        {ITEMS.map(({ id, icon: Icon, label }) => {
          const active = activeId === id
          return (
            <button
              key={id}
              type="button"
              data-tour={id === 'messages' ? 'nav-messages' : undefined}
              className="flex-1 flex flex-col items-center justify-center h-full relative text-[var(--text)] active:scale-[0.98] transition-all duration-150"
              style={{ color: active ? 'var(--text)' : 'var(--muted)' }}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                playClick(state.soundEnabled)
                onNavigate(id)
              }}
            >
              {id === 'home' && active ? (
                <svg viewBox="0 0 24 24" width={24} height={24} className="w-6 h-6 shrink-0 fill-current" aria-hidden="true">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M12 2.69l5.66 5.66a8 8 0 0 1 2.34 5.65v5.5a2.5 2.5 0 0 1-2.5 2.5H15v-6a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v6H6.5A2.5 2.5 0 0 1 4 19.5V14a8 8 0 0 1 2.34-5.65L12 2.69z"
                  />
                </svg>
              ) : id === 'explore' && active ? (
                <svg viewBox="0 0 24 24" width={24} height={24} className="w-6 h-6 shrink-0 fill-current" aria-hidden="true">
                  <path d="M21.53 20.47l-3.66-3.66C19.195 15.24 20 13.214 20 11c0-4.97-4.03-9-9-9s-9 4.03-9 9 4.03 9 9 9c2.215 0 4.24-.804 5.808-2.13l3.66 3.66c.147.146.34.22.532.22s.385-.073.53-.22c.295-.293.295-.767.002-1.06zM3.5 11c0-4.135 3.365-7.5 7.5-7.5s7.5 3.365 7.5 7.5-3.365 7.5-7.5 7.5-7.5-3.365-7.5-7.5z" />
                </svg>
              ) : id === 'messages' && active ? (
                <svg viewBox="0 0 24 24" width={24} height={24} className="w-6 h-6 shrink-0 fill-current" aria-hidden="true">
                  <path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" />
                </svg>
              ) : (
                <Icon
                  size={24}
                  strokeWidth={2}
                  className="w-6 h-6 stroke-[2px]"
                />
              )}
              {id === 'messages' && unread > 0 && (
                <span
                  className="absolute top-2 right-[calc(50%-6px)] min-w-[16px] h-[16px] px-0.5 rounded-full bg-[#d76737] text-black text-[10px] font-bold flex items-center justify-center leading-none"
                  aria-label={`${unread} непрочитанных`}
                >
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </button>
          )
        })}

        {/* Profile icon — circular avatar */}
        <button
          type="button"
          className="flex-1 flex flex-col items-center justify-center h-full active:scale-[0.98] transition-all duration-150"
          aria-label="Профиль"
          aria-current={activeId === 'profile' ? 'page' : undefined}
          onClick={() => {
            playClick(state.soundEnabled)
            onNavigate('profile')
          }}
        >
          <UserAvatar
            avatarUrl={avatarImage}
            avatarColor={state.profile.avatarColor}
            displayName={displayName}
            username={username}
            initials={initials}
            size={28}
            ring={activeId === 'profile'}
          />
        </button>
      </nav>

      {/* FAB — floating action button above bottom bar (только на контентных вкладках) */}
      {view !== 'settings' && view !== 'messages' && view !== 'leaderboard' && view !== 'premium' && (
        <button
          type="button"
          data-tour="compose-trigger"
          className="fixed bottom-16 right-4 z-[51] w-14 h-14 rounded-full bg-[#d76737] hover:bg-[#e0784b] active:bg-[#bd562b] text-black flex items-center justify-center shadow-lg active:scale-95 transition-all md:hidden"
          aria-label="Записать день"
          onClick={() => {
            playClick(state.soundEnabled)
            onCompose()
          }}
        >
          <Plus size={26} strokeWidth={2.5} className="text-black" />
        </button>
      )}
    </>
  )
}
