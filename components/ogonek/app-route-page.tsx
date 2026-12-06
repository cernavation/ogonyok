'use client'

import React, { useEffect, useState } from 'react'
import { AppShell } from '@/components/ogonek/app-shell'
import { resolveBrowserSession } from '@/lib/ogonek/client-session'
import { parseAppRoute, type InitialAppRoute } from '@/lib/ogonek/routes'
import { syncSupabaseAuthNow } from '@/lib/ogonek/use-ogonek-store'

type Props = {
  initialRoute?: Partial<InitialAppRoute>
  /** Поведение для гостя: если передано и на URL нет ?story= / параметров — редирект сюда */
  guestRedirectIfNoParams?: string
}

export function AppRoutePage({ initialRoute, guestRedirectIfNoParams }: Props) {
  const [checking, setChecking] = useState(true)
  const [hasAuth, setHasAuth] = useState(false)
  const [resolvedInitialRoute, setResolvedInitialRoute] = useState<InitialAppRoute | undefined>(() =>
    initialRoute?.view
      ? {
          view: initialRoute.view,
          feedTab: initialRoute.feedTab,
          groupId: initialRoute.groupId,
          chatId: initialRoute.chatId,
          targetUserId: initialRoute.targetUserId,
          exploreQuery: initialRoute.exploreQuery,
          exploreTab: initialRoute.exploreTab,
          settingsSection: initialRoute.settingsSection,
          messagesTab: initialRoute.messagesTab,
        }
      : undefined
  )

  useEffect(() => {
    let active = true

    ;(async () => {
      if (typeof window !== 'undefined') {
        const parsed = parseAppRoute(window.location.pathname, window.location.search)
        if (parsed.isAppRoute) {
          setResolvedInitialRoute({
            view: initialRoute?.view || parsed.view,
            feedTab: initialRoute?.feedTab || parsed.feedTab,
            groupId: initialRoute?.groupId ?? parsed.groupId,
            chatId: initialRoute?.chatId ?? parsed.chatId,
            targetUserId: initialRoute?.targetUserId ?? parsed.targetUserId,
            highlightDay: parsed.highlightDay,
            authorId: parsed.authorId,
            storyId: parsed.storyId,
            exploreQuery: initialRoute?.exploreQuery ?? parsed.exploreQuery,
            exploreTab: initialRoute?.exploreTab ?? parsed.exploreTab,
            settingsSection: initialRoute?.settingsSection ?? parsed.settingsSection,
            messagesTab: initialRoute?.messagesTab ?? parsed.messagesTab,
            toast: parsed.toast,
            wizard: parsed.wizard,
            tour: parsed.tour,
            compose: parsed.compose,
            modal: parsed.modal,
            milestone: parsed.milestone,
          })
        }
      }

      const synced = await syncSupabaseAuthNow()
      const session = synced ? { authenticated: true } : await resolveBrowserSession()
      if (!active) return

      if (!session.authenticated) {
        const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'
        const search = typeof window !== 'undefined' ? window.location.search : ''
        const nextUrl = `${pathname}${search}`
        if (guestRedirectIfNoParams && !search) {
          window.location.replace(guestRedirectIfNoParams)
          return
        }
        window.location.replace(`/login?next=${encodeURIComponent(nextUrl)}`)
        return
      }

      setHasAuth(true)
      setChecking(false)
    })()

    return () => {
      active = false
    }
  }, [initialRoute?.view, initialRoute?.feedTab, initialRoute?.groupId, initialRoute?.chatId, initialRoute?.targetUserId, guestRedirectIfNoParams])

  if (checking || !hasAuth) {
    return (
      <div className="w-full min-h-screen bg-black flex items-center justify-center select-none">
        <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#d76737] animate-spin" />
      </div>
    )
  }

  return (
    <AppShell
      initialView={resolvedInitialRoute?.view || initialRoute?.view || 'home'}
      initialRoute={resolvedInitialRoute}
    />
  )
}
