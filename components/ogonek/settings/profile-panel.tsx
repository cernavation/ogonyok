'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  Lock,
  Trash2,
  X,
} from 'lucide-react'
import { canChangeUsername } from '@/lib/ogonek/diary-engine'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type { OgonekProfile } from '@/lib/ogonek/types'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import { ProfileImageCropperModal } from '../profile/profile-image-cropper-modal'
import { InviteLinkCard } from '../friends/invite-link-card'
import { DifficultyLevelPanel } from './difficulty-level-panel'
import { UserAvatar } from '../ui'

const AVATAR_COLORS = [
  '#d76737',
  '#1d9bf0',
  '#00ba7c',
  '#7856ff',
  '#e0245e',
  '#f59e0b',
  '#27272a',
]

type Props = {
  profile: OgonekProfile
  soundEnabled?: boolean
  onUpdateProfile?: (patch: Partial<OgonekProfile>) => void
  onNotify: (msg: string) => void
}

export function ProfilePanel({
  profile,
  soundEnabled = true,
  onUpdateProfile,
  onNotify,
}: Props) {
  const { state } = useOgonekStore()
  const activeUserId = state.auth?.activeAccountId || undefined

  const initialValues = useMemo(
    () => ({
      displayName: profile.displayName || '',
      username: (profile.username || '').replace(/^@/, ''),
      bio: profile.bio || '',
      country: profile.country || '',
      city: profile.city || '',
      age: profile.age !== null && profile.age !== undefined ? String(profile.age) : '',
      phone: profile.phone || '',
      avatarColor: profile.avatarColor || '#d76737',
      avatarImage: profile.avatarImage || null,
    }),
    [profile]
  )

  const [displayName, setDisplayName] = useState(initialValues.displayName)
  const [username, setUsername] = useState(initialValues.username)
  const [bio, setBio] = useState(initialValues.bio)
  const [country, setCountry] = useState(initialValues.country)
  const [city, setCity] = useState(initialValues.city)
  const [age, setAge] = useState(initialValues.age)
  const [phone, setPhone] = useState(initialValues.phone)
  const [avatarColor, setAvatarColor] = useState(initialValues.avatarColor)
  const [avatarImage, setAvatarImage] = useState<string | null>(initialValues.avatarImage)

  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'valid' | 'taken' | 'invalid'>('idle')
  const [usernameChecking, setUsernameChecking] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [cropperFile, setCropperFile] = useState<File | null>(null)
  const [cropperOpen, setCropperOpen] = useState(false)

  useEffect(() => {
    setDisplayName(initialValues.displayName)
    setUsername(initialValues.username)
    setBio(initialValues.bio)
    setCountry(initialValues.country)
    setCity(initialValues.city)
    setAge(initialValues.age)
    setPhone(initialValues.phone)
    setAvatarColor(initialValues.avatarColor)
    setAvatarImage(initialValues.avatarImage)
  }, [initialValues])

  const usernameCheck = useMemo(
    () => canChangeUsername(profile.usernameChangedAtISO),
    [profile.usernameChangedAtISO]
  )

  const cleanUsername = username.trim().toLowerCase().replace(/^@/, '')
  const initialCleanUsername = initialValues.username.trim().toLowerCase()

  const isDirty =
    displayName !== initialValues.displayName ||
    cleanUsername !== initialCleanUsername ||
    bio !== initialValues.bio ||
    country !== initialValues.country ||
    city !== initialValues.city ||
    age !== initialValues.age ||
    phone !== initialValues.phone ||
    avatarColor !== initialValues.avatarColor ||
    (avatarImage ?? null) !== (initialValues.avatarImage ?? null)

  // Проверка доступности нового @username
  useEffect(() => {
    if (!cleanUsername || cleanUsername === initialCleanUsername) {
      setUsernameStatus('idle')
      setUsernameChecking(false)
      return
    }
    if (!usernameCheck.allowed) {
      setUsernameStatus('idle')
      setUsernameChecking(false)
      return
    }
    if (cleanUsername.length < 3 || cleanUsername.length > 24 || !/^[a-z0-9._]+$/.test(cleanUsername)) {
      setUsernameStatus('invalid')
      setUsernameChecking(false)
      return
    }

    setUsernameChecking(true)
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`)
        const data = await res.json()
        setUsernameStatus(data.available ? 'valid' : 'taken')
      } catch {
        setUsernameStatus('idle')
      } finally {
        setUsernameChecking(false)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [cleanUsername, initialCleanUsername, usernameCheck.allowed])

  const handleResetChanges = () => {
    playClick(soundEnabled)
    setDisplayName(initialValues.displayName)
    setUsername(initialValues.username)
    setBio(initialValues.bio)
    setCountry(initialValues.country)
    setCity(initialValues.city)
    setAge(initialValues.age)
    setPhone(initialValues.phone)
    setAvatarColor(initialValues.avatarColor)
    setAvatarImage(initialValues.avatarImage)
    setUsernameStatus('idle')
  }

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!isDirty) return

    if (!displayName.trim()) {
      onNotify('Укажите отображаемое имя')
      return
    }

    if (cleanUsername !== initialCleanUsername) {
      if (!usernameCheck.allowed) {
        onNotify(`Сменить @username можно через ${usernameCheck.daysLeft} дн.`)
        return
      }
      if (usernameStatus === 'invalid' || usernameStatus === 'taken') {
        onNotify('Выберите свободный и корректный @username')
        return
      }
    }

    const parsedAge = age.trim() === '' ? null : Number(age.trim())
    if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 6 || parsedAge > 120)) {
      onNotify('Укажите корректный возраст (от 6 до 120)')
      return
    }

    setIsSaving(true)
    playClick(soundEnabled)

    const patch: Partial<OgonekProfile> = {
      displayName: displayName.trim(),
      username: cleanUsername || initialCleanUsername,
      bio: bio.trim(),
      country: country.trim(),
      city: city.trim(),
      age: parsedAge !== null ? Math.round(parsedAge) : null,
      phone: phone.trim() || null,
      avatarColor,
      avatarImage,
    }

    try {
      await onUpdateProfile?.(patch)
      playSuccess(soundEnabled)
      onNotify('Изменения профиля сохранены')
    } catch {
      onNotify('Не удалось сохранить изменения')
    } finally {
      setIsSaving(false)
    }
  }

  const hasAvatarPhoto = Boolean(avatarImage && avatarImage.trim().length > 0)
  const initial = (displayName.trim()[0] || username.trim()[0] || 'W').toUpperCase()

  return (
    <div className="relative flex flex-col gap-5 p-4 sm:p-5">
      {/* Липкий верхний бар сохранения — появляется ТОЛЬКО при реальных изменениях */}
      {isDirty && (
        <div className="sticky top-[61px] z-20 -mx-1 px-3.5 py-2.5 rounded-2xl border border-[#d76737]/45 bg-[var(--bg-surface)]/95 backdrop-blur-md shadow-lg flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[12px] font-semibold text-[var(--text-primary)]">
            Есть несохранённые изменения
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleResetChanges}
              disabled={isSaving}
              className="h-8 px-3.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Отменить
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving || usernameChecking || usernameStatus === 'taken' || usernameStatus === 'invalid'}
              className="h-8 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-50 text-black text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {isSaving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              <span>Сохранить изменения</span>
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="flex flex-col gap-4">
        {/* Аватар: если фото загружено — показываем Заменить / Удалить фото; палитра цветов скрыта */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <UserAvatar
            avatarUrl={avatarImage}
            avatarColor={avatarColor}
            displayName={displayName}
            username={username}
            initials={initial}
            size={68}
            bordered
          />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                setCropperFile(file)
                setCropperOpen(true)
              }
              e.currentTarget.value = ''
            }}
          />

          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            {hasAvatarPhoto ? (
              <>
                <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                  Фото профиля установлено
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      fileInputRef.current?.click()
                    }}
                    className="h-8 px-3.5 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Camera size={13} />
                    <span>Заменить фото</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      setAvatarImage(null)
                    }}
                    className="h-8 px-3.5 rounded-full border border-rose-500/35 text-rose-500 hover:bg-rose-500/10 text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Удалить фото</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    Цвет монограммы или фото профиля
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playClick(soundEnabled)
                      fileInputRef.current?.click()
                    }}
                    className="h-7 px-3 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ImagePlus size={12} />
                    <span>Загрузить фото</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {AVATAR_COLORS.map((col) => {
                    const active = avatarColor.toLowerCase() === col.toLowerCase()
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => {
                          playClick(soundEnabled)
                          setAvatarColor(col)
                        }}
                        className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                          active
                            ? 'scale-110 border-[var(--text-primary)] ring-2 ring-[#d76737]/60'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: col }}
                        aria-label={`Выбрать цвет ${col}`}
                      />
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Основные поля профиля */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Отображаемое имя
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={60}
              placeholder="Как тебя называть?"
              className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none transition-colors"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Никнейм
              </label>
              {!usernameCheck.allowed && (
                <span className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1">
                  <Lock size={10} /> через {usernameCheck.daysLeft} дн.
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-[var(--text-secondary)] font-semibold text-[14px]">
                @
              </span>
              <input
                type="text"
                value={username}
                disabled={!usernameCheck.allowed}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={24}
                placeholder="username"
                className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] pl-8 pr-8 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none transition-colors disabled:opacity-65 disabled:cursor-not-allowed"
              />
              {usernameChecking && (
                <Loader2 size={14} className="animate-spin text-[#d76737] absolute right-3" />
              )}
              {!usernameChecking && usernameStatus === 'valid' && (
                <Check size={14} className="text-emerald-500 absolute right-3" />
              )}
              {!usernameChecking && (usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                <X size={14} className="text-rose-500 absolute right-3" />
              )}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {!usernameCheck.allowed
                ? `Менять @ник можно 1 раз в 7 дней (осталось ${usernameCheck.daysLeft} дн.)`
                : usernameStatus === 'taken'
                ? 'Этот никнейм уже занят'
                : usernameStatus === 'invalid'
                ? 'Минимум 3 символа: латиница a–z, цифры, точка или _'
                : 'Менять @username можно не чаще 1 раза в 7 дней'}
            </p>
          </div>
        </div>

        {/* О себе (Bio) */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              О себе (Bio)
            </label>
            <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {bio.length}/200
            </span>
          </div>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={200}
            rows={2}
            placeholder="Кратко о целях, пути и фокусе..."
            className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none resize-none transition-colors"
          />
        </div>

        {/* Страна / Город */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Страна
            </label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              maxLength={60}
              placeholder="Например: Молдова"
              className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none transition-colors"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Город
            </label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              maxLength={60}
              placeholder="Например: Кишинёв"
              className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none transition-colors"
            />
          </div>
        </div>

        {/* Возраст / Телефон (опционально) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Возраст (опционально)
            </label>
            <input
              type="number"
              min={6}
              max={120}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              placeholder="Не указан"
              className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none transition-colors"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Телефон (опционально)
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={32}
              placeholder="+373 ..."
              className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[#d76737] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 outline-none transition-colors"
            />
          </div>
        </div>
      </form>

      {/* Персональная ссылка-приглашение в друзья */}
      <InviteLinkCard onNotify={onNotify} soundEnabled={soundEnabled} />

      {/* Выбор уровня сложности (темпа дней 1–5) */}
      <DifficultyLevelPanel
        currentLevel={profile.difficultyLevel || profile.level || 1}
        levelChangedAtISO={profile.levelChangedAtISO}
        levelChangesUsed={profile.levelChangesUsed ?? 0}
        soundEnabled={soundEnabled}
        onNotify={onNotify}
      />

      {cropperOpen && (
        <ProfileImageCropperModal
          mode="avatar"
          initialFile={cropperFile}
          userId={activeUserId}
          onClose={() => {
            setCropperOpen(false)
            setCropperFile(null)
          }}
          onApplyImage={(url) => {
            setAvatarImage(url)
            setCropperOpen(false)
            setCropperFile(null)
          }}
          onRemovePhoto={() => {
            setAvatarImage(null)
          }}
          onNotify={onNotify}
          soundEnabled={soundEnabled}
        />
      )}
    </div>
  )
}
