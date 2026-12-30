// Plays the 3D lab in real Chrome: walking, stations, arm, delivery robot, robot vision, fallbacks.
// Scenarios are independent and run side by side; frame rate is measured alone at the end.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const origin = (process.env.SITE_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const args = ['--use-angle=metal', '--ignore-gpu-blocklist']
const browser = await chromium.launch({ channel: 'chrome', headless: true, args })
const DESKTOP = { viewport: { width: 1440, height: 900 } }
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }

async function open(options, { lang = 'en', path = '/?debug3d', ready = true, from = browser } = {}) {
  const context = await from.newContext(options)
  await context.addInitScript(l => localStorage.setItem('termhubLanguage', l), lang)
  const page = await context.newPage(), errors = [], requests = []
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('request', r => requests.push(r.url()))
  await page.goto(origin + path)
  if (ready) await page.waitForSelector('.rw-ready', { timeout: 20000 })
  const world = expression => page.evaluate(`(w => ${expression})(window.__world)`)
  const at = what => page.evaluate(w => window.__world.screenOf(w), what)
  const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png` })
  return { page, errors, requests, world, at, shot, done: async () => { assert.deepEqual(errors, [], 'no console errors'); await context.close() } }
}
const wait = (page, ms) => page.waitForTimeout(ms)
/** Waits until the camera has stopped, so that screen positions stay valid. */
async function still(s, what) {
  for (let i = 0, last = await s.at(what); i < 60; i++) {
    await wait(s.page, 120)
    const now = await s.at(what)
    if (Math.hypot(now.x - last.x, now.y - last.y) < 0.4) return
    last = now
  }
  assert.fail('the camera never settles')
}

const scenarios = {
  'guide walks to a clicked station and introduces it': async () => {
    const s = await open(DESKTOP)
    await wait(s.page, 1700)
    await s.shot('01-desktop-overview')
    const start = await s.world('({ ...w.guide.pos })'), p = await s.at('projects')
    await s.page.mouse.click(p.x, p.y)
    await wait(s.page, 1500)
    assert.ok(await s.world('w.guide.moving'), 'the guide walks by itself')
    await s.shot('02-desktop-walking')
    await s.page.waitForSelector('.rw-card[data-place=projects]', { timeout: 20000 })
    const end = await s.world('({ ...w.guide.pos })')
    assert.ok(Math.hypot(end.x - 10.7, end.z + 6.0) < 0.5, 'the guide stands at the station')
    assert.ok(Math.hypot(end.x - start.x, end.z - start.z) > 3)
    assert.ok((await s.page.locator('.rw-card').innerText()).includes('OpenHarmony Medical Delivery Robot'))
    await wait(s.page, 1300)
    await s.shot('03-desktop-card')
    await s.page.keyboard.press('Escape')
    await s.page.waitForSelector('.rw-card', { state: 'detached' })
    await s.done()
  },
  'uphill: the guide and the quadruped reach the terrace': async () => {
    const s = await open(DESKTOP)
    await wait(s.page, 1200)
    const p = await s.at('at:-6.6,-5.6')
    await s.page.mouse.click(p.x, p.y)
    await s.page.waitForFunction(() => window.__world.guide.pos.z < -5.1 && !window.__world.guide.moving, null, { timeout: 25000 })
    await wait(s.page, 1800)
    assert.ok(await s.world('w.guide.model.root.position.y > 2.2'), 'the guide is on the raised terrace')
    assert.ok(await s.world('w.dog.model.root.position.y > 1.4'), 'the quadruped followed')
    await s.shot('04-desktop-terrace')
    await s.done()
  },
  'arm returns a dragged block': async () => {
    const s = await open(DESKTOP)
    await s.page.locator('[data-label=arm-bench]').click()
    await s.page.waitForSelector('.rw-card[data-place=arm-bench]', { timeout: 20000 })
    await wait(s.page, 1500)
    await s.page.waitForFunction(() => !window.__world.arm.busy, null, { timeout: 45000 })
    await still(s, 'bench:0,0')
    const n = await s.world('w.arm.placed'), a = await s.at('block:1'), b = await s.at('bench:0.42,0.02')
    await s.page.mouse.move(a.x, a.y)
    await s.page.mouse.down()
    await s.page.mouse.move(b.x, b.y, { steps: 10 })
    await s.page.mouse.up()
    await wait(s.page, 450)
    assert.ok(await s.world('w.arm.blocks[1].pos.x > 0.2'), 'the block was moved by the mouse')
    await s.page.waitForFunction(() => window.__world.arm.blocks[1].held, null, { polling: 30 })
    await wait(s.page, 700)
    await s.shot('05-desktop-arm-carrying')
    await s.page.waitForFunction(k => window.__world.arm.placed > k, n, { timeout: 12000 })
    assert.ok(await s.world('Math.hypot(w.arm.blocks[1].pos.x - w.arm.blocks[1].home.x, w.arm.blocks[1].pos.z - w.arm.blocks[1].home.z) < 0.03'), 'the block is home')
    await s.done()
  },
  'the legs of both bipeds stay on their footsteps during a long tour': async () => {
    const s = await open(DESKTOP, { path: '/?debug3d&tier=0' })
    const r = await s.world(`(() => {
      w.stop(); w.renderer.render = () => {}
      const e = new w.guide.model.root.position.constructor(), out = {}
      const check = (name, bot, link, sole) => { const o = out[name] ??= { n: 0, off: 0, run: 0, longest: 0 }; bot.model.root.updateMatrixWorld(true); let bad = false
        bot.gait.feet.forEach((f, k) => { const l = bot.model.links.get((k ? 'right' : 'left') + link); e.setFromMatrixPosition(l.matrixWorld); if (Math.hypot(e.x / 1.9 - f.pos.x, e.z / 1.9 - f.pos.z, e.y / 1.9 - f.pos.y - sole) > 0.06) bad = true })
        o.n++; if (bad) o.off++; o.run = bad ? o.run + 1 : 0; o.longest = Math.max(o.longest, o.run) }
      for (const id of ['projects', 'papers', 'blog', 'awards', 'experience', 'about', 'education', 'arm-bench']) { w.visit(id); for (let i = 0; i < 700; i++) { w.frame(1 / 60); check('guide', w.guide, '_ankle_roll_link', 0.049); const o = out.duck ??= { worst: 0 }; o.worst = Math.max(o.worst, ...w.duck.legs.map(l => l.error)) } }
      return out })()`)
    assert.ok(r.guide.off / r.guide.n < 0.01 && r.guide.longest < 12, `the guide's ankles follow its footsteps ${JSON.stringify(r.guide)}`)
    assert.ok(r.duck.worst < 0.03, `the duck's ankles follow its footsteps ${JSON.stringify(r.duck)}`)
    console.log('      feet', JSON.stringify(r))
    await s.done()
  },
  'quadruped and small biped react to a click': async () => {
    const s = await open(DESKTOP)
    await wait(s.page, 1500)
    const d = await s.at('dog')
    await s.page.mouse.click(d.x, d.y)
    assert.ok(await s.world('w.dog.trick !== null'), 'the quadruped reacts')
    const u = await s.at('duck')
    await s.page.mouse.click(u.x, u.y)
    assert.ok(await s.world('w.duck.excited > 0'), 'the small biped reacts')
    await s.done()
  },
  'football: a thrown ball is fetched, a kick can score': async () => {
    const s = await open(DESKTOP)
    await s.page.waitForFunction(() => window.__world.goals > 0, null, { timeout: 30000, polling: 60 })
    await s.shot('18-desktop-goal')
    await s.page.waitForFunction(() => { const b = window.__world.ball; return b.speed < 0.1 && Math.hypot(b.pos.x - 1.8, b.pos.z - 0.9) < 3 }, null, { timeout: 45000 })
    const a = await s.at('ball')
    await s.page.mouse.move(a.x, a.y)
    await s.page.mouse.down()
    for (let i = 1; i <= 9; i++) { await s.page.mouse.move(a.x - 24 * i, a.y); await wait(s.page, 16) }
    await s.page.mouse.up()
    const let_go = await s.world('({ x: w.ball.pos.x, z: w.ball.pos.z })')
    await wait(s.page, 700)
    assert.ok(await s.world(`Math.hypot(w.ball.pos.x - ${let_go.x}, w.ball.pos.z - ${let_go.z}) > 0.6`), 'the throw carries on')
    await s.page.waitForFunction(() => window.__world.chase, null, { timeout: 6000 })
    await s.page.waitForFunction(() => { const b = window.__world.ball; return Math.hypot(b.pos.x - 1.8, b.pos.z - 0.9) < 2.6 }, null, { timeout: 30000 })
    await s.done()
  },
  'arm stacks a tower on request, rehearsed by its ghost': async () => {
    const s = await open(DESKTOP)
    await s.page.locator('.rw-eye').click()
    await s.page.locator('[data-label=arm-bench]').click()
    await s.page.waitForSelector('.rw-card[data-place=arm-bench]', { timeout: 20000 })
    await s.page.getByRole('button', { name: 'Ask for a tower' }).click()
    await s.page.waitForFunction(() => { const f = window.__world.arm.future; return f && f.progress === 0 && window.__world.arm.time - f.since > 1.2 }, null, { timeout: 15000, polling: 30 })
    await s.shot('19-desktop-vision-arm-ghost')
    await s.page.waitForFunction(() => window.__world.arm.tower === 4, null, { timeout: 60000 })
    assert.ok(await s.world('Math.max(...w.arm.blocks.map(b => b.pos.y)) - Math.min(...w.arm.blocks.map(b => b.pos.y)) > 0.34'), 'four blocks high')
    await s.done()
  },
  'the robots move smoothly and keep out of each other': async () => {
    // A minute and a half of the lab's own life in each of two runs, with boxes, tricks and visits thrown in.
    const run = async seed => {
      const s = await open(DESKTOP, { path: '/?debug3d&tier=0' })
      const r = await s.page.evaluate(seed => {
        const w = window.__world, legs = /hip|thigh|calf|knee|ankle/, V = w.ball.pos.constructor, out = { legFrames: 0, snaps: 0, worst: 0, samples: 0, overlaps: 0, deepest: 0, jump: 0, off: 0 }
        let n = seed * 7919
        Math.random = () => (n = n * 16807 % 2147483647) / 2147483647
        w.stop(); w.renderer.render = () => {}; w.updateAnchors = () => {}
        const ids = w.stations.map(x => x.id)
        const bots = ['guide', 'dog', 'duck', 'cart'].map(k => {
          const m = w[k].model, js = [...m.joints.values()].filter(j => legs.test(j.name)), parts = []
          m.base.traverse(o => {
            if (!o.isMesh) return
            for (let q = o; q; q = q.parent) if (!q.visible) return
            const a = o.geometry.attributes.position, step = Math.max(1, Math.floor(a.count / 40))
            o.geometry.computeBoundingBox()
            parts.push({ o, box: o.geometry.boundingBox, points: Array.from({ length: Math.floor(a.count / step) }, (_, i) => new V().fromBufferAttribute(a, i * step)) })
          })
          return { o: w[k], js, q: js.map(j => j.q), v: js.map(() => 0), parts, at: { ...w[k].pos } }
        })
        for (let f = 0; f < 90 * 60; f++) {
          if (f % 540 === 539) [() => w.visit(ids[Math.floor(Math.random() * ids.length)]), () => w.trick(), () => w.blockCart(), () => w.leave()][Math.floor(f / 540) % 4]()
          w.frame(1 / 60)
          for (const b of bots) {
            out.jump = Math.max(out.jump, Math.hypot(b.o.pos.x - b.at.x, b.o.pos.z - b.at.z) * 60); b.at = { ...b.o.pos }
            let snap = 0
            b.js.forEach((j, i) => { const v = (j.q - b.q[i]) * 60; if (f > 5) snap = Math.max(snap, Math.abs(v - b.v[i])); b.v[i] = v; b.q[i] = j.q })
            if (b.js.length) out.legFrames++
            if (snap > 14) out.snaps++
            out.worst = Math.max(out.worst, snap)
            for (const l of b.o.legs ?? []) out.off = Math.max(out.off, l.error)
          }
          if (f % 12) continue
          w.scene.updateMatrixWorld(true)
          out.samples++
          let deep = 0
          for (const a of bots) for (const b of bots) if (a !== b && Math.hypot(a.o.pos.x - b.o.pos.x, a.o.pos.z - b.o.pos.z) < 1.9) for (const p of a.parts) for (const q of p.points) {
            const at = q.clone().applyMatrix4(p.o.matrixWorld)
            for (const { o, box } of b.parts) { const l = o.worldToLocal(at.clone()); deep = Math.max(deep, Math.min(l.x - box.min.x, box.max.x - l.x, l.y - box.min.y, box.max.y - l.y, l.z - box.min.z, box.max.z - l.z) * o.getWorldScale(new V()).x) }
          }
          if (deep > 0.05) out.overlaps++
          out.deepest = Math.max(out.deepest, deep)
        }
        return out
      }, seed)
      await s.done()
      return r
    }
    for (const r of await Promise.all([run(3), run(8)])) {
      console.log('   ', JSON.stringify(r, (_, x) => typeof x === 'number' ? +x.toFixed(3) : x))
      assert.ok(r.snaps / r.legFrames < 0.002, `legs do not snap (${r.snaps} of ${r.legFrames} frames)`)
      assert.ok(r.overlaps / r.samples < 0.03, `robots keep out of each other (${r.overlaps} of ${r.samples})`)
      assert.ok(r.jump < 5, `nobody teleports (${r.jump.toFixed(1)})`)
    }
  },
  'the arm moves smoothly and stays out of the blocks': async () => {
    const s = await open(DESKTOP, { path: '/?debug3d&tier=0' })
    // Two minutes of stacking and clearing away, then blocks dropped at random, all faster than real time.
    const r = await s.page.evaluate(() => {
      const w = window.__world, arm = w.arm, half = 0.06, top = 1.36, out = { fastest: 0, inside: 0, tower: 0, error: 0 }
      w.stop()
      const joints = [...arm.model.joints.values()].filter(j => j.name !== 'gripper'), last = joints.map(j => j.q), V = arm.root.position.constructor, parts = []
      arm.model.base.traverse(o => { if (o.isMesh) { const a = o.geometry.attributes.position, step = Math.max(1, Math.floor(a.count / 200)); parts.push([o, Array.from({ length: Math.floor(a.count / step) }, (_, i) => new V().fromBufferAttribute(a, i * step))]) } })
      const run = (seconds, touch) => {
        for (let f = 0; f < seconds * 60; f++) {
          arm.update(1 / 60)
          joints.forEach((j, i) => { out.fastest = Math.max(out.fastest, Math.abs(j.q - last[i]) * 60); last[i] = j.q })
          out.tower = Math.max(out.tower, arm.tower); out.error = Math.max(out.error, arm.ik.error)
          if (!touch || f % 6) continue
          arm.root.updateMatrixWorld(true)
          for (const [o, points] of parts) for (const q of points) {
            const p = q.clone().applyMatrix4(o.matrixWorld).sub(arm.root.position)
            for (const b of arm.blocks) if (!b.held) {
              const x = p.x - b.pos.x, z = p.z - b.pos.z, c = Math.cos(b.yaw), k = Math.sin(b.yaw)
              out.inside = Math.max(out.inside, Math.min(half - Math.abs(x * c - z * k), half - Math.abs(p.y - b.pos.y), half - Math.abs(x * k + z * c)))
            }
          }
        }
      }
      arm.stack()
      run(120, true)
      for (let k = 0; k < 30; k++) { const b = arm.blocks[k % 4]; if (!b.held) { b.pos.set(Math.random() * 1.6 - 0.8, top + 0.3, Math.random() * 0.8 - 0.2); b.yaw = Math.random() * 6; arm.settle(b) } run(2 + Math.random() * 6, false) }
      return out
    })
    assert.equal(r.tower, 4, 'the tower gets finished')
    assert.ok(r.fastest < 6, `no joint snaps (${r.fastest.toFixed(1)} rad/s)`)
    assert.ok(r.inside < 0.01, `the arm stays out of the blocks (${r.inside.toFixed(3)})`)
    assert.ok(r.error < 0.001, 'the hand is where it was asked to be')
    await s.done()
  },
  'cart drives around a box': async () => {
    const s = await open(DESKTOP)
    await s.page.waitForFunction(() => { const c = window.__world.cart; return c.state === 'drive' && c.cursor && c.cursor.done > 1.2 && c.cursor.total - c.cursor.done > 5.5 }, null, { timeout: 40000, polling: 30 })
    const goal = await s.world('w.cart.target'), before = await s.world('w.cart.replans'), p = await s.at('cart')
    await s.page.mouse.click(p.x, p.y)
    await s.page.getByRole('button', { name: 'Put a box in its way' }).click()
    let gap = Infinity, shot = false, stopped = false
    for (let i = 0; i < 190 && !stopped; i++) {
      const v = await s.world('({ gap: Math.min(...w.crates.map(c => Math.hypot(c.pos.x - w.cart.pos.x, c.pos.z - w.cart.pos.z))), docked: w.cart.state === "dock" })')
      gap = Math.min(gap, v.gap)
      if (!shot && i > 6) { shot = true; await s.shot('06-desktop-cart-detour') }
      stopped = v.docked
      await wait(s.page, 130)
    }
    assert.ok(await s.world('w.cart.replans') > before, 'the cart planned again')
    assert.ok(stopped && await s.world('w.cart.target') === goal, 'it still reached its stop')
    assert.ok(gap > 0.75, `it never touched a box (closest ${gap.toFixed(2)})`)
    await s.done()
  },
  'robot vision: Space, layers, imagined futures': async () => {
    const s = await open(DESKTOP)
    await wait(s.page, 800)
    await s.page.keyboard.press('Space')
    await wait(s.page, 3200)
    assert.equal(await s.world('w.vision'), true)
    assert.equal(await s.page.locator('.rw-layers button').count(), 5)
    await s.shot('07-desktop-vision')
    const p = await s.at('experience')
    await s.page.mouse.click(p.x, p.y)
    await wait(s.page, 1250)
    await s.shot('08-desktop-vision-futures')
    const ghost = await s.world('({ on: w.guideGhost.active, ahead: w.guideGhost.ahead, seen: w.guideGhost.group.visible, still: !w.guide.moving })')
    assert.ok(ghost.on && ghost.seen && ghost.still && ghost.ahead > 2, `the ghost runs ahead before the robot moves ${JSON.stringify(ghost)}`)
    await s.page.waitForFunction(() => window.__world.guide.moving, null, { timeout: 5000 })
    await s.page.waitForSelector('.rw-card[data-place=experience]', { timeout: 25000 })
    const end = await s.world('({ d: Math.hypot(w.guide.pos.x - w.guideGhost.end.x, w.guide.pos.z - w.guideGhost.end.z), on: w.guideGhost.active })')
    assert.ok(end.d < 0.4 && !end.on, `the robot ends up where its ghost stood ${JSON.stringify(end)}`)
    await s.page.keyboard.press('Escape')
    await s.page.locator('[data-layer=lidar]').click()
    assert.equal(await s.world('w.layers.lidar'), false)
    await wait(s.page, 100)
    await s.page.keyboard.press('Space')
    await wait(s.page, 700)
    assert.equal(await s.world('w.vision'), false)
    await s.done()
  },
  'phone: tap, pinch, drag, vision': async () => {
    const s = await open(PHONE, { lang: 'zh' })
    await wait(s.page, 1500)
    await s.shot('09-mobile-overview')
    const cdp = await s.page.context().newCDPSession(s.page), before = await s.world('w.rig.goal.dist')
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
    await touch('touchStart', [170, 520], [230, 520])
    for (let i = 1; i <= 8; i++) await touch('touchMove', [170 - i * 7, 520], [230 + i * 7, 520])
    await touch('touchEnd')
    assert.ok(await s.world('w.rig.goal.dist') < before * 0.8, 'pinch zooms in')
    await s.page.locator('.rw-tools button').nth(2).tap()
    await wait(s.page, 1500)
    // A finger on a block moves the block, not the page.
    // By coordinates, like a finger: the test tool may scroll the page to reach a moving label.
    const label = await s.page.locator('[data-label=arm-bench]').boundingBox()
    await s.page.touchscreen.tap(label.x + label.width / 2, label.y + label.height / 2)
    await s.page.waitForSelector('.rw-card[data-place=arm-bench]', { timeout: 20000 })
    await wait(s.page, 2000)
    await s.page.waitForFunction(() => !window.__world.arm.busy, null, { timeout: 45000 })
    await s.shot('10-mobile-arm')
    await still(s, 'bench:0,0')
    const a = await s.at('block:0'), b = await s.at('bench:-0.2,0.0')
    await touch('touchStart', [a.x, a.y])
    for (let i = 1; i <= 8; i++) await touch('touchMove', [a.x + (b.x - a.x) * i / 8, a.y + (b.y - a.y) * i / 8])
    await touch('touchEnd')
    await wait(s.page, 300)
    assert.ok(await s.world('Math.hypot(w.arm.blocks[0].pos.x - w.arm.blocks[0].home.x, w.arm.blocks[0].pos.z - w.arm.blocks[0].home.z) > 0.08 || w.arm.blocks[0].held'), 'the block follows the finger')
    assert.equal(await s.page.evaluate(() => scrollY), 0)
    await s.page.locator('.rw-card .rw-icon').tap()
    await s.page.locator('.rw-tools button').nth(2).tap()
    await still(s, 'projects')
    // A phone shows part of the hall: every station must come into view by swiping, as a visitor would.
    let p
    for (const id of ['awards', 'education', 'blog', 'about', 'papers', 'experience', 'projects']) {
      p = await s.at(id)
      for (let k = 0; k < 8 && (p.x > 330 || p.x < 60); k++) {
        const dx = p.x > 330 ? -22 : 22
        await touch('touchStart', [195, 690])
        for (let i = 1; i <= 6; i++) await touch('touchMove', [195 + dx * i, 690])
        await touch('touchEnd')
        await still(s, id)
        p = await s.at(id)
      }
      assert.ok(p.x >= 60 && p.x <= 330 && p.y > 230 && p.y < 760, `swiping brings ${id} into view (${Math.round(p.x)}, ${Math.round(p.y)})`)
    }
    await s.page.touchscreen.tap(p.x, p.y)
    await s.page.waitForSelector('.rw-card[data-place=projects]', { timeout: 20000 })
    assert.ok((await s.page.locator('.rw-card').innerText()).includes('药物配送机器人'))
    await wait(s.page, 1300)
    await s.shot('11-mobile-card')
    await s.page.locator('.rw-card .rw-icon').tap()
    await s.page.locator('.rw-eye').tap()
    await wait(s.page, 3200)
    await s.shot('12-mobile-vision')
    assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await s.done()
  },
  'reduced motion gets a still page with the same cards': async () => {
    const s = await open({ ...DESKTOP, reducedMotion: 'reduce' }, { ready: false })
    await s.page.waitForSelector('[data-mode=still]')
    await s.page.getByRole('button', { name: 'Papers', exact: true }).click()
    assert.ok((await s.page.locator('.rw-card').innerText()).includes('MCGA'))
    await s.shot('13-still-reduced-motion')
    assert.equal(await s.page.locator('canvas').count(), 0)
    assert.equal(s.requests.some(u => /WorldStage|three/.test(u)), false, 'no 3D code is fetched')
    await s.done()
  },
  'no WebGL falls back': async () => {
    const plain = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu', '--disable-software-rasterizer', '--disable-3d-apis'] })
    const s = await open(PHONE, { ready: false, from: plain })
    await s.page.waitForSelector('[data-mode=still]')
    await s.shot('14-still-no-webgl-mobile')
    await s.done()
    await plain.close()
  },
  'content: MAPF-World stays in the list but not in the lab; languages switch': async () => {
    const s = await open(DESKTOP)
    for (const id of ['papers', 'about', 'blog']) {
      await s.page.locator(`[data-label=${id}]`).click({ force: true }) // labels glide with the camera
      await s.page.getByRole('button', { name: 'Show now' }).click()
      const text = await s.page.locator('.rw-card').innerText()
      assert.equal(/MAPF/i.test(text), false, `${id} must not mention MAPF-World`)
      if (id === 'papers') { assert.ok(text.includes('EnvPilot')); assert.equal(await s.page.locator('.rw-card .rw-item').count(), 6, 'every paper except MAPF-World hangs on the wall') }
      if (id !== 'blog') { await s.page.keyboard.press('Escape'); await wait(s.page, 1500) }
    }
    await s.page.getByRole('button', { name: 'Switch language' }).click()
    assert.ok((await s.page.locator('.rw-card h2').innerText()).includes('博客'))
    assert.ok((await s.page.locator('.rw-name').innerText()).includes('杨湛江'))
    await wait(s.page, 900)
    await s.shot('15-desktop-zh')
    await s.page.keyboard.press('Escape')
    await s.page.locator('.rw-scroll').click()
    await wait(s.page, 1200)
    assert.equal(await s.world('w.stats().running'), false, 'rendering pauses once the lab is off screen')
    await s.shot('16-regular-homepage-below')
    await s.page.evaluate(() => scrollTo(0, 0))
    await wait(s.page, 700)
    assert.equal(await s.world('w.stats().running'), true, 'and resumes when it is back')
    await s.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')) })
    await wait(s.page, 200)
    assert.equal(await s.world('w.stats().running'), false, 'rendering pauses in a hidden tab')
    await s.page.goto(`${origin}/publications`)
    await s.page.waitForSelector('[data-publication-id="mapf-world-ral-2026"]')
    await s.done()
  },
  'the site bar, the hero and the lab share one theme': async () => {
    const s = await open(DESKTOP)
    const look = () => s.page.evaluate(() => ({ theme: document.documentElement.dataset.theme, bar: getComputedStyle(document.querySelector('nav.site-nav')).backgroundColor, page: getComputedStyle(document.body).backgroundColor, night: window.__world.night.now }))
    const light = await look()
    assert.equal(light.theme, 'light', 'light is the default')
    assert.equal(light.bar, light.page)
    assert.equal(light.night, 0)
    await s.page.locator('.rw-eye').click()
    await wait(s.page, 700)
    assert.equal((await look()).bar, 'rgb(8, 9, 10)', 'the bar goes dark with robot vision')
    await s.page.evaluate(() => scrollTo({ top: innerHeight * 1.5, behavior: 'instant' }))
    await wait(s.page, 900)
    assert.equal((await look()).bar, light.bar, 'and comes back over the ordinary page')
    await s.page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
    await s.page.locator('.rw-eye').click()
    await s.page.getByRole('button', { name: 'Toggle color mode' }).click()
    await wait(s.page, 2200)
    const dark = await look()
    assert.equal(dark.theme, 'dark')
    assert.equal(dark.bar, dark.page)
    assert.equal(dark.night, 1, 'the lab is dimmed')
    await s.shot('17-desktop-dark-theme')
    await s.page.reload()
    await s.page.waitForSelector('.rw-ready', { timeout: 20000 })
    assert.equal((await look()).theme, 'dark', 'the choice is remembered')
    await s.done()
  },
  'other pages do not load the 3D chunk': async () => {
    for (const path of ['/publications', '/articles', '/experience', '/projects']) {
      const s = await open(DESKTOP, { path, ready: false })
      await s.page.waitForSelector('nav')
      await wait(s.page, 1200)
      assert.equal(s.requests.some(u => /WorldStage|three/.test(u)), false, `${path} fetched 3D code`)
      await s.done()
    }
  },
}

const only = process.argv.slice(2), failures = []
const queue = Object.entries(scenarios).filter(([name]) => !only.length || only.some(o => name.includes(o)))
// A few at a time keeps the GPU from being the thing under test.
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    try { await job[1](); console.log(`ok    ${job[0]}`) } catch (e) { failures.push(job[0]); console.log(`FAIL  ${job[0]}\n      ${e.message.split('\n').slice(0, 6).join('\n      ')}`) }
  }
}))

if (!only.length) for (const [name, options, throttle] of [['desktop 1440x900 @1x', DESKTOP, 1], ['desktop 1440x900 @2x', { ...DESKTOP, deviceScaleFactor: 2 }, 1], ['phone 390x844 @3x', PHONE, 1], ['phone 390x844 @3x, CPU slowed 4x', PHONE, 4]]) {
  const s = await open(options)
  if (throttle > 1) await (await s.page.context().newCDPSession(s.page)).send('Emulation.setCPUThrottlingRate', { rate: throttle })
  const read = async () => { await s.world('w.resetStats()'); await wait(s.page, 2500); const v = await s.world('w.stats()'); return `${v.fps.toFixed(1)} fps (p95 ${v.p95ms.toFixed(1)} ms, script ${v.cpuMs.toFixed(2)} ms, tier ${v.tier}, dpr ${v.dpr})` }
  await wait(s.page, 800)
  const normal = await read()
  await s.world('w.setVision(true)')
  await wait(s.page, 1800)
  console.log(`fps   ${name}: ${normal}; robot vision ${await read()}`)
  await s.done()
}
await browser.close()
if (failures.length) { console.log(`${failures.length} failed`); process.exit(1) }
