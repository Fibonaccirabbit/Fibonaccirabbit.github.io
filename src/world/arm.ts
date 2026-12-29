// Workbench: visitors move blocks, the arm picks them up with analytic IK and puts them home.
import * as THREE from 'three'
import { angleDiff, ball, box, C, clamp, cyl, Kit, lerp, puck, smooth, torus, type P2 } from './kit'

export const BENCH = { x: 7.7, z: 6.5, w: 3.5, d: 2.3, top: 0.86 }
const BASE_Z = -0.66, SHOULDER = 0.5, L1 = 0.98, L2 = 0.86, TOOL = 0.4, S = 0.3
const COLORS = [C.coral, C.mustard, C.teal, C.blue]
type Script = Generator<undefined, void, number>

export interface Block { mesh: THREE.Group; home: P2; pos: THREE.Vector3; yaw: number; held: boolean; dragged: boolean; vy: number; color: string }

export class ArmBench {
  root = new THREE.Group()
  blocks: Block[] = []
  joints: THREE.Object3D[] = []
  /** Picks and places finished since load. */
  placed = 0
  busy = false
  /** Off while a visitor is at the bench, so the arm waits for them. */
  selfDemo = true
  /** Tip path being executed, in world space, for robot vision. */
  plannedPath: THREE.Vector3[] = []
  private yawJ = new THREE.Group()
  private upper = new THREE.Group()
  private fore = new THREE.Group()
  private wrist = new THREE.Group()
  private fingers: THREE.Group[] = []
  /** Tip in cylindrical coordinates about the base: angle, radius, height above table. */
  private tip = { a: 0.35, r: 0.95, y: 0.95 }
  private roll = 0
  private grip = 1
  private script: Script
  private idle = 3
  private t = 0
  onPlaced: (() => void) | null = null

  constructor() {
    this.root.position.set(BENCH.x, 0, BENCH.z)
    const { w, d, top } = BENCH
    const table = new Kit()
      .add(box(w, 0.12, d, 0.05), C.ply, { p: [0, top - 0.06, 0] }).add(box(w - 0.2, 0.1, d - 0.2, 0.03), C.woodDark, { p: [0, top - 0.16, 0] })
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) table.add(cyl(0.075, 0.055, top - 0.12, 14), C.wood, { p: [sx * (w / 2 - 0.2), (top - 0.12) / 2, sz * (d / 2 - 0.2)] })
    table.add(box(w - 0.6, 0.05, d - 0.7, 0.02), C.wood, { p: [0, 0.22, 0] })
      .add(box(0.5, 0.26, 0.4, 0.04), C.blue, { p: [-0.9, 0.38, 0] }).add(box(0.44, 0.2, 0.36, 0.04), C.mustard, { p: [-0.25, 0.35, 0.05] }).add(puck(0.16, 0.24), C.paper, { p: [0.7, 0.37, 0] })
      .add(box(w - 0.34, 0.018, 1.36, 0.008), '#dfe8e2', { p: [0, top + 0.004, 0.36] })
      .add(puck(0.3, 0.09), C.joint, { p: [0, top + 0.045, BASE_Z] }).add(puck(0.235, 0.16, 0.04), C.shell, { p: [0, top + 0.16, BASE_Z] })
      .add(box(0.34, 0.24, 0.26, 0.05), C.joint, { p: [-1.25, top + 0.12, -0.75] }).add(ball(0.03, 10), '#7de0d2', { p: [-1.33, top + 0.255, -0.68] }, 'glow').add(ball(0.03, 10), C.accent, { p: [-1.2, top + 0.255, -0.68] })
      .add(torus(0.35, 0.02, Math.PI), C.joint, { p: [-0.72, top + 0.03, -0.75], r: [Math.PI / 2, 0, 0] })
    COLORS.forEach((color, i) => {
      const home = { x: -1.2 + i * 0.8, z: 0.76 }
      table.add(box(S + 0.16, 0.026, S + 0.16, 0.012), color, { p: [home.x, top + 0.014, home.z] }).add(box(S + 0.07, 0.03, S + 0.07, 0.012), '#f4f1e8', { p: [home.x, top + 0.0145, home.z] })
      const mesh = new Kit().add(box(S, S, S, 0.045, 3), color).add(puck(0.075, 0.014, 0.005), C.paper, { p: [0, S / 2, 0] })
        .add(puck(0.075, 0.014, 0.005), C.paper, { p: [0, 0, S / 2], r: [Math.PI / 2, 0, 0] }).add(puck(0.075, 0.014, 0.005), C.paper, { p: [S / 2, 0, 0], r: [0, 0, Math.PI / 2] }).build()
      this.blocks.push({ mesh, home, pos: new THREE.Vector3(home.x, top + S / 2 + 0.02, home.z), yaw: 0, held: false, dragged: false, vy: 0, color })
      this.root.add(mesh)
    })
    this.root.add(table.build({ groundShade: 0.14 }))

    this.yawJ.position.set(0, top + 0.24, BASE_Z)
    this.yawJ.add(new Kit().add(puck(0.215, 0.12, 0.03), C.joint).add(box(0.12, 0.42, 0.3, 0.05, 3), C.shell, { p: [0.17, 0.2, 0] }).add(box(0.12, 0.42, 0.3, 0.05, 3), C.shell, { p: [-0.17, 0.2, 0] }).build())
    this.upper.position.y = SHOULDER - 0.24
    this.upper.add(new Kit().add(puck(0.15, 0.24), C.joint, { r: [0, 0, Math.PI / 2] }).add(puck(0.09, 0.48), C.accent, { r: [0, 0, Math.PI / 2] })
      .add(box(0.2, L1 - 0.1, 0.2, 0.08, 3), C.shell, { p: [0, L1 / 2, 0] }).add(box(0.21, 0.3, 0.08, 0.02), C.accent, { p: [0, L1 * 0.5, 0.075] }).build())
    this.fore.position.y = L1
    this.fore.add(new Kit().add(puck(0.125, 0.28), C.joint, { r: [0, 0, Math.PI / 2] }).add(puck(0.075, 0.31), C.accent, { r: [0, 0, Math.PI / 2] })
      .add(box(0.16, L2 - 0.08, 0.16, 0.065, 3), C.shell, { p: [0, L2 / 2, 0] }).build())
    this.wrist.position.y = L2
    this.wrist.add(new Kit().add(puck(0.09, 0.2), C.joint, { r: [0, 0, Math.PI / 2] }).add(cyl(0.065, 0.075, 0.16), C.shell, { p: [0, -0.1, 0] })
      .add(box(0.4, 0.07, 0.15, 0.03), C.joint, { p: [0, -0.2, 0] }).add(ball(0.022, 10), '#7de0d2', { p: [0, -0.12, 0.08] }, 'glow').build())
    for (const side of [-1, 1]) {
      const f = new Kit().add(box(0.045, 0.24, 0.12, 0.018), C.joint, { p: [0, -0.12, 0] }).add(box(0.02, 0.1, 0.1, 0.008), C.accent, { p: [-side * 0.026, -0.18, 0] }).build()
      f.position.y = -0.22
      f.userData.side = side
      this.fingers.push(f)
      this.wrist.add(f)
    }
    this.root.add(this.yawJ)
    this.yawJ.add(this.upper)
    this.upper.add(this.fore)
    this.fore.add(this.wrist)
    this.joints = [this.yawJ, this.upper, this.fore, this.wrist]
    this.script = this.run()
  }

  // ── Block placement by the visitor ──
  /** Keep a block on the table, reachable and not overlapping another one. */
  settle(b: Block) {
    const fix = () => {
      b.pos.x = clamp(b.pos.x, -BENCH.w / 2 + 0.28, BENCH.w / 2 - 0.28)
      b.pos.z = clamp(b.pos.z, -0.18, BENCH.d / 2 - 0.24)
      const dx = b.pos.x, dz = b.pos.z - BASE_Z, r = Math.hypot(dx, dz), k = clamp(r, 0.62, 1.74) / (r || 1)
      b.pos.x = dx * k
      b.pos.z = BASE_Z + dz * k
    }
    fix()
    for (let i = 0; i < 24; i++) {
      const hit = this.blocks.find(o => o !== b && !o.held && Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z) < S * 1.5)
      if (!hit) break
      const a = Math.atan2(b.pos.z - hit.pos.z, b.pos.x - hit.pos.x) + (i > 6 ? 0.9 : 0)
      b.pos.x = hit.pos.x + Math.cos(a) * S * 1.55
      b.pos.z = hit.pos.z + Math.sin(a) * S * 1.55
      fix()
    }
  }
  private away(b: Block) { return Math.hypot(b.pos.x - b.home.x, b.pos.z - b.home.z) > 0.07 || Math.abs(angleDiff(b.yaw * 4, 0)) > 0.3 }
  private ready(b: Block) { return !b.dragged && !b.held && Math.abs(b.pos.y - (BENCH.top + S / 2 + 0.02)) < 0.02 }

  // ── Motion scripts ──
  private *move(to: { x: number; z: number; y: number }, roll: number, speed = 1.35, follow?: () => { x: number; z: number }): Script {
    const from = { ...this.tip }, roll0 = this.roll
    const goal = () => { const p = follow ? follow() : to, dx = p.x, dz = p.z - BASE_Z; return { a: Math.atan2(dx, dz), r: Math.hypot(dx, dz), y: to.y } }
    let g = goal()
    const len = Math.hypot((g.a - from.a) * g.r, g.r - from.r, g.y - from.y), T = Math.max(0.24, len / speed + 0.18)
    this.plannedPath = Array.from({ length: 24 }, (_, i) => this.toWorld(this.mix(from, g, i / 23)))
    for (let t = 0; t < T;) {
      t += yield undefined
      g = goal()
      const k = t / T, e = clamp(k * k * k * (10 - 15 * k + 6 * k * k), 0, 1)
      Object.assign(this.tip, this.mix(from, g, k >= 1 ? 1 : e))
      this.roll = roll0 + angleDiff(roll0 * 2, roll * 2) / 2 * smooth(k)
    }
  }
  private mix(a: typeof this.tip, b: typeof this.tip, k: number) { return { a: lerp(a.a, b.a, k), r: lerp(a.r, b.r, k), y: lerp(a.y, b.y, k) } }
  private toWorld(p: typeof this.tip) { return new THREE.Vector3(BENCH.x + Math.sin(p.a) * p.r, BENCH.top + p.y, BENCH.z + BASE_Z + Math.cos(p.a) * p.r) }
  private *gripTo(v: number): Script { while (Math.abs(this.grip - v) > 0.02) { const dt = yield undefined; this.grip += clamp(v - this.grip, -4.5 * dt, 4.5 * dt) } }

  private *pickPlace(b: Block, to: P2, yaw: number): Script {
    const hover = 0.62, grasp = S / 2 + 0.05
    yield* this.gripTo(1)
    yield* this.move({ x: b.pos.x, z: b.pos.z, y: hover }, b.yaw, 1.7, () => b.pos)
    if (!this.ready(b)) return
    yield* this.move({ x: b.pos.x, z: b.pos.z, y: grasp }, b.yaw, 0.9)
    if (!this.ready(b)) return
    b.held = true
    yield* this.gripTo(0)
    yield* this.move({ x: b.pos.x, z: b.pos.z, y: hover }, this.roll, 1.1)
    yield* this.move({ ...to, y: hover }, yaw, 1.5)
    yield* this.move({ ...to, y: grasp + 0.012 }, yaw, 0.8)
    b.held = false
    b.pos.set(to.x, BENCH.top + S / 2 + 0.03, to.z)
    b.yaw = yaw
    yield* this.gripTo(1)
    yield* this.move({ ...to, y: hover }, yaw, 1.4)
  }

  private occupied(p: P2, by?: Block) { return this.blocks.some(o => o !== by && !o.held && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < S * 1.02) }
  private freeSpot(b: Block): P2 {
    const probe = { ...b, pos: new THREE.Vector3(-1.1 + Math.random() * 2.2, 0, -0.12 + Math.random() * 0.34) }
    this.blocks = this.blocks.map(x => (x === b ? probe : x))
    this.settle(probe)
    this.blocks = this.blocks.map(x => (x === probe ? b : x))
    return { x: probe.pos.x, z: probe.pos.z }
  }

  private *run(): Script {
    for (;;) {
      const tip = this.tipLocal()
      const away = this.blocks.filter(b => this.away(b) && this.ready(b)).sort((p, q) => p.pos.distanceTo(tip) - q.pos.distanceTo(tip))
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
      if (this.busy) { yield* this.move({ x: 0.45, z: 0.1, y: 0.95 }, 0, 1.2); this.busy = false; this.plannedPath = [] }
      this.idle += yield undefined
      if (this.selfDemo && this.idle > 12 && this.blocks.every(b => this.ready(b))) {
        // Keep the bench alive: take one block out, then tidy it again.
        this.busy = true
        const pick = this.blocks[Math.floor(Math.random() * this.blocks.length)]
        yield* this.pickPlace(pick, this.freeSpot(pick), 0.35)
        this.idle = 0
      }
    }
  }
  private tipLocal() { return new THREE.Vector3(Math.sin(this.tip.a) * this.tip.r, BENCH.top, BASE_Z + Math.cos(this.tip.a) * this.tip.r) }

  update(dt: number) {
    this.t += dt
    this.script.next(dt)
    // Inverse kinematics: base yaw + planar two-link arm, wrist keeps the gripper vertical.
    const { a, r, y } = this.tip, sway = this.busy ? 0 : Math.sin(this.t * 0.9) * 0.05
    const wy = y + TOOL - SHOULDER + sway, wr = r, d = clamp(Math.hypot(wr, wy), 0.2, L1 + L2 - 0.002)
    const e = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1))
    const s = Math.atan2(wr, wy) - Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1))
    this.yawJ.rotation.y = a + (this.busy ? 0 : Math.sin(this.t * 0.5) * 0.05)
    this.upper.rotation.x = s
    this.fore.rotation.x = Math.PI - e
    this.wrist.rotation.set(-(s + Math.PI - e), this.roll - a, 0, 'XYZ')
    for (const f of this.fingers) f.position.x = f.userData.side * lerp(S / 2 + 0.035, S / 2 + 0.11, this.grip)
    const rest = BENCH.top + S / 2 + 0.02
    for (const b of this.blocks) {
      if (b.held) {
        const p = this.tipLocal()
        b.pos.set(p.x, BENCH.top + this.tip.y - 0.03, p.z)
        b.yaw = this.roll
      } else if (!b.dragged && b.pos.y > rest) {
        b.vy -= 14 * dt
        b.pos.y = Math.max(rest, b.pos.y + b.vy * dt)
        if (b.pos.y === rest) b.vy = 0
      }
      b.mesh.position.copy(b.pos)
      b.mesh.rotation.y = b.yaw
    }
  }
}
