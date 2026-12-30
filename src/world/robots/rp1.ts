// The guide: RP1 humanoid (RoboParty). Footsteps -> whole-leg IK on the real joints, layered arm
// motion. The motion is illustrative animation, not controller output.
import * as THREE from 'three'
import { angleDiff, clamp, damp, lerp, smooth, type P2 } from '../kit'
import { Gait } from '../gait'
import { Chain, M, RobotModel, TO_THREE } from './model'
import { groundM, Walker } from './walker'

const HIP_Y = 0.105, MID = -0.003, SOLE = 0.049, STAND = 0.766, HIP_DROP = 0.052, LEG_MAX = 0.66
const LEG = ['hip_pitch', 'hip_roll', 'hip_yaw', 'knee', 'ankle_pitch', 'ankle_roll']
/** Left-arm joint angles; the right arm is their mirror image. */
interface ArmPose { sp: number; sr: number; sy: number; el: number; wr: number; wp: number }
const REST: ArmPose = { sp: 0.12, sr: 0.12, sy: 0, el: -1.12, wr: 0, wp: 0 }
export type Gesture = 'none' | 'wave' | 'present' | 'carry' | 'inspect' | 'calibrate' | 'dance' | 'cheer'
/** Seconds of a kick, and when the foot is fastest. */
export const KICK = { time: 1.15, hit: 0.56 }
/** 0 at `a`, 1 at `top`, 0 again at `b`. */
const bump = (t: number, a: number, top: number, b: number) => (t < top ? smooth((t - a) / (top - a)) : smooth((b - t) / (b - top)))
/** Special look target: whoever is watching. */
export const LOOK_CAMERA = new THREE.Vector3()

export class RP1 extends Walker {
  gesture: Gesture = 'none'
  look: THREE.Vector3 | null = null
  /** 0 standing .. 1 deep crouch. */
  crouch = 0
  headTop = new THREE.Vector3()
  gait = new Gait({ offsets: [{ x: HIP_Y + MID, z: 0 }, { x: -HIP_Y + MID, z: 0 }], phases: [0, 0.5], swing: 0.4, lift: 0.055, tolerance: 0.03, heightAt: groundM, toe: 0.14, heel: 0.06 })
  /** Waist yaw relative to the pelvis; RP1 has no neck joint, so this is where it looks. */
  waist = 0
  private legs: Chain[]
  private y = STAND
  private down = 0
  private t = 0
  private kickT = -1
  /** Tip of the right foot during a kick, world units. */
  toe: P2 = { x: 0, z: 0 }
  private arms: ArmPose[] = [{ ...REST }, { ...REST }]

  constructor(readonly model: RobotModel) {
    super({ accel: 1.8, turn: 1.8, look: 0.55, stop: 0.08 })
    model.root.scale.setScalar(M)
    // Start bent so the solver never sits on the straight-leg singularity.
    for (const [s, k] of [['left', 1], ['right', -1]] as const) { model.set(`${s}_hip_pitch_joint`, -0.35 * k); model.set(`${s}_knee_joint`, -0.7 * k); model.set(`${s}_ankle_pitch_joint`, -0.35) }
    this.legs = [1, -1].map(k => new Chain(model, LEG.map(j => `${k > 0 ? 'left' : 'right'}_${j}_joint`)).guard({ hip_roll: k > 0 ? [-0.55, 0.65] : [-0.65, 0.55], hip_yaw: [-1, 1] }))
  }
  teleport(p: P2, yaw: number) { this.pos = { ...p }; this.yaw = yaw; const x = p.x / M, z = p.z / M; this.gait.reset({ x, z }, yaw); this.y = groundM(x, z) + STAND }
  /** Swing the right foot at whatever lies in front of it. */
  kick() { this.kickT = 0 }
  mirror(o: this) {
    super.mirror(o)
    this.gait.mirror(o.gait)
    this.y = o.y; this.waist = o.waist; this.down = o.down; this.t = o.t; this.crouch = 0; this.gesture = 'none'; this.look = null; this.kickT = -1
    this.arms = o.arms.map(a => ({ ...a }))
    this.model.poseFrom(o.model)
  }
  /** Between the hands, where a carried box sits. */
  carryPoint(out: THREE.Vector3) {
    const l = this.model.links.get('left_wrist_pitch_link')!, r = this.model.links.get('right_wrist_pitch_link')!
    out.setFromMatrixPosition(l.matrixWorld).add(new THREE.Vector3().setFromMatrixPosition(r.matrixWorld)).multiplyScalar(0.5)
    out.x += Math.sin(this.yaw) * 0.16; out.z += Math.cos(this.yaw) * 0.16
    return out
  }

  update(dt: number, camera: THREE.Vector3) {
    this.t += dt
    this.steer(dt)
    // Below, everything is in metres.
    const x = this.pos.x / M, z = this.pos.z / M, vel = { x: this.vel.x / M, z: this.vel.z / M }, v = Math.hypot(vel.x, vel.z), g = this.gait, m = this.model
    g.update(dt, { x, z }, this.yaw, vel, this.yawRate, 1.05 + v * 0.55)
    const w = g.weight, ph = g.phase * Math.PI * 2, amp = w * clamp(v / 0.7, 0.3, 1.1)
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)

    // Base: weight over the stance foot, knees bent, never further from a stance foot than the leg reaches.
    if (this.kickT >= 0) { this.kickT += dt; if (this.kickT > KICK.time) this.kickT = -1 }
    const k = this.kickT, lean = k < 0 ? 0 : smooth(k / 0.3) * smooth((KICK.time - k) / 0.3), beat = this.gesture === 'dance' ? Math.sin(this.t * 6.2) : 0
    this.down = damp(this.down, this.gesture === 'dance' ? 0.2 + 0.3 * Math.abs(Math.sin(this.t * 6.2)) : Math.max(this.crouch, lean * 0.25), this.gesture === 'dance' ? 12 : 4, dt)
    // Weight on the left foot while the right one is in the air.
    const sway = -Math.sin(ph + 0.5) * 0.026 * w + lean * 0.075 + beat * 0.035, back = this.down * 0.07
    let y = lerp((g.feet[0].pos.y + g.feet[1].pos.y) / 2, groundM(x, z), 0.4) + STAND - 0.036 * w - this.down * 0.2 - Math.cos(ph * 2 + 0.4) * 0.007 * amp
    g.feet.forEach((f, i) => {
      // A foot about to land counts more and more, so the body is already low enough when it does.
      const near = f.swinging ? smooth((f.s - 0.35) / 0.55) : 1, at = f.swinging ? f.to : f.pos
      const side = (i ? -HIP_Y : HIP_Y) + sway, dx = x + rx * side - at.x, dz = z + rz * side - at.z
      y = Math.min(y, lerp(y, at.y + SOLE + HIP_DROP + Math.sqrt(Math.max(0.05, LEG_MAX ** 2 - dx * dx - dz * dz)), near))
    })
    this.y = damp(this.y, y, 14, dt)
    m.root.position.set((x + rx * sway - fx * back) * M, this.y * M, (z + rz * sway - fz * back) * M)
    m.root.quaternion.setFromEuler(new THREE.Euler(0.02 + v * 0.05 + this.down * 0.42, this.yaw + Math.sin(ph) * 0.05 * amp, Math.sin(ph + 0.4) * 0.018 * amp - lean * 0.05, 'YXZ'))
    m.root.updateMatrixWorld(true)

    g.feet.forEach((f, i) => {
      const s = f.swinging ? f.s : 0
      let pitch = f.swinging ? (s < 0.45 ? Math.sin(s / 0.45 * Math.PI) * 0.22 : -Math.sin((s - 0.45) / 0.55 * Math.PI) * 0.12) * Math.min(1, v * 1.6) : 0
      const lift = Math.abs(pitch) * 0.05, ax = Math.sin(f.yaw) * 0.08, az = Math.cos(f.yaw) * 0.08
      const slope = groundM(f.pos.x + ax, f.pos.z + az) - groundM(f.pos.x - ax, f.pos.z - az)
      if (Math.abs(slope) < 0.06) pitch -= Math.atan2(slope, 0.16)
      let ahead = 0, up = 0
      if (i === 1 && k >= 0) {
        // Back swing, strike through the ball, and home.
        ahead = -0.13 * bump(k, 0.12, 0.4, KICK.hit) + 0.27 * bump(k, 0.42, KICK.hit + 0.08, KICK.time)
        this.toe = { x: (f.pos.x + fx * (ahead + 0.15)) * M, z: (f.pos.z + fz * (ahead + 0.15)) * M }
        up = 0.07 * smooth(k / 0.3) * smooth((KICK.time - k) / 0.3)
        pitch += 0.3 * bump(k, 0.12, 0.4, KICK.hit) - 0.25 * bump(k, 0.42, KICK.hit + 0.08, KICK.time)
      }
      const target = m.toBase(new THREE.Vector3((f.pos.x + fx * ahead) * M, (f.pos.y + SOLE + lift + up) * M, (f.pos.z + fz * ahead) * M))
      this.legs[i].solve(target, m.rotToBase(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, f.yaw, 0, 'YXZ')).multiply(TO_THREE)))
    })

    let turn = -Math.sin(ph) * 0.11 * amp
    const at = this.look === LOOK_CAMERA ? camera : this.look
    if (at) turn += clamp(angleDiff(this.yaw, Math.atan2(at.x - this.pos.x, at.z - this.pos.z)), -0.7, 0.7) * (this.cursor ? 0.35 : 1)
    if (this.gesture === 'inspect') turn += Math.sin(this.t * 0.8) * 0.28
    if (this.gesture === 'dance') turn += Math.sin(this.t * 3.1) * 0.5
    this.waist = damp(this.waist, turn, 5, dt)
    m.set('waist_yaw_joint', -this.waist)
    m.set('waist_roll_joint', -Math.sin(ph + 0.4) * 0.02 * amp)

    const swing = Math.sin(ph) * 0.34 * amp, t = this.t
    let l: ArmPose = { ...REST, sp: REST.sp + swing, el: REST.el + 0.3 * w + Math.max(0, -swing) * 0.35 }, r: ArmPose = { ...REST, sp: REST.sp - swing, el: REST.el + 0.3 * w + Math.max(0, swing) * 0.35 }
    if (this.gesture === 'wave') r = { sp: -0.35, sr: 1.35, sy: -1.45, el: 0.35 + Math.sin(t * 6.5) * 0.32, wr: 0, wp: 0 }
    if (this.gesture === 'present') r = { sp: -0.75, sr: 0.55, sy: -0.35, el: -0.55 + Math.sin(t * 1.8) * 0.05, wr: 1.2, wp: 0 }
    if (this.gesture === 'inspect') r = { sp: -0.5, sr: 0.1, sy: 0.25, el: -0.25 + Math.sin(t * 1.3) * 0.18, wr: 0.4, wp: Math.sin(t * 2.1) * 0.2 }
    if (this.gesture === 'carry') l = r = { sp: 0.3 - this.down * 0.45, sr: 0.02, sy: 0, el: -0.32 + this.down * 0.15, wr: 0, wp: 0 }
    if (this.gesture === 'calibrate') { const k = (1 - Math.cos(t * 1.1)) / 2; l = r = { sp: -0.2 - k * 0.6, sr: 0.2 + k * 1.1, sy: 0, el: -0.9 + k * 0.7, wr: Math.sin(t * 1.7) * 0.8, wp: 0 } }
    if (this.gesture === 'cheer') l = r = { sp: -0.35, sr: 1.4 + Math.sin(t * 9) * 0.12, sy: -1.45, el: 0.3 + Math.sin(t * 9) * 0.2, wr: 0, wp: 0 }
    if (this.gesture === 'dance') {
      // Arms trade places every two beats.
      const a = Math.sin(t * 3.1) * 0.5 + 0.5, pose = (u: number): ArmPose => ({ sp: lerp(0.35, -1.25, u), sr: lerp(0.5, 0.35, u), sy: lerp(0.2, -0.5, u), el: -0.95 + Math.sin(t * 6.2) * 0.3, wr: 0, wp: 0 })
      l = pose(a); r = pose(1 - a)
    }
    if (k >= 0) { l = { ...REST, sp: -0.45 * lean, sr: 0.12 + 0.35 * lean }; r = { ...REST, sp: 0.12 + 0.55 * lean, sr: 0.12 + 0.3 * lean } }
    this.arms.forEach((a, i) => {
      const sign = i ? -1 : 1, side = i ? 'right' : 'left', goal = i ? r : l, rate = this.gesture === 'none' || this.gesture === 'dance' ? 8 : 4.5
      for (const key of Object.keys(a) as (keyof ArmPose)[]) a[key] = damp(a[key], goal[key], rate, dt)
      m.set(`${side}_shoulder_pitch_joint`, a.sp * sign); m.set(`${side}_shoulder_roll_joint`, a.sr * sign); m.set(`${side}_shoulder_yaw_joint`, a.sy * sign)
      m.set(`${side}_elbow_joint`, a.el * sign); m.set(`${side}_wrist_roll_joint`, a.wr * sign); m.set(`${side}_wrist_pitch_joint`, a.wp * sign)
    })
    this.headTop.set(m.root.position.x, m.root.position.y + 0.62 * M, m.root.position.z)
  }
}
