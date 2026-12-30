// Footstep generator shared by the humanoid (2 legs) and the quadruped (4 legs).
// Stance feet stay locked to the ground; swing feet travel to where the body will be.
import * as THREE from 'three'
import { angleDiff, lerp, smooth, type P2 } from './kit'

export interface Foot {
  pos: THREE.Vector3; yaw: number; swinging: boolean; s: number
  from: THREE.Vector3; to: THREE.Vector3; fromYaw: number; toYaw: number
  /** Left over from a foothold that changed mid-swing; fades out before landing. */
  slip: THREE.Vector3
}
interface GaitOptions { offsets: P2[]; phases: number[]; swing: number; lift: number; tolerance: number; heightAt: (x: number, z: number) => number; toe: number; heel: number }

export class Gait {
  feet: Foot[]
  phase = 0
  active = false
  /** 0..1, blends body bob and arm swing in and out. */
  weight = 0
  constructor(private o: GaitOptions) {
    this.feet = o.offsets.map(() => ({
      pos: new THREE.Vector3(), yaw: 0, swinging: false, s: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), fromYaw: 0, toYaw: 0, slip: new THREE.Vector3(),
    }))
  }
  /** Slide a foothold along the foot until neither toe nor heel runs into a riser. */
  private clearRiser(p: THREE.Vector3, yaw: number) {
    const { toe, heel, heightAt } = this.o, sx = Math.sin(yaw), sz = Math.cos(yaw), RISER = 0.06
    for (let k = 0; k < 12; k++) {
      const front = heightAt(p.x + sx * toe, p.z + sz * toe) - p.y > RISER, back = heightAt(p.x - sx * heel, p.z - sz * heel) - p.y > RISER
      if (front === back) break
      const d = front ? -0.015 : 0.015, y = heightAt(p.x + sx * d, p.z + sz * d)
      if (Math.abs(y - p.y) > RISER) break
      p.x += sx * d; p.z += sz * d; p.y = y
    }
    return p
  }
  private place(out: THREE.Vector3, i: number, x: number, z: number, yaw: number) {
    const f = this.o.offsets[i], c = Math.cos(yaw), s = Math.sin(yaw)
    const base = this.o.heightAt(x, z)
    // Near a ledge, pull the foot in until it finds ground at body level.
    for (let k = 1; ; k -= 0.2) {
      out.set(x + (f.x * c + f.z * s) * k, 0, z + (-f.x * s + f.z * c) * k)
      out.y = this.o.heightAt(out.x, out.z)
      if (Math.abs(out.y - base) < 0.46 || k < 0.3) return this.clearRiser(out, yaw)
    }
  }
  reset(p: P2, yaw: number) {
    this.feet.forEach((f, i) => { this.place(f.pos, i, p.x, p.z, yaw); f.yaw = yaw; f.swinging = false; f.slip.set(0, 0, 0) })
  }
  mirror(o: Gait) {
    this.phase = o.phase; this.active = o.active; this.weight = o.weight
    this.feet.forEach((f, i) => { const k = o.feet[i]; f.pos.copy(k.pos); f.from.copy(k.from); f.to.copy(k.to); f.slip.copy(k.slip); f.yaw = k.yaw; f.swinging = k.swinging; f.s = k.s; f.fromYaw = k.fromYaw; f.toYaw = k.toYaw })
  }
  /** Where the swing foot is at `s` of its way. */
  private arc(f: Foot, s: number, out: THREE.Vector3) {
    const up = f.to.y - f.from.y, climb = up > 0.06 ? 0.18 : 0, e = smooth((s - climb) / (1 - climb)), ey = up > 0 ? smooth(s * 1.7) : smooth((s - 0.4) / 0.6)
    return out.set(lerp(f.from.x, f.to.x, e), f.from.y + up * ey + (this.o.lift + Math.abs(up) * 0.25) * Math.sin(Math.PI * s), lerp(f.from.z, f.to.z, e))
  }
  /** Predicted next contacts, drawn in robot vision. */
  upcoming(i: number) { const f = this.feet[i]; return f.swinging ? f.to : f.pos }

  update(dt: number, p: P2, yaw: number, vel: P2, yawRate: number, cadence: number) {
    const speed = Math.hypot(vel.x, vel.z), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3()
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
    const { swing } = this.o
    this.feet.forEach((f, i) => {
      const q = (this.phase + this.o.phases[i]) % 1
      if (q < swing) {
        const s = q / swing
        if (!f.swinging) { if (!want && !off) return; f.swinging = true; f.from.copy(f.pos); f.fromYaw = f.yaw; f.to.copy(f.pos); f.slip.set(0, 0, 0); f.s = 0 }
        if (s < 0.75) {
          const lead = (1 - s) * swing / cadence + (1 - swing) / cadence * 0.5
          f.toYaw = yaw + yawRate * lead * 0.6
          const old = this.arc(f, s, tmp2)
          this.place(f.to, i, p.x + vel.x * lead, p.z + vel.z * lead, f.toYaw)
          // Another stair tread, or a new direction: keep the foot where it is and blend over.
          if (f.s > 0) { old.sub(this.arc(f, s, tmp)); if (old.lengthSq() > 1e-4) f.slip.add(old) }
        }
        f.slip.multiplyScalar(Math.max(0, 1 - s) / Math.max(1e-3, 1 - f.s))
        f.s = s
        this.arc(f, s, f.pos).add(f.slip)
        f.yaw = f.fromYaw + angleDiff(f.fromYaw, f.toYaw) * smooth(s)
      } else if (f.swinging) {
        f.swinging = false
        f.s = 0
        f.pos.copy(f.to)
        f.yaw = f.toYaw
      }
    })
  }
}
