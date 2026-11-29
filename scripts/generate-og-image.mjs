import { chromium } from '@playwright/test'
import path from 'node:path'

// Pure Black Winlog OG generator helper (reference copy aligned with app/og/route.tsx)
async function generateOgImage() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })

  const html = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    background: #060608;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    color: #ffffff;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 64px 76px;
    position: relative;
    overflow: hidden;
  }
  .glow {
    position: absolute;
    width: 780px;
    height: 620px;
    border-radius: 9999px;
    background: radial-gradient(circle, rgba(215, 103, 55, 0.15) 0%, rgba(6, 6, 8, 0) 70%);
    top: -180px;
    left: -120px;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 14px;
    z-index: 10;
  }
  .brand-name {
    font-size: 38px;
    font-weight: 700;
    letter-spacing: -0.03em;
    color: #ffffff;
  }
  .content {
    z-index: 10;
    max-width: 960px;
  }
  .title {
    font-size: 64px;
    font-weight: 700;
    line-height: 1.08;
    letter-spacing: -0.035em;
    margin-bottom: 24px;
  }
  .subtitle {
    font-size: 30px;
    color: rgba(255, 255, 255, 0.72);
    line-height: 1.42;
    max-width: 900px;
  }
  .footer {
    display: flex;
    justify-content: flex-end;
    z-index: 10;
  }
  .url {
    font-size: 24px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.56);
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="header">
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none">
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" fill="#d76737" />
    </svg>
    <div class="brand-name">Winlog</div>
  </div>
  <div class="content">
    <h1 class="title">Твой личный дневник побед.</h1>
    <p class="subtitle">1–5 гордостей и благодарностей каждый день. Стрик, который не сгорает.</p>
  </div>
  <div class="footer">
    <div class="url">winlog.life</div>
  </div>
</body>
</html>`

  await page.setContent(html, { waitUntil: 'networkidle' })
  const outPath = path.resolve('/tmp/winlog-og-preview.png')
  await page.screenshot({ path: outPath })
  await browser.close()
  console.log(`Winlog OG preview saved to ${outPath}`)
}

generateOgImage().catch(console.error)
