'use client'

import React, { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { X } from 'lucide-react'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { AuthForm, type AuthMode } from './auth-form'

type Props = {
  onClose: () => void
  onNotify?: (message: string) => void
  initialMode?: AuthMode
  onAuthenticated?: (accountId: string, meta?: { isNewUser?: boolean }) => void
}

export function AuthModal({ onClose, onNotify, initialMode = 'signin', onAuthenticated }: Props) {
  useBodyScrollLock(true)
  const [mode, setMode] = useState<AuthMode>(initialMode)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-xl overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'register' ? 'Регистрация в Winlog' : 'Вход в Winlog'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[440px] my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute -top-11 right-0 w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white/75 hover:text-white flex items-center justify-center border border-white/[0.12] cursor-pointer transition-colors"
          aria-label="Закрыть окно"
        >
          <X size={16} />
        </button>

        <AuthForm
          variant="modal"
          initialMode={initialMode}
          mode={mode}
          onModeChange={(newMode) => setMode(newMode)}
          onNotify={onNotify}
          onAuthenticated={(accountId, meta) => {
            onAuthenticated?.(accountId, meta)
            onClose()
          }}
        />
      </motion.div>
    </div>
  )
}
