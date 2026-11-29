'use client'

import React from 'react'
import { AppleNavbar } from '@/components/ogonek/landing/apple-navbar'
import { AppleFooter } from '@/components/ogonek/landing/apple-footer'
import { AuthForm } from '@/components/ogonek/auth/auth-form'
import { resolveBrowserSession } from '@/lib/ogonek/client-session'
import { getSafeAuthRedirect, ROUTE_PATHS } from '@/lib/ogonek/routes'
import { syncSupabaseAuthNow } from '@/lib/ogonek/use-ogonek-store'

export default function RegisterPage() {
  const getSafeRedirect = (defaultUrl: string = ROUTE_PATHS.feed) => {
    if (typeof window === 'undefined') return defaultUrl
    const params = new URLSearchParams(window.location.search)
    const raw = params.get('next') || params.get('redirect') || ''
    return getSafeAuthRedirect(raw, defaultUrl)
  }

  React.useEffect(() => {
    let active = true
    ;(async () => {
      const synced = await syncSupabaseAuthNow()
      const session = synced ? { authenticated: true } : await resolveBrowserSession()
      if (active && session.authenticated) {
        window.location.replace(getSafeRedirect(ROUTE_PATHS.feed))
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const handleAuthenticated = (_accountId: string, meta?: { isNewUser?: boolean }) => {
    window.location.href = getSafeRedirect(
      meta?.isNewUser ? `${ROUTE_PATHS.feed}?wizard=1` : ROUTE_PATHS.feed
    )
  }

  return (
    <div className="landing min-h-screen flex flex-col justify-between bg-[#060608]">
      <AppleNavbar />

      <main className="relative pt-24 pb-20 px-4 sm:px-6 flex-1 flex flex-col justify-center items-center">
        <AuthForm
          variant="screen"
          initialMode="register"
          onAuthenticated={handleAuthenticated}
        />
      </main>

      <AppleFooter />
    </div>
  )
}
