'use client'

import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { playClick, playSuccess } from '@/lib/ogonek/sound'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import {
  getSupabase,
  isUsernameAvailable,
  signInWithUsername,
  signUpWithUsername,
  validateUsername,
} from '@/lib/ogonek/supabase-client'

export type AuthMode = 'signin' | 'register'

type Props = {
  variant?: 'screen' | 'modal'
  initialMode?: AuthMode
  mode?: AuthMode
  onModeChange?: (mode: AuthMode) => void
  onAuthenticated?: (accountId: string, meta?: { isNewUser?: boolean }) => void
  onNotify?: (message: string) => void
}

const PROGRESSIVE_EASE = [0.22, 1, 0.36, 1] as const

const progressiveVariants = {
  initial: { height: 0, opacity: 0, y: -8 },
  animate: {
    height: 'auto',
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: PROGRESSIVE_EASE },
  },
  exit: {
    height: 0,
    opacity: 0,
    y: -8,
    transition: { duration: 0.2, ease: PROGRESSIVE_EASE },
  },
}

export function AuthForm({
  variant = 'screen',
  initialMode = 'signin',
  mode: controlledMode,
  onModeChange,
  onAuthenticated,
  onNotify,
}: Props) {
  const { state, applyUserSession } = useOgonekStore()
  const sound = state.soundEnabled

  const [internalMode, setInternalMode] = useState<AuthMode>(initialMode)
  const mode = controlledMode || internalMode

  const setMode = (newMode: AuthMode) => {
    setInternalMode(newMode)
    onModeChange?.(newMode)
  }

  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Progressive step reveal triggers (once opened on valid step, stay smoothly revealed)
  const [nameStepOpened, setNameStepOpened] = useState(false)
  const [passwordStepOpened, setPasswordStepOpened] = useState(false)

  // Live debounced username availability check
  const [checkingUsername, setCheckingUsername] = useState(false)
  const [isAvailable, setIsAvailable] = useState<boolean | null>(null)
  const [usernameReason, setUsernameReason] = useState<string | null>(null)
  const checkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestCheckedNickRef = useRef<string>('')

  // Honeypot & timing guard
  const [honeypot, setHoneypot] = useState('')
  const formStartTimeRef = useRef<number>(Date.now())
  const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === '1'

  const isRegister = mode === 'register'
  const usernameCheck = validateUsername(username)

  // Strictly 3 password rules (NO Symbol requirement!)
  const hasMinLen = password.length >= 8
  const hasDigit = /\d/.test(password)
  const hasMixedCase = /[a-zа-яё]/.test(password) && /[A-ZА-ЯЁ]/.test(password)
  const allPasswordRulesMet = hasMinLen && hasDigit && hasMixedCase

  const passwordRules = [
    { id: 'len', label: '8+ символов', met: hasMinLen },
    { id: 'digit', label: 'Цифра (0-9)', met: hasDigit },
    { id: 'case', label: 'Разный регистр (Aa)', met: hasMixedCase },
  ]

  // Reset form state when switching modes
  useEffect(() => {
    setError(null)
    setNameStepOpened(false)
    setPasswordStepOpened(false)
    setAgreedToTerms(false)
    formStartTimeRef.current = Date.now()
  }, [mode])

  // Debounced live username availability check
  useEffect(() => {
    const clean = usernameCheck.clean
    latestCheckedNickRef.current = clean

    if (!isRegister || !usernameCheck.valid) {
      setCheckingUsername(false)
      setIsAvailable(null)
      setUsernameReason(null)
      return
    }

    setCheckingUsername(true)
    setIsAvailable(null)
    setUsernameReason(null)

    if (checkTimerRef.current) clearTimeout(checkTimerRef.current)

    checkTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-username?username=${encodeURIComponent(clean)}`)
        const data = await res.json()
        if (latestCheckedNickRef.current !== clean) return
        if (data.ok && data.available) {
          setIsAvailable(true)
          setUsernameReason(null)
          setNameStepOpened(true)
        } else {
          setIsAvailable(false)
          setUsernameReason(data.reason || 'Уже занят')
        }
      } catch {
        const avail = await isUsernameAvailable(clean)
        if (latestCheckedNickRef.current !== clean) return
        setIsAvailable(avail)
        setUsernameReason(avail ? null : 'Уже занят')
        if (avail) setNameStepOpened(true)
      } finally {
        if (latestCheckedNickRef.current === clean) {
          setCheckingUsername(false)
        }
      }
    }, 280)

    return () => {
      if (checkTimerRef.current) clearTimeout(checkTimerRef.current)
    }
  }, [isRegister, usernameCheck.valid, usernameCheck.clean])

  // Reveal Password smoothly once Full Name has 2+ characters
  useEffect(() => {
    if (isRegister && nameStepOpened && displayName.trim().length >= 2) {
      setPasswordStepOpened(true)
    }
  }, [isRegister, nameStepOpened, displayName])

  const showNameField = isRegister && nameStepOpened
  const showPasswordField = isRegister && showNameField && passwordStepOpened
  const showTermsAndSubmit = isRegister && showPasswordField && allPasswordRulesMet

  const handleContinueProgression = () => {
    playClick(sound)
    setError(null)

    if (!showNameField) {
      if (!usernameCheck.valid) {
        setError(usernameCheck.error || 'Укажи корректный никнейм (от 3 символов: a-z, 0-9, _)')
        return
      }
      if (checkingUsername) return
      if (isAvailable === false) {
        setError(usernameReason || 'Этот никнейм уже занят')
        return
      }
      setNameStepOpened(true)
      return
    }

    if (!showPasswordField) {
      if (displayName.trim().length < 2) {
        setError('Введи имя и фамилию (минимум 2 символа)')
        return
      }
      setPasswordStepOpened(true)
    }
  }

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return

    if (!showPasswordField) {
      handleContinueProgression()
      return
    }

    if (honeypot.trim() !== '') {
      setError('Автоматическая регистрация отклонена')
      return
    }
    if (!usernameCheck.valid) {
      setError(usernameCheck.error || 'Укажи корректный никнейм')
      return
    }
    if (isAvailable === false) {
      setError(usernameReason || 'Этот никнейм уже занят')
      return
    }
    if (displayName.trim().length < 2) {
      setError('Укажи полное имя')
      return
    }
    if (!allPasswordRulesMet) {
      setError('Выполни все 3 требования к паролю')
      return
    }
    if (!agreedToTerms) {
      setError('Прими Условия использования и Политику конфиденциальности')
      return
    }

    const elapsed = Date.now() - formStartTimeRef.current
    if (elapsed < 1500 && !isDemo) {
      setError('Подожди секунду перед отправкой формы')
      return
    }

    playClick(sound)
    setBusy(true)
    setError(null)

    const cleanNick = usernameCheck.clean
    const fullName = displayName.trim()

    try {
      const res = await signUpWithUsername({
        username: cleanNick,
        password,
        displayName: fullName,
        avatarColor: '#d76737',
      })

      if (!res.ok) {
        const authError = (res as any).error
        setError(
          typeof authError === 'object' && authError !== null
            ? authError.message || JSON.stringify(authError)
            : authError || 'Ошибка при создании аккаунта'
        )
        return
      }

      const userId = res.user?.id || `user-${cleanNick}`

      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem('winlog:just-registered', userId)
          localStorage.removeItem(`winlog:onboarding-completed:${userId}`)
          localStorage.removeItem('ogonek:tour-completed')
        } catch {}
      }

      await applyUserSession({
        userId,
        username: cleanNick,
        displayName: fullName,
        email: `${cleanNick}@ogonek.app`,
      })

      const supabase = getSupabase()
      if (supabase) {
        try {
          const payload: Record<string, any> = {
            id: userId,
            username: cleanNick,
            display_name: fullName,
            avatar_color: '#d76737',
            subscription_tier: 'free',
            tour_completed: false,
            onboarding_completed: false,
            settings: { level: 3, onboarding_completed: false, tour_completed: false },
            privacy: { onboarding_completed: false },
            updated_at: new Date().toISOString(),
          }
          const { error: upErr } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' })
          if (upErr && /onboarding_completed/i.test(upErr.message || '')) {
            delete payload.onboarding_completed
            await supabase.from('profiles').upsert(payload, { onConflict: 'id' })
          }
        } catch {}
      }

      playSuccess(sound)
      onNotify?.(`Аккаунт @${cleanNick} создан!`)
      onAuthenticated?.(userId, { isNewUser: true })
    } catch (err: any) {
      setError(err?.message || 'Ошибка при создании аккаунта')
    } finally {
      setBusy(false)
    }
  }

  const handleSigninSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return

    const rawIdentifier = username.trim().toLowerCase()
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawIdentifier)
    const cleanNick = rawIdentifier.replace(/^@+/, '').replace(/[^a-z0-9_-]/g, '')

    if (!looksLikeEmail && !usernameCheck.valid) {
      setError(usernameCheck.error || 'Укажи корректный никнейм или email')
      return
    }
    if (!password) {
      setError('Введи пароль')
      return
    }

    playClick(sound)
    setBusy(true)
    setError(null)

    try {
      const res = await signInWithUsername({ username: rawIdentifier, password })
      if (!res.ok) {
        const authError = (res as any).error
        setError(
          typeof authError === 'object' && authError !== null
            ? authError.message || JSON.stringify(authError)
            : authError || 'Неверный логин или пароль'
        )
        return
      }

      const resolvedNick =
        (res.user?.user_metadata?.username as string | undefined)?.toLowerCase() ||
        cleanNick ||
        rawIdentifier.split('@')[0]
      const userId = res.user?.id || `user-${resolvedNick}`

      if (typeof window !== 'undefined') {
        try {
          sessionStorage.removeItem('winlog:just-registered')
          const createdMs = res.user?.created_at ? Date.parse(res.user.created_at) : NaN
          const isExistingOlderAccount =
            resolvedNick === 'cernavation' ||
            resolvedNick === 'elonmusk' ||
            resolvedNick === 'ilonmusk' ||
            (Number.isFinite(createdMs) && Date.now() - createdMs > 5 * 60 * 1000)
          if (isExistingOlderAccount) {
            localStorage.setItem(`winlog:onboarding-completed:${userId}`, 'true')
          }
        } catch {}
      }

      await applyUserSession({
        userId,
        username: resolvedNick,
        displayName: res.user?.user_metadata?.display_name || resolvedNick,
        email: res.user?.email || `${resolvedNick}@ogonek.app`,
      })

      playSuccess(sound)
      onNotify?.(`С возвращением, @${resolvedNick}!`)
      onAuthenticated?.(userId, { isNewUser: false })
    } catch (err: any) {
      setError(err?.message || 'Ошибка при входе в аккаунт')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={`auth-form auth-form--${variant} max-w-[440px] w-full mx-auto rounded-3xl bg-[#08080a] border border-white/[0.12] p-7 sm:p-8 shadow-[0_32px_90px_rgba(0,0,0,0.95)] text-white`}
    >
      {/* Honeypot */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
      />

      {/* Шапка карточки: логотип Winlog слева + переключатель справа */}
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
                fill="#d76737"
              />
            </svg>
          </div>
          <span className="text-[15px] font-bold tracking-tight text-white">Winlog</span>
        </div>

        <button
          type="button"
          onClick={() => {
            playClick(sound)
            setMode(isRegister ? 'signin' : 'register')
          }}
          className="text-[12px] text-white/65 hover:text-white transition-colors cursor-pointer bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] rounded-full px-3 py-1.5 whitespace-nowrap"
        >
          {isRegister ? (
            <>
              Уже есть аккаунт? <span className="text-[#d76737] font-semibold">Войти</span>
            </>
          ) : (
            <>
              Нет аккаунта? <span className="text-[#d76737] font-semibold">Создать</span>
            </>
          )}
        </button>
      </div>

      {/* Заголовок режима */}
      <div className="mb-6">
        <h2 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-white leading-tight">
          {isRegister ? 'Создать аккаунт Winlog' : 'Вход в Winlog'}
        </h2>
        <p className="text-[13px] text-white/55 mt-1">
          {isRegister
            ? 'Заполняй по шагам — профиль откроется сразу после создания'
            : 'Войди по своему никнейму и паролю'}
        </p>
      </div>

      {/* Сообщение об ошибке */}
      <AnimatePresence initial={false}>
        {error && (
          <motion.div
            key="auth-error"
            initial={{ height: 0, opacity: 0, y: -4 }}
            animate={{ height: 'auto', opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: -4 }}
            className="overflow-hidden"
          >
            <div
              className="mb-4 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-[13px] flex items-center gap-2"
              role="alert"
            >
              <X size={14} className="shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── РЕЖИМ «СОЗДАТЬ АККАУНТ WINLOG» — ПРОГРЕССИВНОЕ ПОЯВЛЕНИЕ ПОЛЕЙ ── */}
      {isRegister ? (
        <form onSubmit={handleRegisterSubmit} noValidate className="flex flex-col gap-4">
          {/* Поле 1: @username */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="reg-username"
                className="text-[12px] font-semibold text-white/65 tracking-wide flex items-center gap-1.5"
              >
                <UserRound size={13} className="text-white/50" />
                <span>Никнейм</span>
              </label>
              <div className="text-[11px] font-mono">
                {checkingUsername && <span className="text-white/45">проверка...</span>}
                {!checkingUsername && usernameCheck.valid && isAvailable === true && (
                  <span className="text-emerald-400 inline-flex items-center gap-1 font-semibold">
                    Свободен <Check size={11} strokeWidth={3} />
                  </span>
                )}
                {!checkingUsername && isAvailable === false && (
                  <span className="text-rose-400 font-semibold">
                    {usernameReason || 'Уже занят'}
                  </span>
                )}
                {username.length > 0 && !usernameCheck.valid && (
                  <span className="text-amber-400/90">{usernameCheck.error}</span>
                )}
              </div>
            </div>

            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-white/40 font-mono text-[15px] select-none pointer-events-none">
                @
              </span>
              <input
                id="reg-username"
                type="text"
                name="username"
                aria-label="Никнейм"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                placeholder="alex_ivanov"
                onChange={(e) => {
                  const cleanVal = e.target.value
                    .replace(/^@+/, '')
                    .toLowerCase()
                    .replace(/[^a-z0-9_]/g, '')
                    .slice(0, 20)
                  setUsername(cleanVal)
                  if (error) setError(null)
                }}
                className={`w-full pl-8 pr-4 py-3 rounded-2xl bg-[#0e0e12] border text-white text-[16px] sm:text-[15px] font-mono outline-none transition-colors placeholder:text-white/25 ${
                  usernameCheck.valid && isAvailable === true
                    ? 'border-emerald-500/45 focus:border-emerald-400'
                    : isAvailable === false
                    ? 'border-rose-500/50 focus:border-rose-400'
                    : 'border-white/[0.12] focus:border-[#d76737]'
                }`}
              />
            </div>
          </div>

          {/* Поле 2: Имя и фамилия */}
          <AnimatePresence initial={false}>
            {showNameField && (
              <motion.div
                key="field-fullname"
                variants={progressiveVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="overflow-hidden"
              >
                <div className="flex flex-col gap-1.5 pt-0.5">
                  <label
                    htmlFor="reg-displayName"
                    className="text-[12px] font-semibold text-white/65 tracking-wide"
                  >
                    Имя и фамилия
                  </label>
                  <input
                    id="reg-displayName"
                    type="text"
                    name="displayName"
                    aria-label="Полное имя"
                    autoComplete="name"
                    value={displayName}
                    placeholder="Александр Иванов"
                    onChange={(e) => {
                      setDisplayName(e.target.value)
                      if (error) setError(null)
                    }}
                    className="w-full px-4 py-3 rounded-2xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[15px] outline-none transition-colors placeholder:text-white/25"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Поле 3: Пароль + ровно 3 живых индикатора без Symbol */}
          <AnimatePresence initial={false}>
            {showPasswordField && (
              <motion.div
                key="field-password"
                variants={progressiveVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="overflow-hidden"
              >
                <div className="flex flex-col gap-2 pt-0.5">
                  <label
                    htmlFor="reg-password"
                    className="text-[12px] font-semibold text-white/65 tracking-wide flex items-center gap-1.5"
                  >
                    <Lock size={13} className="text-white/50" />
                    <span>Пароль</span>
                  </label>

                  <div className="relative flex items-center">
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      aria-label="Пароль"
                      autoComplete="new-password"
                      value={password}
                      placeholder="Создай надёжный пароль"
                      onChange={(e) => {
                        setPassword(e.target.value)
                        if (error) setError(null)
                      }}
                      className={`w-full pl-4 pr-11 py-3 rounded-2xl bg-[#0e0e12] border text-white text-[16px] sm:text-[15px] outline-none transition-colors placeholder:text-white/25 ${
                        allPasswordRulesMet
                          ? 'border-emerald-500/45 focus:border-emerald-400'
                          : 'border-white/[0.12] focus:border-[#d76737]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 text-white/50 hover:text-white p-2 min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer transition-colors"
                      aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>

                  {/* 3 живых индикатора пароля (без Symbol!) */}
                  <div
                    className="flex flex-wrap gap-1.5 pt-1"
                    aria-label="Требования к паролю"
                  >
                    {passwordRules.map((rule) => (
                      <div
                        key={rule.id}
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                          rule.met
                            ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300 font-medium'
                            : 'bg-white/[0.03] border-white/[0.08] text-white/45'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            rule.met ? 'bg-emerald-500 text-black' : 'bg-white/10 text-transparent'
                          }`}
                        >
                          <Check size={9} strokeWidth={3} />
                        </span>
                        <span>{rule.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Поле 4: Согласие + кнопка создания аккаунта */}
          <AnimatePresence initial={false}>
            {showTermsAndSubmit && (
              <motion.div
                key="field-terms-submit"
                variants={progressiveVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="overflow-hidden"
              >
                <div className="flex flex-col gap-4 pt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={agreedToTerms}
                      onChange={(e) => {
                        setAgreedToTerms(e.target.checked)
                        if (error) setError(null)
                      }}
                      className="mt-0.5 w-4 h-4 rounded bg-[#0e0e12] border border-white/25 accent-[#d76737] cursor-pointer shrink-0"
                    />
                    <span className="text-[12px] text-white/65 leading-snug">
                      Я принимаю{' '}
                      <Link href="/legal#terms" className="text-[#d76737] hover:underline font-medium">
                        Условия использования
                      </Link>{' '}
                      и{' '}
                      <Link href="/legal#privacy" className="text-[#d76737] hover:underline font-medium">
                        Политику конфиденциальности
                      </Link>
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-12 px-6 rounded-2xl bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-60 text-black text-[15px] font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer border-none active:scale-[0.99]"
                  >
                    {busy ? (
                      <>
                        <Loader2 size={16} className="animate-spin text-black" />
                        <span>Создаём аккаунт...</span>
                      </>
                    ) : (
                      <>
                        <span>Создать аккаунт</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Кнопка «Продолжить →» пока не раскрыты финальные поля */}
          {!showTermsAndSubmit && (
            <button
              type="button"
              onClick={handleContinueProgression}
              disabled={checkingUsername || (showNameField && showPasswordField && !allPasswordRulesMet)}
              className={`w-full h-11 px-5 rounded-2xl text-[14px] font-semibold flex items-center justify-center gap-2 transition-all border ${
                showPasswordField
                  ? 'bg-white/[0.04] border-white/[0.1] text-white/45 cursor-not-allowed'
                  : 'bg-[#d76737] hover:bg-[#e0784b] border-[#d76737] text-black cursor-pointer active:scale-[0.99]'
              }`}
            >
              <span>Продолжить</span>
              <ArrowRight size={15} />
            </button>
          )}
        </form>
      ) : (
        /* ── РЕЖИМ «ВОЙТИ» ── */
        <form onSubmit={handleSigninSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="signin-username"
              className="text-[12px] font-semibold text-white/65 tracking-wide flex items-center gap-1.5"
            >
              <UserRound size={13} className="text-white/50" />
              <span>Никнейм или email</span>
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-white/40 font-mono text-[15px] select-none pointer-events-none">
                @
              </span>
              <input
                id="signin-username"
                type="text"
                name="username"
                aria-label="Никнейм"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                placeholder="alex_ivanov"
                onChange={(e) => {
                  const val = e.target.value.replace(/^@+/, '')
                  setUsername(val)
                  if (error) setError(null)
                }}
                className="w-full pl-8 pr-4 py-3 rounded-2xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[15px] font-mono outline-none transition-colors placeholder:text-white/25"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="signin-password"
              className="text-[12px] font-semibold text-white/65 tracking-wide flex items-center gap-1.5"
            >
              <Lock size={13} className="text-white/50" />
              <span>Пароль</span>
            </label>
            <div className="relative flex items-center">
              <input
                id="signin-password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                aria-label="Пароль"
                autoComplete="current-password"
                value={password}
                placeholder="Твой пароль"
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (error) setError(null)
                }}
                className="w-full pl-4 pr-11 py-3 rounded-2xl bg-[#0e0e12] border border-white/[0.12] focus:border-[#d76737] text-white text-[16px] sm:text-[15px] outline-none transition-colors placeholder:text-white/25"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 text-white/50 hover:text-white p-2 min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer transition-colors"
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="mt-1 w-full h-12 px-6 rounded-2xl bg-[#d76737] hover:bg-[#e0784b] disabled:opacity-60 text-black text-[15px] font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer border-none active:scale-[0.99]"
          >
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin text-black" />
                <span>Входим...</span>
              </>
            ) : (
              <>
                <span>Войти</span>
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>
      )}

      {/* Чистая подпись приватности */}
      <div className="mt-6 pt-4 border-t border-white/[0.08] flex items-center gap-2 text-[11px] text-white/45">
        <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
        <span>Приватный контур Supabase Auth · Без рекламы и сторонних трекеров</span>
      </div>
    </div>
  )
}
