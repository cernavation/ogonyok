import type { ComponentType } from 'react'
import {
  User,
  Hash,
  Palette,
  ShieldCheck,
  Bell,
  MessageSquare,
  Lock,
  Database,
  Sparkles,
  Play,
  Info,
} from 'lucide-react'

export type SettingsSection =
  | 'profile'
  | 'tags'
  | 'appearance'
  | 'privacy'
  | 'notifications'
  | 'chats'
  | 'security'
  | 'data'
  | 'tariff'
  | 'tour'
  | 'about'

export type SettingsSectionMeta = {
  id: SettingsSection
  label: string
  hint: string
  icon: ComponentType<{ size?: number; className?: string }>
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'profile',
    label: 'Профиль',
    hint: 'Имя, @ник, страна и город, фото и темп дней',
    icon: User,
  },
  {
    id: 'tags',
    label: 'Теги и проекты',
    hint: 'Умные #-теги, логотипы, ссылки и карточки проектов',
    icon: Hash,
  },
  {
    id: 'appearance',
    label: 'Внешний вид',
    hint: 'Тема оформления, масштаб текста и тактильный отклик',
    icon: Palette,
  },
  {
    id: 'privacy',
    label: 'Приватность',
    hint: 'Поиск, рейтинг, личные сообщения, группы и статус «в сети»',
    icon: ShieldCheck,
  },
  {
    id: 'notifications',
    label: 'Уведомления и Telegram',
    hint: 'Звуки, тихие часы и точные напоминания в Telegram',
    icon: Bell,
  },
  {
    id: 'chats',
    label: 'Чаты',
    hint: 'Клавиша отправки сообщений, черновики и кэш',
    icon: MessageSquare,
  },
  {
    id: 'security',
    label: 'Безопасность',
    hint: 'Смена пароля и активные сессии',
    icon: Lock,
  },
  {
    id: 'data',
    label: 'Данные и резервные копии',
    hint: 'Экспорт, импорт JSON и управление аккаунтом',
    icon: Database,
  },
  {
    id: 'tariff',
    label: 'Тариф',
    hint: 'Текущий план Winlog и управление подпиской',
    icon: Sparkles,
  },
  {
    id: 'tour',
    label: 'Обучающий тур',
    hint: 'Короткий гайд по Winlog из 4 шагов',
    icon: Play,
  },
  {
    id: 'about',
    label: 'О Winlog',
    hint: 'Winlog · v1.0 и связь с поддержкой',
    icon: Info,
  },
]
