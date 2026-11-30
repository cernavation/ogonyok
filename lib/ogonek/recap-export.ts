import { downloadBlob } from './card-export'
import { getInitials } from './initials'
import { resolvePhotoUrl } from './photos'
import type { RecapSummaryData } from './stats-2'

export type RecapFormatId = '9:16' | '4:5'

export type RecapCardInput = {
  displayName: string
  username: string
  avatarUrl?: string | null
  avatarColor?: string | null
  verified: boolean
  recap: RecapSummaryData
  format: RecapFormatId
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", Inter, system-ui, sans-serif'

/**
 * Smart text wrapper for Canvas 2D: breaks cleanly on spaces and wraps overly long words,
 * gracefully adding an ellipsis only if text exceeds `maxLines`.
 */
export function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  if (!clean || maxLines <= 0) return ['']

  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''

  const pushWrappedWord = (word: string) => {
    let chunk = ''
    for (const ch of word) {
      const test = chunk + ch
      if (ctx.measureText(test).width > maxWidth && chunk) {
        lines.push(chunk)
        chunk = ch
        if (lines.length >= maxLines) return
      } else {
        chunk = test
      }
    }
    current = chunk
  }

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }

    if (current) {
      lines.push(current)
      current = ''
      if (lines.length >= maxLines) break
    }

    if (ctx.measureText(word).width > maxWidth) {
      pushWrappedWord(word)
      if (lines.length >= maxLines) break
    } else {
      current = word
    }
  }

  if (lines.length < maxLines && current) {
    lines.push(current)
  }

  if (lines.length === 0) return ['']

  // Check if any content had to be truncated
  const renderedJoined = lines.join(' ')
  if (renderedJoined.length < clean.length && lines.length === maxLines) {
    let last = lines[lines.length - 1]
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd()
    }
    lines[lines.length - 1] = `${last}…`
  }

  return lines.slice(0, maxLines)
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

async function loadAvatarImage(avatarUrl?: string | null): Promise<HTMLImageElement | null> {
  if (!avatarUrl || typeof window === 'undefined') return null
  try {
    const resolved = await resolvePhotoUrl(avatarUrl)
    if (!resolved) return null

    // Convert http/https URLs to blob URL first when possible to avoid canvas tainting
    let usableSrc = resolved
    let tempBlobUrl: string | null = null
    if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
      try {
        const res = await fetch(resolved, { mode: 'cors' })
        if (res.ok) {
          const blob = await res.blob()
          tempBlobUrl = URL.createObjectURL(blob)
          usableSrc = tempBlobUrl
        }
      } catch {
        // Fallback to direct image load with crossOrigin
      }
    }

    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image()
      if (!usableSrc.startsWith('blob:') && !usableSrc.startsWith('data:')) {
        img.crossOrigin = 'anonymous'
      }
      img.onload = () => {
        if (tempBlobUrl) URL.revokeObjectURL(tempBlobUrl)
        resolve(img)
      }
      img.onerror = () => {
        if (tempBlobUrl) URL.revokeObjectURL(tempBlobUrl)
        resolve(null)
      }
      img.src = usableSrc
    })
  } catch {
    return null
  }
}

function drawVerifiedBadgeOnCanvas(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = '#d76737'
  ctx.fill()

  ctx.beginPath()
  ctx.moveTo(cx - radius * 0.42, cy + radius * 0.04)
  ctx.lineTo(cx - radius * 0.12, cy + radius * 0.34)
  ctx.lineTo(cx + radius * 0.44, cy - radius * 0.3)
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = Math.max(3, radius * 0.24)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function drawWinlogSpark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const half = size / 2
  const cx = x + half
  const cy = y + half
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(cx, y)
  ctx.lineTo(cx + size * 0.14, cy - size * 0.14)
  ctx.lineTo(x + size, cy)
  ctx.lineTo(cx + size * 0.14, cy + size * 0.14)
  ctx.lineTo(cx, y + size)
  ctx.lineTo(cx - size * 0.14, cy + size * 0.14)
  ctx.lineTo(x, cy)
  ctx.lineTo(cx - size * 0.14, cy - size * 0.14)
  ctx.closePath()
  ctx.fillStyle = '#d76737'
  ctx.fill()
  ctx.restore()
}

export async function renderRecapCanvas(input: RecapCardInput): Promise<HTMLCanvasElement> {
  const isStory = input.format === '9:16'
  const W = 1080
  const H = isStory ? 1920 : 1350

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context is not available')
  }

  // 1. Pure Black background (#060608) + subtle terracotta radial ambient glow
  ctx.fillStyle = '#060608'
  ctx.fillRect(0, 0, W, H)

  const glowTop = ctx.createRadialGradient(W * 0.82, H * 0.08, 20, W * 0.82, H * 0.08, W * 0.78)
  glowTop.addColorStop(0, 'rgba(215, 103, 55, 0.22)')
  glowTop.addColorStop(0.5, 'rgba(215, 103, 55, 0.06)')
  glowTop.addColorStop(1, 'rgba(6, 6, 8, 0)')
  ctx.fillStyle = glowTop
  ctx.fillRect(0, 0, W, H)

  const glowBottom = ctx.createRadialGradient(W * 0.18, H * 0.88, 10, W * 0.18, H * 0.88, W * 0.6)
  glowBottom.addColorStop(0, 'rgba(215, 103, 55, 0.11)')
  glowBottom.addColorStop(1, 'rgba(6, 6, 8, 0)')
  ctx.fillStyle = glowBottom
  ctx.fillRect(0, 0, W, H)

  // Hairline outer frame
  const padX = 72
  const frameInset = 32
  drawRoundedRect(ctx, frameInset, frameInset, W - frameInset * 2, H - frameInset * 2, 44)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
  ctx.lineWidth = 2
  ctx.stroke()

  // 2. Top kicker + date range
  const topY = isStory ? 116 : 92
  ctx.fillStyle = '#d76737'
  ctx.font = `800 26px ${FONT_STACK}`
  ctx.fillText(input.recap.kicker, padX, topY)

  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.font = `600 24px ${FONT_STACK}`
  ctx.fillText(input.recap.rangeLabel, W - padX, topY)
  ctx.textAlign = 'left'

  // 3. Author header (real avatar or clean initials fallback, verified badge strictly if verified === true)
  const avatarY = isStory ? 176 : 142
  const avatarSize = 104
  const avatarCenterX = padX + avatarSize / 2
  const avatarCenterY = avatarY + avatarSize / 2
  const avatarImg = await loadAvatarImage(input.avatarUrl)

  ctx.save()
  ctx.beginPath()
  ctx.arc(avatarCenterX, avatarCenterY, avatarSize / 2, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()

  if (avatarImg) {
    const scale = Math.max(avatarSize / avatarImg.width, avatarSize / avatarImg.height)
    const dw = avatarImg.width * scale
    const dh = avatarImg.height * scale
    ctx.drawImage(avatarImg, avatarCenterX - dw / 2, avatarCenterY - dh / 2, dw, dh)
  } else {
    ctx.fillStyle = input.avatarColor && /^#[0-9a-f]{3,8}$/i.test(input.avatarColor) ? input.avatarColor : '#1c1c22'
    ctx.fillRect(padX, avatarY, avatarSize, avatarSize)

    const initials = getInitials(input.displayName, input.username)
    ctx.fillStyle = '#ffffff'
    ctx.font = `800 38px ${FONT_STACK}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(initials, avatarCenterX, avatarCenterY + 2)
  }
  ctx.restore()

  // Thin ring around avatar
  ctx.beginPath()
  ctx.arc(avatarCenterX, avatarCenterY, avatarSize / 2, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.lineWidth = 2.5
  ctx.stroke()

  // Display name + optional VerifiedBadge + @username
  const nameX = padX + avatarSize + 28
  const maxNameWidth = W - padX - nameX - (input.verified ? 46 : 0)
  const rawName = (input.displayName || '').trim() || (input.username ? `@${input.username}` : 'Участник Winlog')

  ctx.fillStyle = '#ffffff'
  ctx.font = `800 40px ${FONT_STACK}`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  let clippedName = rawName
  while (clippedName.length > 1 && ctx.measureText(clippedName).width > maxNameWidth) {
    clippedName = `${clippedName.slice(0, -2).trimEnd()}…`
  }
  const nameBaselineY = avatarY + 46
  ctx.fillText(clippedName, nameX, nameBaselineY)

  if (input.verified === true) {
    const measuredW = ctx.measureText(clippedName).width
    drawVerifiedBadgeOnCanvas(ctx, nameX + measuredW + 22, nameBaselineY - 12, 15)
  }

  const handle = (input.username || 'winlog').replace(/^@/, '')
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.font = `500 27px ${FONT_STACK}`
  ctx.fillText(`@${handle}`, nameX, avatarY + 86)

  // 4. Main metrics grid (2 hero stats + streak pill)
  const metricsY = isStory ? 356 : 296
  const innerW = W - padX * 2
  const cardGap = 24
  const metricW = (innerW - cardGap) / 2
  const metricH = isStory ? 238 : 206

  // Left card: Closed days / Total streak
  drawRoundedRect(ctx, padX, metricsY, metricW, metricH, 32)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.font = `600 24px ${FONT_STACK}`
  ctx.fillText('ЗАКРЫТО ДНЕЙ', padX + 34, metricsY + 54)

  ctx.fillStyle = '#ffffff'
  ctx.font = `900 ${isStory ? 84 : 74}px ${FONT_STACK}`
  ctx.fillText(input.recap.closedDaysLabel, padX + 34, metricsY + (isStory ? 154 : 138))

  ctx.fillStyle = '#d76737'
  ctx.font = `700 24px ${FONT_STACK}`
  ctx.fillText(`🔥 Стрик ${input.recap.streak} дн.`, padX + 34, metricsY + metricH - 30)

  // Right card: Average score
  const rightCardX = padX + metricW + cardGap
  drawRoundedRect(ctx, rightCardX, metricsY, metricW, metricH, 32)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.font = `600 24px ${FONT_STACK}`
  ctx.fillText('СРЕДНИЙ БАЛЛ', rightCardX + 34, metricsY + 54)

  const avgText = input.recap.avgScore !== null ? `★ ${input.recap.avgScore.toFixed(1)}` : '★ —'
  ctx.fillStyle = '#d76737'
  ctx.font = `900 ${isStory ? 84 : 74}px ${FONT_STACK}`
  ctx.fillText(avgText, rightCardX + 34, metricsY + (isStory ? 154 : 138))

  ctx.fillStyle = 'rgba(255, 255, 255, 0.64)'
  ctx.font = `600 23px ${FONT_STACK}`
  ctx.fillText(
    `${input.recap.pridesCount} горд. · ${input.recap.gratitudesCount} благ.`,
    rightCardX + 34,
    metricsY + metricH - 30
  )

  // 5. Weekly Rhythm Strip (7 circles Пн–Вс)
  const rhythmY = metricsY + metricH + (isStory ? 40 : 28)
  const rhythmH = isStory ? 196 : 168

  drawRoundedRect(ctx, padX, rhythmY, innerW, rhythmH, 32)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.font = `700 22px ${FONT_STACK}`
  ctx.fillText('РИТМ НЕДЕЛИ', padX + 34, rhythmY + 46)

  const weekClosed = input.recap.weeklyDots.filter((d) => d.closed).length
  ctx.textAlign = 'right'
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 22px ${FONT_STACK}`
  ctx.fillText(`${weekClosed} / 7 дн.`, W - padX - 34, rhythmY + 46)
  ctx.textAlign = 'left'

  const circleRadius = isStory ? 34 : 30
  const dotSpacing = (innerW - 68 - circleRadius * 2 * 7) / 6
  const dotCenterY = rhythmY + (isStory ? 114 : 100)

  input.recap.weeklyDots.forEach((dot, idx) => {
    const cx = padX + 34 + circleRadius + idx * (circleRadius * 2 + dotSpacing)
    ctx.beginPath()
    ctx.arc(cx, dotCenterY, circleRadius, 0, Math.PI * 2)
    if (dot.closed) {
      ctx.fillStyle = '#d76737'
      ctx.fill()
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)'
      ctx.fill()
      ctx.strokeStyle = dot.isToday ? 'rgba(215, 103, 55, 0.7)' : 'rgba(255, 255, 255, 0.14)'
      ctx.lineWidth = 2.5
      ctx.stroke()
    }

    if (dot.closed) {
      // Crisp black check inside terracotta dot
      ctx.beginPath()
      ctx.moveTo(cx - 11, dotCenterY + 1)
      ctx.lineTo(cx - 3, dotCenterY + 10)
      ctx.lineTo(cx + 12, dotCenterY - 8)
      ctx.strokeStyle = '#000000'
      ctx.lineWidth = 4.5
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.stroke()
    }

    ctx.textAlign = 'center'
    ctx.fillStyle = dot.closed || dot.isToday ? '#ffffff' : 'rgba(255, 255, 255, 0.5)'
    ctx.font = `700 21px ${FONT_STACK}`
    ctx.fillText(dot.label, cx, dotCenterY + circleRadius + 28)
  })
  ctx.textAlign = 'left'

  // 6. Main Victory of the Period ("Главная победа периода")
  const footerHeight = 128
  const victoryY = rhythmY + rhythmH + (isStory ? 44 : 28)
  const victoryH = H - footerHeight - victoryY - (isStory ? 32 : 20)

  drawRoundedRect(ctx, padX, victoryY, innerW, victoryH, 36)
  ctx.fillStyle = '#0b0b0e'
  ctx.fill()
  ctx.strokeStyle = 'rgba(215, 103, 55, 0.34)'
  ctx.lineWidth = 2
  ctx.stroke()

  // Subtle accent bar on left edge
  drawRoundedRect(ctx, padX + 28, victoryY + 38, 6, 32, 3)
  ctx.fillStyle = '#d76737'
  ctx.fill()

  ctx.fillStyle = '#d76737'
  ctx.font = `800 24px ${FONT_STACK}`
  ctx.fillText('ГЛАВНАЯ ПОБЕДА ПЕРИОДА', padX + 48, victoryY + 62)

  if (input.recap.topPride?.scale) {
    const scorePillText = `★ ${input.recap.topPride.scale.toFixed(1)}`
    ctx.font = `800 24px ${FONT_STACK}`
    const pillW = ctx.measureText(scorePillText).width + 36
    const pillX = W - padX - 32 - pillW
    drawRoundedRect(ctx, pillX, victoryY + 34, pillW, 44, 22)
    ctx.fillStyle = 'rgba(215, 103, 55, 0.16)'
    ctx.fill()
    ctx.fillStyle = '#d76737'
    ctx.textAlign = 'center'
    ctx.fillText(scorePillText, pillX + pillW / 2, victoryY + 64)
    ctx.textAlign = 'left'
  }

  const victoryText =
    input.recap.topPride?.text ||
    'Каждая закрытая запись формирует твою внутреннюю опору и личную историю побед.'

  const textFontSize = isStory
    ? victoryText.length > 180
      ? 38
      : victoryText.length > 100
      ? 44
      : 52
    : victoryText.length > 160
    ? 34
    : victoryText.length > 90
    ? 40
    : 46

  const lineHeight = Math.round(textFontSize * 1.32)
  const textAreaTop = victoryY + 124
  const textAreaBottom = victoryY + victoryH - 70
  const maxLines = Math.max(2, Math.floor((textAreaBottom - textAreaTop) / lineHeight))

  ctx.fillStyle = '#ffffff'
  ctx.font = `700 ${textFontSize}px ${FONT_STACK}`
  const wrappedLines = wrapCanvasText(ctx, victoryText, innerW - 76, maxLines)
  const totalTextH = wrappedLines.length * lineHeight
  const freeH = Math.max(0, textAreaBottom - textAreaTop - totalTextH)
  const centeredStartY = textAreaTop + Math.round(freeH * 0.32)

  wrappedLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 38, centeredStartY + idx * lineHeight)
  })

  if (input.recap.topPride?.dayId) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.font = `600 22px ${FONT_STACK}`
    ctx.fillText(`День #${input.recap.topPride.dayId}`, padX + 38, victoryY + victoryH - 34)
  }

  // 7. Editorial Footer: Winlog · winlog.life
  const footerLineY = H - 108
  ctx.beginPath()
  ctx.moveTo(padX, footerLineY)
  ctx.lineTo(W - padX, footerLineY)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  drawWinlogSpark(ctx, padX, footerLineY + 26, 30)
  ctx.fillStyle = '#ffffff'
  ctx.font = `800 26px ${FONT_STACK}`
  ctx.fillText('Winlog', padX + 42, footerLineY + 50)

  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.font = `600 24px ${FONT_STACK}`
  ctx.fillText('winlog.life', W - padX, footerLineY + 50)
  ctx.textAlign = 'left'

  return canvas
}

export async function exportRecapCardBlob(input: RecapCardInput): Promise<Blob> {
  const canvas = await renderRecapCanvas(input)
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Failed to create PNG blob'))
      },
      'image/png',
      1
    )
  })
}

export async function downloadRecapCard(input: RecapCardInput): Promise<void> {
  const blob = await exportRecapCardBlob(input)
  const slug = (input.username || 'winlog').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'winlog'
  const fmt = input.format === '9:16' ? 'story' : 'post'
  downloadBlob(blob, `winlog-recap-${input.recap.period}-${fmt}-${slug}.png`)
}
