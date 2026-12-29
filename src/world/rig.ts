// Orbit camera with damping, framing presets and screen-space insets for the UI.
import * as THREE from 'three'
import { clamp, damp, lerp } from './kit'

const FOV = 24
export class Rig {
  camera = new THREE.PerspectiveCamera(FOV, 1, 1, 260)
  az = 0.6
  el = 0.68
  dist = 46
  target = new THREE.Vector3(0.2, 0, 0.2)
  goal = { az: 0.6, el: 0.66, dist: 44, target: new THREE.Vector3(0.2, 0, 0.2), ox: 0, oy: 0 }
  mode: 'overview' | 'follow' | 'focus' | 'free' = 'overview'
  portrait = false
  private ox = 0
  private oy = 0
  private w = 1
  private h = 1
  private t = 0

  resize(w: number, h: number) {
    this.w = w; this.h = h
    this.portrait = w / h < 0.8
    this.camera.aspect = w / h
    if (this.mode === 'overview') this.overview(true)
  }
  fitDistance() {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)), a = this.w / this.h
    if (this.portrait) return 8.6 / (tan * a)
    return Math.max(15.1 / (tan * a), 9.6 / tan)
  }
  overview(jump = false) {
    this.mode = 'overview'
    this.goal.az = this.portrait ? 0.6 : 0.47; this.goal.el = this.portrait ? 0.74 : 0.56
    this.goal.dist = this.fitDistance()
    this.goal.target.set(this.portrait ? 1.6 : 0.7, 0, this.portrait ? 0.9 : 0.2)
    this.goal.ox = this.portrait ? 0 : Math.min(70, this.w * 0.045)
    this.goal.oy = this.portrait ? this.h * 0.135 : this.h * 0.05
    if (jump) { this.az = this.goal.az; this.el = this.goal.el; this.dist = this.goal.dist; this.target.copy(this.goal.target); this.ox = this.goal.ox; this.oy = this.goal.oy }
  }
  focus(p: THREE.Vector3, dist: number, panel: boolean, az?: number, el = 0.5) {
    this.mode = 'focus'
    this.goal.target.copy(p)
    this.goal.dist = this.portrait ? dist * 1.55 : dist
    if (az !== undefined) this.goal.az = az
    this.goal.el = el
    this.goal.ox = panel && !this.portrait ? -Math.min(230, this.w * 0.16) : 0
    this.goal.oy = panel && this.portrait ? -this.h * 0.165 : 0
  }
  follow(p: THREE.Vector3) {
    if (this.mode !== 'follow') return
    const k = this.portrait ? 0.9 : 0.55
    this.goal.target.set(lerp(0.2, p.x, k), 0.4, lerp(0.2, p.z, k))
    this.goal.dist = this.fitDistance() * (this.portrait ? 0.82 : 0.72)
    this.goal.el = this.portrait ? 0.74 : 0.62
    this.goal.ox = 0
    this.goal.oy = this.portrait ? this.h * 0.06 : 0
  }
  rotate(dx: number, dy: number) {
    // Stay on the open side of the hall, in front of both walls.
    this.goal.az = clamp(this.goal.az - dx * 0.0052, -0.3, 1.8)
    this.goal.el = clamp(this.goal.el + dy * 0.004, 0.1, 1.35)
    if (this.mode !== 'focus') this.mode = 'free'
  }
  turn(angle: number) {
    this.goal.az = clamp(this.goal.az + angle, -0.3, 1.8)
    if (this.mode !== 'focus') this.mode = 'free'
  }
  pan(dx: number, dy: number) {
    const k = this.dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * 2 / this.h, c = Math.cos(this.az), s = Math.sin(this.az)
    const up = dy * k / Math.max(0.35, Math.sin(this.el)), side = -dx * k
    this.goal.target.x = clamp(this.goal.target.x + side * c - up * s, -12, 12)
    this.goal.target.z = clamp(this.goal.target.z - side * s - up * c, -8.5, 8.5)
    if (this.mode !== 'focus') this.mode = 'free'
  }
  zoom(factor: number) {
    this.goal.dist = clamp(this.goal.dist * factor, 4.5, this.fitDistance() * 1.25)
    if (this.mode === 'overview' || this.mode === 'follow') this.mode = 'free'
  }
  /** World units covered by one CSS pixel at the target. */
  get unitsPerPixel() { return this.dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * 2 / this.h }

  update(dt: number) {
    this.t += dt
    const g = this.goal, r = this.mode === 'free' ? 11 : 2.7
    this.az = damp(this.az, g.az, r, dt); this.el = damp(this.el, g.el, r, dt); this.dist = damp(this.dist, g.dist, r, dt)
    this.target.lerp(g.target, 1 - Math.exp(-r * dt))
    this.ox = damp(this.ox, g.ox, 3.2, dt); this.oy = damp(this.oy, g.oy, 3.2, dt)
    const drift = this.mode === 'overview' ? Math.sin(this.t * 0.16) * 0.035 : 0, a = this.az + drift, c = Math.cos(this.el)
    this.camera.position.set(this.target.x + Math.sin(a) * c * this.dist, this.target.y + Math.sin(this.el) * this.dist, this.target.z + Math.cos(a) * c * this.dist)
    this.camera.lookAt(this.target)
    this.camera.near = Math.max(0.6, this.dist - 34)
    this.camera.far = this.dist + 130
    this.camera.setViewOffset(this.w, this.h, -this.ox, -this.oy, this.w, this.h)
    this.camera.updateMatrixWorld()
  }
}
