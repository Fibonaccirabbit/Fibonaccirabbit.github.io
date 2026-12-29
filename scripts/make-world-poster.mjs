// Renders the still image shown before (or instead of) the 3D lab. Point SITE_URL at a production
// build (vite preview): a dev server also shows drafts.
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const origin = (process.env.SITE_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
mkdirSync('public/media/world', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] })
await Promise.all([['poster', 1440, 900, 1.5], ['poster-mobile', 390, 844, 2]].map(async ([name, width, height, deviceScaleFactor]) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor })
  await page.goto(`${origin}/?debug3d&tier=2`)
  await page.waitForSelector('.rw-ready')
  await page.addStyleTag({ content: '.rw > :not(.rw-stage), .rw-stage > :not(.rw-canvas), .rw::before { display:none !important }' })
  await page.waitForTimeout(2300)
  const png = (await page.locator('.rw-canvas').screenshot()).toString('base64')
  const webp = await page.evaluate(async src => {
    const image = new Image()
    image.src = `data:image/png;base64,${src}`
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', 0.82).split(',')[1]
  }, png)
  writeFileSync(`public/media/world/${name}.webp`, Buffer.from(webp, 'base64'))
}))
await browser.close()
