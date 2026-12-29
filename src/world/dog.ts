// Quadruped companion: trots after the guide, adapts body height and pitch to the terrain.
import * as THREE from 'three'
import { aimBone, angleDiff, ball, box, C, capsule, clamp, cyl, damp, dist2, Kit, lerp, puck, smooth, solveTwoBone, torus, type P2 } from './kit'
import { Gait } from './gait'
import { heightAt, PathCursor } from './nav'

export const DOG_K = 1.18
const K = DOG_K, ground = (x: number, z: number) => heightAt(x * K, z * K) / K
const HX = 0.2, HZ = 0.33, UP = 0.29, LOW = 0.29, PAD = 0.045, STAND = 0.5
export type Trick = 'jump' | 'spin' | 'bow' | 'paw'

function parts() {
  const body = new Kit()
    .add(box(0.36, 0.24, 0.96, 0.11, 4), C.shell).add(box(0.3, 0.1, 0.84, 0.04), C.joint, { p: [0, -0.1, 0] })
    .add(box(0.37, 0.07, 0.3, 0.03), C.teal, { p: [0, 0.075, -0.05] }).add(box(0.2, 0.05, 0.3, 0.02), C.joint, { p: [0, 0.14, -0.12] })
    .add(puck(0.075, 0.09), C.dark, { p: [0, 0.18, 0.12] }, 'gloss').add(torus(0.077, 0.01), '#7de0d2', { p: [0, 0.18, 0.12], r: [Math.PI / 2, 0, 0] }, 'glow')
    .build()
  const head = new Kit()
    .add(cyl(0.07, 0.085, 0.14), C.joint, { p: [0, 0, 0.02], r: [Math.PI / 2 - 0.5, 0, 0] })
    .add(box(0.27, 0.2, 0.28, 0.09, 4), C.shell, { p: [0, 0.07, 0.15] }).add(box(0.22, 0.11, 0.06, 0.05, 3), C.dark, { p: [0, 0.07, 0.275] }, 'gloss')
    .add(box(0.05, 0.13, 0.07, 0.02), C.teal, { p: [0.115, 0.19, 0.08], r: [0.2, 0, -0.18] }).add(box(0.05, 0.13, 0.07, 0.02), C.teal, { p: [-0.115, 0.19, 0.08], r: [0.2, 0, 0.18] })
    .add(ball(0.02, 10), '#8ff2e4', { p: [0.055, 0.075, 0.3] }, 'glow').add(ball(0.02, 10), '#8ff2e4', { p: [-0.055, 0.075, 0.3] }, 'glow').build()
  const tail = new Kit().add(capsule(0.02, 0.2, 8), C.joint, { p: [0, 0.12, 0] }).add(ball(0.038, 10), C.accent, { p: [0, 0.25, 0] }).build()
  const upper = () => new Kit().add(puck(0.085, 0.12), C.joint, { r: [0, 0, Math.PI / 2] }).add(box(0.1, UP, 0.13, 0.045, 3), C.shell, { p: [0, -UP / 2, 0] }).build()
  const lower = () => new Kit().add(puck(0.05, 0.11), C.teal, { r: [0, 0, Math.PI / 2] }).add(capsule(0.034, LOW - 0.07, 10), C.joint, { p: [0, -LOW / 2, 0] }).add(ball(0.05, 12), C.dark, { p: [0, -LOW, 0] }).build()
  return { body, head, tail, upper: [upper(), upper(), upper(), upper()], lower: [lower(), lower(), lower(), lower()] }
}

export class Dog {
  root = new THREE.Group()
  pos: P2 = { x: 0, z: 0 }
  yaw = 0
  vel: P2 = { x: 0, z: 0 }
  yawRate = 0
  /** Front-left, front-right, back-left, back-right; diagonal pairs swing together. */
  gait = new Gait({ offsets: [{ x: HX, z: HZ }, { x: -HX, z: HZ }, { x: HX, z: -HZ }, { x: -HX, z: -HZ }], phases: [0, 0.5, 0.5, 0], swing: 0.46, lift: 0.09, tolerance: 0.06, heightAt: ground })
  cursor: PathCursor | null = null
  bones = parts()
  trick: Trick | null = null
  trickT = 0
  sit = false
  lookAt: THREE.Vector3 | null = null
  headTop = new THREE.Vector3()
  private speed = 0
  private y = STAND
  private pitch = 0
  private roll = 0
  private sitNow = 0
  private headYaw = 0
  private headPitch = 0
  private t = 0

  constructor() {
    const b = this.bones
    this.root.scale.setScalar(K)
    this.root.add(b.body, ...b.upper, ...b.lower)
    b.body.add(b.head, b.tail)
    b.head.position.set(0, 0.1, 0.5)
    b.tail.position.set(0, 0.08, -0.46)
  }
  teleport(p: P2, yaw: number) { this.pos = { ...p }; this.yaw = yaw; this.gait.reset({ x: p.x / K, z: p.z / K }, yaw) }
  play(trick: Trick) { this.trick = trick; this.trickT = 0; this.cursor = null; this.sit = false }

  update(dt: number, maxSpeed: number) {
    this.t += dt
    let want = 0, wx = 0, wz = 0, rate = 0
    if (this.trick) {
      this.trickT += dt
      const len = { jump: 1.0, spin: 1.3, bow: 2.0, paw: 2.4 }[this.trick]
      if (this.trick === 'spin' && this.trickT < 1.15) rate = 5.6
      if (this.trickT > len) this.trick = null
    } else if (this.cursor) {
      const left = this.cursor.track(this.pos)
      if (left < 0.12) this.cursor = null
      else {
        const a = this.cursor.at(this.cursor.done + 0.4), dx = a.x - this.pos.x, dz = a.z - this.pos.z, l = Math.hypot(dx, dz) || 1
        const err = angleDiff(this.yaw, Math.atan2(dx, dz))
        want = maxSpeed * clamp(1.3 - Math.abs(err), 0, 1) * clamp(left / 0.8, 0.25, 1)
        rate = clamp(err * 6, -4.2, 4.2)
        wx = dx / l; wz = dz / l
      }
    }
    this.speed += clamp(want - this.speed, -6 * dt, 4 * dt)
    if (wx || wz) { this.vel.x = wx * this.speed; this.vel.z = wz * this.speed } else { this.vel.x *= Math.exp(-12 * dt); this.vel.z *= Math.exp(-12 * dt) }
    this.pos.x += this.vel.x * dt
    this.pos.z += this.vel.z * dt
    this.yawRate = damp(this.yawRate, rate, 14, dt)
    this.yaw += this.yawRate * dt
    const at = { x: this.pos.x / K, z: this.pos.z / K }, vel = { x: this.vel.x / K, z: this.vel.z / K }
    const speed = Math.hypot(vel.x, vel.z), g = this.gait
    g.update(dt, at, this.yaw, vel, this.yawRate, 1.5 + speed * 0.42)

    // Body pose from the four contacts.
    const y = g.feet.map((f, i) => (f.swinging ? lerp(f.from.y, f.to.y, smooth(f.s)) : f.pos.y) + i * 0)
    const front = (y[0] + y[1]) / 2, back = (y[2] + y[3]) / 2
    const jumpT = this.trick === 'jump' ? this.trickT : -1
    const air = jumpT > 0.22 && jumpT < 0.72 ? Math.sin((jumpT - 0.22) / 0.5 * Math.PI) : 0
    const squat = jumpT >= 0 && (jumpT < 0.22 || jumpT > 0.72) ? 0.13 : 0
    const bow = this.trick === 'bow' ? smooth(this.trickT * 4) * smooth((2.0 - this.trickT) * 4) : 0
    const paw = this.trick === 'paw' ? smooth(this.trickT * 3) * smooth((2.4 - this.trickT) * 4) : 0
    this.sitNow = damp(this.sitNow, (this.sit && !this.trick) || paw > 0 ? 1 : 0, 5, dt)
    const trot = g.weight * Math.min(1, speed)
    this.y = damp(this.y, (front + back) / 2 + STAND - squat - this.sitNow * 0.1 - bow * 0.06 + Math.sin(g.phase * Math.PI * 4) * 0.014 * trot, 18, dt)
    this.pitch = damp(this.pitch, -Math.atan2(front - back, HZ * 2) - this.sitNow * 0.42 + bow * 0.42 - (air > 0 ? Math.cos((jumpT - 0.22) / 0.5 * Math.PI) * 0.3 : 0), 12, dt)
    this.roll = damp(this.roll, Math.atan2((y[0] + y[2]) - (y[1] + y[3]), HX * 4) - this.yawRate * 0.02 * speed, 10, dt)
    const b = this.bones
    b.body.position.set(at.x, this.y + air * 0.55, at.z)
    b.body.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ')

    let hy = clamp(this.yawRate * 0.15, -0.5, 0.5), hp = -this.pitch * 0.8 + 0.02
    if (this.lookAt) {
      const eye = b.head.getWorldPosition(new THREE.Vector3())
      hy = clamp(angleDiff(this.yaw, Math.atan2(this.lookAt.x - eye.x, this.lookAt.z - eye.z)), -1, 1)
      hp += clamp(-Math.atan2(this.lookAt.y - eye.y, Math.hypot(this.lookAt.x - eye.x, this.lookAt.z - eye.z)), -0.7, 0.4) * 0.8
    }
    this.headYaw = damp(this.headYaw, hy, 7, dt)
    this.headPitch = damp(this.headPitch, hp, 7, dt)
    b.head.rotation.set(this.headPitch, this.headYaw, this.lookAt && !speed ? Math.sin(this.t * 0.7) * 0.16 : 0, 'YXZ')
    b.tail.rotation.set(-0.7, 0, Math.sin(this.t * (this.trick || this.lookAt ? 17 : 8)) * (this.trick ? 0.7 : 0.35))
    this.root.updateMatrixWorld()

    const hip = new THREE.Vector3(), knee = new THREE.Vector3(), foot = new THREE.Vector3()
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), back3 = fwd.clone().negate().setY(0.15)
    g.feet.forEach((f, i) => {
      hip.set(i % 2 ? -HX : HX, -0.03, i < 2 ? HZ : -HZ).applyMatrix4(b.body.matrix)
      foot.copy(f.pos).setY(f.pos.y + PAD + air * 0.62)
      if (i >= 2 && this.sitNow > 0.01) foot.addScaledVector(fwd, this.sitNow * 0.16)
      if (i === 0 && paw > 0) foot.lerp(new THREE.Vector3().copy(hip).addScaledVector(fwd, 0.36).setY(hip.y - 0.06 + Math.sin(this.trickT * 11) * 0.09), paw)
      if (i < 2 && bow > 0) foot.addScaledVector(fwd, bow * 0.16)
      solveTwoBone(hip, foot, UP, LOW, back3, knee)
      aimBone(b.upper[i], hip, knee, fwd)
      aimBone(b.lower[i], knee, foot, fwd)
    })
    b.head.getWorldPosition(this.headTop).y += 0.4 * K
  }

  /** Keep a comfortable distance behind the guide. */
  needsPath(leader: P2) { return dist2(this.pos, leader) > 2.1 }
}
