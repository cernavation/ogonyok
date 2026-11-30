"use client"

import React, { useEffect, useState, useRef } from "react"
import dynamic from "next/dynamic"
import { getFastAuthHint } from "@/lib/ogonek/client-session"
import { isAppPathname } from "@/lib/ogonek/routes"

// Dynamic import with ssr: false ensures WebGL canvas initializes strictly on client
const GlassRevealPriday = dynamic(
  () => import("@/components/ui/liquid-glass-logo-reveal").then((mod) => mod.GlassRevealPriday),
  { ssr: false }
)

const LIGHTWEIGHT_PRELOAD_ASSETS = [
  "/media/landing/mode-sport.jpg",
  "/media/landing/together.jpg",
  "/media/landing/ritual.jpg",
]

function preloadImageWithTimeout(src: string, timeoutMs = 800): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (!settled) {
        settled = true
        resolve()
      }
    }
    const timer = setTimeout(done, timeoutMs)
    const img = new Image()
    img.onload = () => {
      clearTimeout(timer)
      done()
    }
    img.onerror = () => {
      clearTimeout(timer)
      done()
    }
    img.src = src
  })
}

export function Preloader() {
  const [mounted, setMounted] = useState(false)
  const [isExiting, setIsExiting] = useState(false)
  const [progress, setProgress] = useState(18)
  const timerStarted = useRef(false)

  useEffect(() => {
    if (typeof window === "undefined") return

    // Never show preloader inside the app, login, register, or if already shown in this session
    const path = window.location.pathname
    const isAppRoute =
      isAppPathname(path) ||
      path.startsWith('/login') ||
      path.startsWith('/register') ||
      path.startsWith('/auth') ||
      path.startsWith('/invite')

    const alreadyPreloaded = sessionStorage.getItem('priday_preloaded') === '1'
    const isUserLoggedIn = getFastAuthHint().signedIn

    if (
      isAppRoute ||
      alreadyPreloaded ||
      isUserLoggedIn ||
      (window as any).__PRIDAY_SKIP_PRELOADER__ ||
      window.location.search.includes("skip_preloader=1")
    ) {
      return
    }

    setMounted(true)

    if (timerStarted.current) return
    timerStarted.current = true

    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    const MIN_VISIBLE_MS = 380
    const MAX_VISIBLE_MS = 950
    let dismissed = false
    let loadedCount = 0
    const totalCount = LIGHTWEIGHT_PRELOAD_ASSETS.length

    const updateProgress = () => {
      loadedCount += 1
      const ratio = loadedCount / totalCount
      setProgress((prev) => Math.max(prev, Math.round(25 + ratio * 65)))
    }

    const dismiss = () => {
      if (dismissed) return
      dismissed = true
      setProgress(100)
      try {
        sessionStorage.setItem('priday_preloaded', '1')
      } catch {}
      setIsExiting(true)
      document.body.style.overflow = originalOverflow
      setTimeout(() => {
        setMounted(false)
      }, 240)
    }

    // Жёсткий потолок длительности прелоадера: <= ~1.2с вместе с выходом
    const hardDeadlineTimer = setTimeout(dismiss, MAX_VISIBLE_MS)

    const domReadyPromise =
      document.readyState === "complete" || document.readyState === "interactive"
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            window.addEventListener("DOMContentLoaded", () => resolve(), { once: true })
          })

    const minTimerPromise = new Promise<void>((resolve) => setTimeout(resolve, MIN_VISIBLE_MS))
    const assetsPromise = Promise.all(
      LIGHTWEIGHT_PRELOAD_ASSETS.map((src) => preloadImageWithTimeout(src, 700).then(updateProgress))
    )

    Promise.all([domReadyPromise, minTimerPromise, assetsPromise])
      .then(dismiss)
      .catch(dismiss)

    return () => {
      clearTimeout(hardDeadlineTimer)
      document.body.style.overflow = originalOverflow
    }
  }, [])

  if (!mounted) return null

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Загрузка Winlog"
      data-testid="winlog-preloader"
      className={`fixed inset-0 z-[99999] bg-[#060608] flex flex-col items-center justify-center select-none overflow-hidden transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isExiting
          ? "opacity-0 pointer-events-none scale-[1.01]"
          : "opacity-100 pointer-events-auto scale-100"
      }`}
    >
      {/* Center LiquidGlass / Terracotta Glow (#d76737) */}
      <div className="relative w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] flex items-center justify-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-6 rounded-full opacity-40 blur-3xl"
          style={{ background: "radial-gradient(circle, rgba(215,103,55,0.28) 0%, rgba(215,103,55,0) 72%)" }}
        />
        <GlassRevealPriday className="w-full h-full relative z-10" loop={false} />
      </div>

      {/* Brand Title & Subtle Progress Indicator (#d76737) */}
      <div className="flex flex-col items-center gap-2.5 mt-4 relative z-10">
        <div className="flex items-center gap-2">
          <span className="text-[17px] sm:text-[19px] font-semibold tracking-tight text-white/95">
            Winlog
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-[#d76737] animate-pulse" />
        </div>

        <p className="text-[11px] sm:text-[12px] text-[#86868b] tracking-wider uppercase font-medium">
          Твой личный дневник силы
        </p>

        <div className="w-40 sm:w-48 h-[2px] bg-[#d76737]/20 rounded-full overflow-hidden mt-2 relative">
          <div
            className="h-full bg-[#d76737] rounded-full transition-all duration-200 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  )
}

export default Preloader
