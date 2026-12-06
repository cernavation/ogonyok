'use client'

import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Sparkles,
} from 'lucide-react'
import { playClick } from '@/lib/ogonek/sound'
import type {
  AccentId,
  FeedDensityId,
  FontScaleId,
  OgonekProfile,
  OgonekStoreState,
  ThemeMode,
  ViewId,
} from '@/lib/ogonek/types'
import {
  SETTINGS_SECTIONS,
  type SettingsSection,
} from '@/lib/ogonek/settings-data'
import {
  AboutPanel,
  AppearancePanel,
  ChatsPanel,
  DataPanel,
  NotificationsPanel,
  PrivacyPanel,
  ProfilePanel,
  SecurityPanel,
  TagsPanel,
  TariffPanel,
  TourPanel,
} from '../settings'

type Props = {
  state: OgonekStoreState
  initialSection?: SettingsSection | 'telegram' | null
  onNavigate: (view: ViewId) => void
  onNotify: (msg: string) => void
  onSetSoundEnabled: (enabled: boolean) => void
  onSetSoundVolume?: (volume: number) => void
  onSetTheme: (theme: ThemeMode) => void
  onSetAccent: (accent: AccentId) => void
  onSetFontScale: (scale: FontScaleId) => void
  onSetFeedDensity?: (density: FeedDensityId) => void
  onResetAppearance: () => void
  onImportState: (newState: OgonekStoreState) => void
  onResetToDefaults: () => void
  onUpdateProfile?: (patch: Partial<OgonekProfile>) => void
}

function normalizeSettingsSection(
  raw?: SettingsSection | 'telegram' | null
): SettingsSection | null {
  if (!raw) return null
  if (raw === 'telegram') return 'notifications'
  return raw
}

export function SettingsView({
  state,
  initialSection = null,
  onNavigate,
  onNotify,
  onSetSoundEnabled,
  onSetSoundVolume,
  onSetTheme,
  onSetAccent,
  onSetFontScale,
  onResetAppearance,
  onResetToDefaults,
  onImportState,
  onUpdateProfile,
}: Props) {
  const [activeSection, setActiveSection] = useState<SettingsSection | null>(
    normalizeSettingsSection(initialSection) || 'profile'
  )

  useEffect(() => {
    const normalized = normalizeSettingsSection(initialSection)
    if (normalized) {
      setActiveSection(normalized)
    }
  }, [initialSection])

  const renderSectionContent = (sec: SettingsSection) => {
    switch (sec) {
      case 'profile':
        return (
          <ProfilePanel
            profile={state.profile}
            soundEnabled={state.soundEnabled}
            onUpdateProfile={onUpdateProfile}
            onNotify={onNotify}
          />
        )

      case 'tags':
        return (
          <TagsPanel
            profile={state.profile}
            soundEnabled={state.soundEnabled}
            onNavigate={onNavigate}
            onNotify={onNotify}
          />
        )

      case 'appearance':
        return (
          <AppearancePanel
            theme={state.theme}
            accent={state.accent}
            fontScale={state.fontScale}
            soundEnabled={state.soundEnabled}
            subscriptionTier={state.profile.subscription_tier}
            subscriptionExpiresAt={
              state.profile.subscription_expires_at || (state.profile as any)?.subscription_valid_until
            }
            subscriptionUsername={state.profile.username}
            onSetTheme={onSetTheme}
            onSetAccent={onSetAccent}
            onSetFontScale={onSetFontScale}
            onSetSoundEnabled={onSetSoundEnabled}
            onResetAppearance={onResetAppearance}
            onNotify={onNotify}
          />
        )

      case 'privacy':
        return <PrivacyPanel onNotify={onNotify} />

      case 'notifications':
        return (
          <NotificationsPanel
            profile={state.profile}
            soundEnabled={state.soundEnabled}
            soundVolume={state.soundVolume}
            focusTelegram={initialSection === 'telegram'}
            onSetSoundEnabled={onSetSoundEnabled}
            onSetSoundVolume={onSetSoundVolume}
            onUpdateProfile={onUpdateProfile}
            onNotify={onNotify}
          />
        )

      case 'chats':
        return <ChatsPanel soundEnabled={state.soundEnabled} onNotify={onNotify} />

      case 'security':
        return <SecurityPanel onNotify={onNotify} />

      case 'data':
        return (
          <DataPanel
            state={state}
            onImportState={onImportState}
            onResetToDefaults={onResetToDefaults}
            onNotify={onNotify}
          />
        )

      case 'tariff':
        return (
          <TariffPanel
            profile={state.profile}
            soundEnabled={state.soundEnabled}
            onNotify={onNotify}
            onOpenPremium={() => onNavigate('premium')}
          />
        )

      case 'tour':
        return (
          <TourPanel
            tourCompleted={Boolean(state.profile?.tour_completed || state.profile?.onboarding_completed)}
            onStartTour={() => window.dispatchEvent(new CustomEvent('ogonek:open-tour'))}
            soundEnabled={state.soundEnabled}
            onNotify={onNotify}
          />
        )

      case 'about':
        return <AboutPanel />

      default:
        return null
    }
  }

  return (
    <div className="min-h-screen pb-24 bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 flex items-center gap-3 px-4 py-3 bg-[var(--bg-primary)]/90 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <button
          type="button"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          onClick={() => onNavigate('home')}
          aria-label="Назад"
        >
          <ArrowLeft size={19} />
        </button>
        <div className="flex flex-col min-w-0">
          <h1 className="text-[19px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
            Настройки
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)] font-normal truncate">
            Профиль, темы, приватность и безопасность
          </p>
        </div>
      </header>

      {/* Banner: Короткий обучающий гайд */}
      <div className="p-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles size={15} className="text-[#d76737] shrink-0" />
            <span>Знакомство с Winlog</span>
          </h2>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
            Короткий гайд по главным функциям за 4 шага
          </p>
        </div>
        <button
          type="button"
          id="settings-restart-tour-btn"
          onClick={() => {
            playClick(state.soundEnabled)
            window.dispatchEvent(new CustomEvent('ogonek:open-tour'))
          }}
          className="shrink-0 py-2 px-4 rounded-full bg-[#d76737] hover:bg-[#e0784b] text-black text-[12px] font-bold transition-colors cursor-pointer"
        >
          Открыть гайд
        </button>
      </div>

      {/* Main Settings Accordion */}
      <div className="w-full divide-y divide-[var(--border-subtle)]" role="tablist" aria-label="Разделы настроек">
        {SETTINGS_SECTIONS.map((sec) => {
          const Icon = sec.icon
          const isSelected = activeSection === sec.id

          return (
            <div key={sec.id} className="flex flex-col">
              <button
                type="button"
                role="tab"
                id={`settings-tab-${sec.id}`}
                onClick={() => {
                  playClick(state.soundEnabled)
                  setActiveSection(isSelected ? null : sec.id)
                }}
                className={`w-full px-4 py-3.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--bg-surface)] border-l-4 border-l-[#d76737] text-[var(--text-primary)]'
                    : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                }`}
                aria-label={sec.label}
                aria-selected={isSelected}
                aria-expanded={isSelected}
                aria-controls={`settings-panel-${sec.id}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center flex-none transition-colors ${
                      isSelected
                        ? 'bg-[#d76737] text-black'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Icon size={17} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-[var(--text-primary)] leading-tight">
                      {sec.label}
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)] break-words mt-0.5 leading-snug">
                      {sec.hint}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-none text-[var(--text-secondary)] ml-2">
                  <ChevronDown
                    size={17}
                    className={`transition-transform duration-200 ${
                      isSelected ? 'rotate-180 text-[#d76737]' : ''
                    }`}
                  />
                </div>
              </button>

              {isSelected && (
                <div
                  id={`settings-panel-${sec.id}`}
                  className="border-t border-[var(--border-subtle)] bg-[var(--bg-primary)]"
                >
                  {renderSectionContent(sec.id)}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
