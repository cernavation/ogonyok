'use client'

import React, { useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'
import { exportStoreAsJson, validateAndImportJson } from '@/lib/ogonek/storage'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { OgonekStoreState } from '@/lib/ogonek/types'

type Props = {
  state: OgonekStoreState
  onImportState: (newState: OgonekStoreState) => void
  onResetToDefaults: () => void
  onNotify: (msg: string) => void
}

export function DataPanel({
  state,
  onImportState,
  onResetToDefaults,
  onNotify,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [deletePassword, setDeletePassword] = useState('')
  const [deletingAccount, setDeletingAccount] = useState(false)

  const handleExport = () => {
    playClick(state.soundEnabled)
    const json = exportStoreAsJson(state)
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `winlog-backup-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    playSuccess(state.soundEnabled)
    onNotify('Резервная копия JSON скачана')
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.currentTarget.value = ''
    if (!file) return

    try {
      const text = await file.text()
      const parsed = validateAndImportJson(text)
      if (!parsed.success) {
        onNotify(parsed.error || 'Некорректный формат файла резервной копии')
        return
      }
      onImportState(parsed.data)
      playSuccess(state.soundEnabled)
      onNotify(`Импорт завершён: восстановлено ${parsed.data.days.length} дней`)
    } catch {
      onNotify('Не удалось прочитать JSON-файл')
    }
  }

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deletePassword.trim()) {
      onNotify('Введите пароль для подтверждения')
      return
    }

    setDeletingAccount(true)
    playClick(state.soundEnabled)
    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: deletePassword,
          userId: state.auth.activeAccountId || undefined,
          username: state.profile.username || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        onNotify(data.error || 'Не удалось удалить аккаунт')
        return
      }
      playSuccess(state.soundEnabled)
      onNotify('Аккаунт удалён')
      setDeleteModalOpen(false)
      if (typeof window !== 'undefined') {
        window.localStorage.clear()
        window.location.replace('/ru')
      }
    } catch {
      onNotify('Ошибка соединения при удалении аккаунта')
    } finally {
      setDeletingAccount(false)
    }
  }

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleImport}
      />

      {/* Экспорт / Импорт JSON */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
        <div>
          <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
            Экспорт и восстановление данных
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
            Вся твоя летопись ({state.days.length} дн.), заметки и настройки в одном JSON-файле.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            className="h-10 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download size={15} />
            <span>Экспорт JSON</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playClick(state.soundEnabled)
              fileInputRef.current?.click()
            }}
            className="h-10 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Upload size={15} />
            <span>Импорт JSON</span>
          </button>
        </div>
      </div>

      {/* Сброс локального кэша */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="text-[13px] font-bold text-[var(--text-primary)]">
            Сбросить локальное состояние
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Очищает локальный кэш браузера без удаления данных в облаке
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && !window.confirm('Сбросить локальные данные этого устройства?')) return
            playClick(state.soundEnabled)
            onResetToDefaults()
            onNotify('Локальное состояние сброшено')
          }}
          className="h-9 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RotateCcw size={13} />
          <span>Сбросить</span>
        </button>
      </div>

      {/* Удаление аккаунта (опасная зона) */}
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-rose-500 flex items-center gap-1.5">
            <AlertTriangle size={15} />
            <span>Удалить аккаунт навсегда</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Безвозвратно стирает профиль, записи летописи и чаты
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playClick(state.soundEnabled)
            setDeleteModalOpen(true)
          }}
          className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Trash2 size={13} />
          <span>Удалить аккаунт</span>
        </button>
      </div>

      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deletingAccount && setDeleteModalOpen(false)}
        >
          <form
            onSubmit={handleDeleteAccount}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl flex flex-col gap-4"
          >
            <div>
              <h4 className="text-[16px] font-bold text-rose-500 flex items-center gap-2">
                <AlertTriangle size={18} /> Подтверждение удаления
              </h4>
              <p className="text-[13px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                Это действие необратимо. Введите пароль от аккаунта для подтверждения.
              </p>
            </div>

            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Ваш пароль"
              autoFocus
              className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:border-rose-500 px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteModalOpen(false)}
                className="h-9 px-4 rounded-full border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] text-[13px] font-semibold cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={deletingAccount || !deletePassword.trim()}
                className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {deletingAccount ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>Удалить навсегда</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
