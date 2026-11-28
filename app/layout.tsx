import { Analytics } from '@vercel/analytics/next'
import { Inter } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import './globals.css'

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-inter',
  display: 'swap',
})
import { APPEARANCE_BOOTSTRAP_SCRIPT } from '@/lib/ogonek/appearance'
import { SECURITY_BOOTSTRAP_SCRIPT } from '@/lib/ogonek/security'
import { ServiceWorkerRegister } from '@/components/ogonek/sw-register'
import { OfflineBanner } from '@/components/ogonek/offline-banner'
import { Preloader } from '@/components/ui/preloader'

export const metadata: Metadata = {
  metadataBase: new URL('https://winlog.life'),
  title: 'Winlog — Твой личный дневник силы',
  description: 'Без фальши и токсичной продуктивности. Стрик, который никогда не сгорает.',
  manifest: '/manifest.json?v=winlog2',
  openGraph: {
    title: 'Winlog — Твой личный дневник силы',
    description: 'Без фальши и токсичной продуктивности. Стрик, который никогда не сгорает.',
    url: 'https://winlog.life',
    siteName: 'Winlog',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Winlog — Твой личный дневник силы',
      },
    ],
    locale: 'ru_RU',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Winlog — Твой личный дневник силы',
    description: 'Без фальши и токсичной продуктивности. Стрик, который никогда не сгорает.',
    images: ['/og-image.png'],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Winlog',
  },
  icons: {
    icon: [
      {
        url: '/favicon.svg?v=winlog2',
        type: 'image/svg+xml',
        sizes: 'any',
      },
      {
        url: '/icon-light-32x32.png?v=winlog2',
        media: '(prefers-color-scheme: light)',
        sizes: '32x32',
        type: 'image/png',
      },
      {
        url: '/icon-dark-32x32.png?v=winlog2',
        media: '(prefers-color-scheme: dark)',
        sizes: '32x32',
        type: 'image/png',
      },
      {
        url: '/icons/icon-192.png?v=winlog2',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        url: '/icons/icon-512.png?v=winlog2',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
    shortcut: '/favicon.svg?v=winlog2',
    apple: [
      {
        url: '/apple-icon.png?v=winlog2',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  },
}

export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: '#000000',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body className={`antialiased ${inter.variable}`} suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOTSTRAP_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SECURITY_BOOTSTRAP_SCRIPT }} />
        <Preloader />
        <ServiceWorkerRegister />
        <OfflineBanner />
        {children}
        {Boolean(process.env.VERCEL) && <Analytics />}
      </body>
    </html>
  )
}
