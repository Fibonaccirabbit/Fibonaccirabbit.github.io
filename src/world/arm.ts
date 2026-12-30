// Workbench: visitors move blocks, an SO-101 arm picks them up with inverse kinematics on its real
// joints and puts them home.
import * as THREE from 'three'
import { angleDiff, box, C, clamp, cyl, damp, Kit, lerp, puck, smooth, type P2 } from './kit'
import type { RobotModel } from './robots/model'
import { SO101 } from './robots/so101'

export const BENCH = { x: 7.7, z: 6.4, w: 2.9, d: 1.9, top: 1.36 }
/** Enlarged about 1.6x against the other robots: at true size its blocks would be too small to drag. */
const K = 3
/** Height of the arm's foot over the table: on its post it can stack four blocks with the gripper upright. */
const POST = 0.22
const BASE_Z = -0.62, PAN_Z = BASE_Z + 0.0388 * K, S = 0.12, NEAR = 0.15 * K, FAR = 0.252 * K
const COLORS = ['#b8432f', '#c99a2c', '#3f7f6d', '#3b659c']
/** A carried block keeps `GAP` above blocks closer than `REACH`; the hand never travels lower than `LOW`. */
const GAP = 0.03, REACH = 0.27, LOW = 0.2
type Script<T = void> = Generator<undefined, T, number>
interface Tip { a: number; r: number; y: number }
interface Leg { at: (u: number) => { tip: Tip; roll: number }; len: number; speed: number; carry: boolean }
export interface ArmState { tip: Tip; roll: number; grip: number; carry: boolean }
/** Where the arm stacks blocks when nobody gives it work. */
const TOWER: P2 = { x: 0, z: PAN_Z + 0.47 }

export interface Block { mesh: THREE.Group; home: P2; pos: THREE.Vector3; yaw: number; held: boolean; dragged: boolean; vy: number }

export class ArmBench {
  root = new THREE.Group()
  blocks: Block[] = []
  joints: THREE.Object3D[] = []
  /** Picks and places finished since load. */
  placed = 0
  busy = false
  /** Off while a visitor is at the bench, so the arm waits for them. */
  selfDemo = true
  /** Robot vision: work out the whole pick-and-place first and show it before moving. */
  foresee = false
  /** The next pick-and-place: arm states from start to release, and how far the real arm has got (0..1). */
  future: { samples: ArmState[]; progress: number; since: number } | null = null
  onTower: (() => void) | null = null
  private ik: SO101
  private legs = 1
  private breath = 0
  /** Where the next block is going. */
  private target: P2 | null = null
  /** Tool tip in cylindrical coordinates about the pan axis: angle, radius, height above table. */
  private tip: Tip = { a: 0.2, r: 0.6, y: 0.3 }
  /** Direction in which the jaws open; turns continuously. */
  private roll = 0.2
  private grip = 1
  private script: Script
  private leg = 0
  private building = false
  private idle = 5
  private t = 0
  get time() { return this.t }
  onPlaced: (() => void) | null = null

  constructor(readonly model: RobotModel) {
    this.root.position.set(BENCH.x, 0, BENCH.z)
    const { w, d, top } = BENCH, k = new Kit()
    // Aluminium-profile bench with a dark laminate top.
    k.add(box(w, 0.07, d, 0.012), C.benchTop, { p: [0, top - 0.035, 0] }).add(box(w + 0.02, 0.05, d + 0.02, 0.01), C.dark, { p: [0, top - 0.075, 0] })
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(box(0.085, top - 0.1, 0.085, 0.01), C.alu, { p: [sx * (w / 2 - 0.09), (top - 0.1) / 2, sz * (d / 2 - 0.09)] }, 'metal').add(puck(0.06, 0.05, 0.01), C.dark, { p: [sx * (w / 2 - 0.09), 0.025, sz * (d / 2 - 0.09)] })
    for (const sz of [-1, 1]) k.add(box(w - 0.2, 0.08, 0.06, 0.008), C.alu, { p: [0, 0.32, sz * (d / 2 - 0.09)] }, 'metal')
    k.add(box(w - 0.2, 0.035, d - 0.2, 0.008), C.panel, { p: [0, 0.36, 0] })
    k.add(box(0.7, 0.4, 0.55, 0.02), C.dark, { p: [-0.7, 0.58, 0] }).add(box(0.5, 0.03, 0.01, 0.003), '#4fd0a8', { p: [-0.7, 0.7, 0.281] }, 'glow').add(box(0.6, 0.3, 0.5, 0.02), C.tote, { p: [0.6, 0.53, 0] })
    // Work mat, clamp plate, controller, camera mast looking down at the blocks.
    k.add(box(w - 0.5, 0.008, 1.12, 0.003), C.mat, { p: [0, top + 0.004, 0.27] }).add(box(0.42, 0.03, 0.36, 0.006), C.alu, { p: [0, top + 0.015, BASE_Z + 0.02] }, 'metal').add(box(0.24, POST - 0.05, 0.22, 0.012), C.dark, { p: [0, top + POST / 2, BASE_Z + 0.02] }).add(box(0.36, 0.024, 0.3, 0.006), C.alu, { p: [0, top + POST - 0.012, BASE_Z + 0.02] }, 'metal')
    k.add(box(0.34, 0.09, 0.22, 0.01), C.dark, { p: [-1.05, top + 0.045, -0.72] }).add(box(0.02, 0.012, 0.012, 0.003), '#4fd0a8', { p: [-1.14, top + 0.06, -0.607] }, 'glow')
    k.add(box(0.05, 1.05, 0.05, 0.006), C.alu, { p: [1.25, top + 0.52, -0.78] }, 'metal').add(box(0.05, 0.05, 0.62, 0.006), C.alu, { p: [1.25, top + 1.02, -0.49] }, 'metal')
      .add(box(0.22, 0.06, 0.06, 0.02), C.dark, { p: [1.18, top + 0.97, -0.2], r: [0.5, 0, 0.5] }).add(cyl(0.02, 0.02, 0.02, 12), '#1d3d5c', { p: [1.14, top + 0.945, -0.17], r: [0.5, 0, 0.5] }, 'gloss')
    COLORS.forEach((color, i) => {
      const a = [-1.0, -0.34, 0.34, 1.0][i], home = { x: Math.sin(a) * 0.235 * K, z: PAN_Z + Math.cos(a) * 0.235 * K }, e = S / 2 + 0.035
      for (const q of [-1, 1]) k.add(box(2 * e + 0.014, 0.004, 0.014, 0.001), color, { p: [home.x, top + 0.01, home.z + q * e] }).add(box(0.014, 0.004, 2 * e, 0.001), color, { p: [home.x + q * e, top + 0.01, home.z] })
      const mesh = new Kit().add(box(S, S, S, 0.008, 2), color).add(box(S * 0.62, 0.003, S * 0.62, 0.001), '#e9ebec', { p: [0, S / 2, 0] }).add(box(S * 0.36, 0.004, S * 0.36, 0.001), '#15181b', { p: [0, S / 2, 0] }).build()
      this.blocks.push({ mesh, home, pos: new THREE.Vector3(home.x, top + S / 2 + 0.01, home.z), yaw: 0, held: false, dragged: false, vy: 0 })
      this.root.add(mesh)
    })
    this.root.add(k.build())

    model.root.scale.setScalar(K)
    model.root.position.set(0, top + POST, BASE_Z)
    this.root.add(model.root)
    this.ik = ArmBench.solver(model)
    this.joints = [...model.joints.values()].map(j => j.node)
    this.script = this.run()
  }

  /** The tool is the centre of a held block: half a block and a hair away from the fixed jaw. */
  static solver(model: RobotModel) { return new SO101(model, new THREE.Vector3(-0.0078 + (S / 2 + 0.002) / K, 0, -0.0931)) }

  // ── Block placement by the visitor ──
  /** Keep a block on the table, reachable and not overlapping another one. */
  settle(b: Block) {
    const fix = () => {
      b.pos.x = clamp(b.pos.x, -BENCH.w / 2 + 0.3, BENCH.w / 2 - 0.3)
      b.pos.z = clamp(b.pos.z, PAN_Z + 0.1, BENCH.d / 2 - 0.15)
      const dx = b.pos.x, dz = b.pos.z - PAN_Z, r = Math.hypot(dx, dz), k = clamp(r, NEAR, FAR) / (r || 1)
      b.pos.x = dx * k
      b.pos.z = PAN_Z + dz * k
    }
    fix()
    const taken = this.blocks.filter(o => o !== b && !o.held).map(o => ({ x: o.pos.x, z: o.pos.z, r: o.pos.y > BENCH.top + S ? 0.3 : S * 1.95 }))
    // Also stay out from under the hand and off the spot it is about to use.
    const { a, r, y } = this.tip
    if (y < 0.5) taken.push({ x: Math.sin(a) * r, z: PAN_Z + Math.cos(a) * r, r: 0.27 })
    if (this.target) taken.push({ ...this.target, r: 0.3 })
    for (let i = 0; i < 40; i++) {
      const hit = taken.find(o => Math.hypot(o.x - b.pos.x, o.z - b.pos.z) < o.r)
      if (!hit) break
      const a = Math.atan2(b.pos.z - hit.z, b.pos.x - hit.x) + (i > 6 ? 0.9 : 0)
      b.pos.x = hit.x + Math.cos(a) * (hit.r + 0.006)
      b.pos.z = hit.z + Math.sin(a) * (hit.r + 0.006)
      fix()
    }
  }
  private away(b: Block) { return Math.hypot(b.pos.x - b.home.x, b.pos.z - b.home.z) > 0.03 || Math.abs(angleDiff(b.yaw * 4, 0)) > 0.3 }
  /** Resting height of a block: on the table, or on whatever lies under it. */
  private floor(b: Block) {
    let y = BENCH.top + S / 2 + 0.01
    for (const o of this.blocks) if (o !== b && !o.held && !o.dragged && o.pos.y < b.pos.y - S * 0.5 && Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) < S * 0.6) y = Math.max(y, o.pos.y + S)
    return y
  }
  private ready(b: Block) { return !b.dragged && !b.held && Math.abs(b.pos.y - this.floor(b)) < 0.02 && !this.blocks.some(o => o !== b && o.pos.y > b.pos.y + S * 0.5 && Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) < S * 0.6) }
  private inTower(b: Block) { return !b.held && Math.hypot(b.pos.x - TOWER.x, b.pos.z - TOWER.z) < 0.04 }
  get tower() { return this.blocks.filter(b => this.inTower(b)).length }
  /** Stack all blocks; a visitor can ask for it too. */
  stack() { this.building = true; this.idle = 0 }

  // ── Motion scripts ──
  toWorld(p: Tip) { return new THREE.Vector3(BENCH.x + Math.sin(p.a) * p.r, BENCH.top + p.y, BENCH.z + PAN_Z + Math.cos(p.a) * p.r) }
  private polar(x: number, z: number, y: number): Tip { return { a: Math.atan2(x, z - PAN_Z), r: Math.hypot(x, z - PAN_Z), y } }
  /** Blocks look the same every quarter turn: use the opening closest to straight ahead of the arm. */
  private facing(a: number, yaw: number) { return yaw + Math.round((a - yaw) / (Math.PI / 2)) * (Math.PI / 2) }
  /** The same, but turned a quarter when the jaws would touch a neighbour. */
  private grasp(p: P2, a: number, yaw: number, held: Block) {
    const best = this.facing(a, yaw)
    const touch = (jaw: number) => {
      let worst = 0
      for (const o of this.blocks) {
        const dx = o.pos.x - p.x, dz = o.pos.z - p.z
        if (o === held || Math.hypot(dx, dz) < S * 0.6) continue
        // Neighbour in the hand's frame: along the opening the fixed jaw is on the near side, the moving one swings out on the far side.
        const along = dx * Math.sin(jaw) + dz * Math.cos(jaw), tall = o.pos.y > BENCH.top + S, across = Math.abs(dx * Math.cos(jaw) - dz * Math.sin(jaw)), half = S * 0.62
        // The fingers are slim; the servos above them are not.
        worst = Math.max(worst, Math.min((tall ? 0.14 : 0.05) + half - across, along + (tall ? 0.17 : 0.12) + half, 0.2 + half - along))
      }
      return worst
    }
    let pick = best, cost = touch(best)
    for (const q of [-1, 1]) { const jaw = best + q * Math.PI / 2, c = touch(jaw); if (Math.abs(jaw - a) < 2.4 && c < cost - 0.01) { pick = jaw; cost = c } }
    return pick
  }
  /** Lowest height at which the hand, empty or with a block, clears everything near this spot. */
  private clear(p: P2, held?: Block) {
    let y = LOW
    for (const o of this.blocks) if (o !== held && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < REACH) y = Math.max(y, o.pos.y - BENCH.top + S + (held ? GAP : 0.004))
    return y
  }
  /** Up, across and down again; the way across rises early enough to pass over whatever is there. */
  private hop(from: Tip, to: Tip, roll0: number, roll1: number, carry: boolean, speeds: [number, number, number], held?: Block): Leg[] {
    const N = 40, need: number[] = [], len = Math.hypot((to.a - from.a) * Math.max(from.r, to.r), to.r - from.r)
    for (let i = 0; i <= N; i++) { const a = lerp(from.a, to.a, i / N), r = lerp(from.r, to.r, i / N); need.push(this.clear({ x: Math.sin(a) * r, z: PAN_Z + Math.cos(a) * r }, held)) }
    const env = need.map((_, i) => Math.max(...need.map((h, k) => h - 1.1 * len * Math.abs(i - k) / N)))
    env[0] = Math.max(env[0], from.y)
    for (let i = 1; i <= N; i++) env[i] = Math.max(env[i], env[0] - 1.1 * len * i / N)
    const at = (u: number) => { const k = clamp(u, 0, 1) * N, i = Math.min(N - 1, Math.floor(k)); return lerp(env[i], env[i + 1], k - i) }
    // Averaging rounds the corners off; the ends stay where they are.
    const y = (u: number) => { const w = Math.min(0.08, u, 1 - u); let t = 0; for (let k = -3; k <= 3; k++) t += at(u + w * k / 3); return t / 7 }
    const climb = Math.abs(env[N] - env[0]) + 2 * Math.max(0, Math.max(...env) - Math.max(env[0], env[N])), legs: Leg[] = []
    if (env[0] - from.y > 0.004) legs.push({ at: u => ({ tip: { ...from, y: lerp(from.y, env[0], u) }, roll: roll0 }), len: env[0] - from.y, speed: speeds[0], carry })
    if (len > 0.004 || Math.abs(roll1 - roll0) > 0.005) legs.push({ at: u => ({ tip: { a: lerp(from.a, to.a, u), r: lerp(from.r, to.r, u), y: y(u) }, roll: lerp(roll0, roll1, u) }), len: Math.hypot(len, climb) + Math.abs(roll1 - roll0) * 0.2, speed: speeds[1], carry })
    if (Math.abs(env[N] - to.y) > 0.004) legs.push({ at: u => ({ tip: { ...to, y: lerp(env[N], to.y, u) }, roll: roll1 }), len: Math.abs(env[N] - to.y), speed: speeds[2], carry })
    return legs
  }
  /** Runs the legs one after the other. Comes to a soft stop and returns false as soon as `ok` fails. */
  private *follow(legs: Leg[], ok: () => boolean = () => true): Script<boolean> {
    for (const leg of legs) {
      const T = Math.max(0.3, leg.len / leg.speed * 1.25 + 0.15)
      for (let t = 0; t < T;) {
        const dt = yield undefined
        if (!ok()) {
          for (let k = 0; k < 0.3;) { const d = yield undefined, e = Math.max(0, 1 - k / 0.3); k += d; t = Math.min(T, t + d * e); this.take(leg, t / T) }
          return false
        }
        t += dt
        this.take(leg, Math.min(1, t / T))
        if (this.future) this.future.progress = Math.max(this.future.progress, (this.leg + Math.min(1, t / T)) / this.legs)
      }
      this.leg++
    }
    return true
  }
  private take(leg: Leg, k: number) { const s = leg.at(k * k * k * (10 - 15 * k + 6 * k * k)); this.tip = { ...s.tip }; this.roll = s.roll }
  private *go(x: number, z: number, y: number, speed: number): Script { const to = this.polar(x, z, y); yield* this.follow(this.hop(this.tip, to, this.roll, this.facing(to.a, 0), false, [speed, speed, speed])) }
  private *gripTo(v: number): Script { while (Math.abs(this.grip - v) > 0.001) { const dt = yield undefined; this.grip += clamp(v - this.grip, -3 * dt, 3 * dt) } }

  /** Pick a block and put it down at `to`, on top of `level` others. */
  private *pickPlace(b: Block, to: P2, yaw: number, level = 0): Script {
    const at = b.pos.clone(), pick = this.polar(at.x, at.z, at.y - BENCH.top - 0.01), put = this.polar(to.x, to.z, S / 2 + level * S + 0.004)
    const r1 = this.grasp(at, pick.a, b.yaw, b), r2 = level ? this.facing(put.a, yaw) : this.grasp(to, put.a, yaw, b)
    const reach = this.hop(this.tip, pick, this.roll, r1, false, [0.6, 0.75, 0.42]), carry = this.hop(pick, put, r1, r2, true, [0.5, 0.65, 0.36], b)
    this.leg = 0
    this.legs = reach.length + carry.length
    this.target = to
    try {
      yield* this.preview([...reach, ...carry])
      yield* this.gripTo(1)
      if (!(yield* this.follow(reach, () => this.ready(b) && b.pos.distanceTo(at) < 0.012))) return
      b.held = true
      yield* this.gripTo(0)
      yield* this.follow(carry)
      b.held = false
      b.pos.set(to.x, BENCH.top + put.y + 0.01, to.z)
      b.yaw = r2
    } finally { this.future = this.target = null }
    yield* this.gripTo(1)
    const up = { ...put, y: this.clear(to) }
    yield* this.follow([{ at: u => ({ tip: { ...put, y: lerp(put.y, up.y, u) }, roll: r2 }), len: up.y - put.y, speed: 0.5, carry: false }])
  }

  /** Show every arm state of the coming pick-and-place on a copy, and give the viewer time to see it. */
  private *preview(legs: Leg[]): Script {
    if (!this.foresee) return
    const n = Math.floor(100 / legs.length), samples: ArmState[] = []
    for (const l of legs) for (let k = 0; k < n; k++) samples.push({ ...l.at(smooth(k / n)), grip: l.carry ? 0 : 1, carry: l.carry })
    this.future = { samples, progress: 0, since: this.t }
    for (let t = 0; t < 1.5;) t += yield undefined
  }

  private occupied(p: P2, by?: Block) { return this.blocks.some(o => o !== by && !o.held && o.pos.y < BENCH.top + S && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < S * 1.5) }
  private freeSpot(b: Block): P2 {
    const probe = { ...b, pos: new THREE.Vector3(-0.35 + Math.random() * 0.7, 0, PAN_Z + 0.42 + Math.random() * 0.12) }
    this.blocks = this.blocks.map(x => (x === b ? probe : x))
    this.settle(probe)
    this.blocks = this.blocks.map(x => (x === probe ? b : x))
    return { x: probe.pos.x, z: probe.pos.z }
  }

  private *run(): Script {
    for (;;) {
      if (this.building) {
        // Stack what is lying around, starting next to the tower while it is still low.
        const n = this.tower, near = (b: Block) => Math.hypot(b.pos.x - TOWER.x, b.pos.z - TOWER.z)
        const next = this.blocks.filter(b => !this.inTower(b) && this.ready(b)).sort((p, q) => near(p) - near(q))[0]
        if (next) { this.busy = true; yield* this.pickPlace(next, TOWER, 0, n); continue }
        if (n === this.blocks.length) {
          this.onTower?.()
          yield* this.go(0.36, PAN_Z + 0.36, 0.36, 0.6)
          for (let t = 0; t < 7 && this.tower === n && this.selfDemo;) t += yield undefined
        }
        this.building = false
        continue
      }
      const away = this.blocks.filter(b => this.away(b) && this.ready(b)).sort((p, q) => q.pos.y - p.pos.y)
      const next = away.find(b => !this.occupied(b.home, b))
      if (next) {
        this.busy = true
        this.idle = 0
        yield* this.pickPlace(next, next.home, 0)
        if (!this.away(next) && !next.held) { this.placed++; this.onPlaced?.() }
        continue
      }
      if (away.length) {
        // Every pad that is needed is occupied: make room first.
        this.busy = true
        yield* this.pickPlace(away[0], this.freeSpot(away[0]), 0)
        continue
      }
      if (this.busy) { yield* this.go(0.12, PAN_Z + 0.55, 0.3, 0.5); this.busy = false }
      this.idle += yield undefined
      if (this.selfDemo && this.idle > 9 && this.blocks.every(b => this.ready(b))) this.stack()
    }
  }
  update(dt: number) {
    this.t += dt
    this.script.next(dt)
    this.breath = damp(this.breath, this.busy ? 0 : 1, 2.5, dt)
    this.pose(this.model, this.ik, { tip: { ...this.tip, y: this.tip.y + Math.sin(this.t * 0.9) * 0.02 * this.breath }, roll: this.roll, grip: this.grip })
    for (const b of this.blocks) {
      const rest = this.floor(b)
      if (b.held) {
        // Carried exactly where the gripper really is, tilt included. Robot axes: x = three z, y = three x.
        const p = this.ik.pos
        b.pos.set(p.y * K, BENCH.top + POST + p.z * K, BASE_Z + p.x * K)
        b.yaw = this.roll
        this.ik.tilt(_q)
        b.mesh.quaternion.set(_q.y, _q.z, _q.x, _q.w).multiply(_y.setFromAxisAngle(UP, b.yaw))
      } else if (!b.dragged && b.pos.y > rest + 1e-4) {
        b.vy -= 14 * dt
        b.pos.y = Math.max(rest, b.pos.y + b.vy * dt)
        if (b.pos.y === rest) b.vy = 0
      }
      b.mesh.position.set(b.pos.x, b.pos.y, b.pos.z)
      if (!b.held) b.mesh.quaternion.setFromAxisAngle(UP, b.yaw)
    }
  }
  /** Whole-arm IK for the real arm or a ghost: the block centre at `tip`, gripper down, jaws opening along `roll`. */
  pose(model: RobotModel, ik: SO101, { tip, roll, grip }: Omit<ArmState, 'carry'>) {
    ik.solve(_t.set((PAN_Z - BASE_Z + Math.cos(tip.a) * tip.r) / K, Math.sin(tip.a) * tip.r / K, (tip.y + 0.01 - POST) / K), roll)
    model.set('gripper', lerp(0.4, 0.85, grip))
  }
  static readonly block = S
}
const UP = new THREE.Vector3(0, 1, 0), _t = new THREE.Vector3(), _q = new THREE.Quaternion(), _y = new THREE.Quaternion()
