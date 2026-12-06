'use client'

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { playClick } from '@/lib/ogonek/sound'
import { computeStreak, calculateStreak } from '@/lib/ogonek/streak'
import {
  dateKeyToMiddayISO,
  extractCalendarDateKey,
  getLocalTodayDateKey,
  isFutureDateKey,
} from '@/lib/ogonek/calendar-date'
import { guardNewDayCreation } from '@/lib/ogonek/day-guards'
import { hasUnlockMethod, persistSecurityHint } from '@/lib/ogonek/security'
import { useKeyboardNavigation } from '@/lib/ogonek/use-keyboard-navigation'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'
import type { ComposerPayload, Day, OgonekStoreState, ViewId } from '@/lib/ogonek/types'
import dynamic from 'next/dynamic'
import { AppearanceProvider } from './appearance-provider'
import { MobileBottomDock } from './mobile-bottom-dock'
import { MobileTopBar } from './mobile-top-bar'
import { RightRail } from './right-rail'
import { AppLockScreen } from './security'
import { Sidebar } from './sidebar'
import { ScrollPill } from './scroll-pill'
import { useBodyScrollLock } from '@/lib/ogonek/use-body-scroll-lock'
import { Toast } from './toast'
import { TooltipProvider } from './tooltip'
import { SupabaseSyncBootstrap } from './supabase-sync-bootstrap'
import { AnalyticsView } from './views/analytics-view'
import { ExploreView } from './views/explore-view'
import { HomeView } from './views/home-view'
import { IntentionsView } from './views/intentions-view'
import { MessagesView } from './views/messages-view'
import { ProfileView } from './views/profile-view'
import { SettingsView } from './views/settings-view'
import { VaultView } from './views/vault-view'
import { LeaderboardView } from './views/leaderboard-view'
import { PremiumView } from './views/premium-view'
import { LandingPage } from './landing/landing-page'
import { ChatWindow } from './messenger/chat-window'
import { FullscreenMessenger } from './messenger/fullscreen-messenger'
import { MessengerErrorBoundary } from './messenger/messenger-error-boundary'
import { CallErrorBoundary } from './messenger/call-error-boundary'
import { FriendsModal } from './friends/friends-modal'
import { FriendsModalErrorBoundary } from './friends/friends-modal-error-boundary'
import { PendingInviteWatcherModal } from './friends/pending-invite-modal'
import {
  refreshMessageRequests,
  subscribeToMessageRequests,
} from '@/lib/ogonek/message-requests-client'
import { ChatAvatar } from './messenger/chat-avatar'
import { getFriend } from '@/lib/ogonek/friends'
import {
  buildAppPath,
  buildChatUrl,
  buildFeedUrl,
  buildProfilePath,
  parseAppRoute,
  type FeedTabSlug,
  type InitialAppRoute,
} from '@/lib/ogonek/routes'
import { playIncomingRingtone, playEndCallSound, stopCallSounds } from '@/lib/ogonek/call-sound'
import { CALL_RING_TIMEOUT_MS } from '@/lib/ogonek/webrtc'
import { getSupabase } from '@/lib/supabase/client'
import { usePresenceTracker } from '@/lib/supabase/presence'
import {
  extractDbGroupUuid,
  getCachedProfileSync,
  getProfile,
  getUnreadDirectMessageCountFromDb,
  markGroupMessagesAsReadDb,
  markPridaySystemMessagesReadDb,
  subscribeToDirectMessages,
  subscribeToFollows,
  subscribeToOfficialBroadcasts,
  subscribeToUserGroups,
  updateCallSessionStatus,
  type CallSessionRecord,
  type ProfileRecord,
} from '@/lib/supabase/api'
import { AlertTriangle, Phone, PhoneOff, Video } from 'lucide-react'
import { DesktopToastStack, type DesktopToast } from './notifications'
import { checkSubscriptionStatus, sanitizeDayForPhotoTier, TIER_NAMES } from '@/lib/ogonek/permissions'
import { canShowUpgradeModal } from './upgrade-modal'
import {
  playChatMessageSound,
  playFriendRequestSound,
  playMissedCallSound,
  playMilestoneSound,
} from '@/lib/ogonek/sound'
import { buildStreakMilestoneCelebration } from '@/lib/ogonek/priday-system-chat'
import { notifyMentionsInPublishedDay } from '@/lib/ogonek/mentions-client'
import { touchTagsInPublishedDay } from '@/lib/ogonek/tags-client'
import { totalUnread } from '@/lib/ogonek/messenger'

// Динамические импорты тяжелых модальных окон (Zero Initial Lag, 120 FPS сплиттинг)
const Composer = dynamic(() => import('./composer').then((m) => m.Composer), { ssr: false })
const AuthModal = dynamic(() => import('./auth').then((m) => m.AuthModal), { ssr: false })
const ChatCallModal = dynamic(() => import('./messenger/chat-call-modal').then((m) => m.ChatCallModal), { ssr: false })
const HotkeysModal = dynamic(() => import('./hotkeys-modal').then((m) => m.HotkeysModal), { ssr: false })
const Lightbox = dynamic(() => import('./lightbox').then((m) => m.Lightbox), { ssr: false })
const ProfileModal = dynamic(() => import('./profile-modal').then((m) => m.ProfileModal), { ssr: false })
const OnboardingModal = dynamic(() => import('./onboarding-modal').then((m) => m.OnboardingModal), { ssr: false })
const ProfileSetupWizard = dynamic(
  () => import('./onboarding/profile-setup-wizard').then((m) => m.ProfileSetupWizard),
  { ssr: false }
)
const OnboardingTour = dynamic(() => import('./tour/onboarding-tour').then((m) => m.OnboardingTour), { ssr: false })
const PremiumModal = dynamic(() => import('./premium-modal').then((m) => m.PremiumModal), { ssr: false })
const UpgradeModal = dynamic(() => import('./upgrade-modal').then((m) => m.UpgradeModal), { ssr: false })
const MilestoneModal = dynamic(
  () => import('./milestones/milestone-modal').then((m) => m.MilestoneModal),
  { ssr: false }
)

export function AppShell({
  initialView = 'home',
  initialRoute,
}: {
  initialView?: ViewId
  initialRoute?: InitialAppRoute
} = {}) {
  const [view, setView] = useState<ViewId>(initialRoute?.view || initialView)
  const [viewProfileUserId, setViewProfileUserId] = useState<string | null>(
    initialRoute?.targetUserId ?? null
  )
  const [exploreInitialQuery, setExploreInitialQuery] = useState<string | null>(
    initialRoute?.exploreQuery ?? null
  )
  const [exploreInitialTab, setExploreInitialTab] = useState<'people' | 'posts' | null>(
    initialRoute?.exploreTab ?? null
  )
  const [settingsInitialSection, setSettingsInitialSection] = useState<string | null>(
    initialRoute?.settingsSection ?? null
  )
  const [messagesInitialTab, setMessagesInitialTab] = useState<string | null>(
    initialRoute?.messagesTab ?? null
  )
  const [composer, setComposer] = useState(Boolean(initialRoute?.compose))
  const [composerAction, setComposerAction] = useState<'photo' | 'date' | null>(null)
  const [editingDay, setEditingDay] = useState<Day | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [hotkeysModal, setHotkeysModal] = useState(false)
  const [profileModal, setProfileModal] = useState(false)
  const [friendsModalOpen, setFriendsModalOpen] = useState(false)
  const [friendsModalTab, setFriendsModalTab] = useState<'friends' | 'groups'>('friends')
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const [premiumModalOpen, setPremiumModalOpen] = useState(false)
  const [upgradeModal, setUpgradeModal] = useState<{
    isOpen: boolean
    feature: string | null
    requiredTier?: 'pro' | 'ultra'
    customTitle?: string
    customBenefit?: string
  }>({
    isOpen: false,
    feature: null,
  })
  const [milestoneModal, setMilestoneModal] = useState<{
    isOpen: boolean
    milestoneNumber: number
    initialReview?: any
  }>({
    isOpen: false,
    milestoneNumber: 100,
  })
  const [toast, setToast] = useState('')
  const [toastSeq, setToastSeq] = useState(0)
  const [locked, setLocked] = useState(false)
  const [lockReason, setLockReason] = useState<'open' | 'idle' | 'manual'>('open')
  const [authModal, setAuthModal] = useState<'signin' | 'register' | null>(null)
  const [storyViewerOpen, setStoryViewerOpen] = useState(false)
  const [activeChatThreadId, setActiveChatThreadId] = useState<string | null>(
    initialRoute?.chatId ?? null
  )

  useEffect(() => {
    const onStoryViewer = (e: Event) => {
      const open = Boolean((e as CustomEvent<{ open?: boolean }>).detail?.open)
      setStoryViewerOpen(open)
    }
    window.addEventListener('ogonek:story-viewer-change', onStoryViewer)
    return () => window.removeEventListener('ogonek:story-viewer-change', onStoryViewer)
  }, [])

  useEffect(() => {
    if (view !== 'messages') {
      setActiveChatThreadId(null)
    }
  }, [view])

  // Аудио и видео звонки: глобальный стейт
  const [incomingCall, setIncomingCall] = useState<{
    sessionId: string
    callerId: string
    callerName: string
    callerAvatar?: string | null
    isVideo: boolean
  } | null>(null)
  const [activeGlobalCall, setActiveGlobalCall] = useState<{
    sessionId: string
    callerId: string
    callerName: string
    callerAvatar?: string | null
    isVideo: boolean
  } | null>(null)
  const [desktopToasts, setDesktopToasts] = useState<DesktopToast[]>([])

  const {
    state,
    currentUser,
    addNewDay,
    updateDayWithPayload,
    saveMorningIntentions,
    markMorningFocusStepDone,
    markMorningFocusStepMissed,
    completeEveningReview,
    reopenEveningReview,
    removeMorningFocusRecord,
    saveComposerDraft,
    clearComposerDraft,
    toggleEvidencePin,
    addEvidenceItem,
    updateEvidenceItem,
    deleteEvidenceItem,
    setSoundEnabled,
    setSoundVolume,
    setTheme,
    setAccent,
    setFontScale,
    setFeedDensity,
    resetAppearance,
    updateProfile,
    updatePrivacy,
    resetProfile,
    toggleFollow,
    ensureMutualFriendshipChat,
    importState,
    resetToDefaults,
    getNextDayDate,
    getNextDayId,
    lockAppNow,
    provisionDemoAccountSecrets,
    continueAsGuest,
    setActiveCall,
    setActiveChatFriend,
    updateStore,
    sendChatMessage,
    setUnreadChatCount,
    setUnreadNotificationsCount,
    markNotificationRead,
    markAllNotificationsRead,
    addDay,
    updateDay,
    publishDayToGroupChat,
    notifyFriendsOfPublishedDay,
    saveDayDirectlyToSupabase,
    loadDaysFromCloud,
    loadProfileFromCloud,
    syncSocialGraphFromCloud,
    loadChatThreadsFromCloud,
    receiveIncomingChatMessage,
    receivePridaySystemNotification,
    receiveOfficialBroadcast,
    removeOfficialBroadcast,
    deliverPridayMilestoneMessage,
    updateIncomingChatMessage,
    removeDeletedChatMessage,
  } = useOgonekStore()

  const [isInitialLoadingDays, setIsInitialLoadingDays] = useState(() => state.days.length === 0)
  const [isCloudOnboardingChecked, setIsCloudOnboardingChecked] = useState(() => {
    const uid = state.auth?.activeAccountId
    return !uid || uid.startsWith('anon-') || uid.startsWith('acct-guest')
  })

  const hasPendingWizardFlag = useCallback((uid?: string | null) => {
    if (typeof window === 'undefined') return false
    const params = new URLSearchParams(window.location.search)
    if (params.get('wizard') === '1') return true
    const justReg = sessionStorage.getItem('winlog:just-registered')
    return Boolean(justReg && (!uid || justReg === uid))
  }, [])

  const viewRef = useRef(view)
  viewRef.current = view

  // Подключаем честный Supabase Realtime Presence и периодическое обновление last_seen_at
  const presenceUserId = state.auth?.activeAccountId || currentUser?.id || null
  usePresenceTracker(presenceUserId, {
    whoCanSeeOnline: state.privacy?.whoCanSeeOnline,
  })
  const activeChatFriendRef = useRef(state.chatActiveFriendId)
  activeChatFriendRef.current = state.chatActiveFriendId
  const soundVolumeRef = useRef(state.soundVolume)
  soundVolumeRef.current = state.soundVolume
  const soundEnabledRef = useRef(state.soundEnabled)
  soundEnabledRef.current = state.soundEnabled
  const unreadNotifRef = useRef(state.unreadNotificationsCount || 0)
  unreadNotifRef.current = state.unreadNotificationsCount || 0

  const pendingScrollRef = useRef(false)
  const reduce = useReducedMotion()

  useBodyScrollLock(
    Boolean(
      composer ||
      authModal ||
      profileModal ||
      friendsModalOpen ||
      hotkeysModal ||
      lightbox ||
      onboardingOpen ||
      wizardOpen ||
      tourOpen ||
      incomingCall ||
      premiumModalOpen ||
      upgradeModal.isOpen
    )
  )

  const openFriendsModal = useCallback((tab?: 'friends' | 'groups' | string) => {
    setFriendsModalTab(tab === 'groups' ? 'groups' : 'friends')
    setFriendsModalOpen(true)
  }, [])

  useEffect(() => {
    const handler = (e: any) => {
      openFriendsModal(e?.detail?.tab)
    }
    window.addEventListener('ogonek:open-friends', handler)
    return () => window.removeEventListener('ogonek:open-friends', handler)
  }, [openFriendsModal])

  const notify = useCallback((message: string) => {
    setToast(message)
    setToastSeq((n) => n + 1)
  }, [])

  // Обработчики открытия модального окна Премиума и Апселла (CONTRACT Шаг 12)
  useEffect(() => {
    const handleOpenPremium = () => {
      setPremiumModalOpen(true)
    }
    const handleOpenUpgrade = (e: any) => {
      const detail = e?.detail || {}
      const feature = detail.feature || 'photos'
      const force = Boolean(detail.force)
      if (canShowUpgradeModal(feature, force)) {
        setUpgradeModal({
          isOpen: true,
          feature,
          requiredTier: detail.requiredTier,
          customTitle: detail.customTitle,
          customBenefit: detail.customBenefit,
        })
      }
    }

    window.addEventListener('ogonek:open-premium', handleOpenPremium)
    window.addEventListener('ogonek:open-upgrade', handleOpenUpgrade)
    const handleOpenMilestone = (e: any) => {
      const detail = e?.detail || {}
      const mNum = typeof detail.milestoneNumber === 'number' ? detail.milestoneNumber : 100
      const currentTier = detail.tier || subStatus.effectiveTier || state.profile.subscription_tier || 'free'
      if (currentTier === 'free') {
        notify(`🔥 Поздравляем! ${mNum} дней подряд. Хочешь увидеть, как ты изменился за эти ${mNum} дней? Премиум`)
      } else {
        setMilestoneModal({
          isOpen: true,
          milestoneNumber: mNum,
          initialReview: detail.reviewData || detail.initialReview,
        })
      }
    }
    window.addEventListener('ogonek:open-milestone', handleOpenMilestone)
    const handleEditDayEvent = (e: any) => {
      const day = e?.detail?.day || state.days[0]
      if (day) {
        setEditingDay(day)
        setComposer(true)
      }
    }
    window.addEventListener('ogonek:edit-day', handleEditDayEvent)
    return () => {
      window.removeEventListener('ogonek:open-premium', handleOpenPremium)
      window.removeEventListener('ogonek:open-upgrade', handleOpenUpgrade)
      window.removeEventListener('ogonek:open-milestone', handleOpenMilestone)
      window.removeEventListener('ogonek:edit-day', handleEditDayEvent)
    }
  }, [state.days, state.profile.subscription_tier, notify])

  // Тосты в стиле Telegram Desktop (максимум 3 в стеке)
  const showDesktopToast = useCallback((toast: Omit<DesktopToast, 'id' | 'createdAt'>) => {
    const newToast: DesktopToast = {
      ...toast,
      id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    }
    setDesktopToasts((prev) => [...prev.slice(-2), newToast])
  }, [])

  const dismissDesktopToast = useCallback((id: string) => {
    setDesktopToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const handleToastReply = useCallback(
    async (toast: DesktopToast, text: string) => {
      if (toast.peerId) {
        sendChatMessage(toast.peerId, text)
        setUnreadChatCount(Math.max(0, (state.unreadChatCount || 1) - 1))
      }
    },
    [sendChatMessage, setUnreadChatCount, state.unreadChatCount]
  )

  const handleClickToast = useCallback(
    (toast: DesktopToast) => {
      dismissDesktopToast(toast.id)
      if (toast.type === 'friend_request') {
        openFriendsModal('friends')
      } else if (toast.type === 'friend_day') {
        const targetTab = toast.targetTab === 'following' ? 'following' : 'friends'
        setView('home')
        if (typeof window !== 'undefined' && toast.dayId != null) {
          const feedUrl = buildFeedUrl({
            tab: targetTab,
            highlightDay: toast.dayId,
            authorId: toast.actorId || null,
          })
          window.history.pushState(null, '', feedUrl)
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('ogonek:focus-feed-day', {
                detail: { tab: targetTab, dayId: toast.dayId, userId: toast.actorId || null },
              })
            )
          }, 60)
        } else if (typeof window !== 'undefined') {
          window.history.pushState(null, '', buildFeedUrl({ tab: targetTab }))
        }
      } else if (toast.peerId) {
        setView('messages')
        setActiveChatThreadId(toast.peerId)
        setActiveChatFriend(toast.peerId)
        if (typeof window !== 'undefined') {
          window.history.pushState(null, '', buildChatUrl(toast.peerId))
        }
        updateStore((prev: OgonekStoreState) => ({
          ...prev,
          chatActiveFriendId: toast.peerId || null,
          unreadChatCount: Math.max(0, (prev.unreadChatCount || 1) - 1),
        }))
      } else {
        setView('home')
        if (typeof window !== 'undefined') {
          window.history.pushState(null, '', buildFeedUrl({ tab: 'mine' }))
        }
      }
    },
    [dismissDesktopToast, openFriendsModal, updateStore, setActiveChatFriend]
  )

  // Динамический заголовок вкладки: document.title «(3) Winlog»
  useEffect(() => {
    const updateTitle = () => {
      const total = Math.max(state.unreadChatCount ?? 0, totalUnread(state.chatThreads ?? {}))
      const targetTitle = total > 0 ? `(${total}) Winlog` : 'Winlog — Твой личный дневник силы'
      if (document.title !== targetTitle) {
        document.title = targetTitle
      }
      const titleEl = document.querySelector('title')
      if (titleEl && titleEl.textContent !== targetTitle) {
        titleEl.textContent = targetTitle
      }
    }

    updateTitle()
    const t1 = setTimeout(updateTitle, 100)
    const t2 = setTimeout(updateTitle, 350)
    const t3 = setTimeout(updateTitle, 800)
    const interval = setInterval(updateTitle, 1200)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
      clearTimeout(t3)
      clearInterval(interval)
    }
  }, [state.unreadChatCount, state.chatThreads])

  // Загрузка начальных счетчиков и диалогов с сервера сразу при монтировании / F5 (на любой вкладке)
  useEffect(() => {
    const myId = currentUser?.id || state.auth?.activeAccountId
    if (!myId || myId.startsWith('anon-') || myId.startsWith('acct-guest')) return

    let active = true

    // 1. Синхронизируем все диалоги и точный счётчик непрочитанных напрямую через браузерный Supabase (RLS)
    void loadChatThreadsFromCloud(myId)
    void getUnreadDirectMessageCountFromDb(myId).then((dbUnread) => {
      if (!active) return
      if (dbUnread > 0) {
        updateStore((prev: OgonekStoreState) => ({
          ...prev,
          unreadChatCount: Math.max(dbUnread, totalUnread(prev.chatThreads ?? {})),
        }))
      }
    })

    // 2. Дублируем проверку unread & notifications через API с Bearer-токеном (если есть сессия)
    ;(async () => {
      try {
        const supabase = getSupabase()
        const sessionRes = supabase ? await supabase.auth.getSession() : null
        const token = sessionRes?.data?.session?.access_token
        const headers: Record<string, string> = token
          ? { Authorization: `Bearer ${token}` }
          : {}

        const [unreadRes, notifRes] = await Promise.all([
          fetch('/api/messages/unread', { headers }).catch(() => null),
          fetch('/api/notifications', { headers }).catch(() => null),
        ])

        if (!active) return

        if (unreadRes?.ok) {
          const data = await unreadRes.json()
          if (data && typeof data.chat_unread === 'number') {
            updateStore((prev: OgonekStoreState) => ({
              ...prev,
              unreadChatCount: Math.max(data.chat_unread, totalUnread(prev.chatThreads ?? {})),
              unreadNotificationsCount:
                typeof data.notifications_unread === 'number'
                  ? data.notifications_unread
                  : prev.unreadNotificationsCount || 0,
            }))
          }
        }

        if (notifRes?.ok) {
          const data = await notifRes.json()
          if (data?.notifications && Array.isArray(data.notifications)) {
            updateStore((prev: OgonekStoreState) => ({
              ...prev,
              notifications: data.notifications,
              unreadNotificationsCount:
                typeof data.unread_count === 'number'
                  ? data.unread_count
                  : prev.unreadNotificationsCount || 0,
            }))
          }
        }
      } catch {}
    })()

    return () => {
      active = false
    }
  }, [
    currentUser?.id,
    state.auth?.activeAccountId,
    loadChatThreadsFromCloud,
    updateStore,
  ])

  // Глобальная Realtime подписка на сообщения (INSERT/UPDATE/DELETE) и уведомления на всех вкладках
  useEffect(() => {
    const supabase = getSupabase()
    const myId = currentUser?.id || state.auth?.activeAccountId
    if (!supabase || !myId || myId.startsWith('anon-') || myId.startsWith('acct-guest')) return

    const unsubscribeDm = subscribeToDirectMessages(
      async (newMsg) => {
        const isGroupMsg =
          typeof newMsg?.thread_key === 'string' && newMsg.thread_key.startsWith('group')
        if (!newMsg || (newMsg.author_id !== myId && newMsg.recipient_id !== myId && !isGroupMsg)) {
          return
        }

        // Мгновенно добавляем сообщение в стор и пересчитываем unreadChatCount даже на Главной
        receiveIncomingChatMessage(newMsg)

        if (newMsg.author_id === myId) return

        const groupUuid = isGroupMsg ? extractDbGroupUuid(newMsg.thread_key) : null
        const targetThreadPeerId = groupUuid ? `group-${groupUuid}` : newMsg.author_id

        const isCurrentChatOpen =
          viewRef.current === 'messages' && activeChatFriendRef.current === targetThreadPeerId

        if (isCurrentChatOpen) {
          if (groupUuid) {
            markGroupMessagesAsReadDb(groupUuid, myId).catch(() => {})
          }
          return
        }

        let authorName = 'Друг'
        let authorAvatar: string | undefined = undefined
        let authorAvatarColor: string | undefined = undefined
        let authorVerified = false
        try {
          const profile = await getProfile(newMsg.author_id)
          if (profile) {
            authorName = profile.display_name || profile.username || 'Друг'
            authorAvatar = profile.avatar_url || profile.avatar_image || undefined
            authorAvatarColor = profile.avatar_color || undefined
            authorVerified = Boolean(profile.verified)
          }
        } catch {}

        const isVoice = newMsg.type === 'voice' || (newMsg.media && newMsg.media.type === 'audio')
        const isPhoto = newMsg.type === 'image' || (newMsg.media && newMsg.media.type === 'image')
        const isMissed = newMsg.is_system && Boolean(newMsg.call_meta || newMsg.body?.includes('Пропущенный звонок'))

        let previewText = newMsg.body || ''
        let mediaType: 'voice' | 'photo' | 'text' | 'call' = 'text'

        if (isMissed) {
          mediaType = 'call'
          previewText = 'Пропущенный звонок'
          playMissedCallSound(soundVolumeRef.current, soundEnabledRef.current)
        } else if (isVoice) {
          mediaType = 'voice'
          previewText = '🎤 Голосовое сообщение'
          playChatMessageSound(soundVolumeRef.current, soundEnabledRef.current)
        } else if (isPhoto) {
          mediaType = 'photo'
          previewText = '📷 Фото'
          playChatMessageSound(soundVolumeRef.current, soundEnabledRef.current)
        } else {
          playChatMessageSound(soundVolumeRef.current, soundEnabledRef.current)
        }

        showDesktopToast({
          type: isMissed ? 'missed_call' : 'chat',
          title: authorName,
          body: previewText,
          avatarUrl: authorAvatar,
          avatarColor: authorAvatarColor,
          verified: authorVerified,
          mediaType,
          imageUrl: isPhoto ? newMsg.media?.url || null : null,
          mediaUrl: isPhoto ? newMsg.media?.url || null : null,
          peerId: targetThreadPeerId,
          threadKey: newMsg.thread_key,
        })
      },
      (updatedMsg) => {
        const isGroupMsg =
          typeof updatedMsg?.thread_key === 'string' && updatedMsg.thread_key.startsWith('group')
        if (!updatedMsg || (updatedMsg.author_id !== myId && updatedMsg.recipient_id !== myId && !isGroupMsg)) {
          return
        }
        updateIncomingChatMessage(updatedMsg)
      },
      (oldRecord) => {
        if (oldRecord?.id) {
          removeDeletedChatMessage(oldRecord.id)
        }
      }
    )

    let groupSyncTimer: ReturnType<typeof setTimeout> | null = null
    const triggerGroupSync = () => {
      if (groupSyncTimer) clearTimeout(groupSyncTimer)
      groupSyncTimer = setTimeout(() => {
        void loadChatThreadsFromCloud(myId)
      }, 180)
    }
    const unsubGroups = subscribeToUserGroups(triggerGroupSync)
    const unsubBroadcasts = subscribeToOfficialBroadcasts(
      (broadcast) => {
        const viewingPriday =
          viewRef.current === 'messages' && activeChatFriendRef.current === 'priday-official'
        const isAuthorSelf = Boolean(myId && broadcast.author_id && broadcast.author_id === myId)
        receiveOfficialBroadcast(broadcast, { markRead: viewingPriday || isAuthorSelf })
        if (viewingPriday && !isAuthorSelf) {
          markPridaySystemMessagesReadDb(myId).catch(() => {})
        }
        if (!viewingPriday && !isAuthorSelf) {
          playChatMessageSound(soundVolumeRef.current, soundEnabledRef.current)
          showDesktopToast({
            type: 'chat',
            title: 'Winlog',
            body:
              broadcast.text?.trim() ||
              (broadcast.media_url
                ? 'Официальное объявление с изображением'
                : 'Новое официальное обновление Winlog'),
            mediaType: broadcast.media_url ? 'photo' : 'text',
            imageUrl: broadcast.media_url || null,
            mediaUrl: broadcast.media_url || null,
            peerId: 'priday-official',
            verified: true,
          })
        }
      },
      (oldRow) => {
        if (oldRow?.id) {
          removeOfficialBroadcast(oldRow.id)
        }
      }
    )
    const onSyncThreadsEvent = () => triggerGroupSync()
    if (typeof window !== 'undefined') {
      window.addEventListener('ogonek:sync-chat-threads', onSyncThreadsEvent)
    }

    const channelName = `global_notif_${myId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    let channel: ReturnType<typeof supabase.channel> | null = null
    try {
      channel = supabase
        .channel(channelName)
        .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${myId}`,
        },
        (payload) => {
          const notif = payload.new as any
          if (!notif) return

          // Уведомления от официального бота Priday (новая подписка / взаимная дружба / поддержка / юбилеи)
          if (
            notif.type === 'priday_follow' ||
            notif.type === 'priday_mutual' ||
            notif.type === 'priday_support_reply' ||
            notif.type === 'priday_milestone'
          ) {
            receivePridaySystemNotification(notif)
            if (notif.type === 'priday_mutual' && notif.data?.actorId) {
              const actorId = notif.data.actorId
              updateStore((prev: OgonekStoreState) => ({
                ...prev,
                followerIds: Array.from(new Set([...(prev.followerIds ?? []), actorId])),
                friendIds: Array.from(new Set([...(prev.friendIds ?? []), actorId])),
              }))
            }
            const viewingPriday =
              viewRef.current === 'messages' && activeChatFriendRef.current === 'priday-official'
            if (!viewingPriday) {
              if (notif.type === 'priday_milestone') {
                const daysNum = Number(notif.data?.day_number || 0)
                const tier = (notif.data?.tier === 100 || notif.data?.tier === 50 ? notif.data.tier : 10) as 10 | 50 | 100
                playMilestoneSound(soundVolumeRef.current, soundEnabledRef.current)
                showDesktopToast({
                  type: 'milestone',
                  variant: 'milestone',
                  milestoneTier: tier,
                  days: daysNum || undefined,
                  title: notif.title || 'Winlog',
                  body: notif.body || 'Юбилейный рубеж в Winlog!',
                  mediaType: 'milestone',
                  peerId: 'priday-official',
                  verified: true,
                  timeoutMs: 8500,
                })
              } else {
                playChatMessageSound(soundVolumeRef.current, soundEnabledRef.current)
                showDesktopToast({
                  type: 'chat',
                  title: 'Winlog',
                  body: notif.body || 'Новое системное сообщение',
                  mediaType: 'text',
                  peerId: 'priday-official',
                  verified: true,
                })
              }
            }
            return
          }

          const nextNotifCount = unreadNotifRef.current + 1
          unreadNotifRef.current = nextNotifCount
          setUnreadNotificationsCount(nextNotifCount)
          updateStore((prev: OgonekStoreState) => {
            const list = prev.notifications ?? []
            if (list.some((n) => n.id === notif.id)) return prev
            return {
              ...prev,
              notifications: [
                {
                  id: notif.id,
                  type: notif.type,
                  title: notif.title || 'Уведомление',
                  body: notif.body || '',
                  data: notif.data || {},
                  isRead: Boolean(notif.is_read),
                  createdAtISO: notif.created_at || new Date().toISOString(),
                },
                ...list,
              ].slice(0, 50),
            }
          })

          if (notif.type === 'friend_request') {
            playFriendRequestSound(soundVolumeRef.current, soundEnabledRef.current)
            showDesktopToast({
              type: 'friend_request',
              title: notif.title || 'Новая заявка в друзья',
              body: notif.body || 'Пользователь хочет добавить вас в друзья',
              avatarUrl: notif.data?.fromAvatar,
              mediaType: 'text',
              peerId: notif.data?.fromUserId,
            })
          } else if (notif.type === 'friend_day' || notif.type === 'mention') {
            playChatMessageSound(soundVolumeRef.current, soundEnabledRef.current)
            if (notif.type === 'friend_day' && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('ogonek:refresh-feed-badges'))
            }
            showDesktopToast({
              type: 'friend_day',
              title: notif.data?.actorName || notif.title || 'Winlog',
              body: notif.body || `Записал(а) гордости за День #${notif.data?.dayNumber || notif.data?.dayId || ''}`,
              avatarUrl: notif.data?.actorAvatar || undefined,
              verified: Boolean(notif.data?.actorVerified),
              dayId: notif.data?.dayId ? Number(notif.data.dayId) : undefined,
              actorId: notif.data?.actorId || null,
              targetTab: notif.data?.tab === 'following' ? 'following' : 'friends',
              mediaType: 'text',
            })
          } else if (notif.type === 'missed_call') {
            playMissedCallSound(soundVolumeRef.current, soundEnabledRef.current)
            showDesktopToast({
              type: 'missed_call',
              title: notif.title || 'Пропущенный звонок',
              body: notif.body || 'Пропущенный вызов',
              avatarUrl: notif.data?.fromAvatar,
              mediaType: 'call',
              peerId: notif.data?.fromUserId,
            })
          }
        }
      )
        .subscribe()
    } catch {
      channel = null
    }

    return () => {
      unsubscribeDm()
      unsubGroups()
      unsubBroadcasts()
      if (groupSyncTimer) clearTimeout(groupSyncTimer)
      if (typeof window !== 'undefined') {
        window.removeEventListener('ogonek:sync-chat-threads', onSyncThreadsEvent)
      }
      if (channel) {
        try {
          void supabase.removeChannel(channel)
        } catch {}
      }
    }
  }, [
    currentUser?.id,
    state.auth?.activeAccountId,
    loadChatThreadsFromCloud,
    receiveIncomingChatMessage,
    receivePridaySystemNotification,
    receiveOfficialBroadcast,
    removeOfficialBroadcast,
    updateIncomingChatMessage,
    removeDeletedChatMessage,
    showDesktopToast,
    setUnreadNotificationsCount,
    updateStore,
  ])

  // Событие вех достижения стрика (праздничный тост для кратных 10/50/100 дней)
  useEffect(() => {
    const handleMilestone = (e: any) => {
      const days = Number(e?.detail?.days || 300)
      const celebration = buildStreakMilestoneCelebration(days)
      showDesktopToast({
        type: 'milestone',
        variant: 'milestone',
        milestoneTier: celebration?.tier ?? (days % 100 === 0 ? 100 : days % 50 === 0 ? 50 : 10),
        days,
        title: celebration?.title ?? `Поздравляем! ${days} дней 🔥`,
        body: celebration?.text ?? `Твой огонь горит непрерывно! ${days} дней подряд.`,
        mediaType: 'milestone',
        peerId: 'priday-official',
        verified: true,
        timeoutMs: 8500,
      })
      playMilestoneSound(state.soundVolume, state.soundEnabled)
    }

    const handleIncomingMessage = (e: any) => {
      const msg = e?.detail
      if (!msg) return
      playChatMessageSound(state.soundVolume, state.soundEnabled)
      showDesktopToast({
        type: 'chat',
        title: msg.senderName || 'Собеседник',
        body: msg.preview || msg.text || 'Новое сообщение',
        avatarUrl: msg.avatarUrl,
        mediaType: msg.mediaType || 'text',
        peerId: msg.senderId,
        threadKey: msg.threadKey,
      })
      setUnreadChatCount((state.unreadChatCount || 0) + 1)
    }

    const handleMissedCall = (e: any) => {
      const call = e?.detail
      if (!call) return
      playMissedCallSound(state.soundVolume, state.soundEnabled)
      showDesktopToast({
        type: 'missed_call',
        title: call.callerName || 'Пропущенный звонок',
        body: 'Пропущенный вызов',
        avatarUrl: call.avatarUrl,
        mediaType: 'call',
        peerId: call.callerId,
      })
      setUnreadNotificationsCount((state.unreadNotificationsCount || 0) + 1)
    }

    window.addEventListener('ogonek:show-milestone', handleMilestone)
    window.addEventListener('ogonek:incoming-message', handleIncomingMessage)
    window.addEventListener('ogonek:missed-call', handleMissedCall)
    return () => {
      window.removeEventListener('ogonek:show-milestone', handleMilestone)
      window.removeEventListener('ogonek:incoming-message', handleIncomingMessage)
      window.removeEventListener('ogonek:missed-call', handleMissedCall)
    }
  }, [
    showDesktopToast,
    state.soundVolume,
    state.soundEnabled,
    state.unreadChatCount,
    state.unreadNotificationsCount,
    setUnreadChatCount,
    setUnreadNotificationsCount,
  ])

  const canLock = hasUnlockMethod(state.security)

  /* ── ЭТАП 18: разово готовим демо-пароли сид-аккаунтов ─────────────────── */
  useEffect(() => {
    void provisionDemoAccountSecrets()
  }, [provisionDemoAccountSecrets])

  // Прямой Realtime Broadcast канал входящих звонков: user_calls_${currentUser.id} + postgres_changes с уникальным суффиксом
  useEffect(() => {
    const supabase = getSupabase()
    const myId = currentUser?.id || state.auth?.activeAccountId
    if (!supabase || !myId) return

    const broadcastName = `user_calls_${myId}`
    let broadcastChannel: ReturnType<typeof supabase.channel> | null = null
    let sessionsChannel: ReturnType<typeof supabase.channel> | null = null

    try {
      if (typeof supabase.getChannels === 'function') {
        const stale = supabase.getChannels().find((c) => c.topic === `realtime:${broadcastName}`)
        if (stale) {
          try {
            void supabase.removeChannel(stale)
          } catch {}
        }
      }

      broadcastChannel = supabase.channel(broadcastName)
      broadcastChannel
        .on('broadcast', { event: 'incoming_call' }, (event) => {
          const payload = event?.payload
          if (payload && payload.callerId !== myId) {
            // CONTRACT Шаг 10: Блок пользователя — не дозванивается
            if (state.blockedUserIds?.includes(payload.callerId)) {
              if (payload.sessionId) {
                try {
                  const roomChannel = supabase.channel(`call_room_${payload.sessionId}`)
                  roomChannel.subscribe((st) => {
                    if (st === 'SUBSCRIBED') {
                      roomChannel.send({
                        type: 'broadcast',
                        event: 'call_ended',
                        payload: { sessionId: payload.sessionId, reason: 'busy' },
                      })
                    }
                  })
                } catch {}
              }
              return
            }

            setIncomingCall({
              sessionId: payload.sessionId,
              callerId: payload.callerId,
              callerName: payload.callerName || 'Друг',
              callerAvatar: payload.callerAvatar || null,
              isVideo: Boolean(payload.isVideo),
            })
            if (state.soundEnabled) {
              playIncomingRingtone()
            }
          }
        })
        .on('broadcast', { event: 'call_ended' }, () => {
          stopCallSounds()
          setIncomingCall(null)
        })
        .subscribe()
    } catch {
      broadcastChannel = null
    }

    try {
      const sessionsName = `call_sessions_${myId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      sessionsChannel = supabase
        .channel(sessionsName)
        // 2. Двойная страховка через postgres_changes в call_sessions
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'call_sessions',
            filter: `receiver_id=eq.${myId}`,
          },
          async (payload) => {
            const session = payload.new as CallSessionRecord
            if (session && session.status === 'ringing') {
              const profile = await getProfile(session.caller_id)
              setIncomingCall((curr) => {
                if (curr && curr.sessionId === session.id) return curr
                if (state.soundEnabled) {
                  playIncomingRingtone()
                }
                return {
                  sessionId: session.id,
                  callerId: session.caller_id,
                  callerName: profile?.display_name || profile?.username || 'Друг',
                  callerAvatar: profile?.avatar_url || null,
                  isVideo: Boolean(session.is_video),
                }
              })
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_sessions',
            filter: `receiver_id=eq.${myId}`,
          },
          (payload) => {
            const session = payload.new as CallSessionRecord
            if (session && (session.status === 'rejected' || session.status === 'ended')) {
              setIncomingCall((curr) => {
                if (curr && curr.sessionId === session.id) {
                  stopCallSounds()
                  playEndCallSound()
                  return null
                }
                return curr
              })
            }
          }
        )
        .subscribe()
    } catch {
      sessionsChannel = null
    }

    return () => {
      stopCallSounds()
      if (broadcastChannel) {
        try {
          void supabase.removeChannel(broadcastChannel)
        } catch {}
      }
      if (sessionsChannel) {
        try {
          void supabase.removeChannel(sessionsChannel)
        } catch {}
      }
    }
  }, [currentUser?.id, state.auth?.activeAccountId, state.soundEnabled])

  // CONTRACT Шаг 10: Таймаут 45 секунд для входящего звонка (автоматический сброс в missed)
  useEffect(() => {
    if (!incomingCall) return
    const timer = setTimeout(() => {
      stopCallSounds()
      playEndCallSound()
      setIncomingCall(null)
    }, CALL_RING_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [incomingCall])

  const handleAcceptIncomingCall = async () => {
    stopCallSounds()
    if (!incomingCall) return
    const accepted = incomingCall
    setIncomingCall(null)
    setActiveGlobalCall(accepted)

    const supabase = getSupabase()
    if (supabase && accepted.sessionId) {
      // 1. Отправляем broadcast call_accepted в единую комнату звонка call_room_${sessionId}
      const roomChannel = supabase.channel(`call_room_${accepted.sessionId}`)
      roomChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          roomChannel.send({
            type: 'broadcast',
            event: 'call_accepted',
            payload: { sessionId: accepted.sessionId },
          })
        }
      })

      // 2. Также отправляем call_accepted на персональный канал звонящего
      const callerChannel = supabase.channel(`user_calls_${accepted.callerId}`)
      callerChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          callerChannel.send({
            type: 'broadcast',
            event: 'call_accepted',
            payload: { sessionId: accepted.sessionId },
          })
          setTimeout(() => {
            supabase.removeChannel(callerChannel)
          }, 1000)
        }
      })
    }

    if (accepted.sessionId) {
      await updateCallSessionStatus(accepted.sessionId, 'accepted')
    }
  }

  const handleRejectIncomingCall = async () => {
    stopCallSounds()
    playEndCallSound()

    if (incomingCall) {
      const callData = incomingCall
      setIncomingCall(null)

      const supabase = getSupabase()
      if (supabase && callData.sessionId) {
        // 1. Отправляем broadcast call_ended в единую комнату звонка call_room_${sessionId}
        const roomChannel = supabase.channel(`call_room_${callData.sessionId}`)
        roomChannel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            roomChannel.send({
              type: 'broadcast',
              event: 'call_ended',
              payload: { sessionId: callData.sessionId },
            })
          }
        })

        // 2. Отправляем broadcast call_ended звонящему в его канал user_calls_${callData.callerId}
        if (callData.callerId) {
          const callerChannel = supabase.channel(`user_calls_${callData.callerId}`)
          callerChannel.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              callerChannel.send({
                type: 'broadcast',
                event: 'call_ended',
                payload: { sessionId: callData.sessionId },
              })
              setTimeout(() => {
                supabase.removeChannel(callerChannel)
              }, 500)
            }
          })
        }
      }

      // 3. Переводим статус в Supabase в 'rejected' и фиксируем пропущенный звонок
      if (callData.sessionId) {
        await updateCallSessionStatus(callData.sessionId, 'missed')
      }
      try {
        fetch('/api/calls/missed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            caller_id: callData.callerId,
            receiver_id: currentUser?.id || state.auth?.activeAccountId,
            call_id: callData.sessionId,
          }),
        }).catch(() => {})
      } catch {}
    }
  }

  const openAuth = useCallback((mode: 'signin' | 'register') => {
    setAuthModal(mode)
  }, [])

  const closeAuth = useCallback(() => setAuthModal(null), [])

  const handleCloseComposer = useCallback(() => {
    setComposer(false)
    setComposerAction(null)
    setEditingDay(null)
  }, [])

  const handleCompleteTour = useCallback(() => {
    setTourOpen(false)
    updateProfile({ tour_completed: true, onboarding_completed: true })
    if (typeof window !== 'undefined') {
      localStorage.setItem('ogonek:tour-completed', 'true')
    }
    notify('Интерактивный тур завершён! Твой путь начинается.')
    setComposer(true)
  }, [updateProfile, notify])

  const handleCloseTour = useCallback(() => {
    setTourOpen(false)
    updateProfile({ tour_completed: true, onboarding_completed: true })
    if (typeof window !== 'undefined') {
      localStorage.setItem('ogonek:tour-completed', 'true')
    }
  }, [updateProfile])

  /* ── ЭТАП 15: экран блокировки, автоблокировка и ручная блокировка ─────── */

  // До гидратации CSS держал контент под чёрной заглушкой — снимаем флаг
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.removeAttribute('data-app-locked')
    }
  }, [])

  // Держим лёгкую подсказку в актуальном состоянии для bootstrap-скрипта
  useEffect(() => {
    persistSecurityHint(state.security)
  }, [state.security])

  // Блокировка при открытии приложения
  useEffect(() => {
    if (hasUnlockMethod(state.security) && state.security.lockOnOpen) {
      setLockReason('open')
      setLocked(true)
    }
    // Проверяем только при первом монтировании
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Ручная блокировка из «Настроек» и «Безопасности»
  useEffect(() => {
    const handleLockNow = () => {
      if (!canLock) return
      lockAppNow()
      setLockReason('manual')
      setLocked(true)
    }
    window.addEventListener('ogonek:lock-now', handleLockNow)
    return () => window.removeEventListener('ogonek:lock-now', handleLockNow)
  }, [canLock, lockAppNow])

  // Автоблокировка при бездействии
  useEffect(() => {
    if (locked || !canLock || !state.security.lockOnOpen || state.security.autoLockMinutes <= 0) return
    let timer: number | undefined
    const arm = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        lockAppNow()
        setLockReason('idle')
        setLocked(true)
      }, state.security.autoLockMinutes * 60_000)
    }
    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'wheel',
      'touchstart',
      'scroll',
    ]
    arm()
    events.forEach((event) => window.addEventListener(event, arm, { passive: true }))
    return () => {
      if (timer) window.clearTimeout(timer)
      events.forEach((event) => window.removeEventListener(event, arm))
    }
  }, [locked, canLock, state.security.lockOnOpen, state.security.autoLockMinutes, lockAppNow])

  const handleUnlocked = useCallback(() => {
    setLocked(false)
    notify('Журнал разблокирован')
  }, [notify])

  const chatThreadsRef = useRef(state.chatThreads)
  chatThreadsRef.current = state.chatThreads

  const resolveUsernameSync = useCallback(
    (targetId?: string | null): string | null => {
      if (!targetId) return null
      const clean = targetId.trim().replace(/^@+/, '')
      if (!clean) return null
      const cached = getCachedProfileSync(clean)
      if (cached?.username) return cached.username
      const friend = getFriend(clean)
      if (friend?.username) return friend.username
      const threadMeta = chatThreadsRef.current?.[clean]?.peerMeta
      if (threadMeta?.username) return threadMeta.username
      return null
    },
    []
  )

  const navigate = useCallback(
    (
      next: ViewId,
      targetUserId?: string | null,
      opts?: {
        chatId?: string | null
        username?: string | null
        feedTab?: FeedTabSlug | null
        groupId?: string | null
        exploreQuery?: string | null
        exploreTab?: 'people' | 'posts' | null
        settingsSection?: string | null
        messagesTab?: string | null
        url?: string
      }
    ) => {
      playClick(state.soundEnabled)
      setView(next)
      setViewProfileUserId(next === 'profile' ? targetUserId || null : null)
      if (next === 'explore') {
        if (opts?.exploreQuery !== undefined) {
          setExploreInitialQuery(opts.exploreQuery)
        }
        if (opts?.exploreTab !== undefined) {
          setExploreInitialTab(opts.exploreTab)
        }
      }
      if (next === 'settings') {
        if (opts?.settingsSection !== undefined) {
          setSettingsInitialSection(opts.settingsSection)
        }
      }
      if (next === 'messages') {
        if (opts?.messagesTab !== undefined) {
          setMessagesInitialTab(opts.messagesTab)
        } else {
          setMessagesInitialTab(null)
        }
        if (opts?.chatId !== undefined) {
          setActiveChatThreadId(opts.chatId)
          if (opts.chatId) {
            setActiveChatFriend(opts.chatId)
          } else {
            setActiveChatFriend(null)
          }
        } else {
          setActiveChatThreadId(null)
          setActiveChatFriend(null)
        }
      }
      if (typeof window !== 'undefined') {
        const resolvedUsername =
          opts?.username ?? (next === 'profile' ? resolveUsernameSync(targetUserId) : null)
        const targetUrl =
          opts?.url ||
          buildAppPath(next, {
            targetUserId,
            username: resolvedUsername,
            chatId: opts?.chatId,
            feedTab: opts?.feedTab,
            groupId: opts?.groupId,
            exploreQuery: opts?.exploreQuery,
            exploreTab: opts?.exploreTab,
            settingsSection: opts?.settingsSection,
            messagesTab: opts?.messagesTab,
          })
        const currentFull = `${window.location.pathname}${window.location.search}`
        if (targetUrl && targetUrl !== currentFull) {
          window.history.pushState(null, '', targetUrl)
        }
      }
      window.scrollTo(0, 0)
    },
    [state.soundEnabled, setActiveChatFriend, resolveUsernameSync]
  )

  useEffect(() => {
    const handler = (e: any) => {
      const detail = e?.detail || {}
      const targetView = detail.view as ViewId | undefined
      if (!targetView) return
      navigate(targetView, detail.userId ?? null, {
        chatId: detail.chatId,
        username: detail.username,
        feedTab: detail.feedTab,
        groupId: detail.groupId,
        exploreQuery: detail.exploreQuery,
        exploreTab: detail.exploreTab,
        settingsSection: detail.settingsSection,
        messagesTab: detail.messagesTab,
        url: detail.url,
      })
    }
    window.addEventListener('ogonek:navigate-view', handler)
    return () => window.removeEventListener('ogonek:navigate-view', handler)
  }, [navigate])

  const hasSyncedInitialRouteRef = useRef(false)

  // Инициализация маршрута из чистых URL (/feed, /messages/winlog, /u/username...)
  // и поддержка старых URL (/app?view=..., /chats/...) + кнопок Назад/Вперёд
  useEffect(() => {
    if (typeof window === 'undefined') return
    const syncRouteFromLocation = (isPopState = false) => {
      const parsed = parseAppRoute(window.location.pathname, window.location.search)
      if (!parsed.isAppRoute) return

      if (parsed.storyId) {
        setView('home')
        setViewProfileUserId(null)
        window.dispatchEvent(new CustomEvent('ogonek:open-story', { detail: { storyId: parsed.storyId } }))
        if (parsed.isLegacy) {
          window.history.replaceState(null, '', buildFeedUrl({ storyId: parsed.storyId }))
        }
        return
      }

      if (parsed.modal === 'premium') {
        setPremiumModalOpen(true)
      } else if (parsed.modal === 'milestone') {
        setMilestoneModal({ isOpen: true, milestoneNumber: parsed.milestone || 100 })
      }
      if (parsed.compose) {
        setEditingDay(null)
        setComposerAction(null)
        setComposer(true)
      }

      setView(parsed.view)
      setViewProfileUserId(parsed.view === 'profile' ? parsed.targetUserId || null : null)
      if (parsed.view === 'explore') {
        setExploreInitialQuery(parsed.exploreQuery ?? null)
        setExploreInitialTab(parsed.exploreTab ?? null)
      }
      if (parsed.view === 'settings') {
        setSettingsInitialSection(parsed.settingsSection ?? null)
      }

      if (parsed.view === 'messages') {
        setMessagesInitialTab(parsed.messagesTab ?? null)
        const nextChatId = parsed.chatId ?? null
        setActiveChatThreadId(nextChatId)
        setActiveChatFriend(nextChatId)
        if (
          nextChatId &&
          !nextChatId.startsWith('group-') &&
          !nextChatId.startsWith('req:') &&
          nextChatId !== 'saved-messages' &&
          nextChatId !== 'priday-official'
        ) {
          ensureMutualFriendshipChat(nextChatId)
        }
      }

      if (parsed.view === 'home' && (isPopState || parsed.feedTab !== 'mine' || parsed.highlightDay != null || parsed.groupId)) {
        window.dispatchEvent(
          new CustomEvent('ogonek:focus-feed-day', {
            detail: {
              tab: parsed.feedTab || 'mine',
              dayId: parsed.highlightDay ?? null,
              userId: parsed.authorId ?? null,
              groupId: parsed.groupId ?? null,
            },
          })
        )
      }

      if (parsed.toast === 'friends_added') {
        notify('Вы теперь друзья!')
        void syncSocialGraphFromCloud()
      }
      if (parsed.toast === 'group_joined') {
        notify('Вы вступили в группу!')
        void loadChatThreadsFromCloud()
      }

      if (parsed.isLegacy || parsed.toast || parsed.modal) {
        const cleanUrl = buildAppPath(parsed.view, {
          targetUserId: parsed.targetUserId,
          username: parsed.view === 'profile' ? resolveUsernameSync(parsed.targetUserId) : null,
          chatId: parsed.chatId,
          feedTab: parsed.feedTab,
          groupId: parsed.groupId,
          highlightDay: parsed.highlightDay,
          authorId: parsed.authorId,
          storyId: parsed.storyId,
          wizard: parsed.wizard,
          tour: parsed.tour,
        })
        if (cleanUrl && cleanUrl !== `${window.location.pathname}${window.location.search}`) {
          window.history.replaceState(null, '', cleanUrl)
        }
      }
    }

    if (!hasSyncedInitialRouteRef.current) {
      hasSyncedInitialRouteRef.current = true
      syncRouteFromLocation(false)
    }
    const onPopState = () => syncRouteFromLocation(true)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [setActiveChatFriend, ensureMutualFriendshipChat, notify, syncSocialGraphFromCloud, loadChatThreadsFromCloud, resolveUsernameSync])

  // Single source of truth for streak (PRODUCT_SPEC.md Rule 3: стрик = закрытые дни)
  const streakCount = useMemo(() => {
    return state.days.length || calculateStreak(state.days)
  }, [state.days])

  // Статус подписки и предупреждение за 3 дня (CONTRACT Шаг 12)
  const subStatus = useMemo(() => {
    const rawTier = state.profile.subscription_tier
    const validUntil =
      state.profile.subscription_expires_at ||
      (state.profile as any).subscription_valid_until
    return checkSubscriptionStatus(rawTier, validUntil)
  }, [
    state.profile.subscription_tier,
    state.profile.subscription_expires_at,
    (state.profile as any).subscription_valid_until,
  ])

  // Compute live streak state
  const streakState = useMemo(() => {
    const dates = new Set<string>()
    for (const d of state.days) {
      const k = extractCalendarDateKey(d.dateISO)
      if (k) {
        dates.add(k)
      }
    }
    const computed = computeStreak(dates, new Date(), {
      tz: state.streak?.timeZone,
      deadlineMinutes: state.streak?.deadlineMinutes,
      weekendBonus: state.streak?.weekendBonus,
    })
    return {
      ...computed,
      streak: streakCount,
      best: Math.max(computed.best, streakCount),
    }
  }, [state.days, state.streak, streakCount])

  // Keyboard navigation shortcuts
  useKeyboardNavigation({
    onOpenComposer: () => {
      if (locked) return
      setComposer(true)
    },
    onNavigateExplore: () => {
      if (locked) return
      navigate('explore')
    },
    onCloseModals: () => {
      if (locked) return
      setComposer(false)
      setEditingDay(null)
      setLightbox(null)
      setHotkeysModal(false)
      setProfileModal(false)
      setAuthModal(null)
    },
    onToggleHotkeysModal: () => {
      if (locked) return
      setHotkeysModal((prev) => !prev)
    },
  })



  // Onboarding event listener & automation events
  useEffect(() => {
    const handleOpenOnboarding = () => setTourOpen(true)
    const handleOpenTour = () => setTourOpen(true)
    const handleCloseTourEvent = () => setTourOpen(false)
    const handleNavigate = (e: Event) => {
      const custom = e as CustomEvent<ViewId>
      if (custom.detail) navigate(custom.detail)
    }
    const handleOpenComposer = () => setComposer(true)
    const handleCloseComposerEvent = () => {
      setComposer(false)
      setEditingDay(null)
    }
    const handleOpenAuth = (e: Event) => {
      const custom = e as CustomEvent<'signin' | 'register'>
      setAuthModal(custom.detail || 'signin')
    }
    const handleCloseAuth = () => setAuthModal(null)
    const handleCloseOnboarding = () => {
      setOnboardingOpen(false)
      setTourOpen(false)
    }

    window.addEventListener('ogonek:open-onboarding', handleOpenOnboarding)
    window.addEventListener('ogonek:close-onboarding', handleCloseOnboarding)
    window.addEventListener('ogonek:open-tour', handleOpenTour)
    window.addEventListener('ogonek:close-tour', handleCloseTourEvent)
    window.addEventListener('ogonek:navigate', handleNavigate)
    window.addEventListener('ogonek:open-composer', handleOpenComposer)
    window.addEventListener('ogonek:close-composer', handleCloseComposerEvent)
    window.addEventListener('ogonek:open-auth', handleOpenAuth)
    window.addEventListener('ogonek:close-auth', handleCloseAuth)

    return () => {
      window.removeEventListener('ogonek:open-onboarding', handleOpenOnboarding)
      window.removeEventListener('ogonek:close-onboarding', handleCloseOnboarding)
      window.removeEventListener('ogonek:open-tour', handleOpenTour)
      window.removeEventListener('ogonek:close-tour', handleCloseTourEvent)
      window.removeEventListener('ogonek:navigate', handleNavigate)
      window.removeEventListener('ogonek:open-composer', handleOpenComposer)
      window.removeEventListener('ogonek:close-composer', handleCloseComposerEvent)
      window.removeEventListener('ogonek:open-auth', handleOpenAuth)
      window.removeEventListener('ogonek:close-auth', handleCloseAuth)
    }
  }, [navigate])

  // Auto-launch interactive tour for new users or when explicitly requested via ?tour=1
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (wizardOpen || !isCloudOnboardingChecked || hasPendingWizardFlag(state.auth?.activeAccountId)) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('tour') === '1') {
      setTourOpen(true)
      return
    }

    const isTourDone =
      state.profile.tour_completed ||
      (typeof localStorage !== 'undefined' && localStorage.getItem('ogonek:tour-completed') === 'true')

    if (state.auth.signedIn && !isTourDone) {
      const timer = setTimeout(() => {
        setTourOpen(true)
      }, 500)
      return () => clearTimeout(timer)
    }
  }, [state.auth.signedIn, state.auth?.activeAccountId, state.profile.tour_completed, wizardOpen, isCloudOnboardingChecked, hasPendingWizardFlag])

  // Key 'p' to open profile modal (legacy — keep for hotkey compat)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (locked) return
      const activeEl = document.activeElement
      const activeTag = activeEl?.tagName?.toLowerCase()
      if (
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        activeTag === 'select' ||
        (activeEl instanceof HTMLElement &&
          (activeEl.isContentEditable || Boolean(activeEl.closest('[contenteditable="true"], [role="dialog"]'))))
      ) {
        return
      }

      if (e.key === 'p' || e.key === 'P' || e.key === 'з' || e.key === 'З') {
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault()
          navigate('profile')
        }
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [navigate, locked])

  const handleFocusIntentions = useCallback(() => {
    // Navigate to the dedicated Intentions view
    navigate('intentions')
  }, [navigate])

  const handleEditDay = useCallback((day: Day) => {
    setEditingDay(day)
    setComposer(true)
  }, [])

  const handleScrollBottom = useCallback(() => {
    window.dispatchEvent(new CustomEvent('ogonek:scroll-bottom'))
    setTimeout(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })
    }, 80)
  }, [])

  const handleSelectDay = useCallback(
    (dayId: number) => {
      navigate('home')
      setTimeout(() => {
        const cards = Array.from(document.querySelectorAll<HTMLElement>('.day-card'))
        const card = cards.find((c) => c.innerText.includes(`День #${dayId}`))
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      }, 100)
    },
    [navigate]
  )

  const handlePinToVault = useCallback(
    (fact: string) => {
      addEvidenceItem({
        title: fact,
        description: 'Сохранено из записи дня в Winlog',
        category: 'Спорт',
        date: new Date().toLocaleDateString('ru-RU'),
        pinned: true,
      })
      notify('⚡ Сохранено в Evidence Vault')
    },
    [addEvidenceItem, notify]
  )

  useEffect(() => {
    if (view === 'home' && pendingScrollRef.current) {
      pendingScrollRef.current = false
      const timer = setTimeout(() => {
        document.getElementById('focus')?.scrollIntoView({ behavior: 'smooth' })
      }, 70)
      return () => clearTimeout(timer)
    }
  }, [view])

  // Всегда загружаем актуальные дни, профиль и граф подписок/друзей напрямую из Supabase
  useEffect(() => {
    let active = true
    Promise.allSettled([
      loadDaysFromCloud().finally(() => {
        if (active) setIsInitialLoadingDays(false)
      }),
      loadProfileFromCloud(),
    ]).finally(() => {
      if (active) setIsCloudOnboardingChecked(true)
    })
    const safetyTimer = setTimeout(() => {
      if (active) setIsCloudOnboardingChecked(true)
    }, 3000)
    syncSocialGraphFromCloud()
    return () => {
      active = false
      clearTimeout(safetyTimer)
    }
  }, [loadDaysFromCloud, loadProfileFromCloud, syncSocialGraphFromCloud])

  // Показ 3-шагового мастера настройки профиля ДО входа в ленту (только новым пользователям)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!state.auth.signedIn || !currentUser) return
    const uid = state.auth.activeAccountId || currentUser.id || ''
    if (!uid || uid.startsWith('anon-') || uid.startsWith('acct-guest')) return
    if (!isCloudOnboardingChecked) return

    const localDone = localStorage.getItem(`winlog:onboarding-completed:${uid}`) === 'true'
    if (localDone) return

    const cleanNick = (state.profile.username || '').trim().toLowerCase()
    const isKnownExisting =
      cleanNick === 'cernavation' ||
      cleanNick === 'elonmusk' ||
      cleanNick === 'ilonmusk'

    if (isKnownExisting || state.profile.onboarding_completed === true || state.profile.tour_completed === true) {
      return
    }

    const pendingFlag = hasPendingWizardFlag(uid)
    if (pendingFlag) {
      setWizardOpen(true)
      return
    }

    const hasExistingContent =
      state.days.length > 0 ||
      Boolean((state.profile.bio || '').trim()) ||
      Boolean((state.profile.avatarImage || '').trim()) ||
      Boolean((state.profile.city || '').trim()) ||
      Boolean((state.profile.country || '').trim())

    if (!hasExistingContent && state.profile.onboarding_completed === false) {
      setWizardOpen(true)
    }
  }, [
    state.auth.signedIn,
    state.auth.activeAccountId,
    currentUser,
    isCloudOnboardingChecked,
    state.days.length,
    state.profile.username,
    state.profile.bio,
    state.profile.avatarImage,
    state.profile.city,
    state.profile.country,
    state.profile.tour_completed,
    state.profile.onboarding_completed,
    hasPendingWizardFlag,
  ])

  const handleWizardComplete = useCallback(() => {
    setWizardOpen(false)
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href)
        if (url.searchParams.has('wizard')) {
          url.searchParams.delete('wizard')
          window.history.replaceState({}, '', url.pathname + url.search)
        }
      } catch {}
    }
    if (state.days.length === 0 && !state.profile.tour_completed) {
      setTimeout(() => {
        setTourOpen(true)
      }, 420)
    }
  }, [state.days.length, state.profile.tour_completed])

  // Realtime-синхронизация таблицы `follows` и `message_requests` для текущего пользователя
  useEffect(() => {
    const uid = state.auth?.activeAccountId
    if (!uid || uid.startsWith('anon-') || uid.startsWith('acct-guest')) return
    void refreshMessageRequests(uid)
    const unsubscribe = subscribeToFollows(uid, () => {
      void syncSocialGraphFromCloud(uid)
    })
    const unsubscribeRequests = subscribeToMessageRequests(uid, () => {
      void refreshMessageRequests(uid)
    })
    return () => {
      unsubscribe()
      unsubscribeRequests()
    }
  }, [state.auth?.activeAccountId, syncSocialGraphFromCloud])

  const handleSaveComposer = useCallback(
    async (payload: ComposerPayload, editingDayId?: number, dateISO?: string): Promise<{ ok: boolean; error?: string }> => {
      const isEditing = editingDayId != null
      const ratedScores = Object.values(payload.ratings || {})
        .map((r) => (typeof r?.score === 'number' && r.score > 0 ? r.score : r?.scale ?? 0))
        .filter((s): s is number => typeof s === 'number' && !isNaN(s) && s > 0)
      const computedRatingsAvg =
        ratedScores.length > 0
          ? Number((ratedScores.reduce((a, b) => a + b, 0) / ratedScores.length).toFixed(1))
          : undefined
      const resolvedDayScore =
        typeof payload.score === 'number' && !isNaN(payload.score) && payload.score > 0
          ? Number(payload.score.toFixed(1))
          : typeof payload.aiScore === 'number' && !isNaN(payload.aiScore) && payload.aiScore > 0
          ? Number(payload.aiScore.toFixed(1))
          : computedRatingsAvg

      let dayToSave: Day
      if (isEditing) {
        const existing = state.days.find((d) => d.id === editingDayId)
        if (!existing) return { ok: false, error: 'Запись не найдена' }
        dayToSave = {
          ...existing,
          title: payload.prides[0] || payload.gratitudes[0] || existing.title,
          photos: payload.photo ? [payload.photo] : existing.photos,
          media_url: payload.photo || existing.media_url,
          visibility: payload.visibility || existing.visibility,
          groupId: payload.groupId ?? existing.groupId,
          groupName: payload.groupName ?? existing.groupName,
          targetGroupIds: payload.targetGroupIds || existing.targetGroupIds,
          score:
            resolvedDayScore ??
            (typeof existing.score === 'number' && existing.score > 0 ? existing.score : undefined),
          aiScore:
            resolvedDayScore ??
            (typeof existing.aiScore === 'number' && existing.aiScore > 0 ? existing.aiScore : undefined),
          aiVerdict: payload.aiVerdict ?? existing.aiVerdict,
          prides: payload.prides.map((text, idx) => {
            const rawRating = payload.ratings?.[idx]
            const rawSc =
              typeof rawRating?.score === 'number' && rawRating.score > 0
                ? rawRating.score
                : typeof rawRating?.scale === 'number' && rawRating.scale > 0
                ? rawRating.scale
                : 0
            return {
              num: String(idx + 1).padStart(2, '0'),
              text,
              scale: rawSc > 0 ? Math.max(1, Math.min(10, Math.round(rawSc))) : 0,
              score: rawSc > 0 ? rawSc : undefined,
              overcome: rawRating?.overcome ?? (rawSc > 0 ? 1 : 0),
              visibility: payload.prideVisibilities?.[idx] ?? payload.visibility ?? 'private',
              groupId: payload.prideGroupIds?.[idx] ?? payload.groupId ?? null,
              targetGroupIds: payload.targetGroupIds,
            }
          }),
          gratitudes: payload.gratitudes.map((text, idx) => ({
            num: String(idx + 1).padStart(2, '0'),
            text,
            visibility: payload.gratitudeVisibilities?.[idx] ?? payload.visibility ?? 'private',
            groupId: payload.gratitudeGroupIds?.[idx] ?? payload.groupId ?? null,
            targetGroupIds: payload.targetGroupIds,
          })),
        }
      } else {
        const targetDateKey = extractCalendarDateKey(dateISO) || getLocalTodayDateKey()
        if (isFutureDateKey(targetDateKey)) {
          return { ok: false, error: 'Нельзя сохранить запись на будущую дату' }
        }
        const computedDate = dateKeyToMiddayISO(targetDateKey)
        const maxId = state.days.reduce((max, d) => Math.max(max, d.id), 0)
        const newId = maxId + 1

        // Железная страховка: при создании нового дня запрещаем молча перезаписывать существующий day_id или ту же дату
        const guard = guardNewDayCreation(state.days, { id: newId, dateISO: computedDate }, false)
        if (!guard.allowed) {
          return { ok: false, error: guard.error }
        }

        const ownerUid = state.auth.activeAccountId || (state.profile as any)?.id || ''
        dayToSave = {
          id: newId,
          title: payload.prides[0] || payload.gratitudes[0] || 'Запись дня',
          tags: ['Для тебя', '🔥 Гордости', '❤️ Благодарности'],
          dateISO: computedDate,
          status: 'normal',
          visibility: payload.visibility || 'private',
          groupId: payload.groupId || null,
          groupName: payload.groupName,
          targetGroupIds: payload.targetGroupIds || [],
          photos: payload.photo ? [payload.photo] : [],
          media_url: payload.photo || null,
          score: resolvedDayScore,
          aiScore: resolvedDayScore,
          aiVerdict: payload.aiVerdict,
          user_id: ownerUid,
          userId: ownerUid,
          prides: payload.prides.map((text, idx) => {
            const rawRating = payload.ratings?.[idx]
            const rawSc =
              typeof rawRating?.score === 'number' && rawRating.score > 0
                ? rawRating.score
                : typeof rawRating?.scale === 'number' && rawRating.scale > 0
                ? rawRating.scale
                : 0
            return {
              num: String(idx + 1).padStart(2, '0'),
              text,
              scale: rawSc > 0 ? Math.max(1, Math.min(10, Math.round(rawSc))) : 0,
              score: rawSc > 0 ? rawSc : undefined,
              overcome: rawRating?.overcome ?? (rawSc > 0 ? 1 : 0),
              visibility: payload.prideVisibilities?.[idx] ?? payload.visibility ?? 'private',
              groupId: payload.prideGroupIds?.[idx] ?? payload.groupId ?? null,
              targetGroupIds: payload.targetGroupIds,
            }
          }),
          gratitudes: payload.gratitudes.map((text, idx) => ({
            num: String(idx + 1).padStart(2, '0'),
            text,
            visibility: payload.gratitudeVisibilities?.[idx] ?? payload.visibility ?? 'private',
            groupId: payload.gratitudeGroupIds?.[idx] ?? payload.groupId ?? null,
            targetGroupIds: payload.targetGroupIds,
          })),
        }
      }

      const existingDay = isEditing ? state.days.find((d) => d.id === editingDayId) ?? null : null
      dayToSave = sanitizeDayForPhotoTier(dayToSave, {
        tier: state.profile?.subscription_tier,
        validUntil:
          state.profile?.subscription_expires_at ||
          (state.profile as any)?.subscription_valid_until,
        username: state.profile?.username,
        existingDay,
      })

      // Сохраняем напрямую в Supabase (единственный источник правды)
      const saveRes = await saveDayDirectlyToSupabase(dayToSave, undefined, {
        isEditing,
        allowOverwrite: isEditing,
      })
      if (!saveRes.ok) {
        return saveRes
      }

      // Очищаем черновик сразу после успешного сохранения (только при создании нового дня)
      if (!isEditing) {
        try {
          if (typeof window !== 'undefined') {
            localStorage.removeItem('priday_draft')
            localStorage.removeItem('ogonek.draft.composer')
          }
        } catch {}
        clearComposerDraft()
      }

      // Обновляем стор только после подтверждённого сохранения в базе Supabase
      if (isEditing) {
        updateDay(dayToSave, { skipRemoteSync: true })
        notify(`День #${editingDayId} успешно сохранён в Supabase!`)
      } else {
        const addRes = addDay(dayToSave)
        if (!addRes.ok) {
          return { ok: false, error: addRes.error || 'Не удалось добавить день' }
        }
        notify('День успешно сохранён в Supabase! Стрик продолжается!')
        const newStreak = state.days.length + 1
        const celebration = buildStreakMilestoneCelebration(newStreak)
        if (celebration) {
          const delivered = deliverPridayMilestoneMessage(
            celebration.days,
            celebration.title,
            celebration.text,
            celebration.tier
          )
          if (delivered) {
            playMilestoneSound(state.soundVolume, state.soundEnabled)
            showDesktopToast({
              type: 'milestone',
              variant: 'milestone',
              milestoneTier: celebration.tier,
              days: celebration.days,
              title: celebration.title,
              body: celebration.text,
              mediaType: 'milestone',
              peerId: 'priday-official',
              verified: true,
              timeoutMs: 8500,
            })
          }
        }
        if (newStreak > 0 && newStreak % 100 === 0) {
          const currentTier = subStatus.effectiveTier || state.profile.subscription_tier || 'free'
          if (currentTier !== 'free') {
            setMilestoneModal({ isOpen: true, milestoneNumber: newStreak })
          }
        }
      }

      // Авто-пост в чат выбранной группы (с защитой от дублей) + уведомление взаимным друзьям и упомянутым
      if (dayToSave.visibility === 'group' && dayToSave.groupId) {
        void publishDayToGroupChat(dayToSave, dayToSave.groupId)
      }
      if (dayToSave.visibility !== 'private') {
        void notifyFriendsOfPublishedDay(dayToSave)
      }
      void notifyMentionsInPublishedDay(dayToSave)
      void touchTagsInPublishedDay(dayToSave)

      setComposer(false)
      setEditingDay(null)
      return { ok: true }
    },
    [
      state.days,
      state.auth.activeAccountId,
      state.profile,
      state.soundVolume,
      state.soundEnabled,
      clearComposerDraft,
      saveDayDirectlyToSupabase,
      updateDay,
      addDay,
      notify,
      deliverPridayMilestoneMessage,
      showDesktopToast,
      subStatus.effectiveTier,
    ]
  )

  const content: Record<ViewId, ReactNode> = useMemo(
    () => ({
      home: (
        <HomeView
          userId={state.auth.activeAccountId ?? undefined}
          currentUsername={state.auth.accounts.find((a) => a.id === state.auth.activeAccountId)?.snapshot?.username || state.profile.username}
          days={state.days}
          isLoading={isInitialLoadingDays}
          morningIntentions={state.morningIntentions}
          morningFocusHistory={state.morningFocusHistory}
          onSaveMorningIntentions={saveMorningIntentions}
          onMarkMorningFocusDone={markMorningFocusStepDone}
          onMarkMorningFocusMissed={markMorningFocusStepMissed}
          onCompleteEveningReview={completeEveningReview}
          onReopenEveningReview={reopenEveningReview}
          onRemoveMorningFocus={removeMorningFocusRecord}
          onLightbox={setLightbox}
          onNotify={notify}
          onPinToVault={handlePinToVault}
          onEditDay={handleEditDay}
          streak={streakState.streak}
          streakStatus={streakState.status}
          hoursLeft={streakState.hoursLeft}
          onOpenProfile={(targetUid) => navigate('profile', targetUid ?? null)}
          onOpenFriends={openFriendsModal}
          onCompose={() => {
            setEditingDay(null)
            setComposerAction(null)
            setComposer(true)
          }}
          onComposeAction={(action) => {
            setEditingDay(null)
            setComposerAction(action)
            setComposer(true)
          }}
          onNavigate={navigate}
          soundEnabled={state.soundEnabled}
        />
      ),
      explore: (
        <ExploreView
          days={state.days}
          initialQuery={exploreInitialQuery}
          initialTab={exploreInitialTab}
          onNavigate={navigate}
          onLightbox={setLightbox}
          onNotify={notify}
          onSelectDay={handleSelectDay}
          onEditDay={handleEditDay}
          onOpenFriends={openFriendsModal}
          soundEnabled={state.soundEnabled}
        />
      ),
      messages: !currentUser ? (
        <div className="w-full h-full min-h-[460px] flex flex-col items-center justify-center p-8 bg-[var(--bg)] text-center select-none">
          <div className="w-10 h-10 border-2 border-[var(--border)] border-t-[var(--accent)] rounded-full animate-spin mb-3 shadow-lg" />
          <p className="text-sm font-medium text-[var(--text-2)]">Загрузка мессенджера...</p>
        </div>
      ) : (
        <MessagesView
          onNavigate={navigate}
          onNotify={notify}
          soundEnabled={state.soundEnabled}
          currentUserId={currentUser.id}
          currentUser={currentUser}
        />
      ),
      vault: (
        <VaultView
          evidenceItems={state.evidenceItems}
          onNavigate={navigate}
          onTogglePin={toggleEvidencePin}
          onAddEvidence={addEvidenceItem}
          onUpdateEvidence={updateEvidenceItem}
          onDeleteEvidence={deleteEvidenceItem}
          onNotify={notify}
          soundEnabled={state.soundEnabled}
        />
      ),
      premium: (
        <PremiumView
          onNavigate={navigate}
          onUpdateProfile={updateProfile}
          onNotify={notify}
          soundEnabled={state.soundEnabled}
          verified={state.profile.verified}
          subscriptionTier={state.profile.subscription_tier}
        />
      ),
      analytics: (
        <AnalyticsView
          days={state.days}
          streak={streakState.streak}
          onNavigate={navigate}
          onSelectDay={handleSelectDay}
          onNotify={notify}
          soundEnabled={state.soundEnabled}
        />
      ),
      settings: (
        <SettingsView
          state={state}
          initialSection={settingsInitialSection as any}
          onNavigate={navigate}
          onNotify={notify}
          onSetSoundEnabled={setSoundEnabled}
          onSetSoundVolume={setSoundVolume}
          onSetTheme={setTheme}
          onSetAccent={setAccent}
          onSetFontScale={setFontScale}
          onSetFeedDensity={setFeedDensity}
          onResetAppearance={resetAppearance}
          onImportState={importState}
          onResetToDefaults={resetToDefaults}
          onUpdateProfile={updateProfile}
        />
      ),
      profile: (
        <ProfileView
          storeState={state}
          targetUserId={viewProfileUserId}
          onNavigate={navigate}
          onUpdateProfile={updateProfile}
          onResetProfile={resetProfile}
          onToggleFollow={toggleFollow}
          onNotify={notify}
          onOpenFriends={openFriendsModal}
          onLightbox={setLightbox}
          onEditDay={handleEditDay}
          onPinToVault={handlePinToVault}
          soundEnabled={state.soundEnabled}
        />
      ),
      intentions: (
        <IntentionsView
          morningIntentions={state.morningIntentions}
          morningFocusHistory={state.morningFocusHistory}
          onNavigate={navigate}
          onSave={saveMorningIntentions}
          notify={notify}
          soundEnabled={state.soundEnabled}
        />
      ),
      leaderboard: (
        <LeaderboardView
          onNavigate={navigate}
          onNotify={notify}
          soundEnabled={state.soundEnabled}
        />
      ),
      landing: (
        <LandingPage
          onAuthenticated={(accountId) => {
            navigate('home')
          }}
          onNotify={notify}
        />
      ),
    }),
    [
      state,
      streakState,
      navigate,
      viewProfileUserId,
      notify,
      saveMorningIntentions,
      markMorningFocusStepDone,
      markMorningFocusStepMissed,
      completeEveningReview,
      reopenEveningReview,
      removeMorningFocusRecord,
      handleSelectDay,
      handlePinToVault,
      toggleEvidencePin,
      addEvidenceItem,
      updateEvidenceItem,
      setSoundEnabled,
      setTheme,
      setAccent,
      setFontScale,
      setFeedDensity,
      resetAppearance,
      updateProfile,
      resetProfile,
      toggleFollow,
      importState,
      resetToDefaults,
      handleEditDay,
    ]
  )

  // Если пользователь не вошёл или вышел (currentUser === null или !state.auth?.signedIn),
  // либо явно запрошен лендинг (view === 'landing') — открываем новый флагманский Apple Landing
  if (!currentUser || !state.auth?.signedIn || view === 'landing') {
    return (
      <LandingPage
        onAuthenticated={(accountId) => {
          const storyId =
            typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('story')
              : null
          navigate('home', null, { feedTab: 'mine' })
          if (storyId && typeof window !== 'undefined') {
            window.history.replaceState(null, '', buildFeedUrl({ storyId }))
            window.dispatchEvent(new CustomEvent('ogonek:open-story', { detail: { storyId } }))
          }
        }}
        onNotify={notify}
      />
    )
  }

  const activeUid = currentUser?.id || state.auth?.activeAccountId || ''
  const showInitialWizardGate =
    hasPendingWizardFlag(activeUid) &&
    !isCloudOnboardingChecked &&
    typeof window !== 'undefined' &&
    localStorage.getItem(`winlog:onboarding-completed:${activeUid}`) !== 'true'

  if (showInitialWizardGate) {
    return (
      <div className="w-full min-h-screen bg-[#060608] flex items-center justify-center select-none">
        <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#d76737] animate-spin" />
      </div>
    )
  }

  if (wizardOpen) {
    return (
      <TooltipProvider>
        <SupabaseSyncBootstrap />
        <AppearanceProvider
          theme={state.theme}
          accent={state.accent}
          fontScale={state.fontScale}
          feedDensity={state.feedDensity}
          subscriptionTier={state.profile.subscription_tier}
          subscriptionExpiresAt={
            state.profile.subscription_expires_at || (state.profile as any)?.subscription_valid_until
          }
          username={state.profile.username}
        />
        <ProfileSetupWizard
          userId={activeUid || undefined}
          profile={state.profile}
          privacy={state.privacy}
          soundEnabled={state.soundEnabled}
          onUpdateProfile={updateProfile}
          onUpdatePrivacy={updatePrivacy}
          onComplete={handleWizardComplete}
          onNotify={notify}
        />
        <Toast message={toast} toastKey={toastSeq} onClose={() => setToast('')} />
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider>
      {/* ЭТАП 19: фоновый offline-first планировщик синхронизации с Supabase.
          Без ключей в .env.local делает ровно ничего. */}
      <SupabaseSyncBootstrap />
      <AppearanceProvider
        theme={state.theme}
        accent={state.accent}
        fontScale={state.fontScale}
        feedDensity={state.feedDensity}
        subscriptionTier={state.profile.subscription_tier}
        subscriptionExpiresAt={
          state.profile.subscription_expires_at || (state.profile as any)?.subscription_valid_until
        }
        username={state.profile.username}
      />
      <main className="w-full min-h-screen bg-[var(--bg)] text-[var(--text)] overflow-x-clip" data-locked={locked ? 'true' : undefined}>
        <div className="flex justify-center min-h-screen bg-[var(--bg)] text-[var(--text)] w-full">
          <div className="flex flex-row w-full max-w-[1265px] justify-start">
            <Sidebar
              className="hidden md:flex shrink-0 sticky top-0 h-screen select-none border-r border-[var(--line)]"
              isCollapsed={view === 'messages'}
              view={view}
              onNavigate={navigate}
              onFocusIntentions={handleFocusIntentions}
              onCompose={() => setComposer(true)}
              onOpenProfile={() => navigate('profile')}
              onOpenAuth={openAuth}
              onNotify={notify}
              streak={streakState.streak}
            />

            {view === 'messages' ? (
              <div className="flex-1 min-w-0 h-[100dvh] overflow-hidden border-r border-[var(--line)]">
                <MessengerErrorBoundary onNavigateHome={() => navigate('home')}>
                  <FullscreenMessenger
                    embedded={true}
                    initialThreadId={activeChatThreadId ?? undefined}
                    currentUserId={currentUser?.id || state.auth?.activeAccountId || 'local-user'}
                    onNavigate={navigate}
                    onCompose={() => setComposer(true)}
                    onOpenProfile={() => navigate('profile')}
                    onOpenAuth={openAuth}
                    onFocusIntentions={handleFocusIntentions}
                    onActiveThreadChange={setActiveChatThreadId}
                  />
                </MessengerErrorBoundary>
              </div>
            ) : view === 'premium' ? (
              <section
                className="flex-1 min-w-0 min-h-screen pb-[calc(53px+env(safe-area-inset-bottom)+70px)] md:pb-12"
                aria-label="Тарифы Winlog"
              >
                {content[view]}
              </section>
            ) : (
              <>
                {/* Центральная колонка */}
                <section
                  className="w-full max-w-[600px] md:w-[600px] shrink-0 min-h-screen border-r border-[var(--line)] overflow-x-clip pb-28 md:pb-8"
                  aria-label="Основное содержимое"
                >
                  {view === 'home' && (
                    <MobileTopBar
                      onNavigate={navigate}
                      onNotify={notify}
                      onOpenFriends={openFriendsModal}
                      streak={streakState.streak}
                      streakStatus={streakState.status}
                      hoursLeft={streakState.hoursLeft}
                    />
                  )}

                  {/* Предупреждение об истечении подписки за 3 дня (CONTRACT Шаг 12) */}
                  {view === 'home' && subStatus.isExpiringSoon && (
                    <div
                      id="subscription-expiring-soon-banner"
                      className="mx-4 mt-3 mb-1 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2 text-amber-300 min-w-0">
                        <AlertTriangle size={16} className="shrink-0 text-amber-400" />
                        <span className="truncate">
                          Подписка <b>{TIER_NAMES[subStatus.effectiveTier]}</b> истекает через{' '}
                          <b>{subStatus.daysRemaining} {subStatus.daysRemaining === 1 ? 'день' : 'дня'}</b>
                        </span>
                      </div>
                      <button
                        type="button"
                        id="renew-expiring-subscription-btn"
                        onClick={() => setPremiumModalOpen(true)}
                        className="px-3 py-1 rounded-full bg-[#d76737] text-black hover:bg-[#e0784b] font-bold transition-colors shrink-0 shadow-sm"
                      >
                        Продлить
                      </button>
                    </div>
                  )}
                  <motion.div
                    key={view}
                    className="view w-full"
                    initial={{ opacity: 0.95 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.04 }}
                  >
                    {content[view]}
                  </motion.div>
                </section>

                <RightRail
                  className="right-rail w-[350px] shrink-0 select-none pl-6 hidden lg:flex xl:mr-auto"
                  onNavigate={navigate}
                  onCompose={() => setComposer(true)}
                  streak={streakState.streak}
                  streakStatus={streakState.status}
                  hoursLeft={streakState.hoursLeft}
                  isDemo={state.isDemo}
                  onNotify={notify}
                  onOpenFriends={openFriendsModal}
                  soundEnabled={state.soundEnabled}
                />
              </>
            )}
          </div>

          {view !== 'messages' && <ScrollPill onScrollBottom={handleScrollBottom} />}

          <MobileBottomDock
            view={view}
            onNavigate={navigate}
            onFocusIntentions={handleFocusIntentions}
            onCompose={() => {
              setEditingDay(null)
              setComposerAction(null)
              setComposer(true)
            }}
            onOpenFriends={openFriendsModal}
            hidden={Boolean(
              composer ||
                storyViewerOpen ||
                (view === 'messages' && Boolean(activeChatThreadId ?? state.chatActiveFriendId)) ||
                locked ||
                incomingCall ||
                activeGlobalCall
            )}
          />
        </div>

        <AnimatePresence>
          {composer && (
            <Composer
              key={editingDay ? `composer-day-${editingDay.id}` : 'composer-day-new'}
              initialDraft={state.composerDraft}
              editingDay={editingDay}
              initialAction={composerAction}
              nextDayId={editingDay ? undefined : getNextDayId()}
              nextDayDateISO={editingDay ? undefined : getNextDayDate()}
              onSaveDraft={saveComposerDraft}
              onClearDraft={clearComposerDraft}
              onClose={handleCloseComposer}
              onSaved={handleSaveComposer}
              soundEnabled={state.soundEnabled}
              onNotify={notify}
            />
          )}
          {lightbox && (
            <Lightbox
              src={lightbox}
              onClose={() => setLightbox(null)}
            />
          )}
          {hotkeysModal && (
            <HotkeysModal
              onClose={() => setHotkeysModal(false)}
            />
          )}
          {profileModal && (
            <ProfileModal
              storeState={state}
              onClose={() => setProfileModal(false)}
              onNavigate={navigate}
            />
          )}
          {onboardingOpen && (
            <OnboardingModal
              isOpen={onboardingOpen}
              initialUsername={state.profile.username}
              onClose={() => setOnboardingOpen(false)}
              onSave={(newUsername, level, text) => {
                updateProfile({
                  username: newUsername,
                  level,
                  levelChangedAtISO: new Date().toISOString(),
                })
                addNewDay({
                  prides: [
                    text,
                    'Зафиксировал цель вести летопись 700 дней',
                  ],
                  gratitudes: [
                    'Благодарен себе за решимость начать новый путь',
                    'Благодарен этому дню за возможности',
                  ],
                  photo: null,
                  ratings: {
                    0: { scale: 9.0, overcome: 1 },
                  },
                })
              }}
              onSaveFirstPride={(text, level) => {
                updateProfile({ level, levelChangedAtISO: new Date().toISOString() })
                addNewDay({
                  prides: [
                    text,
                    'Зафиксировал цель вести летопись 700 дней',
                  ],
                  gratitudes: [
                    'Благодарен себе за решимость начать новый путь',
                    'Благодарен этому дню за возможности',
                  ],
                  photo: null,
                  ratings: {
                    0: { scale: 9.0, overcome: 1 },
                  },
                })
              }}
              onNotify={notify}
              soundEnabled={state.soundEnabled}
            />
          )}

          {/* Интерактивный тур с прожектором и маскотом (Шаг 15) */}
          {tourOpen && (
            <OnboardingTour
              isOpen={tourOpen}
              onClose={handleCloseTour}
              onComplete={handleCompleteTour}
              soundEnabled={state.soundEnabled}
              onRequestComposer={(open) => setComposer(open)}
              onRequestNavigate={(targetView) => navigate(targetView)}
              onRequestDrawer={(open) => {
                window.dispatchEvent(
                  new CustomEvent('ogonek:toggle-mobile-drawer', { detail: { open } })
                )
              }}
            />
          )}

          {/* Модальное окно тарифов Премиум (CONTRACT Шаг 12) */}
          {premiumModalOpen && (
            <PremiumModal
              isOpen={premiumModalOpen}
              onClose={() => setPremiumModalOpen(false)}
              onNotify={notify}
            />
          )}

          {/* Единая модалка апселла UpgradeModal (CONTRACT Шаг 12) */}
          {upgradeModal.isOpen && (
            <UpgradeModal
              isOpen={upgradeModal.isOpen}
              feature={upgradeModal.feature}
              requiredTier={upgradeModal.requiredTier}
              customTitle={upgradeModal.customTitle}
              customBenefit={upgradeModal.customBenefit}
              onClose={() => setUpgradeModal((prev) => ({ ...prev, isOpen: false }))}
              onOpenPremiumModal={() => {
                setUpgradeModal((prev) => ({ ...prev, isOpen: false }))
                setPremiumModalOpen(true)
              }}
            />
          )}

          {/* Модальное окно юбилея вехи 100/200/300 (CONTRACT Шаг 13) */}
          {milestoneModal.isOpen && (
            <MilestoneModal
              isOpen={milestoneModal.isOpen}
              milestoneNumber={milestoneModal.milestoneNumber}
              tier={subStatus.effectiveTier}
              initialReview={milestoneModal.initialReview}
              onClose={() => setMilestoneModal((prev) => ({ ...prev, isOpen: false }))}
              onUpgrade={() => {
                setMilestoneModal((prev) => ({ ...prev, isOpen: false }))
                setPremiumModalOpen(true)
              }}
              onNotify={notify}
              soundEnabled={state.soundEnabled}
            />
          )}
        </AnimatePresence>

        {friendsModalOpen && (
          <FriendsModalErrorBoundary onClose={() => setFriendsModalOpen(false)}>
            <FriendsModal
              initialTab={friendsModalTab}
              onClose={() => setFriendsModalOpen(false)}
              onNavigateToUser={(uid) => {
                setFriendsModalOpen(false)
                navigate('profile', uid)
              }}
              onStartChatWithUser={(uid) => {
                setFriendsModalOpen(false)
                setActiveChatFriend(uid)
                navigate('messages')
              }}
              onOpenExplore={() => {
                setFriendsModalOpen(false)
                navigate('explore')
              }}
              onNotify={notify}
              soundEnabled={state.soundEnabled}
            />
          </FriendsModalErrorBoundary>
        )}

        <PendingInviteWatcherModal
          activeUserId={currentUser?.id || state.auth?.activeAccountId || null}
          signedIn={Boolean(state.auth?.signedIn)}
          wizardOpen={wizardOpen}
          soundEnabled={state.soundEnabled}
          onNotify={notify}
          onAccepted={(friend) => {
            void syncSocialGraphFromCloud()
            ensureMutualFriendshipChat(friend.id, {
              name: friend.name,
              username: friend.username,
              avatarUrl: friend.avatar || undefined,
            })
            setActiveChatFriend(friend.id)
            navigate('messages')
            notify('Вы теперь друзья!')
          }}
          onJoinedGroup={(group, threadId) => {
            void loadChatThreadsFromCloud()
            setActiveChatFriend(threadId)
            navigate('messages')
            notify(`Вы вступили в группу «${group.title}»!`)
          }}
        />

        <AnimatePresence>
          {locked && <AppLockScreen onUnlocked={handleUnlocked} reason={lockReason} />}
        </AnimatePresence>

        <AnimatePresence>
          {authModal && (
            <AuthModal
              initialMode={authModal}
              onClose={closeAuth}
              onNotify={notify}
              onAuthenticated={() => {
                navigate('home')
              }}
            />
          )}
        </AnimatePresence>

        {/* Модалка входящего звонка (на любом экране приложения) */}
        <AnimatePresence>
          {incomingCall && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 select-none"
            >
              <div className="bg-[var(--bg)] border-2 border-[var(--accent)]/50 rounded-3xl max-w-sm w-full p-6 sm:p-7 shadow-[0_0_50px_rgba(255,107,53,0.3)] flex flex-col items-center text-center relative animate-in fade-in zoom-in-95">
                {/* Верхняя плашка */}
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold tracking-wide uppercase mb-5 border border-[var(--accent)]/20">
                  {incomingCall.isVideo ? <Video size={13} /> : <Phone size={13} />}
                  <span>{incomingCall.isVideo ? 'Входящий видеовызов' : 'Входящий аудиовызов'}</span>
                </div>

                {/* Аватар с крупной неоновой пульсацией */}
                <div className="relative mb-5 flex items-center justify-center">
                  <div className="absolute inset-[-14px] rounded-full border-2 border-[var(--accent)] animate-ping opacity-40" />
                  <div className="absolute inset-[-6px] rounded-full bg-[var(--accent)]/20 animate-pulse" />
                  <ChatAvatar
                    friendId={incomingCall.callerId}
                    size={96}
                    ringColor="var(--accent)"
                    fallbackAvatar={incomingCall.callerAvatar}
                    fallbackName={incomingCall.callerName}
                  />
                </div>

                <h3 className="text-xl sm:text-2xl font-[900] text-[var(--text)] tracking-tight">
                  {incomingCall.callerName}
                </h3>
                <p className="text-xs text-[var(--text-2)] mt-1.5 font-medium">
                  {incomingCall.isVideo ? 'Входящий видеозвонок...' : 'Входящий аудиозвонок...'}
                </p>

                {/* Кнопки Отклонить (красная) и Принять (зеленая) */}
                <div className="mt-7 flex items-center justify-center gap-6 w-full">
                  <button
                    type="button"
                    onClick={handleRejectIncomingCall}
                    className="w-16 h-16 rounded-full bg-[#f4212e] hover:bg-[#dc1e29] text-white flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-all"
                    aria-label="Отклонить"
                    title="Отклонить вызов"
                  >
                    <PhoneOff size={28} />
                  </button>

                  <button
                    type="button"
                    onClick={handleAcceptIncomingCall}
                    className="w-16 h-16 rounded-full bg-[#00ba7c] hover:bg-[#00a36d] text-white flex items-center justify-center shadow-xl hover:scale-110 active:scale-95 transition-all animate-bounce"
                    aria-label="Принять"
                    title="Принять вызов"
                  >
                    <Phone size={28} />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Активное окно звонка после принятия вызова на уровне Shell с локальным ErrorBoundary */}
        {(activeGlobalCall || state.activeCall) && (
          <CallErrorBoundary onReset={() => setActiveGlobalCall(null)}>
            <ChatCallModal
              isOpen={true}
              sessionId={state.activeCall?.sessionId || activeGlobalCall?.sessionId}
              callerId={state.activeCall?.callerId || activeGlobalCall?.callerId}
              receiverId={state.activeCall?.receiverId || currentUser?.id || state.auth?.activeAccountId || undefined}
              friendId={state.activeCall?.friendId || activeGlobalCall?.callerId || ''}
              friendName={state.activeCall?.friendName || activeGlobalCall?.callerName}
              friendUsername={state.activeCall?.friendUsername}
              callerName={state.activeCall?.callerName || activeGlobalCall?.callerName}
              callerAvatar={state.activeCall?.callerAvatar || activeGlobalCall?.callerAvatar}
              friendAvatar={state.activeCall?.friendAvatar || activeGlobalCall?.callerAvatar}
              isVideo={state.activeCall ? state.activeCall.isVideo : Boolean(activeGlobalCall?.isVideo)}
              isIncoming={state.activeCall ? state.activeCall.isIncoming : true}
              initialConnected={state.activeCall ? state.activeCall.initialConnected : true}
              onClose={() => {
                setActiveGlobalCall(null)
                setActiveCall(null)
              }}
              onEndCall={() => {
                setActiveGlobalCall(null)
                setActiveCall(null)
              }}
              soundEnabled={state.soundEnabled}
            />
          </CallErrorBoundary>
        )}

        {/* Всплывающие уведомления в стиле Telegram Desktop (максимум 3 в стеке) */}
        <DesktopToastStack
          toasts={desktopToasts}
          onDismiss={dismissDesktopToast}
          onClickToast={handleClickToast}
          onSendReply={handleToastReply}
        />

        <Toast message={toast} toastKey={toastSeq} onClose={() => setToast('')} />
      </main>
    </TooltipProvider>
  )
}
