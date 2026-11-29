'use client'

import React from 'react'
import { AppleNavbar } from '@/components/ogonek/landing/apple-navbar'
import { AppleFooter } from '@/components/ogonek/landing/apple-footer'
import { AuthForm } from '@/components/ogonek/auth/auth-form'
import { resolveBrowserSession } from '@/lib/ogonek/client-session'
import { syncSupabaseAuthNow } from '@/lib/ogonek/use-ogonek-store'

export default function RegisterPage() {
  const getSafeRedirect = (defaultUrl = '/app') => {
    if (typeof window === 'undefined') return defaultUrl
    const raw = new URLSearchParams(window.location.search).get('redirect') || ''
    if ((raw.startsWith('/app') || raw.startsWith('/invite/')) && !raw.startsWith('//')) {
      return raw
    }
    return defaultUrl
  }

  React.useEffect(() => {
    let active = true
    ;(async () => {
      const synced = await syncSupabaseAuthNow()
      const session = synced ? { authenticated: true } : await resolveBrowserSession()
      if (active && session.authenticated) {
        window.location.replace(getSafeRedirect())
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const handleAuthenticated = (_accountId: string, meta?: { isNewUser?: boolean }) => {
    window.location.href = getSafeRedirect(meta?.isNewUser ? '/app?wizard=1' : '/app')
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
