'use client'

import { useEffect } from 'react'

const SW_RELOAD_GUARD_KEY = 'winlog_sw_reloaded_ts'
const SW_RELOAD_COOLDOWN_MS = 15_000

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return
    }

    const hadController = Boolean(navigator.serviceWorker.controller)
    let reloading = false
    let registrationRef: ServiceWorkerRegistration | null = null

    const onControllerChange = () => {
      if (reloading || !hadController) return
      try {
        const lastReloadTs = Number(sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || '0')
        if (Number.isFinite(lastReloadTs) && Date.now() - lastReloadTs < SW_RELOAD_COOLDOWN_MS) {
          return
        }
        sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()))
      } catch {}
      reloading = true
      window.location.reload()
    }

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)

    const registerAndCheckUpdate = () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((registration) => {
          registrationRef = registration
          return registration.update().catch(() => {})
        })
        .catch(() => {
          // Ignore registration failures in unsupported contexts
        })
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (registrationRef) {
          void registrationRef.update().catch(() => {})
        } else {
          registerAndCheckUpdate()
        }
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)

    let loadAttached = false
    if (document.readyState === 'complete') {
      registerAndCheckUpdate()
    } else {
      loadAttached = true
      window.addEventListener('load', registerAndCheckUpdate)
    }

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (loadAttached) {
        window.removeEventListener('load', registerAndCheckUpdate)
      }
    }
  }, [])

  return null
}
