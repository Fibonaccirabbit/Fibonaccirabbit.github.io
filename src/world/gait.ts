// Footstep generator shared by the humanoid (2 legs) and the quadruped (4 legs).
// Stance feet stay locked to the ground; swing feet travel to where the body will be.
import * as THREE from 'three'
import { angleDiff, lerp, smooth, type P2 } from './kit'

export interface Foot {
  pos: THREE.Vector3; yaw: number; swinging: boolean; s: number
  from: THREE.Vector3; to: THREE.Vector3; fromYaw: number; toYaw: number
}
interface GaitOptions { offsets: P2[]; phases: number[]; swing: number; lift: number; tolerance: number; heightAt: (x: number, z: number) => number }

export class Gait {
  feet: Foot[]
  phase = 0
  active = false
  /** 0..1, blends body bob and arm swing in and out. */
  weight = 0
  constructor(private o: GaitOptions) {
    this.feet = o.offsets.map(() => ({
      pos: new THREE.Vector3(), yaw: 0, swinging: false, s: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), fromYaw: 0, toYaw: 0,
    }))
  }
  private place(out: THREE.Vector3, i: number, x: number, z: number, yaw: number) {
    const f = this.o.offsets[i], c = Math.cos(yaw), s = Math.sin(yaw)
    const base = this.o.heightAt(x, z)
    // Near a ledge, pull the foot in until it finds ground at body level.
    for (let k = 1; ; k -= 0.2) {
      out.set(x + (f.x * c + f.z * s) * k, 0, z + (-f.x * s + f.z * c) * k)
      out.y = this.o.heightAt(out.x, out.z)
      if (Math.abs(out.y - base) < 0.46 || k < 0.3) return out
    }
  }
  reset(p: P2, yaw: number) {
    this.feet.forEach((f, i) => { this.place(f.pos, i, p.x, p.z, yaw); f.yaw = yaw; f.swinging = false })
  }
  mirror(o: Gait) {
    this.phase = o.phase; this.active = o.active; this.weight = o.weight
    this.feet.forEach((f, i) => { const k = o.feet[i]; f.pos.copy(k.pos); f.from.copy(k.from); f.to.copy(k.to); f.yaw = k.yaw; f.swinging = k.swinging; f.s = k.s; f.fromYaw = k.fromYaw; f.toYaw = k.toYaw })
  }
  /** Predicted next contacts, drawn in robot vision. */
  upcoming(i: number) { const f = this.feet[i]; return f.swinging ? f.to : f.pos }

  update(dt: number, p: P2, yaw: number, vel: P2, yawRate: number, cadence: number) {
    const speed = Math.hypot(vel.x, vel.z), tmp = new THREE.Vector3()
    const off = this.feet.some((f, i) => {
      this.place(tmp, i, p.x, p.z, yaw)
      return Math.hypot(tmp.x - f.pos.x, tmp.z - f.pos.z) > this.o.tolerance || Math.abs(angleDiff(f.yaw, yaw)) > 0.45
    })
    const want = speed > 0.05 || Math.abs(yawRate) > 0.25 || off
    if (!this.active && want) { this.active = true; this.phase = this.phase < 0.5 ? 0.5 : 0 }
    const moving = this.active && (want || this.feet.some(f => f.swinging))
    if (this.active && !moving) this.active = false
    this.weight += ((this.active ? 1 : 0) - this.weight) * (1 - Math.exp(-8 * dt))
    if (!this.active) return
    this.phase = (this.phase + dt * cadence) % 1
    const { swing, lift } = this.o
    this.feet.forEach((f, i) => {
      const q = (this.phase + this.o.phases[i]) % 1
      if (q < swing) {
        const s = q / swing
        if (!f.swinging) { if (!want && !off) return; f.swinging = true; f.from.copy(f.pos); f.fromYaw = f.yaw; f.to.copy(f.pos) }
        if (s < 0.75) {
          const lead = (1 - s) * swing / cadence + (1 - swing) / cadence * 0.5
          f.toYaw = yaw + yawRate * lead * 0.6
          this.place(f.to, i, p.x + vel.x * lead, p.z + vel.z * lead, f.toYaw)
        }
        f.s = s
        const e = smooth(s), up = f.to.y - f.from.y
        f.pos.x = lerp(f.from.x, f.to.x, e)
        f.pos.z = lerp(f.from.z, f.to.z, e)
        const ey = up > 0 ? smooth(s * 1.7) : smooth((s - 0.4) / 0.6)
        f.pos.y = f.from.y + up * ey + (lift + Math.abs(up) * 0.25) * Math.sin(Math.PI * s)
        f.yaw = f.fromYaw + angleDiff(f.fromYaw, f.toYaw) * e
      } else if (f.swinging) {
        f.swinging = false
        f.s = 0
        f.pos.copy(f.to)
        f.yaw = f.toYaw
      }
    })
  }
}
