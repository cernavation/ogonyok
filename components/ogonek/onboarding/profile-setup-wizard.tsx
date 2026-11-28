'use client'

import React, { useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Eye,
  Flame,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Shield,
  Trash2,
  Users,
  Globe,
} from 'lucide-react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import type {
  InteractionAudience,
  OgonekProfile,
  PrivacySettings,
  VisibilityLevel,
} from '@/lib/ogonek/types'
import { usePhotoUrl } from '@/lib/ogonek/use-photo-url'
import { updateProfileInDb } from '@/lib/supabase/api'
import { ProfileImageCropperModal } from '../profile/profile-image-cropper-modal'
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

const PACE_OPTIONS = [
  {
    level: 1,
    title: '1 гордость',
    quota: '1 гордость и 1 благодарность в день',
    desc: 'Мягкий старт за пару минут перед сном.',
    recommended: false,
  },
  {
    level: 2,
    title: '2 гордости',
    quota: '2 гордости и 2 благодарности в день',
    desc: 'Спокойный баланс работы и личных побед.',
    recommended: false,
  },
  {
    level: 3,
    title: '3 гордости',
    quota: '3 гордости и 3 благодарности в день',
    desc: 'Золотой стандарт фокуса и дисциплины.',
    recommended: true,
  },
  {
    level: 4,
    title: '4 гордости',
    quota: '4 гордости и 4 благодарности в день',
    desc: 'Высокая планка и плотный вечерний разбор.',
    recommended: false,
  },
  {
    level: 5,
    title: '5 гордостей',
    quota: '5 гордостей и 5 благодарностей в день',
    desc: 'Максимальный режим для глубокой фиксации пути.',
    recommended: false,
  },
]

type PrivacyPresetId = 'private' | 'friends' | 'public'

const PRIVACY_PRESETS: Array<{
  id: PrivacyPresetId
  title: string
  subtitle: string
  values: {
    whoCanFind: InteractionAudience
    showInLeaderboard: InteractionAudience
    whoCanMessage: InteractionAudience
    allowGroupInvitesFrom: InteractionAudience
    defaultDayVisibility: VisibilityLevel
  }
}> = [
  {
    id: 'private',
    title: 'Полностью приватный',
    subtitle: 'Только для себя, скрыт в поиске и рейтинге',
    values: {
      whoCanFind: 'nobody',
      showInLeaderboard: 'nobody',
      whoCanMessage: 'nobody',
      allowGroupInvitesFrom: 'nobody',
      defaultDayVisibility: 'private',
    },
  },
  {
    id: 'friends',
    title: 'Для близких (Друзья)',
    subtitle: 'Открыт друзьям и закрытому кругу',
    values: {
      whoCanFind: 'friends',
      showInLeaderboard: 'friends',
      whoCanMessage: 'friends',
      allowGroupInvitesFrom: 'friends',
      defaultDayVisibility: 'friends',
    },
  },
  {
    id: 'public',
    title: 'Публичный',
    subtitle: 'Открытый профиль и участие в рейтинге',
    values: {
      whoCanFind: 'everyone',
      showInLeaderboard: 'everyone',
      whoCanMessage: 'everyone',
      allowGroupInvitesFrom: 'everyone',
      defaultDayVisibility: 'public',
    },
  },
]

type Props = {
  userId?: string
  profile: OgonekProfile
  privacy: PrivacySettings
  soundEnabled?: boolean
  onUpdateProfile: (patch: Partial<OgonekProfile>) => void
  onUpdatePrivacy: (patch: Partial<PrivacySettings>) => void
  onComplete: () => void
  onNotify: (msg: string) => void
}

const STEP_TRANSITION = { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const }

function SegmentedPillRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Array<{ id: T; label: string }>
  onChange: (next: T) => void
}) {
  return (
    <div className="flex flex-col gap-2 py-3 border-b border-white/[0.06] last:border-b-0">
      <span className="text-[13px] font-medium text-white/85">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`px-3 py-1.5 !min-h-[34px] rounded-full text-[12px] font-semibold transition-colors duration-100 cursor-pointer border whitespace-nowrap ${
                active
                  ? 'bg-[#d76737] border-[#d76737] text-black'
                  : 'bg-[#0e0e12] border-white/[0.1] text-white/65 hover:text-white hover:border-white/25'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ProfileSetupWizard({
  userId,
  profile,
  privacy,
  soundEnabled = true,
  onUpdateProfile,
  onUpdatePrivacy,
  onComplete,
  onNotify,
}: Props) {
  const [step, setStep] = useState<1 | 2 | 3 | 'welcome'>(1)

  // Step 1 fields
  const [displayName, setDisplayName] = useState(
    profile.displayName || profile.username || ''
  )
  const [avatarImage, setAvatarImage] = useState<string | null>(profile.avatarImage || null)
  const [avatarColor, setAvatarColor] = useState<string>(profile.avatarColor || '#d76737')
  const [bannerImage, setBannerImage] = useState<string | null>(
    profile.bannerImage || profile.coverUrl || null
  )
  const [bio, setBio] = useState(profile.bio || '')
  const [country, setCountry] = useState(profile.country || '')
  const [city, setCity] = useState(profile.city || '')
  const [age, setAge] = useState(
    profile.age !== null && profile.age !== undefined ? String(profile.age) : ''
  )
  const [phone, setPhone] = useState(profile.phone || '')

  // Step 2 pace
  const [level, setLevel] = useState<number>(
    Math.max(1, Math.min(5, Number(profile.difficultyLevel || profile.level || 3)))
  )

  // Step 3 privacy settings
  const [whoCanFind, setWhoCanFind] = useState<InteractionAudience>(
    privacy.whoCanFind || 'everyone'
  )
  const [showInLeaderboard, setShowInLeaderboard] = useState<InteractionAudience>(
    privacy.showInLeaderboard || 'everyone'
  )
  const [whoCanMessage, setWhoCanMessage] = useState<InteractionAudience>(
    privacy.allowMessagesFrom || privacy.whoCanMessage || 'everyone'
  )
  const [allowGroupInvitesFrom, setAllowGroupInvitesFrom] = useState<InteractionAudience>(
    privacy.allowGroupInvitesFrom || 'friends'
  )
  const [defaultDayVisibility, setDefaultDayVisibility] = useState<VisibilityLevel>(
    privacy.defaultDayVisibility === 'private' ||
      privacy.defaultDayVisibility === 'friends' ||
      privacy.defaultDayVisibility === 'public'
      ? privacy.defaultDayVisibility
      : 'public'
  )

  // Cropper modal state
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const bannerInputRef = useRef<HTMLInputElement>(null)
  const [cropperMode, setCropperMode] = useState<'avatar' | 'cover' | null>(null)
  const [cropperFile, setCropperFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)

  const resolvedAvatarUrl = usePhotoUrl(avatarImage)
  const resolvedBannerUrl = usePhotoUrl(bannerImage)

  const activePreset = useMemo<PrivacyPresetId | null>(() => {
    for (const preset of PRIVACY_PRESETS) {
      const v = preset.values
      if (
        v.whoCanFind === whoCanFind &&
        v.showInLeaderboard === showInLeaderboard &&
        v.whoCanMessage === whoCanMessage &&
        v.allowGroupInvitesFrom === allowGroupInvitesFrom &&
        v.defaultDayVisibility === defaultDayVisibility
      ) {
        return preset.id
      }
    }
    return null
  }, [
    whoCanFind,
    showInLeaderboard,
    whoCanMessage,
    allowGroupInvitesFrom,
    defaultDayVisibility,
  ])

  const cleanUsername = (profile.username || 'user').replace(/^@+/, '')
  const trimmedName = displayName.trim() || `@${cleanUsername}`
  const firstName = trimmedName.split(/\s+/)[0] || trimmedName
  const initial = (trimmedName[0] || cleanUsername[0] || 'W').toUpperCase()
  const locationLabel = [city.trim(), country.trim()].filter(Boolean).join(', ')

  const privacyBadge = useMemo(() => {
    if (activePreset === 'private') return { label: 'Приватный', Icon: Lock }
    if (activePreset === 'friends') return { label: 'Для близких', Icon: Users }
    if (activePreset === 'public') return { label: 'Публичный', Icon: Globe }
    return { label: 'Своя приватность', Icon: Shield }
  }, [activePreset])

  const applyPreset = (presetId: PrivacyPresetId) => {
    const preset = PRIVACY_PRESETS.find((p) => p.id === presetId)
    if (!preset) return
    playClick(soundEnabled)
    setWhoCanFind(preset.values.whoCanFind)
    setShowInLeaderboard(preset.values.showInLeaderboard)
    setWhoCanMessage(preset.values.whoCanMessage)
    setAllowGroupInvitesFrom(preset.values.allowGroupInvitesFrom)
    setDefaultDayVisibility(preset.values.defaultDayVisibility)
  }

  const handleOpenCropper = (mode: 'avatar' | 'cover', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCropperFile(file)
    setCropperMode(mode)
  }

  const handleFinishStep3 = () => {
    playSuccess(soundEnabled)
    setStep('welcome')
  }

  const handleCompleteOnboarding = async () => {
    if (saving) return
    playClick(soundEnabled)
    setSaving(true)

    const parsedAge = age.trim() === '' ? null : Number(age.trim())
    const validAge =
      parsedAge !== null && Number.isFinite(parsedAge) && parsedAge >= 6 && parsedAge <= 120
        ? Math.round(parsedAge)
        : null

    const nextDisplayName = displayName.trim() || cleanUsername
    const nowISO = new Date().toISOString()

    const profilePatch: Partial<OgonekProfile> = {
      displayName: nextDisplayName,
      bio: bio.trim(),
      country: country.trim(),
      city: city.trim(),
      age: validAge,
      phone: phone.trim() || null,
      avatarColor,
      avatarImage,
      bannerImage,
      coverUrl: bannerImage,
      level,
      difficultyLevel: level,
      levelChangesUsed: 0,
      onboarding_completed: true,
    }

    const privacyPatch: Partial<PrivacySettings> = {
      profileVisibility: defaultDayVisibility === 'private' ? 'private' : 'public',
      whoCanFind,
      isHiddenFromSearch: whoCanFind === 'nobody',
      searchableByUsername: whoCanFind !== 'nobody',
      showInLeaderboard,
      hideFromLeaderboards: showInLeaderboard === 'nobody',
      whoCanMessage,
      allowMessagesFrom: whoCanMessage,
      chatPolicy: whoCanMessage,
      allowGroupInvitesFrom,
      defaultDayVisibility,
      updatedAtISO: nowISO,
    }

    try {
      onUpdateProfile(profilePatch)
      onUpdatePrivacy(privacyPatch)

      if (userId && !userId.startsWith('anon-') && !userId.startsWith('acct-guest')) {
        await updateProfileInDb(userId, {
          display_name: nextDisplayName,
          bio: bio.trim(),
          country: country.trim(),
          city: city.trim(),
          age: validAge,
          phone: phone.trim() || null,
          avatar_color: avatarColor,
          avatar_image: avatarImage,
          avatar_url: avatarImage,
          banner_image: bannerImage,
          cover_url: bannerImage,
          level,
          difficulty_level: level,
          level_changes_used: 0,
          who_can_find: whoCanFind,
          is_hidden_from_search: whoCanFind === 'nobody',
          show_in_leaderboard: showInLeaderboard,
          in_leaderboard: showInLeaderboard !== 'nobody',
          who_can_message: whoCanMessage,
          allow_messages_from: whoCanMessage,
          allow_group_invites_from: allowGroupInvitesFrom,
          default_visibility: defaultDayVisibility,
          default_day_visibility: defaultDayVisibility,
          onboarding_completed: true,
          privacy: {
            ...privacy,
            ...privacyPatch,
            country: country.trim(),
            phone: phone.trim() || null,
            onboarding_completed: true,
          },
          settings: {
            level,
            level_changes_used: 0,
            onboarding_completed: true,
          },
        } as any).catch(() => {})
      }

      if (typeof window !== 'undefined') {
        try {
          if (userId) localStorage.setItem(`winlog:onboarding-completed:${userId}`, 'true')
          sessionStorage.removeItem('winlog:just-registered')
        } catch {}
      }

      playSuccess(soundEnabled)
      onComplete()
    } finally {
      setSaving(false)
    }
  }

  const numericStep = step === 'welcome' ? 3 : step

  return (
    <div
      className="fixed inset-0 z-50 bg-[#060608] text-white overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Мастер настройки профиля Winlog"
    >
      <div className="min-h-screen w-full max-w-5xl mx-auto px-4 py-6 sm:px-6 sm:py-10 flex flex-col justify-center">
        {/* Верхний бар мастера */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
                  fill="#d76737"
                />
              </svg>
            </div>
            <span className="text-[15px] font-bold tracking-tight text-white">Winlog</span>
          </div>

          {step !== 'welcome' && (
            <div className="flex items-center gap-3">
              <span className="text-[12px] font-mono text-white/60">
                Шаг {numericStep} из 3
              </span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3].map((s) => (
                  <div
                    key={s}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      numericStep >= s ? 'w-7 bg-[#d76737]' : 'w-5 bg-white/15'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Основной контент: либо 3 шага + живое превью, либо финальный экран Welcome */}
        <AnimatePresence mode="wait">
          {step === 'welcome' ? (
            <motion.div
              key="wizard-welcome"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={STEP_TRANSITION}
              className="max-w-[460px] w-full mx-auto rounded-3xl bg-[#08080a] border border-white/[0.12] p-8 sm:p-10 text-center shadow-[0_32px_90px_rgba(0,0,0,0.95)]"
            >
              <div className="w-16 h-16 rounded-full bg-[#d76737] text-black flex items-center justify-center mx-auto mb-6 shadow-[0_0_40px_rgba(215,103,55,0.3)]">
                <Check size={30} strokeWidth={3} />
              </div>

              <h1 className="text-[26px] sm:text-[30px] font-bold tracking-tight text-white leading-tight">
                Добро пожаловать, {firstName}!
              </h1>
              <p className="text-[14px] sm:text-[15px] text-white/65 mt-3 leading-relaxed">
                Твой профиль Winlog готов. Время зафиксировать первый день.
              </p>

              {/* Компактная сводка выбранного профиля */}
              <div className="mt-6 p-4 rounded-2xl bg-[#0d0d11] border border-white/[0.1] flex items-center gap-3 text-left">
                <UserAvatar
                  avatarUrl={resolvedAvatarUrl}
                  avatarColor={avatarColor}
                  displayName={trimmedName}
                  username={cleanUsername}
                  initials={initial}
                  size={44}
                  bordered
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-bold text-white truncate">{trimmedName}</div>
                  <div className="text-[12px] text-white/50 truncate font-mono">
                    @{cleanUsername} · {level} {level === 1 ? 'гордость' : level < 5 ? 'гордости' : 'гордостей'}/день · {privacyBadge.label}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCompleteOnboarding}
                disabled={saving}
                className="mt-7 w-full h-12 px-6 rounded-2xl bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-60 text-black text-[15px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer border-none active:scale-[0.99]"
              >
                {saving ? (
                  <>
                    <Loader2 size={16} className="animate-spin text-black" />
                    <span>Открываем Winlog...</span>
                  </>
                ) : (
                  <>
                    <span>Открыть Winlog</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </motion.div>
          ) : (
            <motion.div
              key="wizard-steps-layout"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={STEP_TRANSITION}
              className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start"
            >
              {/* ── ЖИВАЯ ПРЕВЬЮ-КАРТОЧКА (сверху на мобиле, справа на десктопе) ── */}
              <aside className="order-1 lg:order-2 lg:sticky lg:top-8 w-full">
                <div
                  className="rounded-3xl bg-[#08080a] border border-white/[0.12] overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
                  data-testid="live-profile-preview"
                >
                  {/* Баннер / обложка */}
                  <div className="relative h-24 sm:h-28 bg-gradient-to-br from-[#16161b] via-[#101014] to-[#08080a] overflow-hidden">
                    {resolvedBannerUrl ? (
                      <img
                        src={resolvedBannerUrl}
                        alt="Обложка профиля"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className="w-full h-full opacity-40"
                        style={{
                          background:
                            'radial-gradient(circle at 20% 30%, rgba(215,103,55,0.28), transparent 60%)',
                        }}
                      />
                    )}
                    <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-[10px] font-mono text-white/80">
                      <Eye size={11} className="text-[#d76737]" />
                      <span>Живое превью</span>
                    </div>
                  </div>

                  {/* Аватар + мета-бейдж */}
                  <div className="px-5 pb-5">
                    <div className="flex items-end justify-between gap-3 -mt-9 mb-3 relative z-10">
                      <div className="rounded-full ring-4 ring-[#08080a]">
                        <UserAvatar
                          avatarUrl={resolvedAvatarUrl}
                          avatarColor={avatarColor}
                          displayName={trimmedName}
                          username={cleanUsername}
                          initials={initial}
                          size={68}
                          bordered
                        />
                      </div>

                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] text-[11px] font-semibold text-white/90">
                        <Flame size={12} className="text-[#d76737]" />
                        <span>Темп: {level}/день</span>
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="text-[17px] font-bold text-white leading-tight truncate">
                        {trimmedName}
                      </div>
                      <div className="text-[13px] text-white/50 font-mono truncate mt-0.5">
                        @{cleanUsername}
                      </div>
                    </div>

                    <p
                      className={`mt-3 text-[13px] leading-relaxed break-words ${
                        bio.trim() ? 'text-white/85' : 'text-white/35 italic'
                      }`}
                    >
                      {bio.trim() || 'Коротко о себе появится здесь...'}
                    </p>

                    <div className="mt-4 pt-3.5 border-t border-white/[0.08] flex flex-wrap items-center gap-2 text-[11px] text-white/60">
                      {locationLabel && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                          <MapPin size={11} className="text-white/45" />
                          <span>{locationLabel}</span>
                        </span>
                      )}
                      {age.trim() && Number(age) >= 6 && Number(age) <= 120 && (
                        <span className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                          {Math.round(Number(age))} лет
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                        <privacyBadge.Icon size={11} className="text-[#d76737]" />
                        <span>{privacyBadge.label}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </aside>

              {/* ── ОСНОВНАЯ КАРТОЧКА ШАГА (слева на десктопе, снизу на мобиле) ── */}
              <div className="order-2 lg:order-1 w-full rounded-3xl bg-[#08080a] border border-white/[0.12] p-6 sm:p-8 shadow-[0_32px_90px_rgba(0,0,0,0.95)]">
                <AnimatePresence mode="wait">
                  {step === 1 && (
                    <motion.div
                      key="step-1"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={STEP_TRANSITION}
                      className="flex flex-col gap-5"
                    >
                      <div>
                        <h1 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-white">
                          Твой профиль
                        </h1>
                        <p className="text-[13px] text-white/55 mt-1">
                          Загрузи фото или выбери цвет монограммы — всё меняется в превью сразу.
                        </p>
                      </div>

                      {/* Скрытые input type="file" для фото аватара и обложки */}
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/heic"
                        className="hidden"
                        onChange={(e) => handleOpenCropper('avatar', e)}
                      />
                      <input
                        ref={bannerInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/heic"
                        className="hidden"
                        onChange={(e) => handleOpenCropper('cover', e)}
                      />

                      {/* Аватар и Обложка */}
                      <div className="rounded-2xl bg-[#0c0c10] border border-white/[0.1] p-4 flex flex-col gap-4">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                          <UserAvatar
                            avatarUrl={resolvedAvatarUrl}
                            avatarColor={avatarColor}
                            displayName={trimmedName}
                            username={cleanUsername}
                            initials={initial}
                            size={56}
                            bordered
                          />
                          <div className="flex flex-wrap items-center gap-2 flex-1">
                            <button
                              type="button"
                              onClick={() => avatarInputRef.current?.click()}
                              className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-[12px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Camera size={13} />
                              <span>{avatarImage ? 'Заменить фото' : 'Загрузить фото'}</span>
                            </button>
                            {avatarImage && (
                              <button
                                type="button"
                                onClick={() => {
                                  playClick(soundEnabled)
                                  setAvatarImage(null)
                                }}
                                className="h-9 px-3 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-[12px] font-semibold text-rose-300 inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Trash2 size={13} />
                                <span>Удалить</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => bannerInputRef.current?.click()}
                              className="h-9 px-3.5 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[12px] font-semibold text-white/85 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <ImagePlus size={13} />
                              <span>{bannerImage ? 'Заменить обложку' : 'Обложка профиля'}</span>
                            </button>
                            {bannerImage && (
                              <button
                                type="button"
                                onClick={() => {
                                  playClick(soundEnabled)
                                  setBannerImage(null)
                                }}
                                className="h-9 px-2.5 rounded-full text-white/55 hover:text-rose-300 text-[12px] cursor-pointer bg-transparent border-none"
                                aria-label="Удалить обложку"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Выбор цвета монограммы (показывается только пока не загружено фото аватара) */}
                        {!avatarImage && (
                          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06] flex-wrap">
                            <span className="text-[12px] text-white/55">Цвет монограммы</span>
                            <div className="flex items-center gap-2 flex-wrap">
                              {AVATAR_COLORS.map((c) => {
                                const selected = avatarColor.toLowerCase() === c.toLowerCase()
                                return (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => {
                                      playClick(soundEnabled)
                                      setAvatarColor(c)
                                    }}
                                    className={`w-8 h-8 !min-w-[32px] !min-h-[32px] shrink-0 rounded-full cursor-pointer transition-transform flex items-center justify-center border-none p-0 ${
                                      selected
                                        ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#0c0c10]'
                                        : 'hover:scale-105'
                                    }`}
                                    style={{ backgroundColor: c }}
                                    aria-label={`Цвет аватара ${c}`}
                                  >
                                    {selected && (
                                      <Check
                                        size={12}
                                        className={c === '#d76737' || c === '#f59e0b' ? 'text-black' : 'text-white'}
                                        strokeWidth={3}
                                      />
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Поля профиля */}
                      <div className="flex flex-col gap-3.5">
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="wiz-name" className="text-[12px] font-semibold text-white/65">
                            Отображаемое имя
                          </label>
                          <input
                            id="wiz-name"
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="Твоё имя"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[14px] outline-none placeholder:text-white/25"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="wiz-bio" className="text-[12px] font-semibold text-white/65">
                            О себе (Bio)
                          </label>
                          <textarea
                            id="wiz-bio"
                            rows={2}
                            maxLength={200}
                            value={bio}
                            onChange={(e) => setBio(e.target.value)}
                            placeholder="Чем занимаешься, над чем работаешь, какие цели держишь..."
                            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[14px] outline-none resize-none placeholder:text-white/25"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="flex flex-col gap-1.5">
                            <label htmlFor="wiz-country" className="text-[12px] font-semibold text-white/65">
                              Страна
                            </label>
                            <input
                              id="wiz-country"
                              type="text"
                              value={country}
                              onChange={(e) => setCountry(e.target.value)}
                              placeholder="Молдова"
                              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[14px] outline-none placeholder:text-white/25"
                            />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <label htmlFor="wiz-city" className="text-[12px] font-semibold text-white/65">
                              Город
                            </label>
                            <input
                              id="wiz-city"
                              type="text"
                              value={city}
                              onChange={(e) => setCity(e.target.value)}
                              placeholder="Кишинёв"
                              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[14px] outline-none placeholder:text-white/25"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="flex flex-col gap-1.5">
                            <label htmlFor="wiz-age" className="text-[12px] font-semibold text-white/65">
                              Возраст <span className="text-white/35 font-normal">(необязательно)</span>
                            </label>
                            <input
                              id="wiz-age"
                              type="number"
                              min={6}
                              max={120}
                              value={age}
                              onChange={(e) => setAge(e.target.value)}
                              placeholder="24"
                              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[14px] outline-none placeholder:text-white/25"
                            />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <label htmlFor="wiz-phone" className="text-[12px] font-semibold text-white/65">
                              Номер телефона <span className="text-white/35 font-normal">(необязательно)</span>
                            </label>
                            <input
                              id="wiz-phone"
                              type="tel"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              placeholder="+373 ..."
                              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[14px] outline-none placeholder:text-white/25"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            playClick(soundEnabled)
                            setStep(2)
                          }}
                          className="text-[13px] font-medium text-white/50 hover:text-white cursor-pointer bg-transparent border-none px-2 py-2"
                        >
                          Пропустить
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            playClick(soundEnabled)
                            setStep(2)
                          }}
                          className="h-11 px-6 rounded-2xl bg-[#d76737] hover:bg-[#e0784b] text-black text-[14px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer border-none active:scale-[0.99]"
                        >
                          <span>Далее</span>
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {step === 2 && (
                    <motion.div
                      key="step-2"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={STEP_TRANSITION}
                      className="flex flex-col gap-4"
                    >
                      <div>
                        <h1 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-white">
                          Выбери свой темп
                        </h1>
                        <p className="text-[13px] text-white/55 mt-1">
                          Сколько гордостей и благодарностей ты будешь фиксировать каждый день.
                        </p>
                      </div>

                      <div className="flex flex-col gap-2.5">
                        {PACE_OPTIONS.map((item) => {
                          const active = level === item.level
                          return (
                            <button
                              key={item.level}
                              type="button"
                              onClick={() => {
                                playClick(soundEnabled)
                                setLevel(item.level)
                              }}
                              className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                                active
                                  ? 'bg-[#d76737]/12 border-[#d76737]'
                                  : 'bg-[#0c0c10] border-white/[0.1] hover:border-white/25'
                              }`}
                            >
                              <div className="flex items-center gap-3.5 min-w-0">
                                <div className="flex items-center gap-1 shrink-0">
                                  {Array.from({ length: 5 }).map((_, i) => (
                                    <span
                                      key={i}
                                      className={`w-1.5 h-4 rounded-full ${
                                        i < item.level ? 'bg-[#d76737]' : 'bg-white/10'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[14px] font-bold text-white">
                                      {item.title}
                                    </span>
                                    {item.recommended && (
                                      <span className="px-2 py-0.5 rounded-full bg-[#d76737] text-black text-[10px] font-bold">
                                        Оптимум
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[12px] text-white/60 truncate">
                                    {item.desc}
                                  </div>
                                </div>
                              </div>

                              <span
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                  active
                                    ? 'bg-[#d76737] text-black'
                                    : 'bg-white/[0.06] text-transparent border border-white/[0.1]'
                                }`}
                              >
                                <Check size={13} strokeWidth={3} />
                              </span>
                            </button>
                          )
                        })}
                      </div>

                      <p className="text-[12px] text-white/50 bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2.5">
                        Первые 3 смены темпа доступны сразу, далее - раз в 30 дней.
                      </p>

                      <div className="pt-1 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            playClick(soundEnabled)
                            setStep(1)
                          }}
                          className="h-10 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[13px] font-semibold text-white/80 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ArrowLeft size={14} />
                          <span>Назад</span>
                        </button>

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              playClick(soundEnabled)
                              setStep(3)
                            }}
                            className="text-[13px] font-medium text-white/50 hover:text-white cursor-pointer bg-transparent border-none px-2 py-2"
                          >
                            Пропустить
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              playClick(soundEnabled)
                              setStep(3)
                            }}
                            className="h-11 px-6 rounded-2xl bg-[#d76737] hover:bg-[#e0784b] text-black text-[14px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer border-none active:scale-[0.99]"
                          >
                            <span>Далее</span>
                            <ArrowRight size={15} />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {step === 3 && (
                    <motion.div
                      key="step-3"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={STEP_TRANSITION}
                      className="flex flex-col gap-5"
                    >
                      <div>
                        <h1 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-white">
                          Приватность и комфорт
                        </h1>
                        <p className="text-[13px] text-white/55 mt-1">
                          Выбери готовый режим в один клик или настрой каждый пункт вручную.
                        </p>
                      </div>

                      {/* 3 быстрых пресета */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {PRIVACY_PRESETS.map((preset) => {
                          const active = activePreset === preset.id
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => applyPreset(preset.id)}
                              className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                                active
                                  ? 'bg-[#d76737] border-[#d76737] text-black'
                                  : 'bg-[#0c0c10] border-white/[0.12] text-white hover:border-white/30'
                              }`}
                            >
                              <div className="text-[13px] font-bold leading-snug">
                                {preset.title}
                              </div>
                              <div
                                className={`text-[11px] leading-snug ${
                                  active ? 'text-black/80 font-medium' : 'text-white/55'
                                }`}
                              >
                                {preset.subtitle}
                              </div>
                            </button>
                          )
                        })}
                      </div>

                      {/* 5 точных пунктов */}
                      <div className="rounded-2xl bg-[#0c0c10] border border-white/[0.1] px-4 py-1.5">
                        <SegmentedPillRow
                          label="Кто может находить меня в поиске"
                          value={whoCanFind}
                          onChange={setWhoCanFind}
                          options={[
                            { id: 'everyone', label: 'Все' },
                            { id: 'friends', label: 'Только друзья' },
                            { id: 'nobody', label: 'Никто' },
                          ]}
                        />
                        <SegmentedPillRow
                          label="Отображение в рейтинге"
                          value={showInLeaderboard}
                          onChange={setShowInLeaderboard}
                          options={[
                            { id: 'everyone', label: 'Все' },
                            { id: 'friends', label: 'Только друзья' },
                            { id: 'nobody', label: 'Скрыть' },
                          ]}
                        />
                        <SegmentedPillRow
                          label="Кто может писать мне"
                          value={whoCanMessage}
                          onChange={setWhoCanMessage}
                          options={[
                            { id: 'everyone', label: 'Все' },
                            { id: 'friends', label: 'Только друзья' },
                            { id: 'nobody', label: 'Только по приглашению' },
                          ]}
                        />
                        <SegmentedPillRow
                          label="Кто может приглашать меня в группы"
                          value={allowGroupInvitesFrom}
                          onChange={setAllowGroupInvitesFrom}
                          options={[
                            { id: 'everyone', label: 'Все' },
                            { id: 'friends', label: 'Только друзья' },
                            { id: 'nobody', label: 'Никто' },
                          ]}
                        />
                        <SegmentedPillRow
                          label="Аудитория записей по умолчанию"
                          value={defaultDayVisibility}
                          onChange={setDefaultDayVisibility}
                          options={[
                            { id: 'private', label: 'Лично' },
                            { id: 'friends', label: 'Друзьям' },
                            { id: 'public', label: 'Публично' },
                          ]}
                        />
                      </div>

                      <div className="pt-1 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            playClick(soundEnabled)
                            setStep(2)
                          }}
                          className="h-10 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[13px] font-semibold text-white/80 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ArrowLeft size={14} />
                          <span>Назад</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleFinishStep3}
                          className="h-11 px-6 rounded-2xl bg-[#d76737] hover:bg-[#e0784b] text-black text-[14px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer border-none active:scale-[0.99]"
                        >
                          <span>Завершить настройку</span>
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Модальное окно обрезки и загрузки фото в Supabase Storage */}
      {cropperMode && (
        <ProfileImageCropperModal
          mode={cropperMode}
          initialFile={cropperFile}
          userId={userId}
          onClose={() => {
            setCropperMode(null)
            setCropperFile(null)
          }}
          onApplyImage={(url) => {
            if (cropperMode === 'avatar') {
              setAvatarImage(url)
            } else {
              setBannerImage(url)
            }
            setCropperMode(null)
            setCropperFile(null)
          }}
          onRemovePhoto={() => {
            if (cropperMode === 'avatar') {
              setAvatarImage(null)
            } else {
              setBannerImage(null)
            }
            setCropperMode(null)
            setCropperFile(null)
          }}
          onNotify={onNotify}
          soundEnabled={soundEnabled}
        />
      )}
    </div>
  )
}
