// The guide: an original toy-like humanoid. Body is procedural: footsteps -> IK legs,
// layered arm poses, look-at head.
import * as THREE from 'three'
import { aimBone, angleDiff, ball, box, C, capsule, clamp, cyl, damp, Kit, lerp, puck, solveTwoBone, torus, type P2 } from './kit'
import { Gait } from './gait'
import { heightAt, PathCursor } from './nav'

/** The guide is modelled at ~2.1 units and shown larger: robots are the main characters. */
export const GUIDE_K = 1.2
const K = GUIDE_K, ground = (x: number, z: number) => heightAt(x * K, z * K) / K
const THIGH = 0.47, SHIN = 0.46, ANKLE = 0.11, HIP_X = 0.155
const SHOULDER_X = 0.37, UPPER = 0.36
/** Arm pose: shoulder pitch (forward +), roll (outward +), twist, elbow bend, wrist. */
export type ArmPose = [number, number, number, number, number]
const REST: ArmPose = [0.05, 0.14, 0, 0.28, 0]
export type Gesture = 'none' | 'wave' | 'present' | 'carry' | 'water' | 'fix' | 'think' | 'cheer'
export type Prop = 'none' | 'can' | 'wrench'

function shellParts() {
  const pelvis = new Kit()
    .add(box(0.36, 0.2, 0.26, 0.09), C.joint).add(box(0.4, 0.1, 0.29, 0.05), C.shell, { p: [0, 0.09, 0] })
    .build()
  const torso = new Kit()
    .add(cyl(0.12, 0.14, 0.16), C.joint, { p: [0, 0.03, 0] })
    .add(box(0.56, 0.5, 0.37, 0.15, 4), C.shell, { p: [0, 0.35, 0] })
    .add(box(0.38, 0.23, 0.05, 0.05), C.accent, { p: [0, 0.39, 0.175] })
    .add(box(0.31, 0.16, 0.03, 0.04), C.dark, { p: [0, 0.39, 0.195] }, 'gloss')
    .add(box(0.32, 0.36, 0.14, 0.06), C.joint, { p: [0, 0.35, -0.21] })
    .add(cyl(0.014, 0.014, 0.3, 8), C.joint, { p: [-0.11, 0.6, -0.23] }).add(ball(0.033, 10), C.accent, { p: [-0.11, 0.76, -0.23] })
    .add(ball(0.13), C.accent, { p: [SHOULDER_X - 0.03, 0.48, 0] }).add(ball(0.13), C.accent, { p: [-SHOULDER_X + 0.03, 0.48, 0] })
    .add(cyl(0.075, 0.09, 0.12), C.joint, { p: [0, 0.63, 0] })
    .add(ball(0.022, 10), '#7de0d2', { p: [-0.09, 0.39, 0.213] }, 'glow').add(box(0.13, 0.018, 0.01, 0.004), '#7de0d2', { p: [0.04, 0.41, 0.213] }, 'glow')
    .add(box(0.09, 0.018, 0.01, 0.004), '#7de0d2', { p: [0.02, 0.37, 0.213] }, 'glow')
    .build()
  const head = new Kit()
    .add(box(0.52, 0.42, 0.44, 0.17, 5), C.shell, { p: [0, 0.21, 0] })
    .add(box(0.43, 0.27, 0.12, 0.1, 4), C.dark, { p: [0, 0.2, 0.175] }, 'gloss')
    .add(puck(0.095, 0.07), C.joint, { p: [0.265, 0.21, 0], r: [0, 0, Math.PI / 2] }).add(puck(0.095, 0.07), C.joint, { p: [-0.265, 0.21, 0], r: [0, 0, Math.PI / 2] })
    .add(puck(0.05, 0.09), C.accent, { p: [0.27, 0.21, 0], r: [0, 0, Math.PI / 2] }).add(puck(0.05, 0.09), C.accent, { p: [-0.27, 0.21, 0], r: [0, 0, Math.PI / 2] })
    .add(torus(0.09, 0.018, Math.PI), C.joint, { p: [0, 0.4, 0], r: [0, Math.PI / 2, 0] })
    .build()
  const eyes = new Kit()
    .add(capsule(0.03, 0.035, 10), '#8ff2e4', { p: [0.095, 0, 0] }, 'glow').add(capsule(0.03, 0.035, 10), '#8ff2e4', { p: [-0.095, 0, 0] }, 'glow')
    .build({ shadow: false })
  eyes.position.set(0, 0.215, 0.226)
  eyes.scale.z = 0.4
  head.add(eyes)
  const thigh = () => new Kit().add(ball(0.105), C.joint).add(capsule(0.1, THIGH - 0.2), C.shell, { p: [0, -THIGH / 2, 0], s: [1, 1, 1.12] })
    .add(puck(0.085, 0.2), C.joint, { p: [0, -THIGH, 0], r: [0, 0, Math.PI / 2] }).build()
  const shin = () => new Kit().add(capsule(0.082, SHIN - 0.2), C.shell, { p: [0, -SHIN / 2, 0.005], s: [1, 1, 1.15] })
    .add(box(0.1, 0.2, 0.05, 0.02), C.accent, { p: [0, -SHIN * 0.42, 0.085] }).add(ball(0.065), C.joint, { p: [0, -SHIN, 0] }).build()
  const foot = () => new Kit().add(box(0.2, 0.09, 0.36, 0.045, 3), C.shell, { p: [0, -0.055, 0.055] }).add(box(0.21, 0.035, 0.37, 0.016), C.joint, { p: [0, -0.092, 0.055] })
    .add(cyl(0.06, 0.075, 0.07), C.joint, { p: [0, -0.01, 0] }).build()
  const upper = (side: number) => new Kit().add(ball(0.1), C.joint).add(capsule(0.078, UPPER - 0.17), C.shell, { p: [side * 0.01, -UPPER / 2, 0] })
    .add(puck(0.068, 0.16), C.joint, { p: [0, -UPPER, 0], r: [0, 0, Math.PI / 2] }).build()
  const fore = () => new Kit().add(capsule(0.072, 0.15), C.shell, { p: [0, -0.17, 0] }).add(cyl(0.055, 0.055, 0.05), C.accent, { p: [0, -0.285, 0] }).build()
  const hand = (side: number) => new Kit().add(box(0.12, 0.12, 0.08, 0.035), C.joint, { p: [0, -0.05, 0] })
    .add(capsule(0.022, 0.06, 8), C.shell, { p: [-0.037, -0.135, 0.005] }).add(capsule(0.022, 0.07, 8), C.shell, { p: [0, -0.14, 0.005] }).add(capsule(0.022, 0.06, 8), C.shell, { p: [0.037, -0.135, 0.005] })
    .add(capsule(0.022, 0.05, 8), C.shell, { p: [side * -0.075, -0.06, 0.02], r: [0, 0, side * -0.7] }).build()
  return { pelvis, torso, head, eyes, thigh: [thigh(), thigh()], shin: [shin(), shin()], foot: [foot(), foot()], upper: [upper(1), upper(-1)], fore: [fore(), fore()], hand: [hand(1), hand(-1)] }
}

function props() {
  const can = new Kit().add(cyl(0.12, 0.14, 0.2), C.teal, { p: [0, -0.24, 0.06] }).add(cyl(0.02, 0.03, 0.3, 10), C.teal, { p: [0, -0.2, 0.26], r: [1.0, 0, 0] })
    .add(cyl(0.05, 0.02, 0.05, 12), C.mustard, { p: [0, -0.115, 0.39], r: [1.0, 0, 0] }).add(torus(0.09, 0.016), C.joint, { p: [0, -0.13, 0.03], r: [0, Math.PI / 2, 0] }).build()
  const wrench = new Kit().add(box(0.045, 0.045, 0.34, 0.015), C.steel, { p: [0, -0.1, 0.14] }, 'metal').add(torus(0.055, 0.022, Math.PI * 1.4), C.steel, { p: [0, -0.1, 0.36], r: [Math.PI / 2, 0, 0.9] }, 'metal').build()
  return { can, wrench }
}

export class Humanoid {
  root = new THREE.Group()
  pos: P2 = { x: 0, z: 0 }
  yaw = 0
  vel: P2 = { x: 0, z: 0 }
  yawRate = 0
  gait = new Gait({ offsets: [{ x: HIP_X, z: 0 }, { x: -HIP_X, z: 0 }], phases: [0, 0.5], swing: 0.42, lift: 0.1, tolerance: 0.05, heightAt: ground })
  cursor: PathCursor | null = null
  gesture: Gesture = 'none'
  /** World point to look at, or null to look ahead. */
  look: THREE.Vector3 | null = null
  /** 0 standing .. 1 deep crouch. */
  crouch = 0
  turnTo: number | null = null
  /** Something to stop for (the cart), checked by the engine. */
  hold = false
  maxSpeed = 1.35
  bones = shellParts()
  private crouchNow = 0
  private speed = 0
  private pelvisY = 1.0
  private lean = 0
  headYaw = 0
  private headPitch = 0
  private blink = 2
  private waveMix = 0
  private time = 0
  private arms: ArmPose[] = [[...REST], [...REST]]
  private tools = props()
  headTop = new THREE.Vector3()

  constructor() {
    const b = this.bones
    this.root.scale.setScalar(K)
    this.root.add(b.pelvis, ...b.thigh, ...b.shin, ...b.foot)
    b.pelvis.add(b.torso)
    b.torso.position.y = 0.13
    b.torso.add(b.head, ...b.upper)
    b.head.position.set(0, 0.67, 0.01)
    b.upper.forEach((u, i) => { u.position.set(i ? -SHOULDER_X : SHOULDER_X, 0.48, 0); u.add(b.fore[i]); b.fore[i].position.y = -UPPER; b.fore[i].add(b.hand[i]); b.hand[i].position.y = -0.3 })
    b.hand[1].add(this.tools.can, this.tools.wrench)
    this.setProp('none')
  }
  setProp(p: Prop) { this.tools.can.visible = p === 'can'; this.tools.wrench.visible = p === 'wrench' }
  teleport(p: P2, yaw: number) { this.pos = { ...p }; this.yaw = yaw; this.gait.reset({ x: p.x / K, z: p.z / K }, yaw); this.pelvisY = ground(p.x / K, p.z / K) + 1 }
  follow(points: P2[] | null) { this.cursor = points && points.length > 1 ? new PathCursor(points) : null }
  get moving() { return this.cursor !== null }
  /** Midpoint between the hands, where a carried box sits. */
  carryPoint(out: THREE.Vector3) {
    const t = this.bones.torso
    return t.localToWorld(out.set(0, 0.16, 0.45))
  }

  private steer(dt: number) {
    let want = 0, wx = 0, wz = 0, yawGoal = this.turnTo
    if (this.cursor) {
      const left = this.cursor.track(this.pos)
      if (left < 0.1) { this.cursor = null } else {
        const a = this.cursor.at(this.cursor.done + 0.45), dx = a.x - this.pos.x, dz = a.z - this.pos.z, l = Math.hypot(dx, dz) || 1
        yawGoal = Math.atan2(dx, dz)
        const err = Math.abs(angleDiff(this.yaw, yawGoal))
        want = this.hold ? 0 : this.maxSpeed * clamp(1.25 - err * 0.9, 0, 1) * clamp(left / 0.7, 0.22, 1)
        // Slow down where the ground is uneven.
        if (Math.abs(heightAt(a.x, a.z) - heightAt(this.pos.x, this.pos.z)) > 0.1) want = Math.min(want, 1.0)
        wx = dx / l; wz = dz / l
      }
    }
    this.speed += clamp(want - this.speed, -4.5 * dt, 2.6 * dt)
    if (!this.cursor) this.speed = damp(this.speed, 0, 14, dt)
    if (wx || wz) { this.vel.x = wx * this.speed; this.vel.z = wz * this.speed } else { this.vel.x *= Math.exp(-14 * dt); this.vel.z *= Math.exp(-14 * dt) }
    this.pos.x += this.vel.x * dt
    this.pos.z += this.vel.z * dt
    let rate = 0
    if (yawGoal !== null) rate = clamp(angleDiff(this.yaw, yawGoal) * 5, -3.1, 3.1)
    this.yawRate = damp(this.yawRate, rate, 12, dt)
    this.yaw += this.yawRate * dt
    if (this.turnTo !== null && Math.abs(angleDiff(this.yaw, this.turnTo)) < 0.04) this.turnTo = null
  }

  update(dt: number, camera: THREE.Vector3) {
    this.time += dt
    const t = this.time
    this.steer(dt)
    // Everything below works in model units (world / K).
    const at = { x: this.pos.x / K, z: this.pos.z / K }, vel = { x: this.vel.x / K, z: this.vel.z / K }
    const speed = Math.hypot(vel.x, vel.z), g = this.gait
    g.update(dt, at, this.yaw, vel, this.yawRate, 0.95 + speed * 0.42)

    // Pelvis: follow the ground, bob, and never outrun the stance legs.
    const w = g.weight, ph = g.phase * Math.PI * 2, gaitAmp = w * clamp(speed / 1.2, 0.25, 1.2)
    this.crouchNow = damp(this.crouchNow, this.crouch, 5, dt)
    const base = (g.feet[0].pos.y + g.feet[1].pos.y) / 2
    const stand = ANKLE + THIGH + SHIN - 0.045 - this.crouchNow * 0.36
    let hipY = lerp(base, ground(at.x, at.z), 0.5) + stand - 0.035 * gaitAmp - 0.026 * gaitAmp * Math.cos(ph * 2 + 0.6)
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))
    const sway = Math.sin(ph + 0.35) * -0.038 * w
    for (const [i, f] of g.feet.entries()) if (!f.swinging) {
      const side = i ? -HIP_X : HIP_X
      const dx = at.x + right.x * (side + sway) - f.pos.x, dz = at.z + right.z * (side + sway) - f.pos.z
      hipY = Math.min(hipY, f.pos.y + ANKLE + Math.sqrt(Math.max(0.05, (THIGH + SHIN - 0.012) ** 2 - dx * dx - dz * dz)))
    }
    this.pelvisY = damp(this.pelvisY, hipY, 16, dt)
    this.lean = damp(this.lean, clamp(speed * 0.075, 0, 0.17) + this.crouchNow * 0.5, 6, dt)
    const b = this.bones, breathe = Math.sin(t * 1.7) * 0.006
    b.pelvis.position.set(at.x + right.x * sway - fwd.x * this.crouchNow * 0.12, this.pelvisY, at.z + right.z * sway - fwd.z * this.crouchNow * 0.12)
    b.pelvis.rotation.set(0, this.yaw + Math.sin(ph) * 0.1 * gaitAmp, Math.sin(ph + 0.3) * 0.035 * gaitAmp, 'YXZ')
    b.torso.rotation.set(this.lean, -Math.sin(ph) * 0.2 * gaitAmp, -Math.sin(ph + 0.3) * 0.045 * gaitAmp + (w < 0.5 ? Math.sin(t * 0.55) * 0.012 : 0), 'YXZ')
    b.torso.position.y = 0.13 + breathe
    this.root.updateMatrixWorld()

    // Legs
    const hip = new THREE.Vector3(), knee = new THREE.Vector3(), ankle = new THREE.Vector3(), pole = new THREE.Vector3(), rot = new THREE.Matrix4()
    g.feet.forEach((f, i) => {
      hip.set(i ? -HIP_X : HIP_X, -0.03, 0).applyMatrix4(b.pelvis.matrix)
      const s = f.swinging ? f.s : 0
      // Toe-off, then heel strike.
      let pitch = f.swinging ? lerp(0.62, -0.32, clamp(s * 1.25, 0, 1)) * Math.min(1, speed) : 0
      const q = (g.phase + (i ? 0.5 : 0)) % 1
      if (!f.swinging && g.active && speed > 0.3) pitch = q > 0.82 ? lerp(0, 0.62, (q - 0.82) / 0.18) * Math.min(1, speed) : q < 0.52 ? lerp(-0.32, 0, (q - 0.42) / 0.1) * Math.min(1, speed) : 0
      const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw)
      const slope = ground(f.pos.x + fx * 0.1, f.pos.z + fz * 0.1) - ground(f.pos.x - fx * 0.1, f.pos.z - fz * 0.1)
      if (Math.abs(slope) < 0.12) pitch -= Math.atan2(slope, 0.2)
      // Rotating about the toe or heel lifts the ankle.
      const lift = pitch > 0 ? Math.sin(pitch) * 0.2 : Math.sin(-pitch) * 0.1
      ankle.set(f.pos.x + fx * Math.max(0, pitch) * 0.05, f.pos.y + ANKLE + lift, f.pos.z + fz * Math.max(0, pitch) * 0.05)
      pole.set(Math.sin((this.yaw + f.yaw) / 2 + (Math.abs(this.yaw - f.yaw) > 3 ? Math.PI : 0)) + right.x * (i ? -0.12 : 0.12), 0.1, Math.cos((this.yaw + f.yaw) / 2 + (Math.abs(this.yaw - f.yaw) > 3 ? Math.PI : 0)) + right.z * (i ? -0.12 : 0.12))
      solveTwoBone(hip, ankle, THIGH, SHIN, pole, knee)
      aimBone(b.thigh[i], hip, knee, pole)
      aimBone(b.shin[i], knee, ankle, pole)
      b.foot[i].position.copy(ankle)
      b.foot[i].quaternion.setFromRotationMatrix(rot.makeRotationFromEuler(new THREE.Euler(pitch, f.yaw, 0, 'YXZ')))
    })

    // Arms
    const swing = Math.sin(ph + 0.1) * 0.55 * gaitAmp, bend = clamp(speed - 0.9, 0, 1.6) * 0.42
    const goal: ArmPose[] = [
      [REST[0] - swing, REST[1], 0, REST[3] + bend + Math.max(0, -swing) * 0.2, 0],
      [REST[0] + swing, REST[1], 0, REST[3] + bend + Math.max(0, swing) * 0.2, 0],
    ]
    const k = this.gesture
    if (k === 'wave') goal[1] = [0.25, 2.55 + Math.sin(t * 9) * 0.1, 0, 0.55 + Math.sin(t * 9) * 0.42, 0]
    if (k === 'present') { goal[1] = [0.75, 0.95 + Math.sin(t * 1.6) * 0.05, 0.3, 0.35, 0]; goal[0] = [0.35, 0.22, -0.3, 1.15 + Math.sin(t * 2.1) * 0.12, 0] }
    if (k === 'carry') { goal[0] = [0.72, 0.02, -0.12, 0.95, 0]; goal[1] = [0.72, 0.02, 0.12, 0.95, 0] }
    if (k === 'water') goal[1] = [0.85 + Math.sin(t * 1.4) * 0.12, 0.05, 0, 0.35, 0.5 + Math.sin(t * 1.4) * 0.15]
    if (k === 'fix') { goal[1] = [1.15 + Math.sin(t * 7) * 0.14, 0.12, 0, 0.6, 0.2]; goal[0] = [0.9, 0.05, -0.2, 0.7, 0] }
    if (k === 'think') { goal[1] = [0.85, 0.05, 0.75, 2.0, 0]; goal[0] = [0.45, 0.06, -0.9, 1.35, 0] }
    if (k === 'cheer') { goal[0] = [0.1, 2.6 + Math.sin(t * 10) * 0.15, 0, 0.3, 0]; goal[1] = [0.1, 2.6 - Math.sin(t * 10) * 0.15, 0, 0.3, 0] }
    const layered = k !== 'none' ? 7.5 : 11
    this.waveMix = damp(this.waveMix, k === 'wave' ? 1 : 0, 8, dt)
    this.arms.forEach((a, i) => {
      for (let j = 0; j < 5; j++) a[j] = damp(a[j], goal[i][j], layered, dt)
      const s = i ? -1 : 1
      b.upper[i].rotation.set(-a[0], a[2], s * a[1], 'ZXY')
      const m = i ? this.waveMix : 0
      b.fore[i].rotation.set(-a[3] * (1 - m), 0, -(a[3] - 0.55) * m)
      b.hand[i].rotation.set(a[4], 0, 0)
    })

    // Head: look at a target, otherwise where it is heading.
    let hy = clamp(this.yawRate * 0.22, -0.6, 0.6), hp = 0.02
    if (this.look) {
      const eye = b.head.getWorldPosition(new THREE.Vector3())
      const d = this.look === LOOK_CAMERA ? camera.clone().sub(eye) : this.look.clone().sub(eye)
      hy = clamp(angleDiff(this.yaw, Math.atan2(d.x, d.z)), -1.15, 1.15)
      hp = clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.55) - this.lean * 0.6
    } else if (!this.moving) { hy = Math.sin(t * 0.45) * 0.35 + Math.sin(t * 0.21) * 0.3; hp = Math.sin(t * 0.33) * 0.07 }
    this.headYaw = damp(this.headYaw, hy, 6, dt)
    this.headPitch = damp(this.headPitch, hp, 6, dt)
    b.head.rotation.set(this.headPitch, this.headYaw, k === 'think' ? 0.1 : 0, 'YXZ')
    this.blink -= dt
    if (this.blink < 0) this.blink = 2 + Math.random() * 3
    b.eyes.scale.y = this.blink < 0.12 ? 0.12 : 1
    b.head.getWorldPosition(this.headTop).y += 0.62 * K
  }
}
/** Sentinel: look at the visitor. */
export const LOOK_CAMERA = new THREE.Vector3(0, 0, 1e6)
