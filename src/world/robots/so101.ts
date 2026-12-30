// Closed-form inverse kinematics of the SO-101: pan, a planar two-link arm, wrist pitch and roll.
// The same target always gives the same joint angles, so the arm cannot flip between solutions.
import * as THREE from 'three'
import { clamp } from '../kit'
import { Chain, type RobotModel } from './model'

const NAMES = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll']
const UP = new THREE.Vector3(0, 0, 1)
const turn = (v: THREE.Vector3) => Math.atan2(v.z, v.x)

export class SO101 {
  /** Position and rotation of the held object after the last solve, in the base frame (metres). */
  readonly pos = new THREE.Vector3()
  readonly rot = new THREE.Quaternion()
  /** Distance left between target and tool after the last solve, in metres. */
  error = 0
  private chain: Chain
  private q = [0, 0, 0, 0, 0]
  private sign: number[]
  private rest: [number, number, number]
  private shoulder: THREE.Vector3
  private panX: number
  private l1: number
  private l2: number
  private hand: number
  private roll0 = 0
  private wrist: number

  /** `tool` is the centre of a held object, on the gripper link. */
  constructor(private model: RobotModel, tool: THREE.Vector3) {
    this.chain = new Chain(model, NAMES, 0, tool)
    this.wrist = (model.joints.get('wrist_flex')!.range?.[1] ?? 1.6) - 0.02
    this.forward()
    // Read the geometry off the zero pose; everything between shoulder and wrist lies in one vertical plane.
    const [pan, s, e, w, r] = this.chain.points.map(p => p.clone()), axes = this.chain.axes.map(a => a.clone())
    const out = axes[4].clone().multiplyScalar(Math.sign(this.pos.clone().sub(w).dot(axes[4])))
    this.panX = pan.x
    this.shoulder = s
    this.l1 = Math.hypot(e.x - s.x, e.z - s.z)
    this.l2 = Math.hypot(w.x - e.x, w.z - e.z)
    this.hand = r.sub(w).dot(out) + this.pos.clone().sub(this.chain.points[4]).dot(out)
    this.rest = [turn(e.clone().sub(s)), turn(w.clone().sub(e)), turn(out)]
    this.sign = [Math.sign(axes[0].z), ...[1, 2, 3].map(i => -Math.sign(axes[i].y)), 1]
    // Gripper straight down: read which way the jaws face at zero roll and which way roll turns.
    this.plane(0.2, 0.05)
    this.forward()
    this.sign[4] = Math.sign(this.chain.axes[4].z)
    const x = new THREE.Vector3(1, 0, 0).applyQuaternion(this.rot)
    this.roll0 = Math.atan2(x.y, x.x)
  }
  private forward() {
    this.chain.angles(this.q)
    this.chain.forward()
    this.pos.copy(this.chain.pos)
    this.rot.copy(this.chain.rot)
  }
  /** Shoulder, elbow and wrist for a tool at distance `x` from the pan axis and height `z`. */
  private plane(x: number, z: number) {
    const { l1, l2, hand } = this, sx = x + this.panX - this.shoulder.x, sz = z - this.shoulder.z
    const max = (l1 + l2) * 0.985, [r1, r2, r3] = this.rest, wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v))
    const far = (lean: number) => Math.hypot(sx - hand * Math.sin(lean), sz + hand * Math.cos(lean))
    const links = (lean: number) => {
      const wx = sx - hand * Math.sin(lean), wz = sz + hand * Math.cos(lean), d = clamp(Math.hypot(wx, wz), Math.abs(l1 - l2) + 0.01, max)
      const a1 = Math.atan2(wz, wx) + Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
      return [a1, Math.atan2(wz - l1 * Math.sin(a1), wx - l1 * Math.cos(a1))]
    }
    const bend = (lean: number) => wrap(links(lean)[1] - lean + Math.PI / 2 + r3 - r2)
    // The gripper points straight down while reach and wrist allow it, and leans out smoothly beyond that.
    const least = (f: (lean: number) => number, limit: number, soft: number, from: number) => {
      const v = f(from), over = v - (limit - soft)
      if (over <= 0) return from
      const want = limit - soft * Math.exp(-over / soft)
      let lo = from, hi = 1.9
      for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (f(m) > want) lo = m; else hi = m }
      return lo
    }
    const lean = least(bend, this.wrist, 0.05, least(far, max, 0.022, 0)), [a1, a2] = links(lean), a3 = lean - Math.PI / 2
    this.q[1] = this.sign[1] * wrap(a1 - r1)
    this.q[2] = this.sign[2] * wrap(a2 - a1 - (r2 - r1))
    this.q[3] = this.sign[3] * wrap(a3 - a2 - (r3 - r2))
  }
  /** `target`: centre of the held object; `yaw`: direction in which the jaws open. Base frame, metres. */
  solve(target: THREE.Vector3, yaw: number) {
    // The object sits beside the roll axis; aim the axis and correct by what is left.
    _a.copy(target).sub(_v.set(Math.cos(yaw), Math.sin(yaw), 0).multiplyScalar(0.036))
    for (let i = 0; i < 7; i++) {
      const pan = Math.atan2(_a.y, _a.x - this.panX)
      this.q[0] = this.sign[0] * pan
      this.plane(Math.hypot(_a.x - this.panX, _a.y), _a.z)
      this.q[4] = this.sign[4] * (yaw - pan - this.roll0)
      this.forward()
      _v.subVectors(target, this.pos)
      this.error = _v.length()
      if (this.error < 2e-5) break
      _a.add(_v)
    }
    NAMES.forEach((n, i) => this.model.set(n, this.q[i]))
  }
  /** Tilt of the held object against upright, without its yaw. */
  tilt(out: THREE.Quaternion) { return out.setFromUnitVectors(UP, _v.set(0, 0, 1).applyQuaternion(this.rot)) }
}
const _a = new THREE.Vector3(), _v = new THREE.Vector3()
