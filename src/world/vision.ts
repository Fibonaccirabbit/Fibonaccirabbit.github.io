// What the guide "sees": a simulated LiDAR, boxes, joint frames, plans and imagined futures.
import * as THREE from 'three'
import { C, clamp, type P2 } from './kit'
import { heightAt, pathLength, RAMP, STEPS, TERRACE, type Solid } from './nav'

export type Layer = 'lidar' | 'boxes' | 'joints' | 'plan' | 'futures'
export const LAYERS: Layer[] = ['lidar', 'boxes', 'joints', 'plan', 'futures']

const terrain: Solid[] = [
  { x: (TERRACE.x0 + TERRACE.x1) / 2, z: (TERRACE.z0 + TERRACE.z1) / 2, hx: (TERRACE.x1 - TERRACE.x0) / 2, hz: (TERRACE.z1 - TERRACE.z0) / 2, y0: -1, y1: TERRACE.h },
  ...Array.from({ length: STEPS.count }, (_, k) => ({ x: (STEPS.x0 + STEPS.x1) / 2, z: STEPS.z0 + STEPS.tread * (k + 0.5), hx: (STEPS.x1 - STEPS.x0) / 2, hz: STEPS.tread / 2, y0: -1, y1: TERRACE.h - STEPS.rise * (k + 1) })),
  ...Array.from({ length: 12 }, (_, k) => { const w = (RAMP.x1 - RAMP.x0) / 12, x = RAMP.x0 + w * (k + 0.5); return { x, z: (RAMP.z0 + RAMP.z1) / 2, hx: w / 2, hz: (RAMP.z1 - RAMP.z0) / 2, y0: -1, y1: heightAt(x, (RAMP.z0 + RAMP.z1) / 2) } }),
]

/** Distance along a ray to a solid (vertical prism with box or circle footprint). */
function rayHit(o: THREE.Vector3, d: THREE.Vector3, s: Solid) {
  let t0 = 0.05, t1 = 30
  const slab = (p: number, v: number, lo: number, hi: number) => {
    if (Math.abs(v) < 1e-6) return p > lo && p < hi
    let a = (lo - p) / v, b = (hi - p) / v
    if (a > b) [a, b] = [b, a]
    t0 = Math.max(t0, a); t1 = Math.min(t1, b)
    return t0 < t1
  }
  if (!slab(o.y, d.y, s.y0, s.y1)) return Infinity
  const x = o.x - s.x, z = o.z - s.z
  if (s.r !== undefined) {
    const a = d.x * d.x + d.z * d.z, b = x * d.x + z * d.z, c = x * x + z * z - s.r * s.r, q = b * b - a * c
    if (q < 0) return Infinity
    t0 = Math.max(t0, (-b - Math.sqrt(q)) / a); t1 = Math.min(t1, (-b + Math.sqrt(q)) / a)
    return t0 < t1 ? t0 : Infinity
  }
  const c = Math.cos(s.yaw ?? 0), n = Math.sin(s.yaw ?? 0)
  if (!slab(x * c - z * n, d.x * c - d.z * n, -s.hx!, s.hx!)) return Infinity
  return slab(x * n + z * c, d.x * n + d.z * c, -s.hz!, s.hz!) ? t0 : Infinity
}

const pointShader = {
  vertexShader: `attribute float aBorn; uniform float uTime, uSize, uOn; varying float vAge; varying float vH;
    void main(){ vAge = clamp((uTime-aBorn)/7.0, 0., 1.); vH = position.y; vec4 mv = modelViewMatrix*vec4(position,1.);
      gl_Position = projectionMatrix*mv; gl_PointSize = uSize*(1.25-vAge*.5)*(aBorn<0.?0.:1.)*step(.01,uOn); }`,
  fragmentShader: `varying float vAge; varying float vH; uniform float uOn;
    void main(){ float r = length(gl_PointCoord-.5); if(r>.5) discard; float h = clamp((vH+.1)/3.2,0.,1.);
      vec3 c = h<.33 ? mix(vec3(.10,.42,.95), vec3(.10,.85,.85), h*3.) : h<.66 ? mix(vec3(.10,.85,.85), vec3(.98,.82,.30), h*3.-1.) : mix(vec3(.98,.82,.30), vec3(1.,.42,.22), h*3.-2.);
      gl_FragColor = vec4(c, (1.-vAge)*uOn*.95); }`,
}

export class Lidar {
  points: THREE.Points
  uniforms = { uTime: { value: 0 }, uSize: { value: 4 }, uOn: { value: 0 } }
  private head = 0
  private pos: THREE.BufferAttribute
  private born: THREE.BufferAttribute
  private azimuth = 0
  constructor(private capacity: number, private perFrame: number) {
    const g = new THREE.BufferGeometry()
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3)
    this.born = new THREE.BufferAttribute(new Float32Array(capacity).fill(-1), 1)
    this.pos.setUsage(THREE.DynamicDrawUsage)
    this.born.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', this.pos)
    g.setAttribute('aBorn', this.born)
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ ...pointShader, uniforms: this.uniforms, transparent: true, depthWrite: false }))
    this.points.frustumCulled = false
  }
  /** Cast real rays against simple shapes so walls do occlude what is behind them. */
  scan(dt: number, time: number, origin: THREE.Vector3, solids: Solid[], moving: Solid[], maxRange: number) {
    this.uniforms.uTime.value = time
    const d = new THREE.Vector3(), all = [terrain, solids, moving], rings = 28
    this.azimuth += dt * Math.PI * 2 * 0.9
    for (let i = 0; i < this.perFrame; i++) {
      const az = this.azimuth - (i / this.perFrame) * dt * Math.PI * 2 * 0.9 + (i % 2) * Math.PI, el = -0.62 + (i % rings) / (rings - 1) * 0.98
      d.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
      let t = d.y < -0.001 ? -origin.y / d.y : Infinity
      for (const list of all) for (const s of list) { const h = rayHit(origin, d, s); if (h < t) t = h }
      if (t > maxRange) continue
      const x = origin.x + d.x * t, z = origin.z + d.z * t
      if (Math.abs(x) > 13.2 || Math.abs(z) > 9.2) continue
      this.pos.setXYZ(this.head, x, origin.y + d.y * t + 0.02, z)
      this.born.setX(this.head, time)
      this.head = (this.head + 1) % this.capacity
    }
    this.pos.needsUpdate = true
    this.born.needsUpdate = true
  }
}

/** Reusable set of line segments with per-vertex colour. */
export class Lines {
  mesh: THREE.LineSegments
  private n = 0
  private pos: Float32Array
  private col: Float32Array
  private c = new THREE.Color()
  constructor(private max: number, opacity = 1) {
    const g = new THREE.BufferGeometry()
    this.pos = new Float32Array(max * 6)
    this.col = new Float32Array(max * 6)
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3))
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, depthTest: false, toneMapped: false }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
  }
  begin() { this.n = 0 }
  seg(a: THREE.Vector3, b: THREE.Vector3, color: string) {
    if (this.n >= this.max) return
    this.c.set(color)
    a.toArray(this.pos, this.n * 6); b.toArray(this.pos, this.n * 6 + 3)
    this.c.toArray(this.col, this.n * 6); this.c.toArray(this.col, this.n * 6 + 3)
    this.n++
  }
  axes(o: THREE.Object3D, len: number) {
    const m = o.matrixWorld.elements, p = new THREE.Vector3(m[12], m[13], m[14])
    for (let i = 0; i < 3; i++) this.seg(p, new THREE.Vector3(m[i * 4], m[i * 4 + 1], m[i * 4 + 2]).normalize().multiplyScalar(len).add(p), ['#ff5a4e', '#5fe08a', '#5b9dff'][i])
  }
  /** Oriented box drawn with corner ticks, like a detector overlay. */
  boxCorners(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw: number, color: string) {
    const c = Math.cos(yaw), s = Math.sin(yaw), P = (x: number, y: number, z: number) => new THREE.Vector3(cx + x * c + z * s, cy + y, cz - x * s + z * c)
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const p = P(x * hx, y * hy, z * hz)
      this.seg(p, P(x * hx * 0.45, y * hy, z * hz), color); this.seg(p, P(x * hx, y * hy * 0.45, z * hz), color); this.seg(p, P(x * hx, y * hy, z * hz * 0.45), color)
    }
  }
  end() {
    const g = this.mesh.geometry
    g.setDrawRange(0, this.n * 2)
    g.attributes.position.needsUpdate = true
    g.attributes.color.needsUpdate = true
  }
}

/** Flat ribbon lying on the terrain, optionally fading along its length. */
export class Ribbon {
  mesh: THREE.Mesh
  private uniforms: Record<string, THREE.IUniform>
  private MAX = 160
  length = 0
  constructor(color: string, private width: number, dashed = false) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.MAX * 6), 3))
    g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(this.MAX * 4), 2))
    const idx: number[] = []
    for (let i = 0; i < this.MAX - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(idx)
    this.uniforms = { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 }, uReveal: { value: 1e3 }, uTime: { value: 0 }, uDash: { value: dashed ? 1 : 0 } }
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute vec2 aS; varying vec2 vS; void main(){ vS=aS; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 vS; uniform vec3 uColor; uniform float uOpacity,uReveal,uTime,uDash;
        void main(){ float a = uOpacity*(1.-smoothstep(uReveal-.5,uReveal,vS.x))*smoothstep(1.,.72,abs(vS.y)); a *= mix(1., smoothstep(.42,.5,abs(fract(vS.x*1.6-uTime*1.2)-.5)*2.), uDash);
          if(a<.004) discard; gl_FragColor=vec4(uColor,a); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    this.mesh.visible = false
  }
  set(path: P2[] | null) {
    if (!path || path.length < 2) { this.mesh.visible = false; return }
    const step = Math.max(1, Math.ceil(path.length / this.MAX)), pts = path.filter((_, i) => i % step === 0 || i === path.length - 1).slice(0, this.MAX)
    const pos = this.mesh.geometry.attributes.position, s = this.mesh.geometry.attributes.aS
    let len = 0
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1
      const nx = -(b.z - a.z) / l * this.width / 2, nz = (b.x - a.x) / l * this.width / 2, y = heightAt(p.x, p.z) + 0.085
      if (i) len += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z)
      pos.setXYZ(i * 2, p.x + nx, y, p.z + nz); pos.setXYZ(i * 2 + 1, p.x - nx, y, p.z - nz)
      s.setXY(i * 2, len, 1); s.setXY(i * 2 + 1, len, -1)
    })
    this.length = len
    this.mesh.geometry.setDrawRange(0, (pts.length - 1) * 6)
    pos.needsUpdate = true
    s.needsUpdate = true
    this.mesh.visible = true
  }
  style(opacity: number, time: number, reveal = 1e3, color?: string) {
    this.uniforms.uOpacity.value = opacity
    this.uniforms.uTime.value = time
    this.uniforms.uReveal.value = reveal
    if (color) this.uniforms.uColor.value.set(color)
    if (opacity < 0.01) this.mesh.visible = false
  }
}

/** Candidate futures: translucent figures run ahead along alternative routes, one is kept. */
export class Futures {
  group = new THREE.Group()
  private ribbons = ['#7bdff2', '#b79cf2', '#f2b880', '#9be89b'].map(c => new Ribbon(c, 0.2))
  private ghosts: THREE.Mesh[] = []
  private paths: P2[][] = []
  private chosen = 0
  private t = -1
  readonly duration = 2.2
  constructor(ghost: THREE.BufferGeometry) {
    const colors = ['#7bdff2', '#b79cf2', '#f2b880', '#9be89b']
    for (const c of colors) for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(ghost, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }))
      m.visible = false
      m.renderOrder = 5
      this.ghosts.push(m)
      this.group.add(m)
    }
    this.ribbons.forEach(r => this.group.add(r.mesh))
  }
  get active() { return this.t >= 0 && this.t < this.duration + 1.2 }
  show(paths: P2[][]) {
    this.paths = paths.slice(0, 4)
    this.chosen = this.paths.map(pathLength).reduce((b, l, i, all) => (l < all[b] ? i : b), 0)
    this.ribbons.forEach((r, i) => r.set(this.paths[i] ?? null))
    this.t = 0
  }
  update(dt: number, time: number, on: number) {
    if (this.t < 0) return
    this.t += dt
    if (!this.active || on < 0.02) { this.ribbons.forEach(r => (r.mesh.visible = false)); this.ghosts.forEach(g => (g.visible = false)); if (!this.active) this.t = -1; return }
    const roll = clamp(this.t / 1.35, 0, 1), decide = clamp((this.t - 1.4) / 0.5, 0, 1), out = clamp((this.duration + 1.2 - this.t) / 0.8, 0, 1)
    this.paths.forEach((p, i) => {
      const mine = i === this.chosen, alpha = on * (mine ? out : 1 - decide), r = this.ribbons[i]
      r.mesh.visible = alpha > 0.02
      r.style(alpha * (mine ? 0.5 + decide * 0.35 : 0.45), time, roll * r.length + 0.3)
      for (let k = 0; k < 3; k++) {
        const g = this.ghosts[i * 3 + k], s = roll * (0.36 + k * 0.3), at = clamp(Math.floor(s * (p.length - 1)), 0, p.length - 2), f = s * (p.length - 1) - at
        const a = p[at], b = p[at + 1], x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f
        g.position.set(x, heightAt(x, z), z)
        g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z)
        ;(g.material as THREE.MeshBasicMaterial).opacity = alpha * (0.13 + k * 0.07)
        g.visible = alpha > 0.02
      }
    })
  }
}
export const CLASS_COLORS: Record<string, string> = { robot: '#6fe3d4', cart: '#ffd166', box: '#ff9f6b', block: '#c3a6ff', building: C.steel }
