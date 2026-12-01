'use client'

import { useCallback, useMemo } from 'react'
import { InlineMention } from '@/components/ui/inline-mention'
import { registerFriendProfile } from '@/lib/ogonek/friends'
import { getInitials } from '@/lib/ogonek/initials'
import {
  parseInlineSegments,
  type MentionProfile,
} from '@/lib/ogonek/mentions'
import { useResolvedMentions } from '@/lib/ogonek/mentions-client'
import type { WinlogTag } from '@/lib/ogonek/tags'
import { useResolvedTags } from '@/lib/ogonek/tags-client'
import { useOgonekStore } from '@/lib/ogonek/use-ogonek-store'

export type InlineMentionTextProps = {
  text: string
  className?: string
  avatarSize?: number
  highlightQuery?: string
  onOpenProfile?: (userIdOrUsername: string) => void
  onMessage?: (profile: MentionProfile) => void
  onOpenTagExplore?: (slug: string, tag?: WinlogTag | null) => void
}

export function InlineMentionText({
  text,
  className,
  avatarSize = 19,
  highlightQuery,
  onOpenProfile,
  onMessage,
  onOpenTagExplore,
}: InlineMentionTextProps) {
  const { state, currentUser, startChatWithFriend } = useOgonekStore()
  const currentUserId = currentUser?.id || state.auth?.activeAccountId || null
  const currentUsername = currentUser?.username || state.profile?.username || null

  const segments = useMemo(() => parseInlineSegments(text || ''), [text])

  const { mentionedUsernames, taggedSlugs } = useMemo(() => {
    const mentions: string[] = []
    const tags: string[] = []
    for (const seg of segments) {
      if (seg.type === 'mention') mentions.push(seg.key)
      else if (seg.type === 'tag') tags.push(seg.key)
    }
    return { mentionedUsernames: mentions, taggedSlugs: tags }
  }, [segments])

  const profilesByKey = useResolvedMentions(mentionedUsernames, state, currentUserId)
  const tagsByKey = useResolvedTags(taggedSlugs, currentUserId)

  const handleOpenTagExplore = useCallback(
    (slug: string, tag?: WinlogTag | null) => {
      if (onOpenTagExplore) {
        onOpenTagExplore(slug, tag)
        return
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('ogonek:navigate-view', {
            detail: {
              view: 'explore',
              exploreQuery: `#${slug.replace(/^#+/, '')}`,
              exploreTab: 'posts',
            },
          })
        )
      }
    },
    [onOpenTagExplore]
  )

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
      tagsByKey={tagsByKey}
      currentUserId={currentUserId}
      currentUsername={currentUsername}
      avatarSize={avatarSize}
      className={className}
      highlightQuery={highlightQuery}
      onOpenProfile={handleOpenProfile}
      onMessage={handleMessage}
      onOpenTagExplore={handleOpenTagExplore}
    />
  )
}
