// Quadruped companion (Go2): trots after the guide, adapts body height and pitch to the terrain.
import * as THREE from 'three'
import { angleDiff, clamp, damp, dist2, lerp, smooth, type P2 } from '../kit'
import { Gait } from '../gait'
import { heightAt, PathCursor } from '../nav'
import { M, RobotModel, type Joint } from './model'
import { approach, groundM } from './walker'

const HX = 0.142, HZ = 0.193, PAD = 0.022, STAND = 0.31
const LEGS = ['FL', 'FR', 'RL', 'RR']
export type Trick = 'jump' | 'spin' | 'bow' | 'paw'

/** Hip roll, thigh and calf have one exact solution with the knee pointing back, so no search is needed. */
class Leg {
  /** Metres between the foot and its target after the last `solve`; 0 unless the target is out of reach. */
  error = 0
  private js: Joint[]
  private side: number
  private link: number
  private near: number
  private far: number
  constructor(private robot: RobotModel, name: string) {
    this.js = ['hip', 'thigh', 'calf'].map(j => robot.joints.get(`${name}_${j}_joint`)!)
    this.side = this.js[1].origin.y
    this.link = Math.abs(this.js[2].origin.z)
    const [lo, hi] = this.js[2].range!, reach = (q: number) => 2 * this.link * Math.cos(q / 2)
    this.near = reach(lo) + 0.002; this.far = reach(hi) - 0.002
  }
  /** `foot`: centre of the foot in the base frame, metres. */
  solve(foot: THREE.Vector3) {
    const o = this.js[0].origin, x = foot.x - o.x, y = foot.y - o.y, z = foot.z - o.z
    const down = Math.sqrt(Math.max(0.005, y * y + z * z - this.side ** 2)), r = Math.hypot(x, down), l = clamp(r, this.near, this.far)
    this.error = Math.abs(r - l)
    const knee = -2 * Math.acos(l / (2 * this.link))
    const q = [Math.atan2(y, -z) - Math.atan2(this.side, down), Math.atan2(-x, down) - knee / 2, knee]
    this.js.forEach((j, i) => this.robot.set(j.name, q[i]))
  }
}

export class Go2 {
  pos: P2 = { x: 0, z: 0 }
  yaw = 0
  vel: P2 = { x: 0, z: 0 }
  yawRate = 0
  /** Extra velocity for stepping aside, set by the engine. */
  nudge: P2 = { x: 0, z: 0 }
  private side: P2 = { x: 0, z: 0 }
  private own: P2 = { x: 0, z: 0 }
  /** Front-left, front-right, back-left, back-right; diagonal pairs swing together. */
  gait = new Gait({ offsets: [{ x: HX, z: HZ }, { x: -HX, z: HZ }, { x: HX, z: -HZ }, { x: -HX, z: -HZ }], phases: [0, 0.5, 0.5, 0], swing: 0.46, lift: 0.06, tolerance: 0.04, heightAt: groundM, toe: 0.045, heel: 0.045 })
  cursor: PathCursor | null = null
  trick: Trick | null = null
  sit = false
  lookAt: THREE.Vector3 | null = null
  headTop = new THREE.Vector3()
  private legs: Leg[]
  private trickT = 0
  private speed = 0
  private y = STAND
  private pitch = 0
  private roll = 0
  private twist = 0
  private sitNow = 0

  constructor(readonly model: RobotModel) {
    model.root.scale.setScalar(M)
    this.legs = LEGS.map(l => new Leg(model, l))
  }
  teleport(p: P2, yaw: number) { this.pos = { ...p }; this.yaw = yaw; this.gait.reset({ x: p.x / M, z: p.z / M }, yaw); this.y = groundM(p.x / M, p.z / M) + STAND }
  mirror(o: Go2) {
    this.pos = { ...o.pos }; this.vel = { ...o.vel }; this.own = { ...o.own }; this.side = { x: 0, z: 0 }; this.yaw = o.yaw; this.yawRate = o.yawRate; this.speed = o.speed; this.y = o.y; this.pitch = o.pitch; this.roll = o.roll; this.twist = o.twist; this.sitNow = o.sitNow
    this.gait.mirror(o.gait)
    this.model.poseFrom(o.model)
  }
  follow(points: P2[] | null) { this.cursor = points && points.length > 1 ? new PathCursor(points) : null }
  play(trick: Trick) { this.trick = trick; this.trickT = 0; this.cursor = null; this.sit = false }
  /** Keep a comfortable distance behind the guide. */
  needsPath(leader: P2) { return dist2(this.pos, leader) > 2.1 }

  update(dt: number, maxSpeed: number) {
    let want = 0, wx = 0, wz = 0, rate = 0
    if (this.trick) {
      this.trickT += dt
      if (this.trick === 'spin' && this.trickT < 1.5) rate = 4.3
      if (this.trickT > { jump: 1.0, spin: 1.7, bow: 2.0, paw: 2.4 }[this.trick]) this.trick = null
    } else if (this.cursor) {
      const left = this.cursor.track(this.pos)
      if (left < 0.12) this.cursor = null
      else {
        const a = this.cursor.at(this.cursor.done + 0.4), dx = a.x - this.pos.x, dz = a.z - this.pos.z, l = Math.hypot(dx, dz) || 1, err = angleDiff(this.yaw, Math.atan2(dx, dz))
        want = maxSpeed * clamp(1.3 - Math.abs(err), 0, 1) * clamp(left / 0.8, 0.25, 1)
        // One tread at a time on the stairs.
        if (Math.abs(heightAt(a.x, a.z) - heightAt(this.pos.x, this.pos.z)) > 0.1) want = Math.min(want, 1.1)
        rate = clamp(err * 5, -3.4, 3.4)
        wx = dx / l; wz = dz / l
      }
    }
    this.speed += clamp(want - this.speed, -6 * dt, 3.5 * dt)
    const own = this.own, side = this.side
    approach(own, wx * this.speed, wz * this.speed, 9 * dt)
    side.x = damp(side.x, this.nudge.x, 6, dt); side.z = damp(side.z, this.nudge.z, 6, dt)
    this.vel.x = own.x + side.x; this.vel.z = own.z + side.z
    const fast = Math.hypot(this.vel.x, this.vel.z), cap = Math.max(2.4, maxSpeed)
    if (fast > cap) { this.vel.x *= cap / fast; this.vel.z *= cap / fast }
    this.pos.x += this.vel.x * dt
    this.pos.z += this.vel.z * dt
    this.yawRate = damp(this.yawRate, rate, 14, dt)
    this.yaw += this.yawRate * dt
    const at = { x: this.pos.x / M, z: this.pos.z / M }, vel = { x: this.vel.x / M, z: this.vel.z / M }, speed = Math.hypot(vel.x, vel.z), g = this.gait, m = this.model
    g.update(dt, at, this.yaw, vel, this.yawRate, 1.7 + speed * 0.7)

    // Body pose from the four contacts.
    const y = g.feet.map(f => (f.swinging ? lerp(f.from.y, f.to.y, smooth(f.s * 1.5)) : f.pos.y)), front = (y[0] + y[1]) / 2, back = (y[2] + y[3]) / 2
    const jump = this.trick === 'jump' ? this.trickT : -1, air = jump > 0.22 && jump < 0.72 ? Math.sin((jump - 0.22) / 0.5 * Math.PI) : 0, squat = jump >= 0 && (jump < 0.22 || jump > 0.72) ? 0.09 : 0
    const bow = this.trick === 'bow' ? smooth(this.trickT * 4) * smooth((2.0 - this.trickT) * 4) : 0, paw = this.trick === 'paw' ? smooth(this.trickT * 3) * smooth((2.4 - this.trickT) * 4) : 0
    this.sitNow = damp(this.sitNow, (this.sit && !this.trick) || paw > 0 ? 1 : 0, 4, dt)
    this.y = damp(this.y, (front + back) / 2 + STAND - squat - this.sitNow * 0.055 - bow * 0.02 + Math.sin(g.phase * Math.PI * 4) * 0.006 * g.weight * Math.min(1, speed), 18, dt)
    const nose = this.lookAt && !this.cursor ? clamp(-Math.atan2(this.lookAt.y - this.y * M, Math.hypot(this.lookAt.x - this.pos.x, this.lookAt.z - this.pos.z)), -0.16, 0.1) : 0
    this.pitch = damp(this.pitch, -Math.atan2(front - back, HZ * 2) - this.sitNow * 0.33 + bow * 0.29 + nose * (1 - this.sitNow) - (air > 0 ? Math.cos((jump - 0.22) / 0.5 * Math.PI) * 0.22 : 0), 11, dt)
    this.roll = damp(this.roll, Math.atan2((y[0] + y[2]) - (y[1] + y[3]), HX * 4) - this.yawRate * 0.02 * speed, 10, dt)
    // No neck: it turns its body a little towards what it is looking at.
    this.twist = damp(this.twist, this.lookAt && !this.cursor && !this.trick ? clamp(angleDiff(this.yaw, Math.atan2(this.lookAt.x - this.pos.x, this.lookAt.z - this.pos.z)), -0.22, 0.22) : 0, 4, dt)
    m.root.position.set(at.x * M, (this.y + air * 0.2) * M, at.z * M)
    m.root.rotation.set(this.pitch, this.yaw + this.twist, this.roll, 'YXZ')
    m.root.updateMatrixWorld(true)

    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), foot = new THREE.Vector3()
    g.feet.forEach((f, i) => {
      foot.copy(f.pos)
      foot.y += PAD + air * 0.24
      if (i >= 2 && this.sitNow > 0.01) { foot.x += fx * this.sitNow * 0.09; foot.z += fz * this.sitNow * 0.09 }
      if (i < 2 && bow > 0) { foot.x += fx * bow * 0.09; foot.z += fz * bow * 0.09 }
      if (i === 0 && paw > 0) { foot.x += fx * paw * 0.12; foot.z += fz * paw * 0.12; foot.y += paw * (0.19 + Math.sin(this.trickT * 11) * 0.04) }
      this.legs[i].solve(m.toBase(foot.multiplyScalar(M)))
    })
    this.headTop.set(this.pos.x, m.root.position.y + 0.17 * M, this.pos.z)
  }
}
