// A football with simple physics: bounces off furniture and robots, rolls to a stop.
// The same step function drives the ball and its prediction in robot vision.
import * as THREE from 'three'
import { box, C, cyl, Kit, withWorldShader, type P2 } from './kit'
import { BOARD, heightAt, solidDistance, type Solid } from './nav'

export const BALL_R = 0.2
const GRAVITY = 16, ROLL = 0.95
/** Speed that makes the ball stop after `d` units. */
export const speedFor = (d: number) => Math.sqrt(2 * ROLL * d)

/** Small goal at the left end of the hall, open towards the test mat. */
export const GOAL = { x: -7.3, z: 4.1, w: 2.3, h: 1.15, d: 0.85 }
export function drawGoal(k: Kit, solids: Solid[]) {
  const { x, z, w, h, d } = GOAL, r = 0.045
  for (const s of [-1, 1]) {
    const e = z + s * w / 2
    k.add(cyl(r, r, h, 14), C.white, { p: [x, h / 2, e] }).add(cyl(0.025, 0.025, d, 8), C.white, { p: [x - d / 2, 0.03, e], r: [0, 0, Math.PI / 2] })
      .add(cyl(0.025, 0.025, Math.hypot(h, d * 0.55), 8), C.white, { p: [x - d * 0.725, h / 2, e], r: [0, 0, -Math.atan2(d * 0.55, h)] }).add(cyl(0.025, 0.025, d * 0.45, 8), C.white, { p: [x - d * 0.225, h, e], r: [0, 0, Math.PI / 2] })
    solids.push({ x: x - d / 2, z: e, hx: d / 2, hz: 0.05, y0: 0, y1: h })
  }
  k.add(cyl(r, r, w + r * 2, 14), C.white, { p: [x, h, z], r: [Math.PI / 2, 0, 0] }).add(cyl(0.025, 0.025, w, 8), C.white, { p: [x - d, 0.03, z], r: [Math.PI / 2, 0, 0] })
  // Net: back, sloping from the bar down to the floor, and both sides.
  const thread = '#8f9aa3', slope = Math.atan2(d * 0.55, h), back = (u: number): [number, number] => [x - d * 0.45 - u * d * 0.55, h * (1 - u)]
  for (let i = 1; i < 18; i++) k.add(box(0.008, Math.hypot(h, d * 0.55), 0.008, 0.001, 1), thread, { p: [x - d * 0.725, h / 2, z - w / 2 + i * w / 18], r: [0, 0, -slope] })
  for (let i = 1; i < 9; i++) { const [bx, by] = back(i / 9); k.add(box(0.008, 0.008, w, 0.001, 1), thread, { p: [bx, by, z] }) }
  for (const s of [-1, 1]) for (let i = 1; i < 9; i++) { const [bx, by] = back(i / 9); k.add(box(x - bx, 0.008, 0.008, 0.001, 1), thread, { p: [(x + bx) / 2, by, z + s * w / 2] }) }
  k.add(new THREE.PlaneGeometry(0.06, w).rotateX(-Math.PI / 2), C.white, { p: [x + 0.03, 0.008, z] })
  solids.push({ x: x - d, z, hx: 0.05, hz: w / 2, y0: 0, y1: h })
}
export const inGoal = (p: P2) => p.x < GOAL.x - 0.08 && p.x > GOAL.x - GOAL.d && Math.abs(p.z - GOAL.z) < GOAL.w / 2

interface State { pos: THREE.Vector3; vel: THREE.Vector3 }

export class Ball implements State {
  pos = new THREE.Vector3()
  vel = new THREE.Vector3()
  dragged = false
  mesh: THREE.Mesh
  /** Where it will roll, in robot vision; recomputed after every touch. */
  path: THREE.Vector3[] = []
  private low: Solid[]

  constructor(solids: Solid[]) {
    this.low = solids.filter(s => s.y0 < 0.4 && !s.noNav)
    // White with twelve dark patches, one per corner of an icosahedron.
    const g = new THREE.SphereGeometry(BALL_R, 48, 32), n = g.attributes.position, col = new Float32Array(n.count * 3), v = new THREE.Vector3()
    const ico = new THREE.IcosahedronGeometry(1).attributes.position, corners = Array.from({ length: ico.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(ico, i).normalize())
    for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i).normalize(); const dark = corners.some(c => c.dot(v) > 0.935); col.set(dark ? [0.02, 0.025, 0.03] : [0.92, 0.93, 0.93], i * 3) }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    this.mesh = new THREE.Mesh(g, withWorldShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), 0))
    this.mesh.castShadow = true
  }
  get speed() { return Math.hypot(this.vel.x, this.vel.z) }
  place(p: P2) { this.pos.set(p.x, heightAt(p.x, p.z) + BALL_R, p.z); this.vel.set(0, 0, 0); this.path = [] }
  hit(dir: number, speed: number, up = 0) { this.vel.set(Math.sin(dir) * speed, up, Math.cos(dir) * speed); this.predict() }

  /** Show where a shot would go before it is taken. */
  aim(dir: number, speed: number) { const v = this.vel.clone(); this.hit(dir, speed, 0.6); this.vel.copy(v); this.aimed = 2 }
  private aimed = 0

  private step(s: State, dt: number) {
    const { pos, vel } = s, floor = heightAt(pos.x, pos.z) + BALL_R
    // Ledges higher than half the ball act as walls.
    for (const a of ['x', 'z'] as const) {
      const next = { x: pos.x, z: pos.z }; next[a] += vel[a] * dt + Math.sign(vel[a]) * BALL_R
      if (heightAt(next.x, next.z) > pos.y - BALL_R * 0.4) vel[a] *= -0.55
    }
    pos.addScaledVector(vel, dt)
    vel.y -= GRAVITY * dt
    if (pos.y <= floor) {
      // On a ramp the ball follows the ground and picks up speed downhill.
      const e = 0.05, gx = (heightAt(pos.x + e, pos.z) - heightAt(pos.x - e, pos.z)) / (2 * e), gz = (heightAt(pos.x, pos.z + e) - heightAt(pos.x, pos.z - e)) / (2 * e)
      pos.y = floor
      vel.y = vel.y < -1.2 ? -vel.y * 0.45 : 0
      if (Math.hypot(gx, gz) < 0.6) { vel.x -= gx * GRAVITY * 0.35 * dt; vel.z -= gz * GRAVITY * 0.35 * dt }
      const v = Math.hypot(vel.x, vel.z), k = v > ROLL * dt ? 1 - ROLL * dt / v : 0
      vel.x *= k; vel.z *= k
    }
    for (const b of this.low) {
      if (pos.y - BALL_R > b.y1 || pos.y + BALL_R < b.y0) continue
      const d = solidDistance(b, pos.x, pos.z)
      if (d >= BALL_R) continue
      const h = 0.01, nx = solidDistance(b, pos.x + h, pos.z) - d, nz = solidDistance(b, pos.x, pos.z + h) - d, l = Math.hypot(nx, nz) || 1
      this.bounce(s, nx / l, nz / l, BALL_R - d, 0.55)
    }
    for (const [a, lim] of [['x', BOARD.hx - BALL_R - 0.1], ['z', BOARD.hz - BALL_R - 0.1]] as const) if (Math.abs(pos[a]) > lim) { pos[a] = Math.sign(pos[a]) * lim; vel[a] *= -0.55 }
  }
  private bounce(s: State, nx: number, nz: number, depth: number, k: number) {
    s.pos.x += nx * depth; s.pos.z += nz * depth
    const into = s.vel.x * nx + s.vel.z * nz
    if (into < 0) { s.vel.x -= (1 + k) * into * nx; s.vel.z -= (1 + k) * into * nz }
  }
  /** Run the same physics ahead of time, without the robots. */
  predict() {
    const s = { pos: this.pos.clone(), vel: this.vel.clone() }
    this.path = [s.pos.clone()]
    for (let i = 0; i < 480 && (s.vel.lengthSq() > 0.01 || i < 4); i++) { this.step(s, 1 / 60); if (i % 3 === 2) this.path.push(s.pos.clone()) }
    this.path.push(s.pos.clone())
  }
  get rest() { return this.path[this.path.length - 1] ?? this.pos }

  /** `robots`: moving circles that shove the ball. */
  update(dt: number, robots: { x: number; z: number; y: number; r: number; vx: number; vz: number }[]) {
    const from = this.pos.clone()
    if (!this.dragged) {
      const n = Math.max(1, Math.ceil(dt * 60))
      for (let i = 0; i < n; i++) this.step(this, dt / n)
      for (const r of robots) {
        const dx = this.pos.x - r.x, dz = this.pos.z - r.z, l = Math.hypot(dx, dz) || 1
        if (l > r.r + BALL_R || Math.abs(this.pos.y - r.y) > 0.7) continue
        this.bounce(this, dx / l, dz / l, r.r + BALL_R - l, 0.3)
        const push = Math.max(0, (r.vx * dx + r.vz * dz) / l) * 1.15, now = (this.vel.x * dx + this.vel.z * dz) / l
        if (now < push) { this.vel.x += (push - now) * dx / l; this.vel.z += (push - now) * dz / l }
        this.predict()
      }
      this.aimed = Math.max(0, this.aimed - dt)
      if (this.path.length && !this.aimed && this.vel.lengthSq() < 0.002) this.path = []
    }
    const dx = this.pos.x - from.x, dz = this.pos.z - from.z, l = Math.hypot(dx, dz)
    if (l > 1e-5) this.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / l, 0, -dx / l), l / BALL_R))
    this.mesh.position.copy(this.pos)
  }
}
