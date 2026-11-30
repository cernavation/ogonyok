import { OG_SIZE, renderWinlogMainOgImage } from '@/lib/og/winlog-og'

export const runtime = 'nodejs'
export const alt = 'Winlog · Твой личный дневник побед.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default async function OpenGraphImage() {
  return renderWinlogMainOgImage()
}
