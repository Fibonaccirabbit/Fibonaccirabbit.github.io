// Runs the robot lab. No React and no site content in here: the page passes in
// place ids and listens to events.
import * as THREE from 'three'
import { angleDiff, clamp, damp, dist2, dropTwins, flatTwin, lerp, Kit, materials, SIGNAL, visionUniforms, type P2 } from './kit'
import { BOARD, heightAt, NavGrid, PathCursor, pathLength, type PlanOptions, type Solid, solidDistance } from './nav'
import { ArmBench, BENCH, type Block } from './arm'
import { Ball, BALL_R, GOAL, inGoal, speedFor } from './ball'
import { Inset, Post } from './post'
import { Rig } from './rig'
import { STYLES } from './stations'
import type { Sheet } from './sheets'
import { buildLab, CENTER, HALL, HALL_NIGHT, PLATFORM_TOUR, tote, type LabPlace, type PlacedStation } from './lab'
import { Duck } from './robots/duck'
import { Go2, type Trick } from './robots/go2'
import { armPaint, labEnvironment, robotPaint } from './robots/look'
import { RobotModel } from './robots/model'
import { KICK, LOOK_CAMERA, RP1 } from './robots/rp1'
import { Stretch, type Circle } from './robots/stretch'
import { ArmGhost, detail, dotScale, EdgeQueue, LAYERS, Lines, Rollout, Trail, type Layer } from './vision'

export type Speaker = 'guide' | 'cart'
export type WorldEvent =
  | { type: 'ready' }
  | { type: 'say'; who: Speaker; key: string | null; place?: string }
  | { type: 'going'; place: string }
  | { type: 'arrive'; place: string }
  | { type: 'hover'; place: string | null }
  | { type: 'tap'; what: 'cart' | 'dog' | 'duck' | 'guide' | 'ground' | 'ball' }
  | { type: 'goal'; count: number }
  | { type: 'placed'; count: number }
  | { type: 'crates'; away: number }
  | { type: 'close'; on: boolean }
  | { type: 'lost' }
type Script = Generator<undefined, void, number>
type Target = { kind: 'place'; id: string } | { kind: 'arm' } | { kind: 'guide' } | { kind: 'dog' } | { kind: 'duck' } | { kind: 'cart' } | { kind: 'ground'; p: P2 } | { kind: 'block'; b: Block } | { kind: 'crate'; c: Crate } | { kind: 'ball' }
type Drag = Extract<Target, { kind: 'block' | 'crate' | 'ball' }>
interface Crate { mesh: THREE.Group; pos: THREE.Vector3; home: P2; held: boolean; dragged: boolean; since: number; vy: number; slip: THREE.Vector3 }

/** Destination id of the workbench; the page treats it like any other place. */
export const ARM_PLACE = 'arm-bench'
const CRATE = 0.56, CRATE_R = 0.4
const CRATE_HOMES: P2[] = [{ x: 4.6, z: 0.75 }, { x: 5.35, z: 0.95 }, { x: 4.95, z: 1.6 }]

const TIERS = [
  { dpr: 1.2, pixels: 1.1e6, shadow: 1024, occlusion: false, strobes: 1, edges: false },
  { dpr: 1.6, pixels: 2.2e6, shadow: 2048, occlusion: false, strobes: 2, edges: true },
  { dpr: 2, pixels: 3.4e6, shadow: 2048, occlusion: true, strobes: 4, edges: true },
]
/** Resolution goes down in these steps before a whole quality tier is given up. */
const SCALES = [1, 0.86, 0.74]
/** Screens faster than about 105 Hz draw every other refresh. */
const MIN_FRAME = 9.5

const NOWHERE = new THREE.Vector3(), _p = new THREE.Vector3()
const NIGHT = new THREE.Color('#08090a')

export class World {
  readonly canvas: HTMLCanvasElement
  readonly rig = new Rig()
  readonly guide: RP1
  readonly dog: Go2
  readonly duck: Duck
  readonly cart: Stretch
  readonly arm: ArmBench
  readonly ball: Ball
  readonly crates: Crate[] = []
  goals = 0
  vision = false
  layers: Record<Layer, boolean> = Object.fromEntries(LAYERS.map(l => [l, true])) as Record<Layer, boolean>
  tier: number
  /** Element framing the head-camera inset; null hides it. */
  pip: HTMLElement | null = null
  detectionNames: Record<string, string> = {}
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private post: Post | null = null
  private inset = new Inset()
  private scale = 0
  /** Unlit materials are in place: robot vision covers everything. */
  private flat = false
  private sun = new THREE.DirectionalLight('#fff3df', 2.75)
  private rim = new THREE.DirectionalLight('#a9c8ff', 0.7)
  private lamps: THREE.SpotLight[] = []
  private sky: THREE.MeshStandardMaterial
  private night = { goal: 0, now: -1 }
  private nav: NavGrid
  private solids: Solid[]
  private stations: PlacedStation[]
  private lines = new Lines(1200)
  private planLine = new Trail(SIGNAL, 0.075)
  private cartLine = new Trail('#d9d9d5', 0.06)
  private ballLine = new Trail(SIGNAL, 0.07)
  /** Routes that were considered and dropped. */
  private others = [0, 1, 2].map(() => new Trail('#b9b9b5', 0.055))
  private othersT = 9
  private edges = new EdgeQueue()
  private guideGhost: Rollout<RP1>
  private dogGhost: Rollout<Go2>
  private armGhost: ArmGhost
  private ring: THREE.Mesh
  private headCam = new THREE.PerspectiveCamera(74, 1.6, 0.12, 60)
  private anchors = new Map<string, HTMLElement>()
  private raf = 0
  private last = 0
  private time = 0
  private running = false
  private size = { w: 1, h: 1 }
  private script: Script
  private current: string | null = null
  private carried: Crate | null = null
  private dogTimer = 0
  private dogIdle = 0
  private visionT = 0
  private hover: Target | null = null
  private pointers = new Map<number, { x: number; y: number }>()
  private twist = 0
  private press: { x: number; y: number; t: number; moved: boolean; id: number } | null = null
  private drag: { target: Drag; id: number } | null = null
  private pinch = 0
  private frames: number[] = []
  private cpu: number[] = []
  private slow = 0
  private grace = 2.5
  private smooth = 0
  private rose = false
  private mayRise = true
  private topTier: number
  private expanded = false
  private cleanup: (() => void)[] = []
  private env: THREE.Texture
  private forcedTier = false

  /** Loads the five robot models, then builds the scene around them. */
  static async create(container: HTMLElement, places: LabPlace[], emit: (e: WorldEvent) => void, tier?: number) {
    const load = (name: string, paint = robotPaint) => RobotModel.load(`${import.meta.env.BASE_URL}media/world/robots/${name}`, paint)
    const [rp1, duck, go2, stretch, so101] = await Promise.all([load('rp1'), load('duck'), load('go2'), load('stretch'), load('so101', armPaint)])
    return new World(container, places, emit, { rp1, duck, go2, stretch, so101 }, tier)
  }
  private constructor(private container: HTMLElement, places: LabPlace[], private emit: (e: WorldEvent) => void, robots: Record<'rp1' | 'duck' | 'go2' | 'stretch' | 'so101', RobotModel>, tier?: number) {
    this.guide = new RP1(robots.rp1)
    this.dog = new Go2(robots.go2)
    this.duck = new Duck(robots.duck)
    this.cart = new Stretch(robots.stretch)
    this.arm = new ArmBench(robots.so101)
    const small = matchMedia('(pointer: coarse)').matches || container.clientWidth < 760
    // Desktops draw into an antialiased target of their own; doing it again on the canvas would be wasted.
    this.offscreen = (tier ?? (small ? 1 : 2)) === 2
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.offscreen, powerPreference: 'high-performance' })
    this.canvas = this.renderer.domElement
    const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
    this.forcedTier = tier !== undefined
    this.tier = tier ?? (/swiftshader|llvmpipe|software/i.test(gpu) ? 0 : small ? 1 : 2)
    this.gpu = gpu
    this.topTier = this.tier
    Object.assign(this.canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'pan-y', outline: 'none' })
    this.canvas.setAttribute('aria-hidden', 'true')
    container.appendChild(this.canvas)
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    visionUniforms.uVOn.value = 0
    visionUniforms.uVRadius.value = 0

    // Light: rows of LED tubes as image-based light, one soft key for shadows, cool rim.
    this.env = labEnvironment(this.renderer)
    this.scene.environment = this.env
    this.scene.environmentIntensity = 0.52
    this.scene.background = new THREE.Color(HALL)
    this.scene.fog = new THREE.Fog(HALL, 46, 88)
    this.rim.position.set(14, 9, -6)
    this.scene.add(this.rim)
    // Evening lamps over the test mat, the arm bench, the platform and the racks; off by day.
    for (const [x, z, y, angle] of [[CENTER.x, CENTER.z, 0, 0.5], [BENCH.x, BENCH.z, BENCH.top, 0.36], [-7.2, -5.6, 1, 0.5], [6.6, -6.6, 1, 0.5], [-11.2, 3, 1, 0.5]]) {
      const l = new THREE.SpotLight('#ffdcae', 0, 16, angle, 0.85, 1.6)
      l.position.set(x, 9, z + 1.2)
      l.target.position.set(x, y, z)
      l.visible = false
      this.lamps.push(l)
      this.scene.add(l, l.target)
    }
    this.sun.position.set(6, 22, 11)
    this.sun.castShadow = true
    Object.assign(this.sun.shadow.camera, { left: -16, right: 16, top: 12, bottom: -12, near: 4, far: 48 })
    this.sun.shadow.bias = -0.0002
    this.sun.shadow.normalBias = 0.012
    this.sun.shadow.radius = 3
    this.scene.add(this.sun)

    const root = new THREE.Group()
    this.scene.add(root)
    const lab = buildLab(root, places)
    this.solids = lab.solids
    this.setSheets = places => { lab.setSheets(places); if (this.flat) this.setFlat(true) }
    this.dusk = lab.dusk
    this.sky = lab.sky
    this.stations = lab.stations
    this.nav = new NavGrid(this.solids)
    root.add(this.guide.model.root, this.dog.model.root, this.duck.model.root, this.cart.model.root, this.arm.root, ...this.cart.parcels.map(p => p.mesh))

    for (const home of CRATE_HOMES) {
      const mesh = tote(new Kit(), 0, 0, 0, CRATE + 0.06, CRATE, CRATE).build()
      root.add(mesh)
      this.crates.push({ mesh, home, pos: new THREE.Vector3(home.x, CRATE / 2, home.z), held: false, dragged: false, since: 0, vy: 0, slip: new THREE.Vector3() })
    }

    this.ball = new Ball(this.solids)
    this.ball.place({ x: CENTER.x + 0.5, z: CENTER.z + 1.1 })

    // Robot vision.
    const t = TIERS[this.tier], edges = t.edges ? this.edges : null, plain = () => new THREE.MeshBasicMaterial()
    this.guide.teleport({ x: 0, z: 0 }, 0)
    this.guideGhost = new Rollout(this.guide, new RP1(this.guide.model.ghost(plain())), t.strobes, (g, dt) => g.update(dt, NOWHERE), edges)
    this.dogGhost = new Rollout(this.dog, new Go2(this.dog.model.ghost(plain())), Math.min(2, t.strobes), (g, dt) => g.update(dt, 3), edges)
    this.armGhost = new ArmGhost(this.arm, t.strobes, edges)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.34, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }))
    this.ring.renderOrder = 4
    root.add(this.ball.mesh, this.lines.mesh, this.planLine.points, this.cartLine.points, this.ballLine.points, ...this.others.map(o => o.points), this.guideGhost.group, this.dogGhost.group, this.armGhost.group, this.ring)

    this.guide.teleport({ x: CENTER.x + 0.1, z: CENTER.z + 0.2 }, 0.6)
    this.dog.teleport({ x: CENTER.x - 1.35, z: CENTER.z + 0.5 }, 0.9)
    this.duck.teleport({ x: CENTER.x + 1.5, z: CENTER.z + 1.2 }, 0.2)
    this.arm.onTower = () => { this.towerAt = this.time }
    this.arm.onPlaced = () => this.emit({ type: 'placed', count: this.arm.placed })
    this.cart.onReplan = why => { this.say('cart', why === 'box' ? 'detour' : 'yield'); this.planFlash = 3.5 }
    this.script = this.autonomous(true)
    for (const m of [this.guide.model, this.dog.model, this.duck.model, this.cart.model, this.arm.model]) m.onFine = () => { if (this.flat) this.setFlat(true) }
    this.applyTier()
    this.listen()
    this.resize()
    this.rig.overview(true)
  }
  readonly gpu: string
  /** Replaces the text on screens and posters, for a language switch. */
  readonly setSheets: (places: { id: string; sheets: Sheet[] }[]) => void
  private dusk: THREE.MeshBasicMaterial
  private planFlash = 0
  private towerAt = -1
  private near = false

  private offscreen: boolean

  // ── Quality ──
  /** Once robot vision covers everything, swap to unlit materials and let the shadows rest. */
  private setFlat(on: boolean) {
    this.flat = on
    this.renderer.shadowMap.autoUpdate = !on
    this.scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      const lit = (o.userData.lit ?? o.material) as THREE.Material, twin = Array.isArray(lit) ? null : flatTwin(lit)
      if (!twin) return
      if (on) { o.userData.lit = lit; o.material = twin } else if (o.userData.lit) { o.material = lit; delete o.userData.lit }
    })
  }
  /** Compile what the first look at robot vision or at the evening needs, without stopping the scene. */
  private async prepare() {
    const r = this.renderer, cam = this.rig.camera, lamps = this.lamps, was = lamps[0].visible
    this.setFlat(true)
    const a = r.compileAsync(this.scene, cam)
    this.setFlat(this.visionT >= 1)
    await a.catch(() => undefined)
    lamps.forEach(l => { l.visible = !was })
    const b = r.compileAsync(this.scene, cam)
    lamps.forEach(l => { l.visible = was })
    await b.catch(() => undefined)
  }
  /** Fine meshes for robots that are large on screen, light ones for the rest. */
  private updateDetail() {
    const cam = this.rig.camera, k = this.size.h / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)))
    for (const [m, tall] of [[this.guide.model, 2.1], [this.dog.model, 1.1], [this.duck.model, 0.9], [this.cart.model, 2.7], [this.arm.model, 0.8]] as const) {
      m.level(tall * k / m.root.getWorldPosition(_p).distanceTo(cam.position))
    }
  }
  private applyTier() {
    const t = TIERS[this.tier]
    if (this.sun.shadow.mapSize.x !== t.shadow) { this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(t.shadow, t.shadow) }
    this.post?.dispose()
    this.post = this.offscreen ? new Post(t.occlusion) : null
    this.resize()
  }
  private adapt(ms: number) {
    this.frames.push(ms)
    if (this.frames.length > 240) this.frames.shift()
    if (this.grace > 0) { this.grace -= ms / 1000; return }
    // The aim is 60 fps: fills up when more than about 7% of the frames come late.
    this.slow = clamp(this.slow + (ms > 21 ? ms : -ms * 0.15) / 1000, 0, 3)
    if (this.forcedTier) return
    this.smooth = ms > 21 ? Math.max(0, this.smooth - 0.5) : this.smooth + ms / 1000
    if (this.smooth > 12 && this.mayRise && (this.scale > 0 || this.tier < this.topTier)) {
      // It may have been a passing load: climb back, but only until it gets slow again.
      this.smooth = 0
      this.rose = true
      this.grace = 1.5
      if (this.scale > 0) { this.scale--; this.resize() } else { this.tier++; this.scale = SCALES.length - 1; this.applyTier() }
      return
    }
    if (this.slow < 1.2) return
    if (this.rose) this.mayRise = false
    this.slow = this.smooth = 0
    this.grace = 1.5
    if (this.scale < SCALES.length - 1) { this.scale++; this.resize() } else if (this.tier > 0) { this.tier--; this.scale = 0; this.applyTier() }
  }
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight
    if (!w || !h) return
    this.size = { w, h }
    const t = TIERS[this.tier]
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, t.dpr, Math.sqrt(t.pixels / (w * h))) * SCALES[this.scale])
    this.renderer.setSize(w, h, false)
    const pr = this.renderer.getPixelRatio()
    this.post?.setSize(w, h, pr)
    visionUniforms.uVPx.value = pr * (w < 760 ? 0.85 : 1)
    dotScale.value = h * pr / (2 * Math.tan(THREE.MathUtils.degToRad(this.rig.camera.fov / 2)))
    this.rig.resize(w, h)
    if (!this.running) this.frame(0)
  }

  // ── Lifecycle ──
  async warmUp() {
    await this.renderer.compileAsync(this.scene, this.rig.camera).catch(() => undefined)
    this.frame(0.016)
    this.emit({ type: 'ready' })
    setTimeout(() => { if (!this.gone) void this.prepare() }, 600)
  }
  private gone = false
  start() {
    if (this.running) return
    this.running = true
    this.last = performance.now()
    this.grace = Math.max(this.grace, 1)
    const loop = (now: number) => {
      if (!this.running) return
      this.raf = requestAnimationFrame(loop)
      const ms = now - this.last
      if (ms < MIN_FRAME) return
      this.last = now
      if (ms > 0 && ms < 400) this.adapt(ms)
      const t0 = performance.now()
      this.frame(clamp(ms / 1000, 0, 0.05))
      this.cpu.push(performance.now() - t0)
      if (this.cpu.length > 240) this.cpu.shift()
    }
    this.raf = requestAnimationFrame(loop)
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf) }
  dispose() {
    this.gone = true
    this.stop()
    if (this.flat) this.setFlat(false)
    dropTwins()
    this.inset.dispose()
    this.cleanup.forEach(f => f())
    this.scene.traverse(o => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      if (m.material && !Object.values(materials).includes(m.material as THREE.MeshStandardMaterial)) (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => x.dispose())
    })
    Object.values(materials).forEach(m => m.dispose())
    this.post?.dispose()
    this.env.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }

  // ── Public controls ──
  setAnchor(id: string, el: HTMLElement | null) { if (el) this.anchors.set(id, el); else this.anchors.delete(id) }
  setExpanded(on: boolean) { this.expanded = on; this.canvas.style.touchAction = on ? 'none' : 'pan-y' }
  setVision(on: boolean) { this.vision = on }
  /** Dark theme: evening in the lab. */
  setNight(on: boolean, jump = false) { this.night.goal = on ? 1 : 0; if (jump) this.night.now = -1 }
  /** Give the guide a goal; it plans and walks there by itself. */
  visit(place: string) { this.current = place; this.command(this.visiting(place)) }
  /** Skip the walk: show the place now, the guide keeps coming. */
  reveal(place: string) { this.focusPlace(place) }
  leave() {
    this.current = null
    this.rig.overview()
    this.command(this.autonomous(false))
  }
  overview() { this.rig.overview() }
  zoom(f: number) { this.rig.zoom(f) }
  /** Ask the arm for a tower. */
  stack() { this.arm.stack() }
  trick() { const all: Trick[] = ['paw', 'bow', 'spin', 'jump']; this.lastTrick = all[(all.indexOf(this.lastTrick) + 1) % 4]; this.dog.play(this.lastTrick) }
  private lastTrick: Trick = 'jump'
  /** Drop one of the crates right in front of the rover. */
  blockCart() {
    const c = this.crates.filter(x => !x.held && !x.dragged).sort((a, b) => dist2({ x: b.pos.x, z: b.pos.z }, this.cart.pos) - dist2({ x: a.pos.x, z: a.pos.z }, this.cart.pos))[0]
    if (!c) return
    const cur = this.cart.cursor, p = cur && cur.total - cur.done > 3.2 ? cur.at(cur.done + 2.1) : { x: this.cart.pos.x + Math.sin(this.cart.yaw) * 2.1, z: this.cart.pos.z + Math.cos(this.cart.yaw) * 2.1 }
    this.dropCrate(c, p, 2.2)
  }
  private say(who: Speaker, key: string | null, place?: string) { this.emit({ type: 'say', who, key, place }) }

  // ── Guide behaviour ──
  private command(s: Script) {
    this.guide.gesture = 'none'
    this.guide.crouch = 0
    this.guide.look = null
    this.guide.follow(null)
    this.guide.turnTo = null
    this.party = 0
    this.lane = []
    this.guideGhost.cancel()
    if (this.carried) { const c = this.carried; c.held = false; this.carried = null; this.dropCrate(c, { x: c.pos.x, z: c.pos.z }, c.pos.y) }
    this.script = s
  }
  private legOptions(ignore?: Crate): PlanOptions {
    const extra: Circle[] = this.crates.filter(c => c !== ignore && !c.held && !c.dragged).map(c => ({ x: c.pos.x, z: c.pos.z, r: CRATE_R }))
    if (this.cart.speed < 0.15) extra.push({ ...this.cart.pos, r: 0.62 })
    if (!this.duck.moving || this.duck.hold) extra.push({ ...this.duck.pos, r: 0.28 })
    if (this.ball.speed < 0.2 && !this.ball.dragged) extra.push({ x: this.ball.pos.x, z: this.ball.pos.z, r: 0.14 })
    return { radius: 0.42, kind: 'legs', extra }
  }
  private *wait(s: number): Script { while (s > 0) s -= yield undefined }
  private *face(yaw: number): Script { this.guide.turnTo = yaw; let t = 0; while (this.guide.turnTo !== null && t < 2) t += yield undefined }
  private yawTo(p: P2) { return Math.atan2(p.x - this.guide.pos.x, p.z - this.guide.pos.z) }

  private *walk(to: P2, speed: number, ignore?: Crate): Generator<undefined, boolean, number> {
    const g = this.guide
    for (let tries = 0; tries < 6; tries++) {
      const o = this.legOptions(ignore), still = Math.hypot(this.dog.vel.x, this.dog.vel.z) < 0.2, dog = still ? this.outline('dog', 0).map(c => ({ ...c, r: 0.28 })) : []
      // Round the dog if there is room, otherwise it has to get up.
      const path = this.nav.plan(g.pos, to, { ...o, radius: 0.52, extra: [...(o.extra ?? []), ...dog] }) ?? this.nav.plan(g.pos, to, { ...o, radius: 0.52 }) ?? this.nav.plan(g.pos, to, o)
      if (!path) { this.say('guide', 'blocked'); yield* this.wait(1.5); return false }
      if (dist2(g.pos, path[path.length - 1]) < 0.15) return true
      g.maxSpeed = speed
      g.follow(path)
      let check = 0, replan = false
      while (g.moving && !replan) {
        check += yield undefined
        if (check > 0.35 && g.cursor) {
          check = 0
          // The world changed: is the next stretch still free?
          const o = this.legOptions(ignore), ahead = g.cursor.rest(g.cursor.done + 0.3, 0.2).slice(0, 14)
          replan = Boolean(o.extra?.some(e => dist2(e, to) > e.r + 0.3 && ahead.some(p => dist2(p, e) < e.r + 0.18)))
        }
      }
      if (!replan) return true
    }
    return false
  }

  private *imagine(to: P2): Script {
    // Four really planned alternatives: push each route away from the previous one.
    const paths: P2[][] = [], avoid: NonNullable<PlanOptions['avoid']> = []
    for (let i = 0; i < 4; i++) {
      const p = this.nav.plan(this.guide.pos, to, { ...this.legOptions(), avoid: [...avoid] })
      if (!p || p.length < 2) break
      paths.push(p)
      for (const f of [0.3, 0.5, 0.7]) { const q = p[Math.floor((p.length - 1) * f)]; avoid.push({ ...q, r: 2.1, w: 5 }) }
    }
    if (!paths.length) return
    const best = paths.map(pathLength).reduce((b, l, i, all) => (l < all[b] ? i : b), 0)
    this.others.forEach(o => o.route(null))
    paths.filter((_, i) => i !== best).forEach((p, i) => this.others[i].route(new PathCursor(p), 0.2))
    this.othersT = 0
    this.guide.maxSpeed = 1.9
    this.guideGhost.start(paths[best])
    this.say('guide', 'imagining')
    yield* this.wait(2)
    this.guide.gesture = 'none'
  }

  private door(place: string): { stand: P2; look: P2; top: number } {
    if (place === ARM_PLACE) return { stand: { x: BENCH.x - BENCH.w / 2 - 0.85, z: BENCH.z + 0.1 }, look: { x: BENCH.x, z: BENCH.z }, top: BENCH.top }
    const b = this.stations.find(x => x.id === place)
    return b ? { stand: b.plot.door, look: b.plot, top: b.top } : { stand: CENTER, look: CENTER, top: 1 }
  }
  private focusPlace(place: string) {
    const d = this.door(place), arm = place === ARM_PLACE
    if (arm) this.rig.focus(new THREE.Vector3(BENCH.x, BENCH.top + 0.3, BENCH.z), 6.6, true, 0.92, 0.42)
    else this.rig.focus(new THREE.Vector3(d.look.x + (d.stand.x - d.look.x) * 0.42, heightAt(d.look.x, d.look.z) + 1.45, d.look.z + (d.stand.z - d.look.z) * 0.42), 13, true, Math.atan2(d.stand.x - d.look.x, d.stand.z - d.look.z) * 0.56 + 0.3, 0.26)
  }

  private *visiting(place: string): Script {
    const g = this.guide, d = this.door(place)
    this.emit({ type: 'going', place })
    g.look = LOOK_CAMERA
    if (this.rig.mode !== 'free') this.rig.mode = 'follow'
    if (this.vision && this.layers.futures) yield* this.imagine(d.stand)
    else { this.say('guide', 'going', place); yield* this.wait(0.45) }
    this.say('guide', 'going', place)
    g.look = null
    const ok = yield* this.walk(d.stand, 1.95)
    const cam = this.rig.camera.position
    // Stand half towards the visitor, half towards the thing being introduced.
    const toCam = Math.atan2(cam.x - g.pos.x, cam.z - g.pos.z)
    yield* this.face(toCam + 0.25)
    g.look = LOOK_CAMERA
    g.gesture = 'present'
    if (ok) this.say('guide', 'here', place)
    this.focusPlace(place)
    this.emit({ type: 'arrive', place })
    yield* this.wait(3.5)
    if (place === ARM_PLACE) { g.gesture = 'none'; yield* this.face(this.yawTo(BENCH)); g.look = new THREE.Vector3(BENCH.x, 1.3, BENCH.z) } else g.gesture = 'none'
    while (this.current === place) yield undefined
    yield* this.autonomous(false)
  }

  private *autonomous(first: boolean): Script {
    const g = this.guide, cam = () => Math.atan2(this.rig.camera.position.x - g.pos.x, this.rig.camera.position.z - g.pos.z)
    if (first) {
      yield* this.wait(0.7)
      yield* this.face(cam())
      g.look = LOOK_CAMERA
      g.gesture = 'wave'
      this.say('guide', 'hello')
      yield* this.wait(3.2)
      g.gesture = 'none'
      yield* this.wait(2.2)
      this.say('guide', null)
    } else yield* this.wait(1.2)
    g.look = null
    for (let i = first ? 0 : Math.floor(Math.random() * 5); ; i++) {
      g.look = null
      const stray = this.crates.find(c => !c.held && !c.dragged && dist2({ x: c.pos.x, z: c.pos.z }, c.home) > 0.7 && this.time - c.since > 24)
      if (stray) { yield* this.tidy(stray); continue }
      switch (i % 5) {
        case 0: case 3:
          // Shots at the goal; the quadruped brings the ball back.
          for (let shot = 0; shot < 2; shot++) {
            if (!(yield* this.untilBallIsBack())) break
            const goal = shot % 2 === 0
            yield* this.shoot(goal ? { x: GOAL.x - 0.4, z: GOAL.z + (Math.random() - 0.5) * 1.1 } : { x: 7.2 + Math.random(), z: 2.4 + Math.random() * 1.4 })
          }
          break
        case 1: {
          // Everybody dances on the mat.
          if (!(yield* this.walk({ x: CENTER.x, z: CENTER.z }, 1.4))) break
          yield* this.face(cam())
          this.say('guide', 'dance')
          this.party = 7.5
          g.gesture = 'dance'; g.look = null
          yield* this.wait(7.5)
          this.party = 0
          this.say('guide', null)
          break
        }
        case 2:
          // Stairs up, ramp down, the quadruped behind.
          for (const p of PLATFORM_TOUR) if (!(yield* this.walk(p, 1.3))) break
          yield* this.wait(0.5)
          break
        default:
          // Ask the arm for a tower and watch it.
          if (!(yield* this.walk({ x: BENCH.x - BENCH.w / 2 - 0.85, z: BENCH.z + 0.2 }, 1.3))) break
          yield* this.face(this.yawTo(BENCH))
          g.gesture = 'inspect'; g.look = new THREE.Vector3(BENCH.x, 1.3, BENCH.z)
          if (this.arm.tower < 4) this.arm.stack()
          for (let t = 0, seen = this.time; t < 34 && this.towerAt < seen;) t += yield undefined
          if (this.time - this.towerAt < 1) { this.say('guide', 'tower'); g.gesture = 'cheer'; yield* this.wait(2.4); this.say('guide', null) }
      }
      g.gesture = 'none'
      g.crouch = 0
      yield* this.wait(1.4)
    }
  }

  /** Everybody on the mat dances until this runs out. */
  private party = 0
  private *untilBallIsBack(): Generator<undefined, boolean, number> {
    const g = this.guide
    for (let t = 0; t < 30; t += yield undefined) {
      g.look = this.ball.pos
      if (!this.ball.dragged && this.ball.speed < 0.15 && dist2(this.ball.pos, CENTER) < 3) { g.look = null; return true }
    }
    g.look = null
    return false
  }
  /** Floor in front of a shot that is about to be taken; the others leave it. */
  private lane: Circle[] = []
  /** Walk up behind the ball, line up, and kick it so that it would stop at `to`. */
  private *shoot(to: P2): Script { try { yield* this.lineUp(to) } finally { this.lane = [] } }
  private *lineUp(to: P2): Script {
    const g = this.guide, b = this.ball
    for (let tries = 0; tries < 5; tries++) {
      const yaw = Math.atan2(to.x - b.pos.x, to.z - b.pos.z), f = { x: Math.sin(yaw), z: Math.cos(yaw) }, was = { x: b.pos.x, z: b.pos.z }
      const stand = { x: was.x - f.x * 0.68 + f.z * 0.2, z: was.z - f.z * 0.68 - f.x * 0.2 }
      this.lane = [0.5, 1.1, 1.7, 2.3, 2.9].map(k => ({ x: was.x + f.x * k, z: was.z + f.z * k, r: 0.4 }))
      if (!(yield* this.walk(stand, 1.4))) return
      yield* this.face(yaw)
      if (b.dragged) return
      // Somebody moved it meanwhile: line up again.
      if (dist2(b.pos, was) > 0.15 || dist2(g.pos, stand) > 0.15) continue
      g.look = null
      b.aim(yaw, speedFor(dist2(b.pos, to) + 0.3))
      yield* this.wait(this.vision ? 0.9 : 0.35)
      const clear = () => this.lane.every(c => dist2(c, this.dog.pos) > 0.85 && dist2(c, this.duck.pos) > 0.6)
      for (let t = 0; t < 2.5 && !clear();) t += yield undefined
      if (!clear() && tries < 4) continue
      g.kick()
      // The ball leaves when the foot reaches it.
      let struck = 0
      while (struck < KICK.hit && !(struck > 0.4 && dist2(g.toe, b.pos) < BALL_R + 0.03)) struck += yield undefined
      if (dist2(b.pos, was) < 0.35 && !b.dragged) b.hit(yaw, speedFor(dist2(b.pos, to) + 0.3), 0.6)
      this.lane = []
      yield* this.wait(KICK.time - struck + 0.2)
      const n = this.goals
      g.look = b.pos
      for (let t = 0; t < 4 && b.speed > 0.3 && this.goals === n;) t += yield undefined
      if (this.goals > n) { this.say('guide', 'goal'); g.gesture = 'cheer'; g.look = LOOK_CAMERA; yield* this.wait(2.2); this.say('guide', null) }
      g.gesture = 'none'; g.look = null
      return
    }
  }

  // ── Ball ──
  private inside = false
  private chase: { state: 'run' | 'push'; t: number; dir: number } | null = null
  private updateBall(dt: number) {
    const b = this.ball, body = (o: { pos: P2; vel: P2 }, r: number) => ({ ...o.pos, y: heightAt(o.pos.x, o.pos.z) + 0.2, r, vx: o.vel.x, vz: o.vel.z }), c = this.cart
    const d = this.dog, half = (k: number) => { const q = body(d, 0.26); return { ...q, x: q.x + Math.sin(d.yaw) * 0.36 * k, z: q.z + Math.cos(d.yaw) * 0.36 * k } }
    b.update(dt, [body(this.guide, 0.27), half(1), half(-1), body(this.duck, 0.22), { ...c.pos, y: 0.2, r: 0.42, vx: Math.sin(c.yaw) * c.speed, vz: Math.cos(c.yaw) * c.speed }])
    const now = inGoal(b.pos)
    if (now && !this.inside && !b.dragged) { this.goals++; this.emit({ type: 'goal', count: this.goals }) }
    this.inside = now
  }
  private stuck = 0
  private pushedAt: P2 = { x: 99, z: 99 }
  /** The quadruped fetches a ball that left the mat: gets behind it and noses it home. */
  private fetchBall(dt: number): boolean {
    const d = this.dog, b = this.ball, far = dist2(b.pos, CENTER)
    if (this.current !== null || this.party > 0 || b.dragged || d.trick || (!this.chase && far < (this.lane.length ? 3 : 2.6))) { this.chase = null; return false }
    // Close enough, or the guide has taken over.
    if ((far < 1.6 || (this.lane.length && far < 3)) && b.speed < 1) { this.chase = null; d.follow(null); return false }
    const c = this.chase ??= { state: 'run', t: 0, dir: 0 }
    c.t -= dt
    d.sit = false
    if (c.state === 'run') {
      if (c.t <= 0) {
        c.t = 0.4
        const at = b.speed > 0.4 && b.path.length ? b.rest : b.pos, home = Math.atan2(CENTER.x - at.x, CENTER.z - at.z)
        // Deep in the goal the only way out is through its mouth.
        c.dir = inGoal(at) ? Math.PI / 2 : home
        const spot = { x: at.x - Math.sin(c.dir) * 0.95, z: at.z - Math.cos(c.dir) * 0.95 }, o = { ...this.legOptions(), radius: 0.36 }
        const p = this.nav.plan(d.pos, this.nav.free(spot, o) ? spot : at, { ...o, extra: [...(o.extra ?? []), ...this.outline('duck', 0), ...this.outline('guide', 0), { x: at.x, z: at.z, r: this.nav.free(spot, o) ? 0.25 : 0 }] })
        d.follow(p)
        if (p && this.vision && this.layers.futures && !this.dogGhost.active && pathLength(p) > 2.5) this.dogGhost.start(p)
      }
      const l = dist2(d.pos, b.pos)
      if (b.speed < 0.5 && (l < 1.05 || !d.cursor) && l < 2.6) { c.state = 'push'; c.t = 1.4 }
    } else {
      // Turn to the ball, step in and hit it with the nose.
      const to = Math.atan2(b.pos.x - d.pos.x, b.pos.z - d.pos.z), l = dist2(d.pos, b.pos)
      d.follow([{ ...d.pos }, { x: b.pos.x + Math.sin(to) * 0.3, z: b.pos.z + Math.cos(to) * 0.3 }])
      if ((l < 0.82 && Math.abs(angleDiff(d.yaw, to)) < 0.5) || c.t <= 0) {
        if (l < 2) {
          // Same corner again: try other angles and scoop it up harder each time.
          this.stuck = dist2(b.pos, this.pushedAt) < 1.2 ? Math.min(this.stuck + 1, 5) : 0
          this.pushedAt = { x: b.pos.x, z: b.pos.z }
          const h = Math.atan2(CENTER.x - b.pos.x, CENTER.z - b.pos.z) + (Math.random() - 0.5) * this.stuck * 0.6
          b.hit(inGoal(b.pos) ? Math.PI / 2 : h, inGoal(b.pos) ? speedFor(2.2) : speedFor(Math.min(far, 7)), 0.8 + this.stuck * 1.3)
        }
        c.state = 'run'; c.t = 0.5
        d.follow(null)
      }
    }
    return true
  }

  /** Carry a box somebody left behind back to its pile. */
  private *tidy(c: Crate): Script {
    const g = this.guide, near = (p: P2) => { const a = Math.atan2(g.pos.x - p.x, g.pos.z - p.z); return { x: p.x + Math.sin(a) * 0.86, z: p.z + Math.cos(a) * 0.86 } }
    const valid = () => !c.dragged && !c.held
    this.say('guide', 'tidy')
    yield* this.walk(near({ x: c.pos.x, z: c.pos.z }), 1.4)
    if (!valid() || dist2(g.pos, { x: c.pos.x, z: c.pos.z }) > 1.3) { c.since = this.time; return }
    yield* this.face(this.yawTo({ x: c.pos.x, z: c.pos.z }))
    g.look = c.pos
    g.crouch = 1
    g.gesture = 'carry'
    yield* this.wait(0.75)
    if (!valid()) { g.crouch = 0; g.gesture = 'none'; return }
    c.held = true
    this.carried = c
    c.slip.copy(c.pos).sub(g.carryPoint(new THREE.Vector3()))
    yield* this.wait(0.25)
    g.crouch = 0
    g.look = null
    yield* this.wait(0.55)
    yield* this.walk(near(c.home), 1.05, c)
    yield* this.face(this.yawTo(c.home))
    g.crouch = 1
    yield* this.wait(0.7)
    c.held = false
    this.carried = null
    this.dropCrate(c, c.home, c.pos.y)
    g.gesture = 'none'
    yield* this.wait(0.3)
    g.crouch = 0
    this.say('guide', null)
    yield* this.wait(0.8)
  }

  private updateDog(dt: number) {
    const d = this.dog, g = this.guide
    this.dogTimer -= dt
    const gap = dist2(d.pos, g.pos), busy = this.fetchBall(dt)
    if (this.party > 0 && !d.trick && gap < 3.4) this.trick()
    if (!busy && !d.trick && this.dogTimer <= 0 && !this.lane.length) {
      this.dogTimer = 0.45
      if (d.needsPath(g.pos) || (g.moving && gap > 1.3)) {
        const s = Math.sin(g.yaw), c = Math.cos(g.yaw), to = { x: g.pos.x - s * 1.05 + c * 0.45, z: g.pos.z - c * 1.05 - s * 0.45 }
        const o = this.legOptions(), extra = [...(o.extra ?? []), ...this.outline('duck', 0), ...this.outline('guide', 0)]
        const p = this.nav.plan(d.pos, to, { ...o, radius: 0.5, extra }) ?? this.nav.plan(d.pos, to, { ...o, radius: 0.42 })
        if (p && p.length > 1 && dist2(d.pos, p[p.length - 1]) > 0.35) d.cursor = new PathCursor(p)
        d.sit = false
      }
    }
    if (!d.cursor && !g.moving) this.dogIdle += dt; else this.dogIdle = 0
    d.sit = !busy && this.dogIdle > 1.6 && this.dogIdle % 16 < 12
    d.lookAt = this.ball.speed > 0.4 || this.ball.dragged ? this.ball.pos : this.dogIdle > 0.6 ? (this.dogIdle % 9 < 5 ? this.guide.headTop : this.rig.camera.position) : null
    d.nudge = this.stepAside(d.pos, [...this.outline('guide'), ...this.outline('cart'), ...this.outline('duck')], 0.62, 2.4, [1, -1].map(k => ({ x: d.pos.x + Math.sin(d.yaw) * 0.4 * k, z: d.pos.z + Math.cos(d.yaw) * 0.4 * k })))
    // Asked to move against its own route: forget the route, or the two would cancel out.
    if (d.cursor && Math.hypot(d.nudge.x, d.nudge.z) > 0.9 && d.nudge.x * Math.sin(d.yaw) + d.nudge.z * Math.cos(d.yaw) < 0) { d.follow(null); this.dogTimer = 0.6 }
    d.update(dt, busy ? (this.chase?.state === 'push' ? 1.5 : 3) : clamp(gap * 0.9, 1.0, 3))
  }

  /** Circles that cover a robot on the floor, a little ahead of where it is going. */
  private outline(who: 'guide' | 'dog' | 'duck' | 'cart', lead = 0.25): Circle[] {
    if (who === 'cart') { const c = this.cart; return [{ x: c.pos.x + Math.sin(c.yaw) * c.speed * lead, z: c.pos.z + Math.cos(c.yaw) * c.speed * lead, r: 0.52 }] }
    const o = this[who], x = o.pos.x + o.vel.x * lead, z = o.pos.z + o.vel.z * lead, s = Math.sin(o.yaw), c = Math.cos(o.yaw)
    if (who === 'dog') return [1, -1].map(k => ({ x: x + s * 0.36 * k, z: z + c * 0.36 * k, r: 0.36 }))
    return who === 'guide' ? [{ x, z, r: 0.42 }, ...(this.carried ? [{ x: x + s * 0.6, z: z + c * 0.6, r: 0.42 }] : [])] : [{ x, z, r: 0.3 }]
  }
  /** Velocity that takes a robot of radius `r` out of the others' way, along free floor. */
  private stepAside(p: P2, others: Circle[], r: number, max: number, body: P2[] = []): P2 {
    let x = 0, z = 0
    // Long bodies: keep both ends off the furniture while turning.
    for (const b of body) for (const o of this.solids) {
      const g = heightAt(b.x, b.z), e = 0.02
      if (o.noNav || o.y0 > g + 0.6 || o.y1 < g + 0.05) continue
      const d = solidDistance(o, b.x, b.z)
      if (d > 0.32) continue
      const nx = (solidDistance(o, b.x + e, b.z) - d) / e, nz = (solidDistance(o, b.x, b.z + e) - d) / e, k = Math.min(1, (0.32 - d) * 4)
      x += nx * k; z += nz * k
    }
    if (this.lane.length) {
      // Out of a shot sideways, to whichever side is nearer.
      const a = this.lane[0], b = this.lane[this.lane.length - 1], n = dist2(a, b), ux = (b.x - a.x) / n, uz = (b.z - a.z) / n
      const along = (p.x - a.x) * ux + (p.z - a.z) * uz, off = (p.x - a.x) * uz - (p.z - a.z) * ux, deep = r + 0.45 - Math.abs(off)
      if (deep > 0 && along > -0.6 && along < n + 0.6) { const k = Math.min(1, deep * 4) * (off < 0 ? -1 : 1) * 1.5; x += uz * k; z -= ux * k }
    }
    for (const o of others) {
      const l = dist2(p, o), deep = o.r + r - l
      if (deep <= 0) continue
      const k = Math.min(1, deep * 3.5) / (l || 1)
      x += (p.x - o.x || 0.01) * k; z += (p.z - o.z) * k
    }
    const l = Math.hypot(x, z)
    if (l < 1e-3) return { x: 0, z: 0 }
    const v = Math.min(1, l) * max, away = Math.atan2(x, z)
    /** How far the ends of the body would be from furniture after a step. */
    const room = (dx: number, dz: number) => Math.min(...body.map(b => Math.min(...this.solids.filter(o => !o.noNav && o.y1 > heightAt(b.x, b.z) + 0.05 && o.y0 < heightAt(b.x, b.z) + 0.6).map(o => solidDistance(o, b.x + dx, b.z + dz)))))
    const here = body.length ? room(0, 0) : 0
    for (const radius of [Math.min(r, 0.45), 0.24]) for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      const q = { x: Math.sin(away + turn), z: Math.cos(away + turn) }
      if (body.length) { const next = room(q.x * 0.1, q.z * 0.1); if (next < 0.2 && next < here) continue }
      if (this.nav.free({ x: p.x + q.x * 0.3, z: p.z + q.z * 0.3 }, { radius, kind: 'legs' })) return { x: q.x * v, z: q.z * v }
    }
    // Boxed in: any way out that is still floor.
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2, 3]) {
      const q = { x: Math.sin(away + turn), z: Math.cos(away + turn) }
      if (this.nav.free({ x: p.x + q.x * 0.3, z: p.z + q.z * 0.3 }, { radius: 0.12, kind: 'legs' })) return { x: q.x * v, z: q.z * v }
    }
    return { x: 0, z: 0 }
  }

  /** The duck potters about inside the lane, stops to look around, and watches whoever is close. */
  private duckWait = 3
  private updateDuck(dt: number) {
    const d = this.duck, near = (p: P2, r: number) => dist2(d.pos, p) < r
    d.hold = near({ x: this.guide.pos.x + this.guide.vel.x * 0.4, z: this.guide.pos.z + this.guide.vel.z * 0.4 }, 0.7) || near(this.dog.pos, 0.75)
    if (this.party > 0) d.excited = Math.max(d.excited, 0.6)
    if (d.excited > 0) { d.follow(null); d.look = this.rig.camera.position; this.duckWait = 2 }
    else if (!d.moving) {
      d.look = this.ball.speed > 0.3 ? this.ball.pos : near(this.guide.pos, 3) ? this.guide.headTop : null
      this.duckWait -= dt
      if (this.duckWait <= 0) {
        this.duckWait = 2.5 + Math.random() * 4
        const to = { x: -0.4 + Math.random() * 4.2, z: -0.5 + Math.random() * 3 }
        d.follow(this.nav.plan(d.pos, to, { ...this.legOptions(), radius: 0.3, extra: this.crates.map(c => ({ x: c.pos.x, z: c.pos.z, r: CRATE_R })) }))
      }
    } else d.look = null
    d.nudge = this.stepAside(d.pos, [...this.outline('guide'), ...this.outline('cart'), ...this.outline('dog')], 0.34, 0.4)
    d.update(dt)
  }

  // ── Crates ──
  private dropCrate(c: Crate, p: P2, from: number) {
    const others: Circle[] = [...this.crates.filter(o => o !== c && !o.held).map(o => ({ x: o.pos.x, z: o.pos.z, r: 0.34 })), { ...this.guide.pos, r: 0.25 }, { ...this.dog.pos, r: 0.3 }, { ...this.duck.pos, r: 0.2 }, { ...this.cart.pos, r: 1.0 }]
    const home = dist2(p, c.home) < 0.6
    const q = home ? c.home : this.nav.nearestFree(p, { radius: 0.34, kind: 'legs', extra: others }) ?? c.home
    const was = c.pos.clone()
    c.pos.set(q.x, Math.max(from, heightAt(q.x, q.z) + CRATE / 2), q.z)
    c.slip.copy(was).sub(c.pos).setY(0)
    c.vy = 0
    c.since = this.time
    this.emit({ type: 'crates', away: this.crates.filter(x => dist2({ x: x.pos.x, z: x.pos.z }, x.home) > 0.7).length })
  }
  private updateCrates(dt: number) {
    for (const c of this.crates) {
      if (c.held) { this.guide.carryPoint(c.pos); c.mesh.rotation.y = this.guide.yaw }
      else if (!c.dragged) {
        const floor = heightAt(c.pos.x, c.pos.z) + CRATE / 2
        if (c.pos.y > floor) { c.vy -= 16 * dt; c.pos.y = Math.max(floor, c.pos.y + c.vy * dt); if (c.pos.y === floor && c.vy < -2.2) { c.vy *= -0.22; c.pos.y += 0.001 } }
      }
      // Changing hands is a short glide, never a jump.
      c.slip.multiplyScalar(Math.exp(-7 * dt))
      c.mesh.position.copy(c.pos).add(c.slip)
    }
  }

  // ── Picking: analytic, against the same simple shapes the LiDAR uses ──
  private ray = new THREE.Raycaster()
  private setRay(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1), this.rig.camera)
  }
  private onPlane(y: number) { return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3()) }
  private sphere(c: THREE.Vector3, r: number) { const p = this.ray.ray.intersectSphere(new THREE.Sphere(c, r), new THREE.Vector3()); return p ? p.distanceTo(this.ray.ray.origin) : Infinity }
  private aabb(min: THREE.Vector3, max: THREE.Vector3) { const p = this.ray.ray.intersectBox(new THREE.Box3(min, max), new THREE.Vector3()); return p ? p.distanceTo(this.ray.ray.origin) : Infinity }

  private pick(x: number, y: number, touch: boolean): Target | null {
    this.setRay(x, y)
    const pad = (touch ? 14 : 4) * this.rig.unitsPerPixel
    let best: Target | null = null, bd = Infinity
    const offer = (d: number, t: Target) => { if (d < bd) { bd = d; best = t } }
    const v = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c)
    // The bench is picked by its loose bounding box, which a low camera enters well before the block.
    for (const b of this.arm.blocks) if (!b.held) offer(this.sphere(v(BENCH.x + b.pos.x, b.pos.y, BENCH.z + b.pos.z), 0.1 + pad * 0.8) - 4, { kind: 'block', b })
    offer(this.sphere(this.ball.pos, BALL_R + pad) - 2.4, { kind: 'ball' })
    for (const c of this.crates) if (!c.held) offer(this.sphere(c.pos, 0.36 + pad * 0.6) - 1, { kind: 'crate', c })
    const g = this.guide.pos, gy = heightAt(g.x, g.z), d = this.dog.pos, u = this.duck.pos, c = this.cart.pos
    offer(this.aabb(v(g.x - 0.35 - pad, gy, g.z - 0.35 - pad), v(g.x + 0.35 + pad, gy + 2.6, g.z + 0.35 + pad)) - 0.8, { kind: 'guide' })
    offer(this.sphere(v(d.x, heightAt(d.x, d.z) + 0.45, d.z), 0.5 + pad) - 0.8, { kind: 'dog' })
    offer(this.sphere(v(u.x, heightAt(u.x, u.z) + 0.5, u.z), 0.45 + pad) - 0.8, { kind: 'duck' })
    offer(this.aabb(v(c.x - 0.4 - pad, 0, c.z - 0.4 - pad), v(c.x + 0.4 + pad, 2.7, c.z + 0.4 + pad)) - 0.8, { kind: 'cart' })
    offer(this.aabb(v(BENCH.x - BENCH.w / 2, 0, BENCH.z - BENCH.d / 2), v(BENCH.x + BENCH.w / 2, BENCH.top + 0.9, BENCH.z + BENCH.d / 2)), { kind: 'arm' })
    for (const b of this.stations) {
      const [hx, hz] = STYLES[b.style].size, side = Math.abs(Math.sin(b.plot.yaw)) > 0.7, rx = side ? hz : hx, rz = side ? hx : hz
      offer(this.aabb(v(b.plot.x - rx, heightAt(b.plot.x, b.plot.z), b.plot.z - rz), v(b.plot.x + rx, b.top, b.plot.z + rz)), { kind: 'place', id: b.id })
    }
    const top = this.onPlane(1), flat = this.onPlane(0)
    if (top && heightAt(top.x, top.z) > 0.98) offer(top.distanceTo(this.ray.ray.origin), { kind: 'ground', p: { x: top.x, z: top.z } })
    else if (flat && Math.abs(flat.x) < BOARD.hx && Math.abs(flat.z) < BOARD.hz) offer(flat.distanceTo(this.ray.ray.origin), { kind: 'ground', p: { x: flat.x, z: flat.z } })
    return best
  }

  private tap(x: number, y: number, touch: boolean) {
    const t = this.pick(x, y, touch)
    if (!t) return
    if (t.kind === 'place') this.visit(t.id)
    else if (t.kind === 'arm' || t.kind === 'block') this.visit(ARM_PLACE)
    else if (t.kind === 'dog') { this.trick(); this.emit({ type: 'tap', what: 'dog' }) }
    else if (t.kind === 'duck') { this.duck.excited = 2.6; this.emit({ type: 'tap', what: 'duck' }) }
    else if (t.kind === 'ball') {
      // A tap kicks it away from the viewer.
      const c = this.rig.camera.position, b = this.ball
      b.hit(Math.atan2(b.pos.x - c.x, b.pos.z - c.z) + (Math.random() - 0.5) * 0.7, 3.4, 3)
      this.emit({ type: 'tap', what: 'ball' })
    } else if (t.kind === 'cart') this.emit({ type: 'tap', what: 'cart' })
    else if (t.kind === 'guide') {
      this.emit({ type: 'tap', what: 'guide' })
      if (this.current === null) this.command(this.greet())
    } else if (t.kind === 'ground' && this.current === null) { this.emit({ type: 'tap', what: 'ground' }); this.command(this.goThere(t.p)) }
  }
  private *greet(): Script {
    const g = this.guide
    yield* this.face(Math.atan2(this.rig.camera.position.x - g.pos.x, this.rig.camera.position.z - g.pos.z))
    g.look = LOOK_CAMERA
    g.gesture = 'wave'
    this.say('guide', 'hello')
    yield* this.wait(2.8)
    g.gesture = 'none'
    yield* this.wait(1.5)
    this.say('guide', null)
    yield* this.autonomous(false)
  }
  private *goThere(p: P2): Script {
    this.guide.look = LOOK_CAMERA
    if (this.vision && this.layers.futures) yield* this.imagine(p)
    else yield* this.wait(0.3)
    this.guide.look = null
    this.say('guide', 'onmyway')
    yield* this.walk(p, 1.8)
    this.guide.look = LOOK_CAMERA
    this.say('guide', 'arrived')
    yield* this.wait(3)
    this.say('guide', null)
    yield* this.autonomous(false)
  }

  // ── Input ──
  private listen() {
    const c = this.canvas, on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { c.addEventListener(k, f, o); this.cleanup.push(() => c.removeEventListener(k, f, o)) }
    const lost = (e: Event) => { e.preventDefault(); this.stop(); this.emit({ type: 'lost' }) }
    c.addEventListener('webglcontextlost', lost)
    this.cleanup.push(() => c.removeEventListener('webglcontextlost', lost))
    on('contextmenu', e => e.preventDefault())
    // Stop the page from scrolling only when a finger lands on something draggable.
    on('touchstart', e => {
      if (e.touches.length > 1) { e.preventDefault(); return }
      // `pointerdown` comes first and has already decided what the finger is on.
      if (this.drag) e.preventDefault()
    }, { passive: false })
    on('pointerdown', e => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      try { c.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
      if (this.pointers.size === 2) {
        this.cancelDrag()
        this.press = null
        const [a, b] = [...this.pointers.values()]
        this.pinch = Math.hypot(a.x - b.x, a.y - b.y)
        this.twist = Math.atan2(b.y - a.y, b.x - a.x)
        return
      }
      this.press = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, id: e.pointerId }
      const t = e.button === 0 ? this.pick(e.clientX, e.clientY, e.pointerType === 'touch') : null
      if (t && (t.kind === 'block' || t.kind === 'crate' || t.kind === 'ball')) this.drag = { target: t, id: e.pointerId }
    })
    on('pointermove', e => {
      const prev = this.pointers.get(e.pointerId)
      if (!prev) { if (e.pointerType === 'mouse') this.setHover(this.pick(e.clientX, e.clientY, false)); return }
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), turn = Math.atan2(b.y - a.y, b.x - a.x)
        if (this.pinch > 0 && d > 0) {
          this.rig.zoom(this.pinch / d)
          this.rig.turn(Math.atan2(Math.sin(turn - this.twist), Math.cos(turn - this.twist)))
        }
        this.pinch = d
        this.twist = turn
        this.rig.pan(dx / 2, dy / 2)
        return
      }
      if (!this.press) return
      if (!this.press.moved && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < (e.pointerType === 'touch' ? 9 : 5)) return
      this.press.moved = true
      if (this.drag) this.dragTo(e.clientX, e.clientY, e.timeStamp)
      else if (e.buttons & 2 || e.shiftKey) this.rig.pan(dx, dy)
      // A narrow screen cannot hold the whole hall: one finger moves along it, two fingers zoom and turn.
      else if (e.pointerType === 'touch' && this.rig.portrait) this.rig.pan(dx, this.expanded ? dy : 0)
      else this.rig.rotate(dx, e.pointerType === 'touch' && !this.expanded ? 0 : dy)
    })
    const up = (e: PointerEvent, cancelled: boolean) => {
      this.pointers.delete(e.pointerId)
      this.pinch = 0
      const p = this.press
      if (this.drag && this.drag.id === e.pointerId) this.endDrag(e.timeStamp)
      if (p && p.id === e.pointerId) {
        this.press = null
        if (!p.moved && !cancelled && performance.now() - p.t < 600) this.tap(e.clientX, e.clientY, e.pointerType === 'touch')
      }
    }
    on('pointerup', e => up(e, false))
    on('pointercancel', e => up(e, true))
    on('pointerleave', () => { if (!this.pointers.size) this.setHover(null) })
    // Plain wheel keeps scrolling the page; pinch / ctrl+wheel (or full-screen) zooms.
    on('wheel', e => {
      if (!e.ctrlKey && !e.metaKey && !this.expanded) return
      e.preventDefault()
      this.rig.zoom(Math.exp(clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.009 : 0.003)))
    }, { passive: false })
    const ro = new ResizeObserver(() => this.resize())
    ro.observe(this.container)
    this.cleanup.push(() => ro.disconnect())
  }
  private setHover(t: Target | null) {
    const id = t?.kind === 'place' ? t.id : t?.kind === 'arm' || t?.kind === 'block' ? ARM_PLACE : null
    const old = this.hover?.kind === 'place' ? this.hover.id : this.hover?.kind === 'arm' || this.hover?.kind === 'block' ? ARM_PLACE : null
    this.hover = t
    this.canvas.style.cursor = !t || t.kind === 'ground' ? 'grab' : t.kind === 'block' || t.kind === 'crate' || t.kind === 'ball' ? 'move' : 'pointer'
    if (id !== old) this.emit({ type: 'hover', place: id })
  }
  private throwAt = 0
  private dragTo(x: number, y: number, now: number) {
    const t = this.drag!.target
    this.setRay(x, y)
    if (t.kind === 'block') {
      if (t.b.held) return
      t.b.dragged = true
      const p = this.onPlane(BENCH.top + 0.2)
      if (p) t.b.pos.set(clamp(p.x - BENCH.x, -BENCH.w / 2 - 0.2, BENCH.w / 2 + 0.2), BENCH.top + 0.22, clamp(p.z - BENCH.z, -BENCH.d / 2 - 0.1, BENCH.d / 2 + 0.2))
    } else if (t.kind === 'ball') {
      const b = this.ball, p = this.onPlane(0.6)
      if (!p) return
      p.set(clamp(p.x, -BOARD.hx + 0.5, BOARD.hx - 0.5), 0, clamp(p.z, -BOARD.hz + 0.5, BOARD.hz - 0.5))
      p.y = heightAt(p.x, p.z) + 0.6
      // The speed of the hand becomes the throw.
      const dt = Math.max(0.008, (now - this.throwAt) / 1000)
      if (b.dragged && dt < 0.2) b.vel.lerp(new THREE.Vector3((p.x - b.pos.x) / dt, 0, (p.z - b.pos.z) / dt), 0.4); else b.vel.set(0, 0, 0)
      this.throwAt = now
      b.dragged = true
      b.path = []
      b.pos.copy(p)
    } else if (!t.c.held) {
      t.c.dragged = true
      let p = this.onPlane(1.5)
      if (!p || heightAt(p.x, p.z) < 0.98) p = this.onPlane(0.5)
      if (p) t.c.pos.set(clamp(p.x, -BOARD.hx + 0.6, BOARD.hx - 0.6), heightAt(p.x, p.z) + 0.72, clamp(p.z, -BOARD.hz + 0.6, BOARD.hz - 0.6))
    }
  }
  private endDrag(now = performance.now()) {
    const t = this.drag!.target
    this.drag = null
    if (t.kind === 'block' && t.b.dragged) { t.b.dragged = false; t.b.vy = 0; this.arm.settle(t.b); if (t.b.pos.y < BENCH.top + 0.1) t.b.pos.y = BENCH.top + 0.15 }
    if (t.kind === 'ball' && this.ball.dragged) {
      const b = this.ball, v = b.vel
      b.dragged = false
      if (now - this.throwAt > 120) v.set(0, 0, 0)
      v.setY(0).clampLength(0, 8).setY(v.length() * 0.35)
      b.predict()
    }
    if (t.kind === 'crate' && t.c.dragged) { t.c.dragged = false; this.dropCrate(t.c, { x: t.c.pos.x, z: t.c.pos.z }, t.c.pos.y) }
  }
  private cancelDrag() { if (this.drag) this.endDrag() }

  // ── Frame ──
  private frame(dt: number) {
    this.time += dt
    const g = this.guide, cam = this.rig.camera
    this.script.next(dt)
    // Let the moving rover pass; walk around it when it is parked.
    const ahead = { x: g.pos.x + Math.sin(g.yaw) * 0.8, z: g.pos.z + Math.cos(g.yaw) * 0.8 }
    g.hold = this.cart.speed > 0.3 && dist2(ahead, this.cart.pos) < 1.05
    g.update(dt, cam.position)
    this.party = Math.max(0, this.party - dt)
    this.updateDog(dt)
    this.updateDuck(dt)
    this.updateBall(dt)
    const boxes = this.crates.filter(c => !c.held && !c.dragged).map(c => ({ x: c.pos.x, z: c.pos.z, r: CRATE_R }))
    this.cart.update(dt, this.nav, boxes, [{ ...g.pos, r: 0.32 }, { ...this.dog.pos, r: 0.36 }, { ...this.duck.pos, r: 0.2 }])
    this.arm.selfDemo = this.current !== ARM_PLACE
    this.arm.foresee = this.vision && this.layers.futures
    this.arm.update(dt)
    this.updateCrates(dt)
    this.rig.follow(new THREE.Vector3(g.pos.x, 0, g.pos.z))
    this.rig.update(dt)
    const fog = this.scene.fog as THREE.Fog
    fog.near = this.rig.dist + 8; fog.far = this.rig.dist + 50
    // Tell the page when the lab fills the view, so text over it can get a backing.
    const near = this.rig.dist < this.rig.fitDistance() * 0.9
    if (near !== this.near) { this.near = near; this.emit({ type: 'close', on: near }) }
    this.updateVision(dt)
    if (this.visionT >= 1 !== this.flat) this.setFlat(!this.flat)
    this.updateDetail()
    this.updateAnchors()
    if (this.post) {
      this.post.amount = 1 - clamp(this.visionT * 6, 0, 1)
      this.post.render(this.renderer, this.scene, cam)
    } else this.renderer.render(this.scene, cam)
    this.renderInset()
  }

  /** Small picture from the guide's head camera. */
  private renderInset() {
    if (!this.pip || !this.vision || this.visionT < 0.3) return
    const a = this.pip.getBoundingClientRect(), b = this.canvas.getBoundingClientRect()
    if (a.width < 10) return
    // The camera sits in the head frame; the waist does the turning.
    const yaw = this.guide.yaw + this.guide.waist, p = this.guide.headTop
    this.headCam.position.set(p.x + Math.sin(yaw) * 0.32, p.y - 0.18, p.z + Math.cos(yaw) * 0.32)
    this.headCam.rotation.set(-0.42, yaw + Math.PI, 0, 'YXZ')
    this.headCam.aspect = a.width / a.height
    this.headCam.updateProjectionMatrix()
    const r = this.renderer, x = a.left - b.left, y = b.bottom - a.bottom
    if (this.inset.due(3)) {
      const shadow = r.shadowMap.autoUpdate, ghost = this.guideGhost.group, seen = ghost.visible, pr = Math.min(devicePixelRatio, 2)
      r.shadowMap.autoUpdate = false
      // The ghost starts inside the robot, right in front of the lens.
      ghost.visible = seen && this.guideGhost.ahead > 2.2
      // Dots are sized for the picture they are drawn in.
      const dots = dotScale.value
      dotScale.value = a.height * pr / (2 * Math.tan(THREE.MathUtils.degToRad(this.headCam.fov / 2)))
      this.inset.capture(r, this.scene, this.headCam, a.width * pr, a.height * pr)
      dotScale.value = dots
      ghost.visible = seen
      r.shadowMap.autoUpdate = shadow
    }
    r.setScissorTest(true)
    r.setViewport(x, y, a.width, a.height)
    r.setScissor(x, y, a.width, a.height)
    this.inset.draw(r)
    r.setScissorTest(false)
    r.setViewport(0, 0, this.size.w, this.size.h)
  }

  private hall = new THREE.Color(HALL)
  private updateNight(dt: number) {
    const n = this.night, k = n.now < 0 ? n.goal : Math.abs(n.goal - n.now) < 0.004 ? n.goal : damp(n.now, n.goal, 5, dt)
    if (k === n.now) return
    n.now = k
    this.hall.set(HALL).lerp(new THREE.Color(HALL_NIGHT), k)
    this.sun.intensity = lerp(2.75, 0.62, k)
    this.sun.color.set('#fff3df').lerp(new THREE.Color('#8fb0f0'), k)
    this.rim.intensity = lerp(0.7, 0.5, k)
    this.scene.environmentIntensity = lerp(0.52, 0.1, k)
    // A lamp costs the same whether it shines or not, so by day they are taken out.
    for (const l of this.lamps) { l.intensity = 150 * k; l.visible = k > 0.003 }
    this.sky.emissive.set('#ffffff').lerp(new THREE.Color('#1d3358'), k)
  }

  private updateVision(dt: number) {
    const u = visionUniforms, g = this.guide
    this.visionT = clamp(this.visionT + (this.vision ? dt / 1.7 : -dt / 0.55), 0, 1)
    const on = this.visionT
    u.uVOn.value = on > 0 ? 1 : 0
    this.updateNight(dt)
    ;(this.scene.background as THREE.Color).copy(this.hall).lerp(NIGHT, clamp(on * 1.6, 0, 1))
    this.dusk.color.copy(this.scene.background as THREE.Color)
    ;(this.scene.fog as THREE.Fog).color.copy(this.scene.background as THREE.Color)
    u.uVRadius.value = on >= 1 ? 1e4 : Math.pow(on, 2.1) * 75
    u.uVOrigin.value.set(g.pos.x, 0, g.pos.z)
    const show = clamp(on * 2.2 - 0.35, 0, 1), L = (l: Layer) => (this.layers[l] ? show : 0)
    // The sweep turns at a spinning lidar's pace; without that layer the dots fall back to a faint trace.
    u.uVSweep.value = (u.uVSweep.value + dt * 1.7) % (Math.PI * 2)
    u.uVDots.value = damp(u.uVDots.value, this.layers.lidar ? 1 : 0.22, 8, dt)
    if (this.vision) this.edges.work(3)

    // Detections and joint frames.
    this.lines.begin()
    const dets: { key: string; p: THREE.Vector3; d: number }[] = []
    if (L('boxes') > 0.3) {
      const add = (key: string, x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, range = 9) => {
        const d = Math.hypot(x - g.pos.x, z - g.pos.z)
        if (d > range) return
        this.lines.boxCorners(x, y, z, hx, hy, hz, yaw, '#7f7f7b')
        dets.push({ key, p: new THREE.Vector3(x, y + hy + 0.08, z), d })
      }
      const c = this.cart.pos, d = this.dog.pos, b = this.ball.pos
      add('cart', c.x, 1.35, c.z, 0.4, 1.35, 0.42, this.cart.yaw, 40)
      add('dog', d.x, heightAt(d.x, d.z) + 0.42, d.z, 0.33, 0.42, 0.68, this.dog.yaw, 40)
      add('duck', this.duck.pos.x, 0.5, this.duck.pos.z, 0.26, 0.5, 0.26, this.duck.yaw, 40)
      add('ball', b.x, b.y, b.z, 0.23, 0.23, 0.23, 0, 40)
      for (const k of this.crates) if (!k.held) add('crate', k.pos.x, k.pos.y, k.pos.z, 0.34, 0.34, 0.34, k.mesh.rotation.y)
      for (const k of this.arm.blocks) add('block', BENCH.x + k.pos.x, k.pos.y, BENCH.z + k.pos.z, 0.075, 0.075, 0.075, k.yaw, 6)
    }
    // Joint frames only once the robots are large enough to carry them.
    detail.value = clamp((this.rig.fitDistance() * 0.62 - this.rig.dist) / (this.rig.fitDistance() * 0.3), 0, 1)
    if (L('joints') > 0.3 && (detail.value > 0 || this.jointsAsked)) {
      for (const [m, len] of [[g.model, 0.17], [this.dog.model, 0.12], [this.duck.model, 0.09], [this.cart.model, 0.14]] as const) for (const j of m.joints.values()) this.lines.axes(j.node, len)
      for (const o of this.arm.joints) this.lines.axes(o, 0.14)
    }
    this.lines.end()
    this.lines.mesh.visible = show > 0.3
    this.placeDetections(dets.sort((a, b) => a.d - b.d))

    // Routes. In normal view only a hint of the guide's own plan is drawn.
    this.planFlash = Math.max(0, this.planFlash - dt)
    const plan = g.cursor
    this.planLine.route(plan)
    this.planLine.style(plan ? Math.max(L('plan'), this.current && on < 0.1 ? 0.7 : 0) : 0, this.time * 0.9)
    this.cartLine.route(this.cart.cursor)
    this.cartLine.style(this.cart.cursor ? Math.max(L('plan') * 0.75, Math.min(1, this.planFlash) * 0.8 * (1 - on)) : 0)
    const path = this.ball.path, moving = this.ball.speed > 0.2, still = moving ? path.findIndex(p => dist2(p, this.ball.pos) < 0.25) : 0
    path.forEach((p, i) => this.ballLine.put(i, p.x, p.y - BALL_R + 0.05, p.z))
    this.ballLine.end(path.length, Math.max(0, still))
    this.ballLine.style(path.length > 2 ? L('futures') * 0.9 : 0)
    const ring = this.ring.material as THREE.MeshBasicMaterial, end = plan?.at(plan.total)
    ring.opacity = damp(ring.opacity, plan && (this.current || on > 0.3) ? 0.9 : 0, 8, dt)
    this.ring.visible = ring.opacity > 0.02
    if (end) this.ring.position.set(end.x, heightAt(end.x, end.z) + 0.04, end.z)
    this.ring.scale.setScalar(1 + Math.sin(this.time * 4) * 0.1)

    // What comes next, run on copies of the robots.
    const future = L('futures')
    if (future > 0.5 && plan && plan.total - plan.done > 0.9) {
      if (this.guideGhost.active && end && dist2(end, this.guideGhost.end) > 0.4) this.guideGhost.cancel()
      if (!this.guideGhost.active && this.planned !== plan) this.guideGhost.start(plan.rest())
      this.planned = plan
    }
    this.guideGhost.update(dt, future)
    this.dogGhost.update(dt, future)
    this.armGhost.update(dt, this.time, future)
    this.othersT += dt
    this.others.forEach(o => o.style(future * 0.8 * clamp((2.2 - this.othersT) / 0.6, 0, 1) * clamp(this.othersT * 3, 0, 1)))
    this.updateReadout(dt, on)
  }
  private planned: PathCursor | null = null
  /** Set when the visitor switches the layer on by hand: then show it at any distance. */
  jointsAsked = false

  /** Instrument panel: what the guide is doing, and joint angles straight from the model. */
  private readoutAt = 0
  private updateReadout(dt: number, on: number) {
    this.readoutAt -= dt
    if (on < 0.2 || this.readoutAt > 0) return
    this.readoutAt = 0.08
    const bench = this.current === ARM_PLACE, m = bench ? this.arm.model : this.guide.model, put = (id: string, v: string) => { const el = this.anchors.get(id); if (el && el.textContent !== v) el.textContent = v }
    const names = bench ? ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'] : ['waist_yaw_joint', 'left_hip_pitch_joint', 'left_knee_joint', 'right_hip_pitch_joint', 'right_knee_joint', 'right_elbow_joint']
    names.forEach((n, i) => put(`q:${i}`, THREE.MathUtils.radToDeg(m.get(n)).toFixed(1)))
    const f = this.arm.future
    put('state', bench ? (f ? (f.progress > 0 ? 'EXECUTE' : 'PREVIEW') : 'STANDBY') : this.guideGhost.active && !this.guide.moving ? 'PREVIEW' : this.guide.moving || this.guide.gesture !== 'none' ? 'EXECUTE' : 'STANDBY')
  }

  private project(p: THREE.Vector3) {
    const v = p.clone().project(this.rig.camera)
    return { x: (v.x + 1) / 2 * this.size.w, y: (1 - v.y) / 2 * this.size.h, ok: v.z < 1 }
  }
  private widths = new WeakMap<HTMLElement, { at: number; half: number }>()
  /** The name block, in canvas coordinates; station labels keep clear of it. */
  private title = { at: -1, right: 0, bottom: 0 }
  private titleBox() {
    if (this.title.at < 0 || this.time - this.title.at > 0.4) {
      const r = this.canvas.closest('.rw')?.querySelector('.rw-id')?.getBoundingClientRect(), c = this.canvas.getBoundingClientRect()
      this.title = { at: this.time, right: r ? r.right - c.left : 0, bottom: r ? r.bottom - c.top : 0 }
    }
    return this.title
  }
  private pin(el: HTMLElement, p: THREE.Vector3, clear = false) {
    const s = this.project(p)
    // Nudge labels back inside the view while the thing they name is visible.
    let c = this.widths.get(el)
    if (!c || this.time - c.at > 0.4) this.widths.set(el, c = { at: this.time, half: el.offsetWidth / 2 + 6 })
    if (s.x > 0 && s.x < this.size.w && c.half * 2 < this.size.w) s.x = clamp(s.x, c.half, this.size.w - c.half)
    if (clear) {
      const t = this.titleBox(), right = t.right + c.half - s.x, down = t.bottom + 34 - s.y
      if (right > 0 && down > 0) { if (right < down) s.x += right; else s.y += down }
    }
    el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-100%)`
    el.style.visibility = s.ok && s.x > -40 && s.x < this.size.w + 40 && s.y > 0 && s.y < this.size.h + 60 ? 'visible' : 'hidden'
  }
  private updateAnchors() {
    for (const [id, el] of this.anchors) {
      if (id === 'guide') this.pin(el, this.guide.headTop)
      else if (id === 'cart') this.pin(el, this.cart.headTop)
      else if (id === ARM_PLACE) this.pin(el, new THREE.Vector3(BENCH.x, 2.75, BENCH.z - 0.7))
      else if (id.startsWith('place:')) {
        const b = this.stations.find(x => x.id === id.slice(6))
        if (b) this.pin(el, new THREE.Vector3(b.plot.x, b.top + 0.18, b.plot.z), true)
      }
    }
  }
  private placeDetections(list: { key: string; p: THREE.Vector3; d: number }[]) {
    // Skip labels that would sit on top of a nearer one.
    const shown: { x: number; y: number }[] = []
    list = list.filter(d => {
      const s = this.project(d.p)
      if (shown.some(o => Math.abs(o.x - s.x) < 58 && Math.abs(o.y - s.y) < 17)) return false
      shown.push(s)
      return true
    })
    for (let i = 0; i < 10; i++) {
      const el = this.anchors.get(`det:${i}`), d = list[i]
      if (!el) continue
      if (!d) { el.style.visibility = 'hidden'; continue }
      const text = `${this.detectionNames[d.key] ?? d.key} ${d.d.toFixed(1)}`
      if (el.textContent !== text) el.textContent = text
      this.pin(el, d.p)
    }
  }

  // ── Measurements and hooks for browser tests ──
  stats() {
    const f = [...this.frames].sort((a, b) => a - b), sum = f.reduce((s, x) => s + x, 0), c = this.cpu.reduce((s, x) => s + x, 0)
    const i = this.renderer.info
    return { fps: f.length ? 1000 * f.length / sum : 0, p95ms: f[Math.floor(f.length * 0.95)] ?? 0, cpuMs: this.cpu.length ? c / this.cpu.length : 0, tier: this.tier, dpr: this.renderer.getPixelRatio(), gpu: this.gpu, geometries: i.memory.geometries, textures: i.memory.textures, running: this.running }
  }
  resetStats() { this.frames = []; this.cpu = [] }
  screenOf(what: string) {
    const d = this.dog.pos, c = this.cart.pos, g = this.guide.pos, r = this.canvas.getBoundingClientRect()
    let p = new THREE.Vector3()
    if (what === 'guide') p.set(g.x, heightAt(g.x, g.z) + 1.2, g.z)
    else if (what === 'dog') p.set(d.x, heightAt(d.x, d.z) + 0.45, d.z)
    else if (what === 'duck') p.set(this.duck.pos.x, 0.5, this.duck.pos.z)
    else if (what === 'cart') p.set(c.x, 0.9, c.z)
    else if (what === 'ball') p.copy(this.ball.pos)
    else if (what.startsWith('block:')) { const b = this.arm.blocks[Number(what.slice(6))]; p.set(BENCH.x + b.pos.x, b.pos.y, BENCH.z + b.pos.z) }
    else if (what.startsWith('bench:')) { const [x, z] = what.slice(6).split(',').map(Number); p.set(BENCH.x + x, BENCH.top + 0.2, BENCH.z + z) }
    else if (what.startsWith('crate:')) p.copy(this.crates[Number(what.slice(6))].pos)
    else if (what.startsWith('at:')) { const [x, z] = what.slice(3).split(',').map(Number); p.set(x, heightAt(x, z), z) }
    else { const b = this.stations.find(x => x.id === what); if (b) p = new THREE.Vector3(b.plot.x, heightAt(b.plot.x, b.plot.z) + 1.5, b.plot.z) }
    const s = this.project(p)
    return { x: s.x + r.left, y: s.y + r.top }
  }
}
