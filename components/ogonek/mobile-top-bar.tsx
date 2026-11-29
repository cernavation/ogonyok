'use client'

import { Flame, Users } from 'lucide-react'
import { playClick } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import type { StreakStatus } from '@/lib/ogonek/streak'
import type { ViewId } from '@/lib/ogonek/types'
import { NotificationsPopover } from './notifications'

type Props = {
  onNavigate: (view: ViewId) => void
  onNotify: (msg: string) => void
  onOpenFriends?: () => void
  streak?: number
  streakStatus?: StreakStatus
  hoursLeft?: number | null
}

export function MobileTopBar({ onNavigate, onOpenFriends, streak }: Props) {
  const { state, markAllNotificationsRead, markNotificationRead, setActiveChatFriend } =
    useOgonekStore()

  return (
    <header className="sticky top-0 z-30 h-14 bg-black/85 backdrop-blur-xl border-b border-white/[0.08] px-4 flex items-center justify-between md:hidden select-none shrink-0 mobile-header">
      {/* Left: Winlog Flame + Title -> Home */}
      <button
        type="button"
        className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer active:opacity-75 transition-opacity"
        onClick={() => {
          playClick(state.soundEnabled)
          onNavigate('home')
        }}
        aria-label="На главную Winlog"
      >
        <span className="w-8 h-8 rounded-full bg-[#d76737]/15 flex items-center justify-center shrink-0">
          <Flame size={17} className="text-[#d76737] fill-[#d76737]/25" />
        </span>
        <span className="font-bold text-[17px] tracking-tight text-white">Winlog</span>
      </button>

      {/* Right: Streak capsule -> Analytics, Friends, Notifications */}
      <div className="flex items-center gap-1.5">
        {streak != null && (
          <button
            type="button"
            data-tour="nav-streak"
            onClick={() => {
              playClick(state.soundEnabled)
              onNavigate('analytics')
            }}
            className="flex items-center gap-1.5 bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] rounded-full px-2.5 py-1 text-xs font-semibold text-white active:scale-95 transition-all cursor-pointer"
            aria-label={`Текущий стрик: ${streak} дней. Открыть статистику`}
          >
            <Flame size={13} className="text-[#d76737] fill-[#d76737] shrink-0" />
            <span className="tabular-nums leading-none">{streak}</span>
          </button>
        )}

        {onOpenFriends && (
          <button
            type="button"
            data-tour="nav-friends"
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.08] active:scale-95 transition-colors relative cursor-pointer"
            aria-label="Друзья"
            onClick={() => {
              playClick(state.soundEnabled)
              onOpenFriends()
            }}
          >
            <Users size={19} strokeWidth={1.9} />
            {(state.incomingFriendRequests?.length ?? 0) > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#d76737]" />
            )}
          </button>
        )}

        <NotificationsPopover
          notifications={state.notifications || []}
          unreadCount={state.unreadNotificationsCount || 0}
          onMarkAllRead={markAllNotificationsRead}
          onMarkRead={markNotificationRead}
          onOpenFriends={onOpenFriends}
          onOpenChat={(friendId) => {
            if (friendId && typeof window !== 'undefined') {
              setActiveChatFriend(friendId)
              window.dispatchEvent(
                new CustomEvent('ogonek:navigate-view', {
                  detail: { view: 'messages', chatId: friendId },
                })
              )
              return
            }
            onNavigate('messages')
          }}
          onNavigate={onNavigate}
          badgeClassName="bg-[#d76737] text-black"
        />
      </div>
    </header>
  )
}
