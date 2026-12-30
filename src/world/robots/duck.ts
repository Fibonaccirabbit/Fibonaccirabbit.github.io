// Open Duck Mini v2: a half-metre biped that potters about on its own and notices visitors.
import * as THREE from 'three'
import { angleDiff, clamp, damp, type P2 } from '../kit'
import { Gait } from '../gait'
import { Chain, M, RobotModel, TO_THREE } from './model'
import { groundM, Walker } from './walker'

const STAND = 0.166, HALF = 0.076, MID_Z = -0.0175
/** Ankle frame relative to the middle of the sole, robot axes. */
const ANKLE = new THREE.Vector3(-0.0115, 0.018, 0.0405)
const LEG = ['hip_yaw', 'hip_roll', 'hip_pitch', 'knee', 'ankle']

export class Duck extends Walker {
  look: THREE.Vector3 | null = null
  headTop = new THREE.Vector3()
  /** Seconds left of the greeting shown after a click. */
  excited = 0
  gait = new Gait({ offsets: [{ x: HALF, z: MID_Z }, { x: -HALF, z: MID_Z }], phases: [0, 0.5], swing: 0.44, lift: 0.014, tolerance: 0.02, heightAt: groundM, toe: 0.05, heel: 0.05 })
  private legs: Chain[]
  private flat: THREE.Quaternion[]
  private head = { yaw: 0, pitch: 0, roll: 0 }
  private y = STAND
  private t = 0

  constructor(readonly model: RobotModel) {
    super({ accel: 0.9, turn: 1.6, look: 0.25, stop: 0.06 })
    this.maxSpeed = 0.5
    model.root.scale.setScalar(M)
    // This leg has no ankle roll, so position counts more than foot rotation.
    this.legs = ['left', 'right'].map(s => new Chain(model, LEG.map(j => `${s}_${j}`), 0.05))
    this.flat = this.legs.map(c => { c.forward(); return c.rot.clone() })
    const home = [0.002, 0.053, -0.63, 1.368, -0.784, -0.003, -0.065, 0.635, 1.379, -0.796]
    ;['left', 'right'].forEach((s, i) => LEG.forEach((j, k) => model.set(`${s}_${j}`, home[i * 5 + k])))
    this.legs.forEach(c => c.guard({}))
  }
  teleport(p: P2, yaw: number) { this.pos = { ...p }; this.yaw = yaw; const x = p.x / M, z = p.z / M; this.gait.reset({ x, z }, yaw); this.y = groundM(x, z) + STAND }

  update(dt: number) {
    this.t += dt
    this.excited = Math.max(0, this.excited - dt)
    this.steer(dt)
    const x = this.pos.x / M, z = this.pos.z / M, vel = { x: this.vel.x / M, z: this.vel.z / M }, v = Math.hypot(vel.x, vel.z), g = this.gait, m = this.model
    g.update(dt, { x, z }, this.yaw, vel, this.yawRate, 1.7 + v * 1.2)
    const w = g.weight, ph = g.phase * Math.PI * 2, fun = Math.min(1, this.excited * 2)
    const sway = -Math.sin(ph + 0.5) * 0.02 * w, bounce = fun * (Math.sin(this.t * 9) * 0.5 + 0.5) * 0.018
    this.y = damp(this.y, groundM(x, z) + STAND - 0.006 * w - bounce, 16, dt)
    m.root.position.set((x + Math.cos(this.yaw) * sway) * M, this.y * M, (z - Math.sin(this.yaw) * sway) * M)
    m.root.quaternion.setFromEuler(new THREE.Euler(0.03 + v * 0.12, this.yaw, Math.sin(ph + 0.5) * 0.05 * w, 'YXZ'))
    m.root.updateMatrixWorld(true)
    g.feet.forEach((f, i) => {
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(f.swinging ? Math.sin(f.s * Math.PI) * 0.12 : 0, f.yaw, 0, 'YXZ')).multiply(TO_THREE)
      const target = ANKLE.clone().applyQuaternion(turn).add(f.pos).multiplyScalar(M)
      this.legs[i].solve(m.toBase(target), m.rotToBase(turn).multiply(this.flat[i]))
    })

    let yaw = Math.sin(this.t * 0.6) * 0.25 * (1 - w), pitch = 0
    if (this.look) {
      const d = Math.hypot(this.look.x - this.pos.x, this.look.z - this.pos.z)
      yaw = clamp(angleDiff(this.yaw, Math.atan2(this.look.x - this.pos.x, this.look.z - this.pos.z)), -1.3, 1.3)
      pitch = clamp(Math.atan2(this.look.y - (this.y + 0.24) * M, d), -0.3, 0.75)
    }
    const h = this.head
    h.yaw = damp(h.yaw, yaw, 5, dt); h.pitch = damp(h.pitch, pitch, 5, dt)
    h.roll = damp(h.roll, fun ? Math.sin(this.t * 5) * 0.3 : this.look && !this.cursor ? 0.14 * Math.sin(this.t * 0.9) : 0, 8, dt)
    m.set('head_yaw', h.yaw); m.set('neck_pitch', h.pitch * 0.45); m.set('head_pitch', h.pitch * 0.55 + Math.sin(ph * 2) * 0.03 * w); m.set('head_roll', h.roll)
    const wiggle = Math.sin(this.t * (fun ? 17 : 3.1)) * (fun ? 0.55 : 0.12)
    m.set('left_antenna', wiggle); m.set('right_antenna', fun ? -wiggle : wiggle)
    this.headTop.set(m.root.position.x, m.root.position.y + 0.36 * M, m.root.position.z)
  }
}
