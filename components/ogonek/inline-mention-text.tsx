'use client'

import { useCallback, useMemo } from 'react'
import { InlineMention } from '@/components/ui/inline-mention'
import { registerFriendProfile } from '@/lib/ogonek/friends'
import { getInitials } from '@/lib/ogonek/initials'
import {
  parseMentionSegments,
  type MentionProfile,
} from '@/lib/ogonek/mentions'
import { useResolvedMentions } from '@/lib/ogonek/mentions-client'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'

export type InlineMentionTextProps = {
  text: string
  className?: string
  avatarSize?: number
  highlightQuery?: string
  onOpenProfile?: (userIdOrUsername: string) => void
  onMessage?: (profile: MentionProfile) => void
}

export function InlineMentionText({
  text,
  className,
  avatarSize = 19,
  highlightQuery,
  onOpenProfile,
  onMessage,
}: InlineMentionTextProps) {
  const { state, currentUser, startChatWithFriend } = useOgonekStore()
  const currentUserId = currentUser?.id || state.auth?.activeAccountId || null
  const currentUsername = currentUser?.username || state.profile?.username || null

  const segments = useMemo(() => parseMentionSegments(text || ''), [text])

  const mentionedUsernames = useMemo(() => {
    const out: string[] = []
    for (const seg of segments) {
      if (seg.type === 'mention') out.push(seg.key)
    }
    return out
  }, [segments])

  const profilesByKey = useResolvedMentions(mentionedUsernames, state, currentUserId)

  const handleOpenProfile = useCallback(
    (profile: MentionProfile) => {
      const target = profile.id || profile.username
      if (onOpenProfile) {
        onOpenProfile(target)
        return
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ogonek:navigate-view', {
            detail: { view: 'profile', userId: target },
          })
        )
      }
    },
    [onOpenProfile]
  )

  const handleMessage = useCallback(
    (profile: MentionProfile) => {
      if (onMessage) {
        onMessage(profile)
        return
      }
      registerFriendProfile({
        id: profile.id,
        name: profile.name || `@${profile.username}`,
        username: profile.username,
        initials: getInitials(profile.name, profile.username),
        avatarUrl: profile.avatar || null,
        avatarColor: profile.avatarColor || '#FF5C00',
        bio: profile.bio || '',
        city: '',
        streak: profile.streak || 0,
        together: 0,
        mutual: 0,
        verified: Boolean(profile.verified),
        lastActive: 'недавно',
        presence: 'offline',
      })
      startChatWithFriend(profile.id, {
        name: profile.name || `@${profile.username}`,
        username: profile.username,
        avatarUrl: profile.avatar || undefined,
        avatarColor: profile.avatarColor || undefined,
        verified: profile.verified,
      })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ogonek:navigate-view', {
            detail: { view: 'messages', chatId: profile.id },
          })
        )
      }
    },
    [onMessage, startChatWithFriend]
  )

  if (!text) return null

  return (
    <InlineMention
      segments={segments}
      profilesByKey={profilesByKey}
      currentUserId={currentUserId}
      currentUsername={currentUsername}
      avatarSize={avatarSize}
      className={className}
      highlightQuery={highlightQuery}
      onOpenProfile={handleOpenProfile}
      onMessage={handleMessage}
    />
  )
}
