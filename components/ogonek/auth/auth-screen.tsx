'use client'

import { motion } from 'motion/react'
import { AuthForm } from './auth-form'

type Props = {
  onAuthenticated?: (accountId: string, meta?: { isNewUser?: boolean }) => void
  onNotify?: (message: string) => void
}

/**
 * Полноэкранный экран входа и регистрации Winlog в Pure Black стиле.
 */
export function AuthScreen({ onAuthenticated, onNotify }: Props) {
  return (
    <motion.div
      className="min-h-screen w-full bg-[#060608] text-white flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Вход и регистрация Winlog"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="w-full max-w-[440px] mx-auto">
        <AuthForm
          variant="screen"
          onAuthenticated={onAuthenticated}
          onNotify={onNotify}
        />
      </div>
    </motion.div>
  )
}
