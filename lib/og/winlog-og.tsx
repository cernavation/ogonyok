import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'

export const OG_SIZE = {
  width: 1200,
  height: 630,
}

type FontWeight = 400 | 600 | 700

interface LoadedFont {
  name: string
  data: Buffer
  weight: FontWeight
  style: 'normal'
}

let cachedFontsPromise: Promise<LoadedFont[]> | null = null

async function loadOgFonts(): Promise<LoadedFont[]> {
  if (!cachedFontsPromise) {
    const promise: Promise<LoadedFont[]> = (async () => {
      const fontsDir = path.join(process.cwd(), 'lib', 'og', 'fonts')
      const [regular, semibold, bold] = await Promise.all([
        readFile(path.join(fontsDir, 'Inter-Regular.ttf')),
        readFile(path.join(fontsDir, 'Inter-SemiBold.ttf')),
        readFile(path.join(fontsDir, 'Inter-Bold.ttf')),
      ])
      return [
        { name: 'Inter', data: regular, weight: 400 as const, style: 'normal' as const },
        { name: 'Inter', data: semibold, weight: 600 as const, style: 'normal' as const },
        { name: 'Inter', data: bold, weight: 700 as const, style: 'normal' as const },
      ]
    })().catch((err) => {
      cachedFontsPromise = null
      throw err
    })
    cachedFontsPromise = promise
    return promise
  }
  return cachedFontsPromise
}

function WinlogFlameMark({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      style={{ flexShrink: 0 }}
    >
      <path
        d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
        fill="#d76737"
      />
    </svg>
  )
}

export async function renderWinlogMainOgImage(): Promise<ImageResponse> {
  const fonts = await loadOgFonts()

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#060608',
          color: '#ffffff',
          padding: '64px 76px',
          position: 'relative',
          fontFamily: 'Inter',
          overflow: 'hidden',
        }}
      >
        {/* Subtle terracotta #d76737/15 radial glow */}
        <div
          style={{
            position: 'absolute',
            top: '-180px',
            left: '-120px',
            width: '780px',
            height: '620px',
            borderRadius: '9999px',
            background:
              'radial-gradient(circle, rgba(215, 103, 55, 0.15) 0%, rgba(215, 103, 55, 0.05) 45%, rgba(6, 6, 8, 0) 72%)',
            display: 'flex',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '-240px',
            right: '-140px',
            width: '620px',
            height: '520px',
            borderRadius: '9999px',
            background:
              'radial-gradient(circle, rgba(215, 103, 55, 0.08) 0%, rgba(6, 6, 8, 0) 70%)',
            display: 'flex',
          }}
        />

        {/* Top-left brand mark */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            position: 'relative',
          }}
        >
          <WinlogFlameMark size={40} />
          <div
            style={{
              display: 'flex',
              fontSize: '38px',
              fontWeight: 700,
              color: '#ffffff',
              letterSpacing: '-0.03em',
            }}
          >
            Winlog
          </div>
        </div>

        {/* Center typography */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
            position: 'relative',
            maxWidth: '980px',
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: '64px',
              fontWeight: 700,
              color: '#ffffff',
              lineHeight: 1.08,
              letterSpacing: '-0.035em',
            }}
          >
            Твой личный дневник побед.
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: '30px',
              fontWeight: 400,
              color: 'rgba(255, 255, 255, 0.72)',
              lineHeight: 1.42,
              letterSpacing: '-0.01em',
              maxWidth: '900px',
            }}
          >
            1–5 гордостей и благодарностей каждый день. Стрик, который не сгорает.
          </div>
        </div>

        {/* Bottom-right domain */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            width: '100%',
            position: 'relative',
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: '24px',
              fontWeight: 600,
              color: 'rgba(255, 255, 255, 0.56)',
              letterSpacing: '-0.01em',
            }}
          >
            winlog.life
          </div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts,
    }
  )
}

async function renderWinlogCardOgImage(input: {
  badge: string
  heading: string
  subtitle: string
}): Promise<ImageResponse> {
  const fonts = await loadOgFonts()
  const { badge, heading, subtitle } = input

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#060608',
          color: '#ffffff',
          padding: '64px 76px',
          position: 'relative',
          fontFamily: 'Inter',
          overflow: 'hidden',
        }}
      >
        {/* Subtle terracotta #d76737/15 radial glow */}
        <div
          style={{
            position: 'absolute',
            top: '-180px',
            left: '-120px',
            width: '780px',
            height: '620px',
            borderRadius: '9999px',
            background:
              'radial-gradient(circle, rgba(215, 103, 55, 0.16) 0%, rgba(215, 103, 55, 0.05) 45%, rgba(6, 6, 8, 0) 72%)',
            display: 'flex',
          }}
        />

        {/* Top-left brand mark */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            position: 'relative',
          }}
        >
          <WinlogFlameMark size={40} />
          <div
            style={{
              display: 'flex',
              fontSize: '38px',
              fontWeight: 700,
              color: '#ffffff',
              letterSpacing: '-0.03em',
            }}
          >
            Winlog
          </div>
        </div>

        {/* Center invite typography */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '22px',
            position: 'relative',
            maxWidth: '980px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              alignSelf: 'flex-start',
              padding: '10px 20px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(215, 103, 55, 0.14)',
              border: '1px solid rgba(215, 103, 55, 0.42)',
              color: '#f28b5e',
              fontSize: '21px',
              fontWeight: 600,
            }}
          >
            {badge}
          </div>

          <div
            style={{
              display: 'flex',
              fontSize: heading.length > 34 ? '48px' : '56px',
              fontWeight: 700,
              color: '#ffffff',
              lineHeight: 1.12,
              letterSpacing: '-0.03em',
            }}
          >
            {heading}
          </div>

          <div
            style={{
              display: 'flex',
              fontSize: '28px',
              fontWeight: 400,
              color: 'rgba(255, 255, 255, 0.7)',
              lineHeight: 1.4,
              letterSpacing: '-0.01em',
              maxWidth: '920px',
            }}
          >
            {subtitle}
          </div>
        </div>

        {/* Bottom-right domain */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            width: '100%',
            position: 'relative',
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: '24px',
              fontWeight: 600,
              color: 'rgba(255, 255, 255, 0.56)',
              letterSpacing: '-0.01em',
            }}
          >
            winlog.life
          </div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts,
    }
  )
}

export async function renderWinlogInviteOgImage(
  inviter?: { name: string; username?: string | null } | null
): Promise<ImageResponse> {
  const inviterName = inviter?.name?.trim() || ''
  const inviterUsername = inviter?.username?.trim().replace(/^@+/, '') || ''

  const heading = inviterName
    ? `${inviterName} приглашает тебя в друзья в Winlog.`
    : 'Приглашение в друзья в Winlog.'
  const subtitle = inviterName
    ? `${inviterUsername ? `@${inviterUsername} · ` : ''}Прими приглашение, чтобы делиться победами и общаться лично.`
    : 'Открой карточку приглашения, чтобы добавить друга и общаться лично.'

  return renderWinlogCardOgImage({
    badge: 'Приглашение в друзья',
    heading,
    subtitle,
  })
}

export async function renderWinlogGroupInviteOgImage(
  group?: { title: string; description?: string | null; memberCount?: number } | null
): Promise<ImageResponse> {
  const title = group?.title?.trim() || ''
  const description = group?.description?.trim() || ''
  const count = Number(group?.memberCount || 0)

  const heading = title
    ? `Присоединяйся к группе «${title}».`
    : 'Приглашение в группу Winlog.'
  const subtitle = title
    ? description || (count > 0 ? `Участников в группе: ${count}. Перейди по ссылке, чтобы вступить в чат.` : 'Перейди по ссылке, чтобы вступить в групповой чат в Winlog.')
    : 'Открой приглашение, чтобы вступить в групповой чат Winlog.'

  return renderWinlogCardOgImage({
    badge: 'Приглашение в группу',
    heading,
    subtitle,
  })
}
