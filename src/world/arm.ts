// Workbench: visitors move blocks, an SO-101 arm picks them up with inverse kinematics on its real
// joints and puts them home.
import * as THREE from 'three'
import { angleDiff, box, C, clamp, cyl, Kit, lerp, puck, smooth, type P2 } from './kit'
import { Chain, type RobotModel } from './robots/model'

export const BENCH = { x: 7.7, z: 6.4, w: 2.9, d: 1.9, top: 1.36 }
/** Enlarged about 1.6x against the other robots: at true size its blocks would be too small to drag. */
const K = 3
const BASE_Z = -0.62, PAN_Z = BASE_Z + 0.0388 * K, S = 0.135, NEAR = 0.15 * K, FAR = 0.252 * K, HOVER = 0.078 * K
const COLORS = ['#b8432f', '#c99a2c', '#3f7f6d', '#3b659c']
const JOINTS = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']
type Script = Generator<undefined, void, number>
interface Tip { a: number; r: number; y: number }
export interface ArmState { tip: Tip; roll: number; grip: number; carry: boolean }
/** Where the arm stacks blocks when nobody gives it work. */
const TOWER: P2 = { x: 0, z: PAN_Z + 0.505 }
const LEGS = 5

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
  private ik: Chain
  /** Tool tip in cylindrical coordinates about the pan axis: angle, radius, height above table. */
  private tip: Tip = { a: 0.2, r: 0.6, y: 0.3 }
  /** World angle of the jaw opening direction. */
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
    k.add(box(w - 0.5, 0.008, 1.12, 0.003), C.mat, { p: [0, top + 0.004, 0.27] }).add(box(0.42, 0.03, 0.36, 0.006), C.alu, { p: [0, top + 0.015, BASE_Z + 0.02] }, 'metal')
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
    model.root.position.set(0, top + 0.03, BASE_Z)
    this.root.add(model.root)
    const q = [0, 0.2, 0.3, 0.9, 0]
    JOINTS.forEach((j, i) => model.set(j, q[i]))
    this.ik = ArmBench.solver(model)
    this.joints = [...model.joints.values()].map(j => j.node)
    this.script = this.run()
  }

  static solver(model: RobotModel) { return new Chain(model, JOINTS, 0.06, new THREE.Vector3(0.012, 0, -0.0931)) }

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
    for (let i = 0; i < 24; i++) {
      const hit = this.blocks.find(o => o !== b && !o.held && Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) < S * 1.75)
      if (!hit) break
      const a = Math.atan2(b.pos.z - hit.pos.z, b.pos.x - hit.pos.x) + (i > 6 ? 0.9 : 0)
      b.pos.x = hit.pos.x + Math.cos(a) * S * 1.8
      b.pos.z = hit.pos.z + Math.sin(a) * S * 1.8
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
  private *move(to: { x: number; z: number; y: number }, roll: number, speed = 0.55, follow?: () => { x: number; z: number }): Script {
    const from = { ...this.tip }, roll0 = this.roll
    const goal = () => { const p = follow ? follow() : to, dx = p.x, dz = p.z - PAN_Z; return { a: Math.atan2(dx, dz), r: Math.hypot(dx, dz), y: to.y } }
    let g = goal()
    const len = Math.hypot((g.a - from.a) * g.r, g.r - from.r, g.y - from.y), T = Math.max(0.24, len / speed + 0.18)
    for (let t = 0; t < T;) {
      t += yield undefined
      g = goal()
      const k = t / T
      if (this.future) this.future.progress = Math.max(this.future.progress, (this.leg + Math.min(k, 1)) / LEGS)
      const e = clamp(k * k * k * (10 - 15 * k + 6 * k * k), 0, 1)
      Object.assign(this.tip, this.mix(from, g, k >= 1 ? 1 : e))
      this.roll = roll0 + angleDiff(roll0 * 4, roll * 4) / 4 * smooth(k)
    }
  }
  private mix(a: Tip, b: Tip, k: number): Tip { return { a: lerp(a.a, b.a, k), r: lerp(a.r, b.r, k), y: lerp(a.y, b.y, k) } }
  toWorld(p: Tip) { return new THREE.Vector3(BENCH.x + Math.sin(p.a) * p.r, BENCH.top + p.y, BENCH.z + PAN_Z + Math.cos(p.a) * p.r) }
  private *gripTo(v: number): Script { while (Math.abs(this.grip - v) > 0.02) { const dt = yield undefined; this.grip += clamp(v - this.grip, -2.6 * dt, 2.6 * dt) } }

  /** Pick a block and put it down at `to`, on top of `level` others. Heights are those of the block's centre over the table. */
  private *pickPlace(b: Block, to: P2, yaw: number, level = 0): Script {
    const low = b.pos.y - BENCH.top - 0.01, high = low + HOVER - S / 2, drop = S / 2 + level * S + 0.008, travel = Math.max(high, drop + HOVER - S / 2)
    this.leg = 0
    yield* this.preview(b, to, yaw, low, travel, drop)
    try {
      yield* this.gripTo(1)
      yield* this.move({ x: b.pos.x, z: b.pos.z, y: high }, b.yaw, 0.75, () => b.pos)
      if (!this.ready(b)) return
      this.leg = 1
      yield* this.move({ x: b.pos.x, z: b.pos.z, y: low }, b.yaw, 0.38)
      if (!this.ready(b)) return
      b.held = true
      yield* this.gripTo(0)
      this.leg = 2
      yield* this.move({ x: b.pos.x, z: b.pos.z, y: travel }, this.roll, 0.5)
      this.leg = 3
      yield* this.move({ ...to, y: travel }, yaw, 0.65)
      this.leg = 4
      yield* this.move({ ...to, y: drop }, yaw, 0.35)
      b.held = false
      b.pos.set(to.x, BENCH.top + drop + 0.01, to.z)
      b.yaw = yaw
    } finally { this.future = null }
    yield* this.gripTo(1)
    yield* this.move({ ...to, y: travel }, yaw, 0.6)
  }

  /** Work out every arm state of the coming pick-and-place on a copy, then give the viewer time to see it. */
  private *preview(b: Block, to: P2, yaw: number, low: number, travel: number, drop: number): Script {
    if (!this.foresee) return
    const polar = (x: number, z: number, y: number): Tip => ({ a: Math.atan2(x, z - PAN_Z), r: Math.hypot(x, z - PAN_Z), y })
    const stops = [{ ...this.tip }, polar(b.pos.x, b.pos.z, low + HOVER - S / 2), polar(b.pos.x, b.pos.z, low), polar(b.pos.x, b.pos.z, travel), polar(to.x, to.z, travel), polar(to.x, to.z, drop)]
    const samples: ArmState[] = []
    for (let i = 0; i < LEGS; i++) for (let k = 0; k < 16; k++) {
      const u = smooth(k / 16), from = i === 0 ? this.roll : b.yaw, goal = i === 0 ? b.yaw : i < 3 ? b.yaw : yaw
      samples.push({ tip: this.mix(stops[i], stops[i + 1], u), roll: from + angleDiff(from * 4, goal * 4) / 4 * (i === 0 || i === 3 ? u : 1), grip: i < 2 ? 1 : 0, carry: i >= 2 })
    }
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
        // Stack what is lying around, nearest first.
        const tip = this.tipLocal(), n = this.tower
        const next = this.blocks.filter(b => !this.inTower(b) && this.ready(b)).sort((p, q) => p.pos.distanceTo(tip) - q.pos.distanceTo(tip))[0]
        if (next) { this.busy = true; yield* this.pickPlace(next, TOWER, 0, n); continue }
        if (n === this.blocks.length) {
          this.onTower?.()
          yield* this.move({ x: 0.42, z: PAN_Z + 0.42, y: 0.5 }, 0, 0.6)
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
      if (this.busy) { yield* this.move({ x: 0.12, z: PAN_Z + 0.55, y: 0.3 }, 0, 0.5); this.busy = false }
      this.idle += yield undefined
      if (this.selfDemo && this.idle > 9 && this.blocks.every(b => this.ready(b))) this.stack()
    }
  }
  private tipLocal() { return new THREE.Vector3(Math.sin(this.tip.a) * this.tip.r, BENCH.top, PAN_Z + Math.cos(this.tip.a) * this.tip.r) }

  update(dt: number) {
    this.t += dt
    this.script.next(dt)
    const breathe = this.busy ? 0 : Math.sin(this.t * 0.9) * 0.02
    this.pose(this.model, this.ik, { tip: { ...this.tip, y: this.tip.y + breathe }, roll: this.roll, grip: this.grip })
    const jaw = this.jawAngle(this.tip.a)
    for (const b of this.blocks) {
      const rest = this.floor(b)
      if (b.held) {
        const p = this.tipLocal()
        b.pos.set(p.x, BENCH.top + this.tip.y + 0.01, p.z)
        b.yaw = jaw
      } else if (!b.dragged && b.pos.y > rest + 1e-4) {
        b.vy -= 14 * dt
        b.pos.y = Math.max(rest, b.pos.y + b.vy * dt)
        if (b.pos.y === rest) b.vy = 0
      }
      b.mesh.position.set(b.pos.x, b.pos.y, b.pos.z)
      b.mesh.rotation.y = b.yaw
    }
  }
  /** Whole-arm IK for the real arm or a ghost: tip position plus "gripper points down", jaws opening along `roll`. */
  pose(model: RobotModel, ik: Chain, { tip, roll, grip }: Omit<ArmState, 'carry'>) {
    // The tip frame lies on the fixed jaw, half a block away from the block centre.
    const { a, r, y } = tip, jaw = this.jawAngle(a, roll), off = S / 2 + 0.006
    const px = Math.sin(a) * r - Math.sin(jaw) * off, pz = PAN_Z + Math.cos(a) * r - Math.cos(jaw) * off
    // Robot axes: x = three z, y = three x, z = up.
    const target = new THREE.Vector3((pz - BASE_Z) / K, px / K, (y - 0.03) / K), ox = Math.cos(jaw), oy = Math.sin(jaw)
    ik.solve(target, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(ox, oy, 0), new THREE.Vector3(-oy, ox, 0), new THREE.Vector3(0, 0, 1))), 5)
    model.set('gripper', lerp(0.52, 1.15, grip))
  }
  /** Blocks look the same every quarter turn: use the opening closest to straight ahead of the arm. */
  jawAngle(a: number, roll = this.roll) { return roll + Math.round((a - roll) / (Math.PI / 2)) * (Math.PI / 2) }
  static readonly block = S
}
