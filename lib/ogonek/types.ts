import type { TelegramPrefs } from './telegram-prefs.ts'

export type ViewId =
  | 'home'
  | 'explore'
  | 'messages'
  | 'vault'
  | 'premium'
  | 'analytics'
  | 'settings'
  | 'profile'
  | 'intentions'
  | 'leaderboard'
  | 'landing'

export type Mode = 'pride' | 'gratitude'

export type AttachedPhotoTarget = {
  type: 'pride' | 'gratitude'
  index: number // 1..5
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 14 — СУПЕР-НАСТРОЙКИ: ТЕМА ОФОРМЛЕНИЯ, АКЦЕНТ, ШРИФТ, ПЛОТНОСТЬ
   ──────────────────────────────────────────────────────────────────────── */

/**
 * Режим оформления приложения.
 *  - 'x-black'     — классическая чёрная тема (X Black), как в Твиттере/X
 *  - 'apple-light' — светлая «яблочная» тема (Apple Light)
 *  - 'dim'         — мягкая сумеречная тема (Dim), тёмно-синий комфорт для глаз
 */
export type ThemeMode = 'x-black' | 'apple-light' | 'dim'

/**
 * Акцентный цвет интерфейса — меняет ссылки, активные элементы,
 * прогресс и декоративные акценты по всему приложению.
 */
export type AccentId = 'flame' | 'blue' | 'violet' | 'emerald' | 'rose' | 'gold'

/** Размер шрифта/масштаб интерфейса */
export type FontScaleId = 'compact' | 'regular' | 'large' | 'xlarge'

/** Плотность ленты — насколько просторно выглядят карточки дней */
export type FeedDensityId = 'cozy' | 'comfortable' | 'compact'

export type OvercomeLevel = 0 | 1 | 2 | 3

/**
 * Уровень видимости записи (день или отдельная гордость).
 *  - 'public'  — публично в глобальную ленту
 *  - 'friends' — только друзьям
 *  - 'private' — лично для меня
 */
export type VisibilityLevel = 'public' | 'friends' | 'private' | 'group'

export type PrideEntry = {
  num: string
  text: string
  scale: number // 1..10
  score?: number // точный float балл (например 8.8)
  overcome: OvercomeLevel // 0..3
  /** Приватность конкретной гордости (ЭТАП 9). Отсутствует → как у дня */
  visibility?: VisibilityLevel
  /** ID группы для видимости 'group' (ЭТАП 9) */
  groupId?: string | null
  /** Название группы для бейджа */
  groupName?: string
  /** Список ID групп для мульти-групповой видимости */
  targetGroupIds?: string[]
}

export type GratitudeEntry = {
  num?: string
  text: string
  rating?: number // 1..10
  visibility?: VisibilityLevel
  /** ID группы для видимости 'group' (ЭТАП 9) */
  groupId?: string | null
  /** Название группы для бейджа */
  groupName?: string
  /** Список ID групп для мульти-групповой видимости */
  targetGroupIds?: string[]
}

export function getGratitudeText(g: string | GratitudeEntry): string {
  return typeof g === 'string' ? g : g.text
}

export function getGratitudeRating(g: string | GratitudeEntry): number {
  return typeof g === 'object' && typeof g.rating === 'number' ? g.rating : 10
}

export type DayStatus = 'normal' | 'missed'

export type Day = {
  id: number
  /** UUID записи в таблице public.days Supabase (если синхронизирована) */
  cloudId?: string
  title: string
  tags: string[]
  prides: PrideEntry[]
  gratitudes: (string | GratitudeEntry)[]
  photos?: string[]
  media_url?: string | null
  /** Мульти-привязка фото к конкретным гордостям и благодарностям */
  attached_targets?: AttachedPhotoTarget[] | null
  attachedTargets?: AttachedPhotoTarget[] | null
  dateISO?: string
  status?: DayStatus
  /** Приватность всего дня (ЭТАП 9). Отсутствует → 'public' */
  visibility?: VisibilityLevel
  /** ID группы для видимости 'group' (ЭТАП 9) */
  groupId?: string | null
  /** Название группы для бейджа */
  groupName?: string
  /** Список ID групп для мульти-групповой видимости */
  targetGroupIds?: string[]
  aiScore?: number
  score?: number // точный float балл дня (например 8.8)
  aiVerdict?: string
  aiBreakdown?: string
  user_id?: string
  userId?: string
  author?: any
}

/** Пользовательский смайлик/эмодзи, созданный в конструкторе реакций */
export type CustomEmoji = {
  id: string
  char: string
  label: string
  createdAt: string
}

/**
 * Реакции по целям.
 * Ключ цели (target): "day:12", "day:12:pride:0", "day:12:grat:2"
 * Значение: { [emojiId]: количество }
 */
export type ReactionCounts = Record<string, Record<string, number>>

/**
 * Какие реакции поставил сам пользователь.
 * Ключ цели (target) → список emojiId, которые пользователь включил.
 */
export type MyReactions = Record<string, string[]>

/**
 * Роль автора комментария поддержки:
 *  - 'me'      — сам пользователь (Alexei Cerna)
 *  - 'support' — внутренний поддерживающий голос («Priday поддержки»)
 */
export type CommentPersona = 'me' | 'support'

/**
 * Комментарий поддержки под днём или отдельной гордостью.
 * Хранится плоско (с parentId), а дерево ответов собирается на клиенте.
 */
export type CommentReactionSummary = {
  emoji: string
  count: number
  reactedByMe: boolean
}

export type Comment = {
  id: string
  /** Родительский комментарий для дерева ответов; null — корневой */
  parentId: string | null
  /** UUID автора комментария (profiles.id) */
  authorId?: string | null
  /** Имя автора (из профиля) */
  author: string
  /** Username автора без @ */
  username?: string | null
  /** URL аватара автора */
  avatarUrl?: string | null
  /** Цвет аватара-заглушки */
  avatarColor?: string | null
  /** Синяя галочка верификации автора */
  verified?: boolean
  /** UUID владельца поста (Day), чтобы он мог удалять чужие комментарии под своим постом */
  postAuthorId?: string | null
  /** Инициалы/глиф для аватара */
  initials: string
  /** Текст комментария */
  text: string
  /** URL прикреплённой GIF-анимации (отдельное поле gif_url в БД) */
  gifUrl?: string | null
  /** ISO-время создания */
  createdAt: string
  /** Количество лайков на комментарии */
  likes: number
  /** Поставил ли лайк текущий пользователь */
  likedByMe: boolean
  /** Эмодзи-реакции на комментарий (🔥, ❤️, 😂, 👏, 💯, 😮) */
  reactions?: CommentReactionSummary[]
  /** Комментарий создан текущим пользователем */
  isMine: boolean
  /** Legacy-поля (опционально для совместимости старого локального кэша) */
  template?: string | null
  persona?: CommentPersona
}

/**
 * Комментарии по целям.
 * Ключ цели (target): "day:12" | "day:12:pride:0"
 * Значение: плоский список комментариев (дерево через parentId).
 */
export type CommentsByTarget = Record<string, Comment[]>

export type ReactionTargetKind = 'day' | 'pride' | 'gratitude'

/** Платформы для ссылок на соцсети в профиле */
export type ProfileSocialPlatform =
  | 'website'
  | 'telegram'
  | 'instagram'
  | 'github'
  | 'youtube'
  | 'x'
  | 'linkedin'
  | 'custom'

/** Одна ссылка на соцсеть в шапке профиля */
export type ProfileSocialLink = {
  id: string
  platform: ProfileSocialPlatform
  label: string
  url: string
}

/**
 * Профиль пользователя Priday.
 * Хранит публичную визитку: обложку (banner), аватар, имя, @username,
 * био, город, соцсети и главную цель месяца.
 */
export type OgonekProfile = {
  displayName: string
  /** @username без ведущего символа @ */
  username: string
  bio: string
  country?: string
  city: string
  website: string
  phone?: string | null
  joinedLabel: string
  /** Аватар: id фото из IndexedDB, data URL или null (тогда инициалы) */
  avatarImage: string | null
  /** Акцентный цвет/градиент аватара-заглушки (CSS) */
  avatarColor: string
  /** Пользовательская обложка: id фото, data URL или null */
  bannerImage: string | null
  /** URL обложки профиля (Supabase Storage или remote) */
  coverUrl?: string | null
  /** id пресета обложки (используется, когда bannerImage пуст) */
  bannerPreset: string
  socialLinks: ProfileSocialLink[]
  /** Главная цель месяца */
  monthlyGoal: string
  monthlyGoalUpdatedAtISO: string
  verified: boolean
  /** Уникальный токен-код приглашения в друзья (12 символов [a-z0-9]) */
  inviteCode?: string | null
  /** Дата последней смены @username (ограничение — раз в 7 дней) */
  usernameChangedAtISO?: string | null
  /** Уровень сложности дневника: 1..5 гордостей и благодарностей в день (Правило 1 ТЗ) */
  level?: number
  difficultyLevel?: number
  /** Сколько досрочных смен уровня использовано (из 3) */
  levelChangesUsed?: number
  /** Дата последней смены уровня (ISO string, после 3 досрочных смен — раз в 30 дней) */
  levelChangedAtISO?: string | null
  /** Показывать ли уровень сложности в публичном профиле */
  showDifficultyLevel?: boolean
  /** История изменений уровня сложности */
  levelHistory?: LevelHistoryEntry[]
  /** Telegram Chat ID для напоминаний */
  telegramChatId?: string | null
  /** Username пользователя в Telegram (без @) */
  telegramUsername?: string | null
  /** Настройки категорий уведомлений в Telegram */
  telegramPrefs?: TelegramPrefs | null
  /** Время напоминания Telegram в формате HH:MM */
  telegramReminderTime?: string | null
  /** Включены ли ежедневные напоминания Telegram */
  telegramReminderEnabled?: boolean
  /** Часовой пояс пользователя (IANA) */
  timezone?: string | null
  /** Настройки времени напоминаний Telegram */
  reminderTimes?: string[]
  /** Участие в общем рейтинге (лидерборде) */
  inLeaderboard?: boolean
  /** Возраст пользователя */
  age?: number | null
  /** Режим полной анонимности: скрыт из глобального поиска, в подписках/лентах как «Анонимный друг» */
  isAnonymous?: boolean
  /** Текущий тариф подписки: 'free' | 'pro' | 'premium' | 'ultra' */
  subscription_tier?: 'free' | 'pro' | 'premium' | 'ultra'
  /** Дата истечения подписки */
  subscription_expires_at?: string | null
  subscription_valid_until?: string | null
  /** Настройки приватности */
  privacy?: { is_anonymous?: boolean; [key: string]: any }
  /** Число дней стрика / летописи */
  streak_count?: number
  streak?: number
  /** Флаг прохождения интерактивного тура (Шаг 15) */
  tour_completed?: boolean
  onboarding_completed?: boolean
}

/** Статусы сессии аудио/видео звонка */
export type CallStatus = 'ringing' | 'accepted' | 'rejected' | 'ended' | 'missed'

/** Сессия звонка в Supabase (таблица call_sessions) */
export type CallSession = {
  id: string
  caller_id: string
  receiver_id: string
  status: CallStatus
  is_video: boolean
  duration_seconds?: number
  created_at?: string
  updated_at?: string
}

/** Запись в истории смен уровней сложности */
export type LevelHistoryEntry = {
  id: string
  userId?: string
  fromLevel: number
  toLevel: number
  oldLevel?: number
  newLevel?: number
  reason?: string
  changedAtISO: string
}

export type EvidenceItem = {
  id: string
  date: string
  title: string
  description: string
  category?: string
  tags?: string[]
  pinned?: boolean
}

export type ComposerPayload = {
  prides: string[]
  gratitudes: string[]
  photo: string | null
  /** Мульти-привязка фото к гордостям и благодарностям */
  attachedTargets?: AttachedPhotoTarget[]
  attached_targets?: AttachedPhotoTarget[]
  ratings?: Record<number, { scale: number; score?: number; overcome: OvercomeLevel; comment?: string }>
  score?: number
  aiScore?: number
  aiVerdict?: string
  aiBreakdown?: string
  /** Приватность всего дня (ЭТАП 9) */
  visibility?: VisibilityLevel
  /** ID группы для видимости дня */
  groupId?: string | null
  groupName?: string
  targetGroupIds?: string[]
  /** Приватность каждой гордости по индексу (после удаления пустых) */
  prideVisibilities?: Record<number, VisibilityLevel>
  /** ID группы для каждой гордости по индексу */
  prideGroupIds?: Record<number, string | null>
  prideGroupNames?: Record<number, string | undefined>
  /** Приватность каждой благодарности по индексу (после удаления пустых) */
  gratitudeVisibilities?: Record<number, VisibilityLevel>
  /** ID группы для каждой благодарности по индексу */
  gratitudeGroupIds?: Record<number, string | null>
  gratitudeGroupNames?: Record<number, string | undefined>
}

export type ComposerDraft = {
  prides: string[]
  gratitudes: string[]
  photo: string | null
  attachedTargets?: AttachedPhotoTarget[]
  tab: Mode
  extra: boolean
  lastSavedISO: string
  /** Черновик приватности дня (ЭТАП 9) */
  visibility?: VisibilityLevel
  groupId?: string | null
  groupName?: string
  targetGroupIds?: string[]
  /** Черновик приватности гордостей по индексу */
  prideVisibilities?: Record<number, VisibilityLevel>
  prideGroupIds?: Record<number, string | null>
  prideGroupNames?: Record<number, string | undefined>
  /** Черновик приватности благодарностей по индексу */
  gratitudeVisibilities?: Record<number, VisibilityLevel>
  gratitudeGroupIds?: Record<number, string | null>
  gratitudeGroupNames?: Record<number, string | undefined>
  /** Оценки и уровни преодоления гордостей по индексу (ЭТАП 11) */
  evaluations?: Record<number, { scale: number; score?: number; overcome: OvercomeLevel; verdict?: string; tags?: string[] }>
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 10 — УТРЕННИЙ ФОКУС + ОГОНЁК ФОКУСА + ВЕЧЕРНЯЯ СВЕРКА
   ──────────────────────────────────────────────────────────────────────── */

/**
 * Статус выполнения одного утреннего обещания (шага фокуса):
 *  - 'pending' — ещё не сверял
 *  - 'done'    — «Выполнил» — обещание сдержано
 *  - 'missed'  — «Не выполнил» — обещание не сдержано
 */
export type MorningFocusStepStatus = 'pending' | 'done' | 'missed'

/**
 * Полная запись одного дня утреннего фокуса: 3 шага, их вечерняя сверка
 * и автоматически посчитанный процент выполнения обещаний.
 */
export type MorningFocusRecord = {
  /** Ключ дня в формате YYYY-MM-DD */
  dateKey: string
  /** Три обещания, зафиксированные утром */
  focus: [string, string, string]
  /** Вечерняя сверка: статус каждого шага */
  steps: [MorningFocusStepStatus, MorningFocusStepStatus, MorningFocusStepStatus]
  /** Когда фокус был зафиксирован утром (ISO) */
  createdAtISO: string
  /** Когда прошла вечерняя сверка; null — ещё не завершена (ISO) */
  reviewedAtISO: string | null
  /** Процент выполнения обещаний 0..100 (считается автоматически) */
  completionPercent: number
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 5 — Верифицированные ачивки профиля + ИИ-регламент доказательств
   ──────────────────────────────────────────────────────────────────────── */

/** Категории верифицированных достижений профиля */
export type AchievementCategoryId =
  | 'sport-record' // Спортивный рекорд / Марафон
  | 'business' // Бизнес-достижение
  | 'education' // Обучение / Наука
  | 'discipline' // Стрик дисциплины

/**
 * Одно требование регламента: какой именно файл-доказательство нужно приложить.
 */
export type AchievementEvidenceRequirement = {
  id: string
  /** Название файла-доказательства */
  title: string
  /** Зачем нужен этот файл верификатору */
  purpose: string
  /** Допустимые форматы (человекочитаемо) */
  formats: string[]
  /** Обязательный или дополнительный */
  required: boolean
  /** Пример корректного доказательства */
  example: string
}

/** Строгий регламент доказательств, выданный ИИ-ассистентом */
export type AchievementRegulation = {
  categoryId: AchievementCategoryId
  /** Как ИИ понял заявленную тему */
  interpretedTopic: string
  /** Строгое резюме: что и почему нужно приложить */
  summary: string
  /** Обязательные и дополнительные файлы-доказательства */
  requirements: AchievementEvidenceRequirement[]
  /** Кто уполномочен подтвердить достижение */
  verifier: string
  /** Срок актуальности доказательств */
  freshnessRule: string
  /** Критерии отказа */
  rejectionCriteria: string[]
  /** Строгость проверки */
  strictness: 'basic' | 'strict' | 'forensic'
  /** Регламент сгенерирован ИИ (true) или локальной эвристикой (false) */
  aiGenerated: boolean
}

/** Прикреплённый к ачивке файл-доказательство */
export type AchievementEvidenceFile = {
  id: string
  /** id требования регламента, к которому относится файл */
  requirementId: string
  /** Имя загруженного файла */
  fileName: string
  /** Ссылка: id фото из IndexedDB, data URL или внешняя ссылка */
  ref: string
  /** MIME-тип */
  mime: string
  /** Размер в байтах */
  size: number
  addedAtISO: string
}

/** Жизненный цикл верифицированной ачивки */
export type AchievementStatus = 'draft' | 'submitted' | 'verified' | 'rejected'

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 6 — Модерация ачивок и отправка доказательств на почту
   ──────────────────────────────────────────────────────────────────────── */

/** Статус заявки в системе модерации достижений */
export type ModerationStatus =
  | 'on-moderation' // «На модерации»
  | 'officially-verified' // «Подтверждено официально»
  | 'needs-clarification' // «Требует уточнения»

/** Канал доставки пакета заявки модератору */
export type ModerationChannel = 'email' | 'webhook' | 'outbox'

/** Результат доставки пакета модератору */
export type ModerationDelivery = 'sent' | 'queued' | 'failed'

/** Событие в истории рассмотрения заявки (аудит) */
export type ModerationReviewEvent = {
  id: string
  atISO: string
  status: ModerationStatus
  note: string
  actor: string
}

/**
 * Сформированный и отправленный модератору пакет заявки.
 * Хранится прямо в ачивке, чтобы профиль умел показывать живой статус,
 * трек-код и историю рассмотрения без похода на сервер.
 */
export type AchievementSubmission = {
  id: string
  /** Публичный трек-код заявки (для отслеживания статуса) */
  trackingCode: string
  status: ModerationStatus
  /** Описание заявки, добавленное пользователем */
  description: string
  /** Контактная почта для ответа модератора */
  contactEmail: string
  submittedAtISO: string
  /** Когда модератор вынес вердикт */
  decidedAtISO: string | null
  /** Комментарий модератора (причина уточнения / подтверждения) */
  moderatorNote: string | null
  channel: ModerationChannel
  delivery: ModerationDelivery
  /** Адрес модератора, куда ушёл пакет */
  recipient: string
  /** Сколько файлов-доказательств вошло в пакет */
  evidenceCount: number
  /** История рассмотрения (аудит) */
  history: ModerationReviewEvent[]
}

/** Верифицированная ачивка профиля со своим регламентом и доказательствами */
export type VerifiedAchievement = {
  id: string
  categoryId: AchievementCategoryId
  /** Публичное название ачивки */
  title: string
  /** Тема, введённая пользователем (по ней строился регламент) */
  topic: string
  /** Дата свершения (ISO) */
  achievedAtISO: string
  status: AchievementStatus
  regulation: AchievementRegulation | null
  evidence: AchievementEvidenceFile[]
  submittedAtISO: string | null
  verifiedAtISO: string | null
  /** Комментарий верификатора (подтверждение или причина отказа) */
  reviewerNote: string | null
  /** Пакет заявки, отправленный модератору на почту/вебхук (ЭТАП 6) */
  submission: AchievementSubmission | null
  createdAtISO: string
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 7 + СТУДИЯ 9:16 — СТОРИС (ПАЗЛ-КОНСТРУКТОР, РЕАКЦИИ, КОММЕНТАРИИ, ПРОСМОТРЫ)
   ──────────────────────────────────────────────────────────────────────── */

export type StoryBackgroundPresetId =
  | 'pure-black'
  | 'winlog-terracotta'
  | 'graphite'
  | 'midnight-blue'
  | 'deep-forest'
  | 'obsidian-purple'
  | 'warm-sunset'
  | 'soft-paper'

export type StoryTextStyle = 'classic' | 'bold' | 'mono' | 'quote'
export type StoryTextBackdrop = 'none' | 'dark-pill' | 'terracotta' | 'glass'
export type StoryTextAlign = 'left' | 'center' | 'right'
export type StoryCanvasItemType = 'text' | 'emoji' | 'gif' | 'widget'
export type StoryWidgetKind = 'streak' | 'day-badge' | 'day-card'

export type StoryCanvasItem = {
  id: string
  type: StoryCanvasItemType
  /** Координаты центра элемента на виртуальном холсте 360x640 в % (0..100) */
  x: number
  y: number
  /** Масштаб 0.4..2.6 */
  scale: number
  /** Поворот в градусах -180..180 */
  rotation: number
  zIndex: number

  // Text
  text?: string
  textStyle?: StoryTextStyle
  textAlign?: StoryTextAlign
  textColor?: string
  textBackdrop?: StoryTextBackdrop
  widthPct?: number

  // Emoji sticker
  emoji?: string

  // GIF sticker
  gifUrl?: string
  gifAlt?: string

  // Winlog widget
  widgetKind?: StoryWidgetKind
  widgetTitle?: string
  widgetSubtitle?: string
  widgetDayId?: number | null
  widgetStreak?: number | null
}

export type StoryCanvasData = {
  version: 1
  items: StoryCanvasItem[]
  backgroundId?: string | null
  backgroundCss?: string | null
  photoUrl?: string | null
  ambientEmojis?: string[]
  isLight?: boolean
}

export type StoryEngagementUser = {
  userId: string
  displayName: string
  username: string
  avatarUrl: string | null
  avatarColor: string
  verified: boolean
  atISO: string
}

export type StoryComment = {
  id: string
  storyId: string
  userId: string
  authorName: string
  username: string
  avatarUrl: string | null
  avatarColor: string
  verified: boolean
  text: string
  createdAtISO: string
}

export type StoryEngagementSummary = {
  storyId: string
  likeCount: number
  likedByMe: boolean
  commentCount: number
  viewCount: number
}

/** Один кадр (слайд) сторис — вертикальная карточка 9:16 */
export type StorySlide = {
  id: string
  /** Реальный UUID строки в Supabase public.stories (для лайков, комментов, просмотров и ссылок) */
  dbId?: string | null
  emoji: string
  kicker: string
  headline: string
  detail: string
  /** CSS-цвет начала градиента фона */
  from: string
  /** CSS-цвет конца градиента фона */
  to: string
  /** Акцентный цвет кикера/иконок */
  accent: string
  /** Фото-фон кадра: id из IndexedDB, data URL, Storage URL или blob */
  photo?: string | null
  /** ID фонового пресета студии */
  background?: string | null
  /** Летающие фоновые эмодзи (1..3) */
  ambientEmojis?: string[]
  /** Конструктор-пазл слоёв 9:16 */
  canvasData?: StoryCanvasData | null
  /** Временные метки кадра */
  createdAtISO?: string | null
  updatedAtISO?: string | null
  expiresAtISO?: string | null
  visibility?: VisibilityLevel
}

/** Живая сторис друга: набор слайдов + метка времени публикации */
export type FriendStory = {
  friendId: string
  slides: StorySlide[]
  /** Человекочитаемая метка «опубликовано» */
  postedLabel: string
}

/**
 * Личная сторис пользователя («Моя история»).
 * Хранится в сторе, чтобы кнопка «+» реально публиковала, редактировала и удаляла кадры.
 */
export type MyStory = {
  id: string
  /** Реальный UUID строки в Supabase public.stories */
  dbId?: string | null
  createdAtISO: string
  updatedAtISO?: string | null
  expires_at?: string
  expiresAtISO?: string
  lifetimeHours?: 12 | 24 | 48
  emoji: string
  kicker: string
  headline: string
  detail: string
  from: string
  to: string
  accent: string
  /** id дня-источника, если сторис собрана из записи ленты */
  sourceDayId?: number | null
  /** Индекс гордости-источника, если сторис опубликована из конкретной гордости (ЭТАП 9) */
  sourcePrideIndex?: number | null
  /** id выбранного фона из STORY_BACKGROUNDS / STORY_STUDIO_BACKGROUNDS */
  backgroundId?: string
  background?: string | null
  /** Летающие эмодзи фона */
  ambientEmojis?: string[]
  /** Слои интерактивного конструктора 9:16 */
  canvasData?: StoryCanvasData | null
  /** Фото-фон сторис: id из IndexedDB, data URL, Storage URL или blob */
  photo?: string | null
  /** Приватность сторис */
  visibility?: VisibilityLevel
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 15 — БЕЗОПАСНОСТЬ И ВХОД: ПАРОЛЬ, PIN-КОД, FACE ID / TOUCH ID
   ──────────────────────────────────────────────────────────────────────── */

/** Способ, которым пользователь может разблокировать Priday */
export type SecurityMethod = 'pin' | 'biometric' | 'password'

/** Событие журнала безопасности (аудит входов и настроек защиты) */
export type SecurityAuditKind =
  | 'password-set'
  | 'password-changed'
  | 'password-removed'
  | 'pin-set'
  | 'pin-changed'
  | 'pin-removed'
  | 'biometric-enabled'
  | 'biometric-disabled'
  | 'lock-enabled'
  | 'lock-disabled'
  | 'unlocked'
  | 'failed-attempt'
  | 'lockout'
  | 'lock-now'

export type SecurityAuditEvent = {
  id: string
  atISO: string
  kind: SecurityAuditKind
  note: string
}

/**
 * Полный снимок защиты приложения.
 * Все секреты хранятся только в виде соли + SHA-256 хэша (Web Crypto),
 * сам пароль/PIN никогда не сохраняется в открытом виде.
 */
export type AppSecurityState = {
  /** Пароль аккаунта: соль + хэш (Web Crypto SHA-256) */
  passwordHash: string | null
  passwordSalt: string | null
  passwordUpdatedAtISO: string | null
  /** 4-значный PIN-код быстрого входа: соль + хэш */
  pinHash: string | null
  pinSalt: string | null
  /** Длина PIN-кода (по умолчанию 4 цифры) */
  pinLength: number
  /** Быстрый вход по PIN-коду при открытии приложения */
  pinQuickUnlockEnabled: boolean
  /** Биометрический ключ WebAuthn (Touch ID / Face ID) включён */
  biometricEnabled: boolean
  /** base64url id зарегистрированного WebAuthn-ключа */
  biometricCredentialId: string | null
  /** Человекочитаемое имя ключа: «Face ID / Touch ID», «Touch ID на Mac» */
  biometricLabel: string | null
  biometricRegisteredAtISO: string | null
  /** Требовать разблокировку при каждом запуске приложения */
  lockOnOpen: boolean
  /** Автоблокировка при бездействии, минуты (0 — выключена) */
  autoLockMinutes: number
  /** Неудачных попыток ввода подряд */
  failedAttempts: number
  /** До какого времени вход заблокирован (ISO) — защита от перебора */
  lockedUntilISO: string | null
  /** Журнал событий безопасности (свежие сверху) */
  auditLog: SecurityAuditEvent[]
  /** Когда последний раз успешно разблокировали приложение */
  lastUnlockedAtISO: string | null
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 13 — ВСТРОЕННЫЙ МЕССЕНДЖЕР И БЫСТРЫЕ ЧАТЫ С ДРУЗЬЯМИ
   ──────────────────────────────────────────────────────────────────────── */

/** Тип карточки, которую можно переслать в чат одним кликом */
export type ChatAttachmentKind = 'pride' | 'gratitude' | 'day' | 'story' | 'achievement'

/**
 * Компактная карточка-вложение в переписке: гордость дня, целый день
 * летописи, кадр сторис или верифицированная ачивка. Хранит уже готовые
 * цвета/эмодзи, чтобы чат рисовал карточку без обращения к источнику.
 */
export type ChatAttachment = {
  kind: ChatAttachmentKind
  title: string
  subtitle: string
  emoji: string
  /** CSS-цвет начала градиента */
  from: string
  /** CSS-цвет конца градиента */
  to: string
  /** Акцентный цвет подписи */
  accent: string
  /** id дня-источника (для гордости/дня) */
  dayId: number | null
  /** индекс гордости в дне */
  prideIndex: number | null
  /** id сторис/ачивки-источника */
  storyId?: string | null
  /** Имя автора (для пересланной гордости/сторис) */
  author: string | null
  authorUsername?: string | null
  authorAvatar?: string | null
  authorAvatarColor?: string | null
  authorVerified?: boolean
  rating?: number | null
  dayDateISO?: string | null
  /** Фото-фон: id из IndexedDB, data URL или blob */
  photo: string | null
  visibility: VisibilityLevel
  /** Контекст публикации дня в группу и глубокой ссылки в ленту */
  authorId?: string | null
  groupId?: string | null
  groupName?: string | null
  targetTab?: 'friends' | 'following'
  actionLabel?: string | null
}

/** Реакция на конкретное сообщение чата */
export type ChatReaction = {
  emojiId: string
  /** Кто поставил: 'me' или id друга */
  by: string
}

/** Информация об ответе на другое сообщение (Telegram Quote) */
export type ChatMessageReply = {
  id: string
  authorId: string
  authorName?: string
  text: string
  attachmentSnippet?: string
}

/** Информация о пересланном сообщении (Telegram Forwarded) */
export type ChatMessageForward = {
  authorName: string
  originalDateISO?: string
}

/** Медиа-вложение: фото, видео, файл, голосовое, стикер */
export type ChatMessageMedia = {
  type: 'image' | 'video' | 'file' | 'audio' | 'sticker'
  url: string
  name?: string
  sizeBytes?: number
  durationSec?: number
  waveform?: number[]
}

/** Превью ссылки OpenGraph */
export type ChatLinkPreview = {
  url: string
  title: string
  description?: string
  image?: string
  siteName?: string
  domain?: string
}

/** Тип содержимого сообщения */
export type ChatMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'file'
  | 'voice'
  | 'sticker'
  | 'gif'
  | 'poll'
  | 'system'
  | 'pride_card'

/** Вариант опроса */
export type ChatPollOption = {
  text: string
  votes: number
  votedByMe?: boolean
  voterIds?: string[]
}

/** Опрос внутри сообщения */
export type ChatPoll = {
  id: string
  question: string
  options: ChatPollOption[]
  isAnonymous?: boolean
  isMulti?: boolean
  totalVotes: number
  closed?: boolean
}

/** Цветной тег чата */
export type ChatTag = {
  id: string
  name: string
  color: string
}

/** Одно сообщение переписки */
export type ChatMessage = {
  id: string
  /** UUID записи в Supabase direct_messages (для точного удаления/обновления по Realtime DELETE) */
  dbId?: string | null
  /** 'me' — пользователь, иначе id друга-собеседника */
  authorId: string
  text: string
  createdAtISO: string
  attachment: ChatAttachment | null
  reactions: ChatReaction[]
  /** Сообщение прочитано собеседником (галочки ✓✓) */
  read: boolean
  /** Системное сообщение (без пузыря пользователя) */
  system: boolean
  /** Тип сообщения */
  type?: ChatMessageType
  /** Ответ на сообщение */
  replyTo?: ChatMessageReply | null
  /** Переслано от пользователя */
  forwardFrom?: ChatMessageForward | null
  /** Время редактирования (метка ред.) */
  editedAtISO?: string | null
  /** Удалено для всех */
  deletedForAll?: boolean
  /** Без звука / без пуша */
  silent?: boolean
  /** Запланировано на будущее время (ISO) */
  scheduledForISO?: string | null
  /** Расшифровка голосового */
  transcript?: string | null
  /** Переводы: код языка → переведённый текст */
  translations?: Record<string, string>
  /** Опрос, если сообщение типа 'poll' */
  poll?: ChatPoll | null
  /** Метки сообщения («Важное», «Позже», «Идея») */
  labels?: string[]
  /** Статус отправки */
  status?: 'sending' | 'sent' | 'read'
  /** Закреплено ли внутри чата */
  pinned?: boolean
  /** Вложенный медиафайл / голос / стикер */
  media?: ChatMessageMedia | null
  /** Прямой URL вложенного изображения (совместимость с API/БД) */
  mediaUrl?: string | null
  /** Несколько медиа-вложений, если прикреплено несколько файлов */
  attachments?: ChatMessageMedia[] | null
  /** Ссылка с превью */
  linkPreview?: ChatLinkPreview | null
  /** Список ID участников, прочитавших сообщение (для групп) */
  readBy?: string[]
  /** Метаданные звонка (для системных сообщений о вызовах) */
  call_meta?: {
    durationSeconds?: number
    isVideo?: boolean
    status?: string
  } | null
  /** Метаданные системных уведомлений от официального бота Priday (подписка/дружба/поддержка/веха) */
  actorMeta?: {
    actorId?: string | null
    actorUsername?: string | null
    actorDisplayName?: string | null
    milestoneDay?: number | null
    milestoneTier?: 10 | 50 | 100 | null
    kind?: 'welcome' | 'canned' | 'support_user' | 'support_reply' | 'follow' | 'mutual' | 'milestone' | 'official_broadcast'
  } | null
}

/** Метаданные группового чата */
export type ChatGroupMeta = {
  id: string
  /** UUID группы в public.chat_groups (если синхронизирована с Supabase) */
  dbId?: string | null
  title: string
  avatarColor: string
  avatarEmoji?: string
  avatarImage?: string | null
  memberIds: string[]
  createdAtISO: string
  createdBy: string
  description?: string
  role?: 'owner' | 'admin' | 'member'
  adminIds?: string[]
  adminsOnly?: boolean
  /** Токен ссылки-приглашения в группу (/invite/g/<code>) для владельца и админов */
  inviteCode?: string | null
}

/** Папка для группировки чатов (Telegram Folders) */
export type ChatFolder = {
  id: string
  title: string
  icon?: string
  chatIds: string[]
  isBuiltIn?: boolean
  type?: 'all' | 'direct' | 'groups' | 'unread' | 'custom'
  rules?: {
    includePersonal?: boolean
    includeGroups?: boolean
    includeUnread?: boolean
    tagIds?: string[]
  }
}

/** Состояние одной переписки с другом или группой */
export type ChatThreadState = {
  messages: ChatMessage[]
  /** Когда я последний раз открывал переписку (ISO) — база непрочитанных */
  readAtISO: string | null
  /** Уведомления отключены */
  muted: boolean
  /** Отключить звук до определённого времени (null — бессрочно) */
  muteUntilISO?: string | null
  /** Диалог закреплён сверху */
  pinned: boolean
  /** Черновик неотправленного сообщения */
  draft: string
  /** Диалог в архиве */
  archived?: boolean
  /** ID закреплённого сообщения в шапке чата */
  pinnedMessageId?: string | null
  /** Кто сейчас печатает */
  typingUserIds?: string[]
  /** Метаданные группы (если это групповой чат) */
  groupMeta?: ChatGroupMeta | null
  /** Назначенные теги диалога */
  tagIds?: string[]
  /** Папки, куда включён диалог */
  folderIds?: string[]
  /** Запланированные сообщения чата */
  scheduledMessages?: ChatMessage[]
  /** Метаданные собеседника для пользователей из базы данных Supabase */
  peerMeta?: {
    name?: string
    username?: string
    avatarUrl?: string
    avatarColor?: string
    verified?: boolean
    initials?: string
  } | null
}

export type OgonekNotification = {
  id: string
  type: 'friend_request' | 'friend_accepted' | 'missed_call' | 'milestone' | 'message' | 'friend_day' | 'mention' | 'support_inbox' | 'system'
  title: string
  body: string
  data?: Record<string, any>
  isRead: boolean
  createdAtISO: string
}

/** Настройки чатов */
export type ChatSettings = {
  soundEnabled: boolean
  soundVolume?: number
  notificationPreview: boolean
  autoTranslate: boolean
  targetLanguage: string
  autoTranscribeVoice: boolean
  autoDownloadMedia: boolean
  fontSize: 'sm' | 'base' | 'lg'
  sendOnEnter: boolean
  whoCanMessageMe: 'all' | 'followers' | 'none'
  whoCanSeeOnline: 'all' | 'followers' | 'none'
}

/** Все переписки: ключ — id друга или id группы */
export type ChatThreads = Record<string, ChatThreadState>

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 18 — СИСТЕМА АВТОРИЗАЦИИ, РЕГИСТРАЦИИ И ПЕРЕКЛЮЧЕНИЯ АККАУНТОВ
   ──────────────────────────────────────────────────────────────────────── */

/** Способ входа в аккаунт: почта+пароль, Google OAuth (локальная симуляция) или гость */
export type AuthProvider = 'email' | 'google' | 'guest'

/**
 * Компактный слепок профиля, привязанный к аккаунту.
 * Полный профиль (соцсети, цель месяца и т.д.) живёт в `state.profile`,
 * а при переключении аккаунтов меняется именно этот слепок.
 */
export type AccountProfileSnapshot = {
  displayName: string
  username: string
  bio: string
  city: string
  avatarColor: string
  avatarImage: string | null
  bannerImage: string | null
  bannerPreset: string
  verified: boolean
  subscription_tier?: 'free' | 'pro' | 'premium' | 'ultra'
  subscription_expires_at?: string | null
  subscription_valid_until?: string | null
}

/**
 * Локальный аккаунт Priday. Пароль никогда не хранится в открытом виде —
 * только соль и SHA-256 хэш (Web Crypto, см. security.ts).
 */
export type AuthAccount = {
  id: string
  provider: AuthProvider
  email: string | null
  passwordHash: string | null
  passwordSalt: string | null
  snapshot: AccountProfileSnapshot
  createdAtISO: string
  lastActiveISO: string | null
  signInCount: number
  isGuest: boolean
  /** Демо-личность, входящая через предустановленный пароль */
  demoSeed: boolean
}

/** Полное состояние системы аккаунтов: список, активный, счётчики и защита от перебора */
export type AuthState = {
  accounts: AuthAccount[]
  activeAccountId: string | null
  signedIn: boolean
  hasOnboarded: boolean
  switchCount: number
  signInCount: number
  failedAttempts: number
  lockedUntilISO: string | null
  lastAuthAtISO: string | null
  updatedAtISO: string
}

export type OgonekStoreState = {
  schemaVersion: number
  days: Day[]
  /** Верифицированные ачивки профиля с регламентами доказательств */
  verifiedAchievements: VerifiedAchievement[]
  morningIntentions: Record<string, [string, string, string]>
  /** ЭТАП 10: история утренних фокусов по дням + вечерняя сверка и % выполнения */
  morningFocusHistory: Record<string, MorningFocusRecord>
  composerDraft: ComposerDraft | null
  evidenceItems: EvidenceItem[]
  evidenceFavorites: string[]
  soundEnabled: boolean
  soundVolume?: number
  unreadChatCount?: number
  unreadNotificationsCount?: number
  notifications?: OgonekNotification[]
  pinEnabled: boolean
  isDemo: boolean
  /** Кастомные смайлики, созданные пользователем */
  customEmojis: CustomEmoji[]
  /** Живые реакции: target → emojiId → количество */
  dayReactions: ReactionCounts
  /** Какие реакции поставил сам пользователь: target → [emojiId] */
  myReactions: MyReactions
  /** Комментарии поддержки: target → плоский список (дерево через parentId) */
  comments: CommentsByTarget
  /** Публичный профиль пользователя (имя, обложка, аватар, соцсети, цель) */
  profile: OgonekProfile
  /** ID пользователей, на которых подписан текущий пользователь */
  followingIds: string[]
  /** ID пользователей, которые подписаны на текущего пользователя (из follows) */
  followerIds?: string[]
  /** ID друзей, чьи сторис уже просмотрены (кружок гаснет → серый) */
  viewedStoryIds: string[]
  /** Личные сторис пользователя («Моя история») */
  myStories: MyStory[]
  /* ── ЭТАП 11 — СИСТЕМА ДРУЗЕЙ ────────────────────────────────────────── */
  /** ID взаимных друзей (принятые заявки в друзья) */
  friendIds: string[]
  /** Входящие заявки в друзья (id друзей, которые позвали пользователя) */
  incomingFriendRequests: string[]
  /** Исходящие заявки в друзья (id друзей, которых позвал пользователь) */
  outgoingFriendRequests: string[]
  /** Скрытые/отклонённые рекомендации (id друзей) */
  dismissedSuggestions: string[]
  /** ID заблокированных пользователей (блок не дозванивается) */
  blockedUserIds?: string[]
  /** Активный глобальный звонок (сохраняется при навигации и в PiP) */
  activeCall?: {
    sessionId: string
    callerId?: string
    receiverId?: string
    friendId?: string
    friendName: string
    friendUsername?: string
    friendAvatar?: string | null
    callerName?: string
    callerAvatar?: string | null
    isVideo: boolean
    isIncoming: boolean
    initialConnected?: boolean
  } | null
  /* ── ЭТАП 12 — ГЛОБАЛЬНЫЙ ХАБ ИССЛЕДОВАНИЯ ───────────────────────────── */
  /** Каких участников сообщества пользователь читает (id из COMMUNITY_USERS) */
  exploreFollowingIds: string[]
  /** Публикации сообщества, которым пользователь зажёг огонёк */
  exploreLikedPosts: string[]
  /** Публикации, сохранённые пользователем в коллекцию */
  exploreSavedPosts: string[]
  /** Недавние поисковые запросы хаба (свежие — в начале) */
  exploreRecentSearches: string[]
  /* ── ЭТАП 13 — ВСТРОЕННЫЙ МЕССЕНДЖЕР ─────────────────────────────────── */
  /** Переписки с друзьями: id друга → тред (сообщения, реакции, черновик) */
  chatThreads: ChatThreads
  /** Открытый диалог (id друга или группы) или null — раздел «Чаты» */
  chatActiveFriendId: string | null
  /** Папки чатов (Telegram Web Folders) */
  chatFolders?: ChatFolder[]
  /** Активная папка (id) */
  chatActiveFolderId?: string
  /** Пользовательские теги диалогов */
  chatTags?: ChatTag[]
  /** Настройки мессенджера (звук, перевод, расшифровка, Enter) */
  chatSettings?: ChatSettings
  /* ── ЭТАП 14 — СУПЕР-НАСТРОЙКИ: ВНЕШНИЙ ВИД ──────────────────────────── */
  /** Режим оформления: X Black / Apple Light / Dim */
  theme: ThemeMode
  /** Акцентный цвет интерфейса */
  accent: AccentId
  /** Размер шрифта/масштаб интерфейса */
  fontScale: FontScaleId
  /** Плотность ленты (просторность карточек дней) */
  feedDensity: FeedDensityId
  /* ── ЭТАП 15 — БЕЗОПАСНОСТЬ И ВХОД ───────────────────────────────────── */
  /** Защита приложения: пароль, PIN-код, биометрия WebAuthn и автоблокировка */
  security: AppSecurityState
  /* ── ЭТАП 16 — ПРИВАТНОСТЬ ПРОФИЛЯ, ДЕДЛАЙН СТРИКА ───────────────────── */
  /** Кто видит профиль, может комментировать/писать и что публикуется */
  privacy: PrivacySettings
  /** Ночной дедлайн стрика, часовой пояс и льгота на выходные */
  streak: StreakSettings
  /* ── ЭТАП 17 — МЕСЯЧНЫЕ KPI-ЦЕЛИ И ГЛУБОКАЯ ИИ-АНАЛИТИКА ─────────────── */
  /** Месячные KPI-цели, с которыми аналитика сверяет записанные гордости */
  monthlyKpis: MonthlyKpi[]
  /* ── ЭТАП 18 — АВТОРИЗАЦИЯ И ПЕРЕКЛЮЧЕНИЕ АККАУНТОВ ──────────────────── */
  /** Локальные аккаунты, активная личность, счётчики входов и защита от перебора */
  auth: AuthState
  /** Временные отметки последнего просмотра вкладок «Друзья» / «Подписки» (ISO) */
  lastViewedFriendsFeedAt?: string | null
  lastViewedFollowingFeedAt?: string | null
  /** Защита от повторного авто-поста дня в чат группы: `${dayId}:${groupUuid}` */
  postedGroupDays?: string[]
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 16 — ПРИВАТНОСТЬ ПРОФИЛЯ
   ──────────────────────────────────────────────────────────────────────── */

/**
 * Тип аккаунта:
 *  - 'public'  — открытый профиль, записи доступны в глобальной ленте
 *  - 'private' — закрытый аккаунт, контент видят только друзья
 */
export type ProfileVisibility = 'public' | 'private'

/**
 * Кто может взаимодействовать с пользователем:
 *  - 'everyone' — все участники Priday
 *  - 'friends'  — только друзья
 *  - 'nobody'   — никто (взаимодействие выключено)
 */
export type InteractionAudience = 'everyone' | 'friends' | 'nobody'

/**
 * Полный снимок приватности профиля.
 * Управляет типом аккаунта, политикой комментариев и личных сообщений,
 * а также тем, что именно показывается публично (стрик, бейджи, поиск).
 */
export type PrivacySettings = {
  /** Открытый или закрытый аккаунт */
  profileVisibility: ProfileVisibility
  /** Кто может комментировать записи */
  commentPolicy: InteractionAudience
  /** Кто может писать в личные сообщения (чаты) */
  chatPolicy: InteractionAudience
  /** Кто может находить профиль в поиске ('everyone' | 'friends' | 'nobody') */
  whoCanFind?: InteractionAudience
  /** Кто может писать личные сообщения ('everyone' | 'friends' | 'nobody') */
  whoCanMessage?: InteractionAudience
  /** Кто видит статус «в сети» ('everyone' | 'friends' | 'nobody') */
  whoCanSeeOnline?: InteractionAudience
  /** Скрытая личность: скрывает профиль из поиска и рекомендаций */
  isHiddenFromSearch?: boolean
  /** Кто может писать мне сообщения ('everyone' | 'friends' | 'nobody') */
  allowMessagesFrom?: InteractionAudience
  /** Кто может добавлять меня в группы ('everyone' | 'friends' | 'nobody') */
  allowGroupInvitesFrom?: InteractionAudience
  /** Кто видит профиль в рейтинге ('everyone' | 'friends' | 'nobody') */
  showInLeaderboard?: InteractionAudience
  /** Показывать длину стрика публично */
  showStreakPublicly: boolean
  /** Показывать верифицированные бейджи публично */
  showBadgesPublicly: boolean
  /** Показывать уровень сложности публично (по умолчанию true) */
  showDifficultyLevelPublicly?: boolean
  /** Можно ли найти профиль по @username (deprecated alias) */
  searchableByUsername: boolean
  /** Скрыть пользователя из публичных таблиц лидеров */
  hideFromLeaderboards: boolean
  /** Приватность записей по умолчанию ('private' | 'friends' | 'group' | 'public') */
  defaultDayVisibility?: VisibilityLevel
  /** ID группы по умолчанию, если defaultDayVisibility === 'group' */
  defaultGroupId?: string | null
  /** Когда настройки менялись в последний раз (ISO) */
  updatedAtISO: string
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 16 — ДЕДЛАЙН СТРИКА
   ──────────────────────────────────────────────────────────────────────── */

/**
 * Настройки ночного дедлайна стрика.
 * Время задаётся в минутах от полуночи уже внутри дня дедлайна,
 * поэтому пользователь сам решает, когда «закрывается» день.
 */
export type StreakSettings = {
  /** Время дедлайна: минуты от полуночи (0..1439), напр. 1439 = 23:59 */
  deadlineMinutes: number
  /** Часовой пояс, в котором считается дедлайн (IANA, напр. Europe/Chisinau) */
  timeZone: string
  /** Дополнительный день прощения, если дедлайн выпал на выходные */
  weekendBonus: boolean
  /** Когда настройки менялись в последний раз (ISO) */
  updatedAtISO: string
}

/* ────────────────────────────────────────────────────────────────────────
   ЭТАП 17 — МЕСЯЧНЫЕ KPI-ЦЕЛИ И ГЛУБОКАЯ ИИ-АНАЛИТИКА
   ──────────────────────────────────────────────────────────────────────── */

/**
 * Тип месячного KPI-ориентира — что именно измеряет цель.
 *  - 'prides'        — зафиксировано гордостей за месяц (шт.)
 *  - 'gratitudes'    — зафиксировано благодарностей за месяц (шт.)
 *  - 'avg-rating'    — средний балл гордостей за месяц (★ 1..10)
 *  - 'active-days'   — дней месяца с записью (шт.)
 *  - 'focus-percent' — % сдержанных утренних обещаний за месяц
 *  - 'custom'        — ручная цель, которую пользователь отмечает сам
 */
export type KpiKind =
  | 'prides'
  | 'gratitudes'
  | 'avg-rating'
  | 'active-days'
  | 'focus-percent'
  | 'custom'

/**
 * Месячная KPI-цель пользователя. Аналитика сверяет записанное за текущий
 * месяц с этими ориентирами и показывает прогресс, темп и AI-вердикт.
 */
export type MonthlyKpi = {
  id: string
  /** Короткое название цели, напр. «30 гордостей в месяц» */
  title: string
  /** Что измеряет цель */
  kind: KpiKind
  /** Числовой ориентир: количество, балл или процент */
  target: number
  /** Когда цель создана (ISO) */
  createdAtISO: string
  /** Ручная отметка выполнения (актуальна для kind = 'custom') */
  manualDone: boolean
}

/** Период графика динамики оценок и благодарностей */
export type AnalyticsPeriod = 'week' | 'month' | 'year'
