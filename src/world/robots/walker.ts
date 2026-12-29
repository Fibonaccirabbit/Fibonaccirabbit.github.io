// Steering shared by the two bipeds: follow a path, or turn in place.
import { angleDiff, clamp, damp, type P2 } from '../kit'
import { heightAt, PathCursor } from '../nav'
import { M } from './model'

export const groundM = (x: number, z: number) => heightAt(x * M, z * M) / M

export class Walker {
  /** Position and velocity in world units. */
  pos: P2 = { x: 0, z: 0 }
  yaw = 0
  vel: P2 = { x: 0, z: 0 }
  yawRate = 0
  cursor: PathCursor | null = null
  turnTo: number | null = null
  /** Something to stop for, set by the engine. */
  hold = false
  maxSpeed = 1.4
  private speed = 0
  constructor(private limits: { accel: number; turn: number; look: number; stop: number }) {}

  follow(points: P2[] | null) { this.cursor = points && points.length > 1 ? new PathCursor(points) : null }
  get moving() { return this.cursor !== null }

  mirror(o: this) {
    this.pos = { ...o.pos }; this.vel = { ...o.vel }; this.yaw = o.yaw; this.yawRate = o.yawRate; this.speed = o.speed; this.maxSpeed = o.maxSpeed; this.turnTo = null
  }
  protected steer(dt: number) {
    const { accel, turn, look, stop } = this.limits
    let want = 0, wx = 0, wz = 0, goal = this.turnTo
    if (this.cursor) {
      const left = this.cursor.track(this.pos)
      if (left < stop) this.cursor = null
      else {
        const a = this.cursor.at(this.cursor.done + look), dx = a.x - this.pos.x, dz = a.z - this.pos.z, l = Math.hypot(dx, dz) || 1
        goal = Math.atan2(dx, dz)
        want = this.hold ? 0 : this.maxSpeed * clamp(1.2 - Math.abs(angleDiff(this.yaw, goal)) * 1.1, 0, 1) * clamp(left / (look * 1.6), 0.2, 1)
        // Slow down where the ground is uneven.
        if (Math.abs(heightAt(a.x, a.z) - heightAt(this.pos.x, this.pos.z)) > 0.1) want = Math.min(want, 0.85)
        wx = dx / l; wz = dz / l
      }
    }
    this.speed += clamp(want - this.speed, -2.4 * accel * dt, accel * dt)
    if (wx || wz) { this.vel.x = wx * this.speed; this.vel.z = wz * this.speed } else { this.speed = 0; this.vel.x *= Math.exp(-9 * dt); this.vel.z *= Math.exp(-9 * dt) }
    this.pos.x += this.vel.x * dt
    this.pos.z += this.vel.z * dt
    this.yawRate = damp(this.yawRate, goal === null ? 0 : clamp(angleDiff(this.yaw, goal) * 3.2, -turn, turn), 9, dt)
    this.yaw += this.yawRate * dt
    if (this.turnTo !== null && Math.abs(angleDiff(this.yaw, this.turnTo)) < 0.03) this.turnTo = null
  }
}
