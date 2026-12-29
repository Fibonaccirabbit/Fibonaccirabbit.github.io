// One delivery rover. Follows the ring road, stops for others, replans around boxes.
import * as THREE from 'three'
import { angleDiff, ball, box, C, clamp, cyl, damp, dist2, Kit, puck, torus, type P2 } from './kit'
import { heightAt, PathCursor, type NavGrid } from './nav'

export const CART_R = 0.56
const K = 1.14
export const STOPS: P2[] = [{ x: 3.6, z: -2.2 }, { x: -3.8, z: 1.6 }, { x: 2.0, z: 4.0 }, { x: 7.4, z: 0.6 }]
const WHEEL = 0.15

export interface Circle { x: number; z: number; r: number }

export class Cart {
  root = new THREE.Group()
  pos: P2 = { ...STOPS[0] }
  yaw = -Math.PI / 2
  speed = 0
  cursor: PathCursor | null = null
  target = 1
  replans = 0
  /** 'drive' | 'dock' | 'wait' (someone in the way) | 'stuck' (no route). */
  state: 'drive' | 'dock' | 'wait' | 'stuck' = 'dock'
  headTop = new THREE.Vector3()
  private timer = 1.2
  private blocked = 0
  private body: THREE.Group
  private wheels: { spin: THREE.Group; steer: THREE.Group; front: boolean }[] = []
  private parcel: THREE.Group
  private lidar: THREE.Group
  private lamps: THREE.Group
  private steer = 0
  private pitch = 0
  private parcelScale = 1
  private t = 0
  onReplan: ((why: 'box' | 'robot') => void) | null = null

  constructor() {
    this.body = new Kit()
      .add(box(0.7, 0.2, 1.12, 0.09, 3), C.joint, { p: [0, 0.24, 0] }).add(box(0.72, 0.24, 1.08, 0.1, 4), C.shell, { p: [0, 0.4, 0] })
      .add(box(0.73, 0.05, 1.0, 0.02), C.mustard, { p: [0, 0.34, 0] }).add(box(0.5, 0.13, 0.06, 0.04), C.dark, { p: [0, 0.42, 0.53] }, 'gloss')
      .add(ball(0.026, 10), '#8ff2e4', { p: [0.13, 0.43, 0.56] }, 'glow').add(ball(0.026, 10), '#8ff2e4', { p: [-0.13, 0.43, 0.56] }, 'glow')
      .add(box(0.6, 0.03, 0.62, 0.012), C.joint, { p: [0, 0.53, -0.16] })
      .add(cyl(0.05, 0.06, 0.12), C.joint, { p: [0, 0.57, 0.34] })
      .add(cyl(0.011, 0.011, 0.72, 8), C.joint, { p: [-0.29, 0.86, -0.46] }).add(box(0.012, 0.14, 0.22, 0.005), C.accent, { p: [-0.29, 1.13, -0.36] })
      .build()
    this.root.scale.setScalar(K)
    this.root.add(this.body)
    this.lidar = new Kit().add(puck(0.09, 0.1), C.dark, {}, 'gloss').add(torus(0.091, 0.011, 1.6), '#7de0d2', { r: [Math.PI / 2, 0, 0] }, 'glow').build()
    this.lidar.position.set(0, 0.68, 0.34)
    this.parcel = new Kit().add(box(0.44, 0.32, 0.44, 0.02), C.cork, { p: [0, 0.16, 0] }).add(box(0.09, 0.325, 0.446, 0.004), C.paper, { p: [0, 0.16, 0] }).build()
    this.parcel.position.set(0, 0.545, -0.16)
    this.lamps = new Kit().add(ball(0.03, 8), '#ffb23e', { p: [0.31, 0.48, 0.45] }, 'glow').add(ball(0.03, 8), '#ffb23e', { p: [-0.31, 0.48, 0.45] }, 'glow')
      .add(ball(0.03, 8), '#ffb23e', { p: [0.31, 0.48, -0.5] }, 'glow').add(ball(0.03, 8), '#ffb23e', { p: [-0.31, 0.48, -0.5] }, 'glow').build({ shadow: false })
    this.body.add(this.lidar, this.parcel, this.lamps)
    for (const z of [0.36, -0.36]) for (const x of [0.36, -0.36]) {
      const spin = new Kit().add(puck(WHEEL, 0.13, 0.035, 20), C.dark, { r: [0, 0, Math.PI / 2] }).add(puck(0.075, 0.14, 0.01), C.mustard, { r: [0, 0, Math.PI / 2] })
        .add(box(0.145, 0.025, 0.13, 0.008), C.shell).build()
      const steer = new THREE.Group()
      steer.position.set(x, WHEEL, z)
      steer.add(spin)
      this.root.add(steer)
      this.wheels.push({ spin, steer, front: z > 0 })
    }
  }

  /** Keeps to the road on a normal run; a detour may cut across the grass instead of circling the town. */
  private route(nav: NavGrid, extra: Circle[], detour = false) {
    const p = nav.plan(this.pos, STOPS[this.target], { radius: CART_R, kind: 'wheels', preferRoad: detour ? 1.15 : 2.6, extra })
    this.cursor = p && p.length > 1 ? new PathCursor(p) : null
    return Boolean(this.cursor)
  }

  /** `boxes` are static obstacles placed by visitors; `others` are robots to give way to. */
  update(dt: number, nav: NavGrid, boxes: Circle[], others: Circle[]) {
    this.t += dt
    let want = 0, rate = 0
    if (this.state === 'dock') {
      this.timer -= dt
      if (this.timer <= 0) { this.target = (this.target + 1) % STOPS.length; this.state = this.route(nav, boxes) ? 'drive' : 'stuck' }
    } else if (this.state === 'stuck') {
      this.blocked += dt
      if (this.blocked > 0.7) { this.blocked = 0; if (this.route(nav, boxes, true)) this.state = 'drive' }
    } else if (!this.cursor) this.state = 'stuck'
    else {
      const c = this.cursor, left = c.track(this.pos)
      // A box now sits on the remaining route: plan again.
      const ahead = c.rest(c.done, 0.2)
      if (boxes.some(b => ahead.some(p => dist2(p, b) < b.r + CART_R - 0.13))) {
        this.replans++
        this.onReplan?.('box')
        if (!this.route(nav, boxes, true)) { this.state = 'stuck'; this.blocked = 0 }
      }
      const soon = ahead.slice(0, 8)
      const someone = others.find(o => soon.some(p => dist2(p, o) < o.r + 0.5))
      if (someone && this.cursor) {
        this.state = 'wait'
        this.blocked += dt
        if (this.blocked > 1.6) { this.blocked = 0; if (this.route(nav, [...boxes, someone], true)) { this.replans++; this.onReplan?.('robot') } }
      } else if (this.state === 'wait') { this.state = 'drive'; this.blocked = 0 }
      if (left < 0.16) { this.state = 'dock'; this.timer = 2.6; this.cursor = null }
      else if (this.cursor) {
        const a = this.cursor.at(this.cursor.done + 0.62), dx = a.x - this.pos.x, dz = a.z - this.pos.z
        const err = angleDiff(this.yaw, Math.atan2(dx, dz))
        want = this.state === 'wait' ? 0 : 1.55 * clamp(1.2 - Math.abs(err) * 1.1, 0.12, 1) * clamp(left / 0.9, 0.2, 1)
        // Pure pursuit; the rover may pivot when the bend is very tight.
        rate = clamp(2 * Math.sin(err) / 0.62 * Math.max(0.55, this.speed), -2.6, 2.6)
        if (Math.abs(err) > 1.2) { want = 0; rate = Math.sign(err) * 1.9 }
        if (this.state === 'wait') rate = 0
      }
    }
    this.speed += clamp(want - this.speed, -3.4 * dt, 1.7 * dt)
    this.yaw += rate * dt
    this.pos.x += Math.sin(this.yaw) * this.speed * dt
    this.pos.z += Math.cos(this.yaw) * this.speed * dt

    const fx = Math.sin(this.yaw) * 0.36, fz = Math.cos(this.yaw) * 0.36
    const hf = heightAt(this.pos.x + fx, this.pos.z + fz), hb = heightAt(this.pos.x - fx, this.pos.z - fz)
    this.root.position.set(this.pos.x, 0.045 + (hf + hb) / 2, this.pos.z)
    this.root.rotation.set(-Math.atan2(hf - hb, 0.72), this.yaw, 0, 'YXZ')
    this.steer = damp(this.steer, clamp(rate / Math.max(0.6, this.speed) * 0.55, -0.6, 0.6), 10, dt)
    this.pitch = damp(this.pitch, (this.speed - want) * 0.045, 6, dt)
    this.body.rotation.x = this.pitch
    this.body.position.y = Math.sin(this.t * 23) * 0.0035 * this.speed
    for (const w of this.wheels) { w.spin.rotation.x += this.speed * dt / (WHEEL * K); w.steer.rotation.y = w.front ? this.steer : -this.steer * 0.35 }
    this.lidar.rotation.y += dt * 9
    this.lamps.visible = (this.state === 'wait' || this.state === 'stuck') && this.t % 0.7 < 0.38
    // Loads at even stops, unloads at odd ones.
    const loaded = this.state === 'dock' ? (this.target % 2 === 0) === this.timer < 1.3 : this.target % 2 === 1
    this.parcelScale = damp(this.parcelScale, loaded ? 1 : 0.001, 9, dt)
    this.parcel.scale.setScalar(this.parcelScale)
    this.parcel.visible = this.parcelScale > 0.02
    this.headTop.set(this.pos.x, this.root.position.y + 1.25, this.pos.z)
  }
}
