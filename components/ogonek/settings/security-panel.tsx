'use client'

import React, { useState } from 'react'
import { KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { getSupabase } from '@/lib/supabase/client'
import { playClick, playSuccess } from '@/lib/ogonek/sound'

type Props = {
  onNotify: (msg: string) => void
  soundEnabled?: boolean
}

export function SecurityPanel({ onNotify, soundEnabled = true }: Props) {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [updatingPassword, setUpdatingPassword] = useState(false)
  const [signingOutOthers, setSigningOutOthers] = useState(false)

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 6) {
      onNotify('Пароль должен содержать минимум 6 символов')
      return
    }
    if (newPassword !== confirmPassword) {
      onNotify('Пароли не совпадают')
      return
    }

    const supabase = getSupabase()
    if (!supabase) {
      onNotify('Облачная авторизация не подключена')
      return
    }

    setUpdatingPassword(true)
    playClick(soundEnabled)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) {
        onNotify(error.message || 'Не удалось обновить пароль')
      } else {
        playSuccess(soundEnabled)
        setNewPassword('')
        setConfirmPassword('')
        onNotify('Пароль успешно обновлён')
      }
    } catch {
      onNotify('Ошибка соединения при обновлении пароля')
    } finally {
      setUpdatingPassword(false)
    }
  }

  const handleSignOutOthers = async () => {
    const supabase = getSupabase()
    if (!supabase) {
      onNotify('Облачная авторизация не подключена')
      return
    }

    setSigningOutOthers(true)
    playClick(soundEnabled)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' })
      if (error) {
        onNotify(error.message || 'Не удалось завершить другие сессии')
      } else {
        playSuccess(soundEnabled)
        onNotify('Все остальные активные сессии завершены')
      }
    } catch {
      onNotify('Ошибка при завершении сессий')
    } finally {
      setSigningOutOthers(false)
    }
  }

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-4">
      {/* Смена пароля */}
      <form
        onSubmit={handleUpdatePassword}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3"
      >
        <div>
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <KeyRound size={15} className="text-[#d76737]" />
            <span>Смена пароля</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Новый пароль сразу вступит в силу для твоего аккаунта
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Новый пароль (от 6 символов)"
            autoComplete="new-password"
            className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none"
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Повторите новый пароль"
            autoComplete="new-password"
            className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none"
          />
        </div>

        <div>
          <button
            type="submit"
            disabled={updatingPassword || !newPassword || !confirmPassword}
            className="h-9 px-5 rounded-full bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-45 text-black text-[13px] font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            {updatingPassword && <Loader2 size={14} className="animate-spin" />}
            <span>Обновить пароль</span>
          </button>
        </div>
      </form>

      {/* Активные сессии */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ShieldCheck size={15} className="text-emerald-500" />
            <span>Активные сессии</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Выйти из аккаунта на всех остальных устройствах, кроме текущего браузера
          </p>
        </div>

        <button
          type="button"
          onClick={handleSignOutOthers}
          disabled={signingOutOthers}
          className="h-9 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          {signingOutOthers ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />}
          <span>Завершить другие сессии</span>
        </button>
      </div>
    </div>
  )
}
