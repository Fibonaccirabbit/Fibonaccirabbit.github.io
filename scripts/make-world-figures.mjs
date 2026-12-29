// Small copies of the figures in content/ for the posters and screens of the 3D lab.
// Run after adding a figure; without a copy the lab simply loads the original.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { chromium } from 'playwright'

const out = 'src/assets/world-figures'
mkdirSync(out, { recursive: true })
const paths = new Set(['publications', 'projects', 'articles'].flatMap(d => (existsSync(`content/${d}`) ? readdirSync(`content/${d}`) : []).filter(f => f.endsWith('.md'))
  .flatMap(f => readFileSync(join('content', d, f), 'utf8').match(/^featuredImage:\s*"?([^"\n]+)"?/m)?.[1].trim() ?? [])))
const hidden = JSON.parse(readFileSync('content/world.json', 'utf8')).hide.filter(h => h.startsWith('publication:')).map(h => h.split(':')[1])
const browser = await chromium.launch({ channel: 'chrome', headless: true }), page = await browser.newPage()
for (const p of paths) {
  const name = basename(p).replace(/\.\w+$/, ''), file = join('public', p)
  if (!existsSync(file) || hidden.some(h => h.startsWith(name))) continue
  const type = /png$/i.test(p) ? 'png' : /webp$/i.test(p) ? 'webp' : 'jpeg'
  const webp = await page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const k = Math.min(1, 760 / image.width), c = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * k), height: Math.round(image.height * k) }), g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(image, 0, 0, c.width, c.height)
    return c.toDataURL('image/webp', 0.78).split(',')[1]
  }, `data:image/${type};base64,${readFileSync(file).toString('base64')}`)
  writeFileSync(join(out, `${name}.webp`), Buffer.from(webp, 'base64'))
  console.log(name, Math.round(webp.length * 0.75 / 1024), 'KB')
}
await browser.close()
