import type { ViewId } from './types'

export interface TourStep {
  id: number
  target: string
  fallbackTarget?: string
  title: string
  description: string
  previewPills?: string[]
  requiresComposer?: boolean
  requiredView?: ViewId
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 1,
    target: 'composer-pride',
    fallbackTarget: 'compose-trigger',
    title: 'Записать день',
    description: 'Фиксируй 1–5 гордостей и благодарностей за 2 минуты вечером.',
    requiresComposer: true,
    requiredView: 'home',
  },
  {
    id: 2,
    target: 'composer-audience',
    fallbackTarget: 'compose-trigger',
    title: 'Полный контроль приватности',
    description: 'Каждую запись можно оставить только для себя или открыть близким.',
    previewPills: ['Лично', 'Друзьям', 'Группе', 'Публично'],
    requiresComposer: true,
    requiredView: 'home',
  },
  {
    id: 3,
    target: 'nav-streak',
    title: 'Несгораемый ритм',
    description: 'Winlog сохраняет твой путь и не обнуляет всё из-за одного пропуска.',
    requiresComposer: false,
    requiredView: 'home',
  },
  {
    id: 4,
    target: 'nav-messages',
    title: 'Поддержка в Чатах',
    description: 'Внутри Чатов закреплён официальный чат Winlog — там быстрая справка, обновления и связь с нами.',
    requiresComposer: false,
    requiredView: 'home',
  },
]
