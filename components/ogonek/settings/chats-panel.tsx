'use client'

import React, { useEffect, useState } from 'react'
import { Check, CornerDownLeft, FileEdit, ImageDown, Trash2 } from 'lucide-react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'

const STORAGE_KEY = 'ogonek.chat.settings.v1'

type ChatSettings = {
  sendByEnter: boolean
  saveDrafts: boolean
  autoDownloadPhotos: boolean
}

const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  sendByEnter: true,
  saveDrafts: true,
  autoDownloadPhotos: true,
}

type Props = {
  soundEnabled?: boolean
  onNotify: (msg: string) => void
}

export function ChatsPanel({ soundEnabled = true, onNotify }: Props) {
  const [settings, setSettings] = useState<ChatSettings>(DEFAULT_CHAT_SETTINGS)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      setSettings({
        sendByEnter: typeof parsed.sendByEnter === 'boolean' ? parsed.sendByEnter : true,
        saveDrafts: typeof parsed.saveDrafts === 'boolean' ? parsed.saveDrafts : true,
        autoDownloadPhotos: typeof parsed.autoDownloadPhotos === 'boolean' ? parsed.autoDownloadPhotos : true,
      })
    } catch {}
  }, [])

  const updateSetting = <K extends keyof ChatSettings>(key: K, value: ChatSettings[K], toast: string) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value }
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
          window.dispatchEvent(new CustomEvent('ogonek:chat-settings-changed', { detail: next }))
        } catch {}
      }
      return next
    })
    playSuccess(soundEnabled)
    onNotify(toast)
  }

  const clearChatCache = () => {
    playClick(soundEnabled)
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('ogonek.draft.composer')
      } catch {}
    }
    onNotify('Локальный кэш и черновики чатов очищены')
  }

  return (
    <div className="p-4 sm:p-5 flex flex-col gap-4">
      {/* Клавиша отправки сообщения */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
        <div>
          <h3 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <CornerDownLeft size={15} className="text-[#d76737]" />
            <span>Отправка сообщения</span>
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Выбери удобное сочетание клавиш для поля ввода в Чатах
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => updateSetting('sendByEnter', true, 'Отправка по Enter включена')}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
              settings.sendByEnter
                ? 'bg-[#d76737] border-[#d76737] text-black'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div>
              <div className="text-[13px] font-bold">Enter</div>
              <div className={`text-[11px] ${settings.sendByEnter ? 'text-black/80' : 'text-[var(--text-secondary)]'}`}>
                Перенос строки: Shift + Enter
              </div>
            </div>
            {settings.sendByEnter && <Check size={15} className="text-black shrink-0" strokeWidth={2.8} />}
          </button>

          <button
            type="button"
            onClick={() => updateSetting('sendByEnter', false, 'Отправка по Cmd/Ctrl + Enter включена')}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
              !settings.sendByEnter
                ? 'bg-[#d76737] border-[#d76737] text-black'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div>
              <div className="text-[13px] font-bold">Cmd / Ctrl + Enter</div>
              <div className={`text-[11px] ${!settings.sendByEnter ? 'text-black/80' : 'text-[var(--text-secondary)]'}`}>
                Enter переносит строку
              </div>
            </div>
            {!settings.sendByEnter && <Check size={15} className="text-black shrink-0" strokeWidth={2.8} />}
          </button>
        </div>
      </div>

      {/* Черновики и автозагрузка */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1 divide-y divide-[var(--border-subtle)]">
        <div className="py-3 gap-4 flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-[var(--text-primary)] flex items-center gap-2">
              <FileEdit size={14} className="text-[#d76737] shrink-0" />
              <span>Сохранять черновики</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Неотправленный текст сохраняется при переключении между диалогами
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.saveDrafts}
            aria-label="Сохранять черновики"
            onClick={() =>
              updateSetting(
                'saveDrafts',
                !settings.saveDrafts,
                !settings.saveDrafts ? 'Черновики сохраняются' : 'Черновики отключены'
              )
            }
            className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
              settings.saveDrafts ? 'bg-[#d76737]' : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full transition-transform ${
                settings.saveDrafts ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[var(--text-secondary)]'
              }`}
            />
          </button>
        </div>

        <div className="py-3 gap-4 flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-[var(--text-primary)] flex items-center gap-2">
              <ImageDown size={14} className="text-[#d76737] shrink-0" />
              <span>Автозагрузка фото</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Автоматически подгружать превью изображений в диалогах
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoDownloadPhotos}
            aria-label="Автозагрузка фото"
            onClick={() =>
              updateSetting(
                'autoDownloadPhotos',
                !settings.autoDownloadPhotos,
                !settings.autoDownloadPhotos ? 'Автозагрузка фото включена' : 'Автозагрузка фото отключена'
              )
            }
            className={`w-11 h-6 rounded-full transition-colors relative flex items-center px-0.5 shrink-0 cursor-pointer ${
              settings.autoDownloadPhotos ? 'bg-[#d76737]' : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full transition-transform ${
                settings.autoDownloadPhotos ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[var(--text-secondary)]'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Кэш чатов */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[13px] font-bold text-[var(--text-primary)]">Очистить локальный кэш чатов</div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            История переписок в облаке останется на месте
          </div>
        </div>
        <button
          type="button"
          onClick={clearChatCache}
          className="h-9 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Trash2 size={13} />
          <span>Очистить</span>
        </button>
      </div>
    </div>
  )
}
