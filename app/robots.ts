import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://winlog.life'
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/settings/', '/chats/', '/messages/', '/vault/', '/app/'],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
