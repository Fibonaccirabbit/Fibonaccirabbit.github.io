// A robot loaded from a converted URDF/MJCF description: real link frames, joint axes and limits.
// Robot frames follow the ROS convention (x forward, y left, z up); `root` is in three.js space.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { withWorldShader } from '../kit'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

interface JointInfo { name: string; link: string; axis: [number, number, number]; range: [number, number] | null; slide: boolean }
export interface Joint extends JointInfo { node: THREE.Object3D; rest: THREE.Quaternion; origin: THREE.Vector3; dir: THREE.Vector3; q: number }

/** World units per metre: every robot keeps its real proportions next to the others. */
export const M = 1.9

/** Robot axes -> three axes: forward x -> +z, left y -> +x, up z -> +y. */
export const TO_THREE = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)))

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

export class RobotModel {
  root = new THREE.Group()
  /** Children of this group live in the robot's own base frame. */
  base = new THREE.Group()
  joints = new Map<string, Joint>()
  links = new Map<string, THREE.Object3D>()

  private painted = new Map<string, THREE.Material>()
  private lite: THREE.Object3D[] = []
  private fine: THREE.Object3D[] | null = null
  private url = ''
  private asked = false

  /** Loads the light version; the fine one follows when the robot gets large on screen. */
  static async load(url: string, paint: (name: string) => THREE.Material) {
    const [gltf, infos] = await Promise.all([loader.loadAsync(`${url}.lite.glb`), fetch(`${url}.json`).then(r => r.json() as Promise<JointInfo[]>)])
    const m = new RobotModel(gltf.scene, infos, paint)
    m.url = url
    m.lite = m.shapes(m.base)
    return m
  }
  /** Top nodes that carry the meshes of each link, without the links themselves. */
  private shapes(root: THREE.Object3D) {
    const out = new Set<THREE.Object3D>()
    root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      let n: THREE.Object3D = o
      while (n.parent && n.parent !== root && !this.isLink(n.parent)) n = n.parent
      out.add(n)
    })
    return [...out]
  }
  private isLink(o: THREE.Object3D) { return Boolean(o.name) && !/^mesh_/.test(o.name) }
  /** `size` is the height of the robot on screen, in CSS pixels. */
  level(size: number) {
    if (!this.url) return
    if (size > 210 && !this.asked) { this.asked = true; void this.loadFine() }
    if (!this.fine) return
    const fine = size > (this.fine[0].visible ? 180 : 210)
    if (fine === this.fine[0].visible) return
    for (const o of this.fine) o.visible = fine
    for (const o of this.lite) o.visible = !fine
  }
  private async loadFine() {
    // Without it the light version simply stays.
    const gltf = await loader.loadAsync(`${this.url}.glb`).catch(() => null)
    if (!gltf) return
    const list = this.shapes(gltf.scene)
    for (const o of list) {
      const link = this.links.get(o.parent!.name)
      o.traverse(m => { if (m instanceof THREE.Mesh) this.dress(m) })
      o.visible = false
      link?.add(o)
    }
    this.fine = list
    this.onFine?.()
  }
  onFine: (() => void) | null = null
  private dress(o: THREE.Mesh) {
    o.material = this.painted.get((o.material as THREE.Material).name) ?? this.painted.values().next().value!
    o.castShadow = o.receiveShadow = true
  }
  constructor(scene: THREE.Object3D, private infos: JointInfo[], paint: (name: string) => THREE.Material, ghost = false) {
    const painted = this.painted
    this.base.quaternion.copy(TO_THREE)
    this.root.add(this.base)
    this.base.add(...scene.children)
    this.base.traverse(o => {
      if (o.name) this.links.set(o.name, o)
      if (!(o instanceof THREE.Mesh)) return
      const old = o.material as THREE.Material
      if (!painted.has(old.name)) painted.set(old.name, ghost ? paint(old.name) : withWorldShader(paint(old.name), 0, true))
      o.material = painted.get(old.name)!
      o.material.shadowSide = THREE.BackSide
      o.castShadow = o.receiveShadow = !ghost
    })
    for (const info of infos) {
      const node = this.links.get(info.link)
      if (node) this.joints.set(info.name, { ...info, node, rest: node.quaternion.clone(), origin: node.position.clone(), dir: new THREE.Vector3(...info.axis).normalize(), q: 0 })
    }
  }
  /** A second body of the same robot, sharing its meshes, drawn with one material. */
  ghost(material: THREE.Material) {
    const scene = new THREE.Group()
    for (const c of this.base.children) scene.add(c.clone())
    for (const j of this.joints.values()) { const n = scene.getObjectByName(j.link)!; n.quaternion.copy(j.rest); n.position.copy(j.origin) }
    const copy = new RobotModel(scene, this.infos, () => material, true)
    copy.root.scale.copy(this.root.scale)
    copy.poseFrom(this)
    return copy
  }
  /** Take over the pose of another body of the same robot. */
  poseFrom(o: RobotModel) {
    this.root.position.copy(o.root.position); this.root.quaternion.copy(o.root.quaternion)
    for (const [name, j] of this.joints) { const k = o.joints.get(name)!; j.q = k.q; j.node.quaternion.copy(k.node.quaternion); j.node.position.copy(k.node.position) }
  }
  get(name: string) { return this.joints.get(name)?.q ?? 0 }
  /** Point in world space -> base frame, in metres. */
  toBase(p: THREE.Vector3) { return this.base.worldToLocal(p) }
  /** World rotation -> base frame. */
  rotToBase(q: THREE.Quaternion) { return q.premultiply(_r.copy(this.root.quaternion).multiply(TO_THREE).invert()) }
  set(name: string, q: number) {
    const j = this.joints.get(name)
    if (!j) return
    j.q = j.range ? THREE.MathUtils.clamp(q, j.range[0], j.range[1]) : q
    if (j.slide) j.node.position.copy(j.origin).addScaledVector(_v.copy(j.dir).applyQuaternion(j.rest), j.q)
    else j.node.quaternion.copy(j.rest).multiply(_q.setFromAxisAngle(j.dir, j.q))
  }
}
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion()

/** Damped least-squares IK over a serial chain, solved in the base frame and warm-started. */
export class Chain {
  private js: Joint[]
  private p: THREE.Vector3[]
  private z: THREE.Vector3[]
  readonly pos = new THREE.Vector3()
  readonly rot = new THREE.Quaternion()
  /** Metres between the tool point and its target after the last solve (guarded chains only). */
  error = 0
  private home: number[] | null = null
  private ranges: [number, number][]
  /** `orient` weighs rotation against position (0 = position only); `tool` is a point on the last link. */
  constructor(private robot: RobotModel, names: string[], private orient = 1, private tool = new THREE.Vector3()) {
    this.js = names.map(n => robot.joints.get(n)!)
    this.ranges = this.js.map(j => [j.range?.[0] ?? -9, j.range?.[1] ?? 9])
    this.p = names.map(() => new THREE.Vector3())
    this.z = names.map(() => new THREE.Vector3())
  }
  /** For legs: keep joints inside a walking range and take the current pose as the one to restart from. */
  guard(limits: Record<string, [number, number]>) {
    this.js.forEach((j, i) => { for (const [part, [lo, hi]] of Object.entries(limits)) if (j.name.includes(part)) this.ranges[i] = [Math.max(this.ranges[i][0], lo), Math.min(this.ranges[i][1], hi)] })
    this.home = this.js.map(j => j.q)
    return this
  }
  /** Joint origins and axes in the base frame after `forward`. */
  get points(): readonly THREE.Vector3[] { return this.p }
  get axes(): readonly THREE.Vector3[] { return this.z }
  angles(q: number[]) { this.js.forEach((j, i) => { j.q = q[i] }) }
  /** Tool point and last-link rotation in the base frame. */
  forward() {
    this.pos.set(0, 0, 0)
    this.rot.identity()
    this.js.forEach((j, i) => {
      this.pos.add(_v.copy(j.origin).applyQuaternion(this.rot))
      this.rot.multiply(j.rest)
      this.p[i].copy(this.pos)
      this.z[i].copy(j.dir).applyQuaternion(this.rot)
      this.rot.multiply(_q.setFromAxisAngle(j.dir, j.q))
    })
    this.pos.add(_v.copy(this.tool).applyQuaternion(this.rot))
  }
  solve(target: THREE.Vector3, rot: THREE.Quaternion, iterations = 4) {
    this.iterate(target, rot, iterations)
    if (this.home) {
      // A jump of the target can leave the solver in a twisted pose; start again from the standing one.
      const miss = () => { this.forward(); return this.pos.distanceTo(target) }
      let before = miss()
      // Large steps between frames need more iterations.
      for (let k = 0; k < 3 && before > 0.006; k++) { this.iterate(target, rot, 4); before = miss() }
      if (before > 0.015) {
        const kept = this.js.map(j => j.q)
        this.js.forEach((j, i) => { j.q = this.home![i] })
        this.iterate(target, rot, 16)
        const again = miss()
        if (again > before) this.js.forEach((j, i) => { j.q = kept[i] })
        else before = again
      }
      this.error = before
    }
    for (const j of this.js) this.robot.set(j.name, j.q)
  }
  private iterate(target: THREE.Vector3, rot: THREE.Quaternion, iterations: number) {
    const n = this.js.length, J: number[][] = Array.from({ length: 6 }, () => new Array<number>(n).fill(0)), e = new Array<number>(6).fill(0)
    for (let it = 0; it < iterations; it++) {
      this.forward()
      _v.subVectors(target, this.pos)
      _q.copy(this.rot).invert().premultiply(rot)
      const s = 2 * Math.sign(_q.w || 1) * this.orient
      ;[e[0], e[1], e[2], e[3], e[4], e[5]] = [_v.x, _v.y, _v.z, _q.x * s, _q.y * s, _q.z * s]
      for (let i = 0; i < n; i++) {
        const a = this.z[i]
        _w.subVectors(this.pos, this.p[i]).cross(a).negate()
        J[0][i] = _w.x; J[1][i] = _w.y; J[2][i] = _w.z
        J[3][i] = a.x * this.orient; J[4][i] = a.y * this.orient; J[5][i] = a.z * this.orient
      }
      // (J J^T + k I) y = e, dq = J^T y
      const A = Array.from({ length: 6 }, (_, r) => [...Array.from({ length: 6 }, (_, c) => J[r].reduce((t, x, k) => t + x * J[c][k], r === c ? 2e-5 : 0)), e[r]])
      for (let c = 0; c < 6; c++) {
        let b = c
        for (let r = c + 1; r < 6; r++) if (Math.abs(A[r][c]) > Math.abs(A[b][c])) b = r
        ;[A[c], A[b]] = [A[b], A[c]]
        for (let r = 0; r < 6; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 7; k++) A[r][k] -= f * A[c][k] }
      }
      for (let i = 0; i < n; i++) {
        let d = 0
        for (let r = 0; r < 6; r++) d += J[r][i] * A[r][6] / A[r][r]
        const j = this.js[i]
        j.q = THREE.MathUtils.clamp(j.q + THREE.MathUtils.clamp(d, -0.35, 0.35), ...this.ranges[i])
      }
    }
  }
}
const _w = new THREE.Vector3()
