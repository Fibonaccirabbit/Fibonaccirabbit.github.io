// Robot vision. The world is stippled (see kit.ts); the signal colour shows only what is about to happen:
// a ghost of the robot runs the coming motion on a copy, leaves afterimages, and the real one follows.
import * as THREE from 'three'
import { clamp, damp, dist2, SIGNAL, type P2 } from './kit'
import { ArmBench, BENCH } from './arm'
import { heightAt, type PathCursor } from './nav'
import type { Gait } from './gait'
import type { RobotModel } from './robots/model'
import type { SO101 } from './robots/so101'

export type Layer = 'lidar' | 'boxes' | 'joints' | 'plan' | 'futures'
export const LAYERS: Layer[] = ['lidar', 'boxes', 'joints', 'plan', 'futures']

/** Reusable set of line segments with per-vertex colour. */
export class Lines {
  mesh: THREE.LineSegments
  private n = 0
  private pos: Float32Array
  private col: Float32Array
  private c = new THREE.Color()
  constructor(private max: number, opacity = 1) {
    const g = new THREE.BufferGeometry()
    this.pos = new Float32Array(max * 6)
    this.col = new Float32Array(max * 6)
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3))
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, depthTest: false, toneMapped: false }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
  }
  begin() { this.n = 0 }
  seg(a: THREE.Vector3, b: THREE.Vector3, color: string) {
    if (this.n >= this.max) return
    this.c.set(color)
    a.toArray(this.pos, this.n * 6); b.toArray(this.pos, this.n * 6 + 3)
    this.c.toArray(this.col, this.n * 6); this.c.toArray(this.col, this.n * 6 + 3)
    this.n++
  }
  /** Joint frame in greys; the z axis is the brightest. */
  axes(o: THREE.Object3D, len: number) {
    const m = o.matrixWorld.elements, p = new THREE.Vector3(m[12], m[13], m[14])
    for (let i = 0; i < 3; i++) this.seg(p, new THREE.Vector3(m[i * 4], m[i * 4 + 1], m[i * 4 + 2]).normalize().multiplyScalar(len).add(p), ['#7c7c78', '#565653', '#f2f2ef'][i])
  }
  /** Oriented box drawn with corner ticks, like a detector overlay. */
  boxCorners(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw: number, color: string) {
    const c = Math.cos(yaw), s = Math.sin(yaw), P = (x: number, y: number, z: number) => new THREE.Vector3(cx + x * c + z * s, cy + y, cz - x * s + z * c)
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const p = P(x * hx, y * hy, z * hz)
      this.seg(p, P(x * hx * 0.6, y * hy, z * hz), color); this.seg(p, P(x * hx, y * hy * 0.6, z * hz), color); this.seg(p, P(x * hx, y * hy, z * hz * 0.6), color)
    }
  }
  end() {
    const g = this.mesh.geometry
    g.setDrawRange(0, this.n * 2)
    g.attributes.position.needsUpdate = true
    g.attributes.color.needsUpdate = true
  }
}

/** Pixels per world unit at distance 1; set on resize. */
export const dotScale = { value: 1 }
/** A string of round dots in the world: routes, tool paths, footprints. */
export class Trail {
  points: THREE.Points
  count = 0
  private u: Record<string, THREE.IUniform>
  constructor(color: string, size: number, private max = 260) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3))
    g.setAttribute('aI', new THREE.BufferAttribute(Float32Array.from({ length: max }, (_, i) => i), 1))
    this.u = { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 0 }, uSize: { value: size }, uScale: dotScale, uFlow: { value: -1 } }
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute float aI; uniform float uSize, uScale, uFlow; varying float vGlow;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
          vGlow = uFlow < 0. ? 1. : .5 + .5*smoothstep(.62, 1., 1.-abs(fract(aI/14.-uFlow)-.5)*2.);
          gl_PointSize = max(uSize*uScale/-mv.z, 2.)*(.75+.35*vGlow); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying float vGlow;
        void main(){ float r = length(gl_PointCoord-.5); float a = uAlpha*vGlow*(1.-smoothstep(.4,.5,r)); if(a<.01) discard; gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    }))
    this.points.frustumCulled = false
    this.points.renderOrder = 4
    this.points.visible = false
  }
  put(i: number, x: number, y: number, z: number) { if (i < this.max) this.points.geometry.attributes.position.setXYZ(i, x, y, z) }
  end(n: number, from = 0) {
    this.count = Math.min(n, this.max)
    this.points.geometry.setDrawRange(from, Math.max(0, this.count - from))
    this.points.geometry.attributes.position.needsUpdate = true
  }
  /** Dots every `gap` along the ground. */
  route(cursor: PathCursor | null, gap = 0.17) {
    let n = 0
    // Fixed to the path, so dots do not swim as the robot moves along it.
    if (cursor) for (let s = Math.ceil(cursor.done / gap + 1) * gap; s < cursor.total && n < this.max; s += gap) { const p = cursor.at(s); this.put(n++, p.x, heightAt(p.x, p.z) + 0.05, p.z) }
    this.end(n)
  }
  style(alpha: number, flow = -1) { this.u.uAlpha.value = alpha; this.u.uFlow.value = flow; this.points.visible = alpha > 0.01 && this.count > 0 }
}

// ── Ghosts ──
export interface Look { fill: THREE.ShaderMaterial; edge: THREE.LineBasicMaterial; set: (alpha: number) => void }
/** 0 in the overview, where creases would clog a small figure, 1 close up. */
export const detail = { value: 0 }
/** Translucent body with bright rims, plus hairlines on its creases. */
function look(fill: number, rim: number, line: number): Look {
  const u = { uColor: { value: new THREE.Color(SIGNAL) }, uAlpha: { value: 0 }, uFill: { value: fill }, uRim: { value: rim } }
  const body = new THREE.ShaderMaterial({
    // Writing depth keeps most of the inner parts from piling up into a solid blob.
    uniforms: u, transparent: true, depthWrite: true,
    vertexShader: 'varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalMatrix*normal; vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
    fragmentShader: `varying vec3 vN, vV; uniform vec3 uColor; uniform float uAlpha, uFill, uRim;
      void main(){ float f = pow(1.-abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uColor, uAlpha*(uFill+uRim*f));
        #include <colorspace_fragment>
      }`,
  })
  const edge = new THREE.LineBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
  return { fill: body, edge, set: a => { u.uAlpha.value = a; edge.opacity = a * line * (0.12 + 0.88 * detail.value) } }
}
/** Depth only, drawn first: the ghost then shows its shell and nothing inside it. */
const shell = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })
function addShell(root: THREE.Object3D) {
  const list: THREE.Mesh[] = []
  root.traverse(o => { if (o instanceof THREE.Mesh) list.push(o) })
  for (const m of list) { const s = new THREE.Mesh(m.geometry, shell); s.renderOrder = 5; m.add(s) }
}
export const setOpacity = (l: Look, body: RobotModel, a: number) => { l.set(a); body.root.visible = a > 0.01 }

const edgeCache = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>()
/** Crease lines, worked out one part per call so that opening robot vision never stalls a frame. */
export class EdgeQueue {
  private jobs: (() => void)[] = []
  add(model: RobotModel, l: Look) {
    model.base.traverse(o => {
      if (!(o instanceof THREE.Mesh) || o.material === shell) return
      this.jobs.push(() => {
        const g = o.geometry as THREE.BufferGeometry
        if (!edgeCache.has(g)) edgeCache.set(g, new THREE.EdgesGeometry(g, 58))
        const lines = new THREE.LineSegments(edgeCache.get(g), l.edge)
        lines.renderOrder = 7
        o.add(lines)
      })
    })
  }
  work(ms: number) { const t = performance.now(); while (this.jobs.length && performance.now() - t < ms) this.jobs.shift()!() }
}

interface Body<T> { model: RobotModel; pos: P2; cursor: PathCursor | null; gait: Gait; maxSpeed?: number; mirror: (o: T) => void; follow: (p: P2[] | null) => void }
const STROBE = [0.2, 0.4, 0.6, 0.8]

/** Runs a copy of a walking robot along a path, several times faster than real time. */
export class Rollout<T extends Body<T>> {
  group = new THREE.Group()
  /** Contacts of the coming steps. */
  prints: Trail
  active = false
  /** True while the ghost is still ahead, working out the motion. */
  running = false
  end: P2 = { x: 0, z: 0 }
  private strobes: { body: RobotModel; look: Look; left: number; pos: P2 }[]
  private look = look(0.13, 0.8, 0.6)
  private total = 1
  private alpha = 0
  private rate = 4
  private lost = 0
  private swinging: boolean[] = []

  constructor(private real: T, private ghost: T, strobes: number, private tick: (g: T, dt: number) => void, edges: EdgeQueue | null) {
    this.paint(ghost.model, this.look)
    this.strobes = Array.from({ length: strobes }, (_, i) => {
      const l = look(0.015 + 0.012 * i, 0.12 + 0.07 * i, 0), body = real.model.ghost(l.fill)
      return { body, look: l, left: 0, pos: { x: 0, z: 0 } }
    })
    this.prints = new Trail(SIGNAL, 0.11, 160)
    this.group.add(ghost.model.root, ...this.strobes.map(s => s.body.root), this.prints.points)
    this.group.traverse(o => { if (o instanceof THREE.Mesh) o.renderOrder = 6 })
    this.group.visible = false
    if (edges) addShell(ghost.model.base)
    edges?.add(ghost.model, this.look)
  }
  private paint(m: RobotModel, l: Look) { m.base.traverse(o => { if (o instanceof THREE.Mesh) o.material = l.fill }) }

  start(path: P2[]) {
    const g = this.ghost
    g.mirror(this.real)
    g.follow(path)
    if (!g.cursor) return
    this.total = g.cursor.total
    this.end = { ...path[path.length - 1] }
    // The whole motion plays in about 1.6 s, whatever its length.
    this.rate = clamp((this.total / (this.real.maxSpeed ?? 2.4) + 0.8) / 1.6, 1, 11)
    this.strobes.forEach(s => { s.left = -1 })
    this.swinging = g.gait.feet.map(f => f.swinging)
    this.prints.end(0)
    this.active = this.running = true
    this.lost = 0
  }
  cancel() { this.active = false }
  get ahead() { return dist2(this.ghost.pos, this.real.pos) }

  update(dt: number, on: number) {
    const g = this.ghost, r = this.real
    if (this.active && this.running) {
      const steps = Math.min(9, Math.max(1, Math.round(this.rate * dt * 30)))
      for (let i = 0; i < steps && g.cursor; i++) {
        this.tick(g, 1 / 30)
        g.gait.feet.forEach((f, k) => { if (this.swinging[k] && !f.swinging) { const n = this.prints.count; this.prints.put(n, f.pos.x * 1.9, f.pos.y * 1.9 + 0.065, f.pos.z * 1.9); this.prints.end(n + 1) } this.swinging[k] = f.swinging })
        const left = g.cursor ? g.cursor.total - g.cursor.done : 0
        const s = this.strobes.find((q, k) => q.left < 0 && 1 - left / this.total >= STROBE[Math.round(k * (STROBE.length - 1) / Math.max(1, this.strobes.length - 1))])
        // On short hops the figures would sit inside each other.
        if (s && this.total > 1.6) { s.body.poseFrom(g.model); s.left = left; s.pos = { ...g.pos } }
      }
      if (!g.cursor) this.running = false
    } else if (this.active) this.tick(g, dt)
    // The real robot has arrived, or is off to somewhere else.
    if (this.active && !this.running) {
      if (dist2(r.pos, this.end) < 0.35) this.active = false
      this.lost = r.cursor ? 0 : this.lost + dt
      if (this.lost > 4) this.active = false
    }
    this.alpha = damp(this.alpha, this.active ? on : 0, this.active ? 14 : 6, dt)
    this.group.visible = this.alpha > 0.01
    if (!this.group.visible) return
    setOpacity(this.look, g.model, this.alpha * clamp(dist2(g.pos, r.pos) * 1.4, 0, 1))
    const left = r.cursor ? r.cursor.total - r.cursor.done : Infinity
    for (const s of this.strobes) setOpacity(s.look, s.body, s.left < 0 || left < s.left + 0.3 ? 0 : this.alpha * clamp(dist2(s.pos, r.pos) - 0.3, 0, 1))
    this.prints.style(this.alpha * 0.9)
  }
}

/** Ghost of the bench arm: flies the coming pick-and-place, afterimages stay until the real arm passes. */
export class ArmGhost {
  group = new THREE.Group()
  tip = new Trail(SIGNAL, 0.03, 120)
  private look = look(0.14, 0.8, 0.75)
  private body: RobotModel
  private ik: SO101
  private strobes: { body: RobotModel; look: Look; at: number }[]
  private cube: THREE.Mesh
  private last = -1
  private plan: ArmBench['future'] = null
  private alpha = 0

  constructor(private arm: ArmBench, strobes: number, edges: EdgeQueue | null) {
    this.body = arm.model.ghost(this.look.fill)
    this.ik = ArmBench.solver(this.body)
    this.strobes = Array.from({ length: strobes }, (_, i) => { const l = look(0.02 + 0.012 * i, 0.14 + 0.06 * i, 0); return { body: arm.model.ghost(l.fill), look: l, at: STROBE[i % 4] } })
    const e = ArmBench.block, geo = new THREE.BoxGeometry(e, e, e)
    this.cube = new THREE.Mesh(geo, this.look.fill)
    this.cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), this.look.edge))
    const local = new THREE.Group()
    local.position.copy(arm.root.position)
    local.add(this.body.root, this.cube, ...this.strobes.map(s => s.body.root))
    this.group.add(local, this.tip.points)
    this.group.traverse(o => { if (o instanceof THREE.Mesh) o.renderOrder = 6 })
    this.group.visible = false
    if (edges) { addShell(this.body.base); this.strobes.forEach(s => addShell(s.body.base)) }
    edges?.add(this.body, this.look)
  }
  update(dt: number, time: number, on: number) {
    const f = this.arm.future
    if (f && f !== this.plan) {
      this.plan = f
      this.last = -1
      this.body.poseFrom(this.arm.model)
      f.samples.forEach((s, i) => { const p = this.arm.toWorld(s.tip); this.tip.put(i, p.x, p.y, p.z) })
    }
    this.alpha = damp(this.alpha, f ? on : 0, f ? 14 : 7, dt)
    this.group.visible = this.alpha > 0.01 && Boolean(this.plan)
    if (!this.group.visible || !this.plan) return
    const { samples, progress } = this.plan, n = samples.length, u = clamp(this.arm.time - this.plan.since, 0, 1.3) / 1.3, e = 1 - (1 - u) ** 2, goal = Math.round((n - 1) * e)
    // Solve every sample in order: the ghost keeps the same elbow side as the real arm will.
    while (this.last < goal) {
      const s = samples[++this.last]
      this.arm.pose(this.body, this.ik, s)
      for (const k of this.strobes) if (this.last === Math.round(k.at * (n - 1))) k.body.poseFrom(this.body)
    }
    const s = samples[goal], p = this.arm.toWorld(s.tip)
    this.cube.visible = s.carry
    this.cube.position.set(p.x - BENCH.x, p.y + 0.01, p.z - BENCH.z)
    this.cube.rotation.y = s.roll
    setOpacity(this.look, this.body, this.alpha)
    for (const k of this.strobes) setOpacity(k.look, k.body, goal >= k.at * (n - 1) && progress < k.at ? this.alpha : 0)
    this.tip.end(goal + 1, Math.floor(progress * n))
    this.tip.style(this.alpha, time * 0.8)
  }
}
