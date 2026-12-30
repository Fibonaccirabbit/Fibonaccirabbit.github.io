// One mobile manipulator (Stretch 3) running deliveries: follows the marked lane, gives way,
// replans around boxes, and moves parcels between handover tables with its telescoping arm.
import * as THREE from 'three'
import { angleDiff, box, clamp, damp, dist2, Kit, smooth, type P2 } from '../kit'
import { PathCursor, type NavGrid } from '../nav'
import { M, RobotModel } from './model'

export const CART_R = 0.62
/** Handover points on the lane; the table stands on the robot's right-hand side. */
export const STOPS: { x: number; z: number; yaw: number }[] = [{ x: 3.6, z: -2.2, yaw: -Math.PI / 2 }, { x: -3.8, z: 1.6, yaw: 0 }, { x: 2.0, z: 4.0, yaw: Math.PI / 2 }, { x: 7.4, z: 0.6, yaw: Math.PI }]
export const TABLE = { off: 1.62, top: 1.16, hx: 0.42, hz: 0.42 }
const PARCEL = 0.17, WHEEL = 0.0508, TRACK = 0.17, SERVICE = 7
export const tableAt = (i: number): P2 => ({ x: STOPS[i].x - Math.cos(STOPS[i].yaw) * TABLE.off, z: STOPS[i].z + Math.sin(STOPS[i].yaw) * TABLE.off })
/** `slip`: what is left of the way from where it was to where it is held. */
interface Parcel { mesh: THREE.Group; at: number; slip: THREE.Vector3; turn: number }
export interface Circle { x: number; z: number; r: number }

export class Stretch {
  pos: P2 = { x: STOPS[0].x, z: STOPS[0].z }
  yaw = STOPS[0].yaw
  speed = 0
  cursor: PathCursor | null = null
  target = 0
  replans = 0
  /** 'wait': someone in the way; 'stuck': no route. */
  state: 'drive' | 'dock' | 'wait' | 'stuck' = 'dock'
  headTop = new THREE.Vector3()
  /** Table index of each parcel; -1 while carried. */
  parcels: Parcel[] = []
  onReplan: ((why: 'box' | 'robot') => void) | null = null
  private carrying: Parcel | null = null
  private timer = 0
  private blocked = 0
  private t = 0
  private spin = [0, 0]
  private arm = { lift: 0.25, reach: 0, wrist: 3.1, grip: 0 }
  private hand: THREE.Object3D

  constructor(readonly model: RobotModel) {
    model.root.scale.setScalar(M)
    this.hand = model.links.get('link_SG3_gripper_body')!
    for (const at of [0, 2]) {
      const mesh = new Kit().add(box(PARCEL, PARCEL, PARCEL, 0.008), '#a98a64').add(box(PARCEL + 0.004, PARCEL + 0.004, 0.04, 0.003), '#cfc4ae').build()
      this.parcels.push({ mesh, at, slip: new THREE.Vector3(), turn: 0 })
    }
    this.pose(0)
  }
  private route(nav: NavGrid, extra: Circle[], detour = false) {
    const p = nav.plan(this.pos, STOPS[this.target], { radius: CART_R, kind: 'wheels', preferRoad: detour ? 1.15 : 2.6, extra })
    this.cursor = p && p.length > 1 ? new PathCursor(p) : null
    return Boolean(this.cursor)
  }
  /** Next stop where there is something to do. */
  private next() {
    for (let k = 1; k <= STOPS.length; k++) {
      const i = (this.target + k) % STOPS.length, full = this.parcels.some(p => p.at === i)
      if (full !== Boolean(this.carrying)) return i
    }
    return (this.target + 1) % STOPS.length
  }

  /** `boxes` are static obstacles placed by visitors; `others` are robots to give way to. */
  update(dt: number, nav: NavGrid, boxes: Circle[], others: Circle[]) {
    this.t += dt
    let want = 0, rate = 0
    if (this.state === 'dock') {
      const s = STOPS[this.target]
      const off = angleDiff(this.yaw, s.yaw)
      rate = clamp(off * 3, -1.9, 1.9)
      this.pos.x = damp(this.pos.x, s.x, 3, dt); this.pos.z = damp(this.pos.z, s.z, 3, dt)
      // The arm waits until the robot faces along the table.
      if (this.timer > 0 || Math.abs(off) < 0.05) this.timer += dt
      this.service(dt)
      if (this.timer > SERVICE) { this.timer = 0; this.target = this.next(); this.state = this.route(nav, boxes) ? 'drive' : 'stuck' }
    } else if (this.state === 'stuck') {
      this.blocked += dt
      if (this.blocked > 0.7) { this.blocked = 0; if (this.route(nav, boxes, true)) this.state = 'drive' }
    } else if (!this.cursor) this.state = 'stuck'
    else {
      const c = this.cursor, left = c.track(this.pos), ahead = c.rest(c.done, 0.2)
      // A box now sits on the remaining route: plan again.
      if (boxes.some(b => ahead.some(p => dist2(p, b) < b.r + CART_R - 0.13))) {
        this.replans++
        this.onReplan?.('box')
        if (!this.route(nav, boxes, true)) { this.state = 'stuck'; this.blocked = 0 }
      }
      const someone = others.find(o => ahead.slice(0, 8).some(p => dist2(p, o) < o.r + 0.55))
      if (someone && this.cursor) {
        this.state = 'wait'
        this.blocked += dt
        if (this.blocked > 1.8) { this.blocked = 0; if (this.route(nav, [...boxes, someone], true)) { this.replans++; this.onReplan?.('robot') } }
      } else if (this.state === 'wait') { this.state = 'drive'; this.blocked = 0 }
      if (left < 0.16) { this.state = 'dock'; this.timer = 0; this.cursor = null }
      else if (this.cursor) {
        const a = this.cursor.at(this.cursor.done + 0.55), err = angleDiff(this.yaw, Math.atan2(a.x - this.pos.x, a.z - this.pos.z))
        // Differential drive: slow down in bends, pivot when they are tight.
        want = this.state === 'wait' ? 0 : 1.25 * clamp(1.15 - Math.abs(err) * 1.2, 0, 1) * clamp(left / 0.9, 0.2, 1)
        rate = this.state === 'wait' ? 0 : clamp(err * 2.8, -1.9, 1.9)
      }
    }
    this.speed += clamp(want - this.speed, -2.6 * dt, 1.1 * dt)
    this.yaw += rate * dt
    this.pos.x += Math.sin(this.yaw) * this.speed * dt
    this.pos.z += Math.cos(this.yaw) * this.speed * dt
    const v = this.speed / M
    this.spin[0] += (v - rate * TRACK) * dt / WHEEL; this.spin[1] += (v + rate * TRACK) * dt / WHEEL
    this.pose(dt)
  }

  /** Arm motion at a stop: unfold, reach over the table, grasp or release, stow. */
  private service(dt: number) {
    const k = (a: number, b: number) => smooth((this.timer - a) / (b - a)), here = this.target, table = this.parcels.find(p => p.at === here) ?? null
    const busy = this.carrying || table || this.timer > 3.4, a = this.arm
    if (!busy) return
    const high = 0.62, low = 0.545
    a.lift = 0.25 + (high - 0.25) * k(0.2, 1.4) - (high - low) * (k(2.7, 3.3) - k(3.9, 4.5)) - (high - 0.25) * k(5.6, 6.8)
    a.wrist = 3.1 * (1 - k(1.0, 2.0) + k(5.0, 6.0))
    a.reach = k(1.8, 2.7) - k(4.5, 5.4)
    const open = k(1.6, 2.2) - k(5.2, 5.8)
    if (this.timer > 3.5 && this.timer < 3.9 && !this.acted) {
      this.acted = true
      if (this.carrying) { this.carrying.at = here; this.moved = this.carrying; this.carrying = null } else if (table) { table.at = -1; this.carrying = this.moved = table }
    }
    if (this.timer < 1) this.acted = false
    a.grip = damp(a.grip, this.carrying ? 0.24 : open * 0.5, 9, dt)
  }
  private acted = false
  /** Parcel that has just changed hands. */
  private moved: Parcel | null = null
  private headPan = 0

  private pose(dt: number) {
    const m = this.model, a = this.arm
    m.root.position.set(this.pos.x, 0, this.pos.z)
    m.root.rotation.set(0, this.yaw, 0)
    m.set('joint_right_wheel', this.spin[0]); m.set('joint_left_wheel', this.spin[1])
    m.set('joint_lift', a.lift); m.set('joint_wrist_yaw', a.wrist)
    for (const s of ['l0', 'l1', 'l2', 'l3']) m.set(`joint_arm_${s}`, a.reach * 0.1)
    m.set('joint_gripper_finger_left_open', a.grip); m.set('joint_gripper_finger_right_open', a.grip)
    this.headPan = damp(this.headPan, this.state === 'dock' ? -1.4 * smooth(Math.min(this.timer, SERVICE - this.timer)) : Math.sin(this.t * 0.9) * 0.25, 5, dt)
    m.set('joint_head_pan', this.headPan)
    m.set('joint_head_tilt', -0.45)
    m.root.updateMatrixWorld(true)
    for (const p of this.parcels) {
      const old = p === this.moved ? p.mesh.position.clone() : null, yaw = p.mesh.rotation.y
      if (p.at < 0) {
        // Between the fingertips, about 20 cm in front of the gripper body.
        const g = new THREE.Vector3().setFromMatrixPosition(this.hand.matrixWorld), w = this.yaw + Math.PI / 2 + a.wrist
        p.mesh.position.set(g.x - Math.sin(w) * 0.2 * M, g.y, g.z - Math.cos(w) * 0.2 * M)
        p.mesh.rotation.y = w
      } else { const t = tableAt(p.at); p.mesh.position.set(t.x, TABLE.top + PARCEL / 2, t.z); p.mesh.rotation.y = STOPS[p.at].yaw }
      if (old) { p.slip.subVectors(old, p.mesh.position); p.turn = angleDiff(p.mesh.rotation.y * 4, yaw * 4) / 4; this.moved = null }
      p.slip.multiplyScalar(Math.exp(-7 * dt)); p.turn *= Math.exp(-7 * dt)
      p.mesh.position.add(p.slip); p.mesh.rotation.y += p.turn
    }
    this.headTop.set(this.pos.x, 1.5 * M, this.pos.z)
  }
}
