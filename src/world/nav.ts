// Terrain height, static obstacles and single-robot A* planning on a small grid.
import { clamp, dist2, type P2 } from './kit'

export const BOARD = { hx: 13, hz: 9 }
export const TERRACE = { x0: -12.4, x1: -3.4, z0: -8.4, z1: -3.4, h: 1 }
export const STEPS = { x0: -7.7, x1: -5.5, z0: -3.4, tread: 0.42, rise: 0.2, count: 4 }
export const RAMP = { x0: -3.4, x1: 0.2, z0: -7.3, z1: -5.3 }
/** Centre line of the marked delivery lane (rounded rectangle). */
export const ROAD = { cx: 1.8, cz: 0.9, hx: 5.6, hz: 3.1, r: 1.5, w: 1.35 }

export function heightAt(x: number, z: number) {
  if (x > TERRACE.x0 && x < TERRACE.x1 && z > TERRACE.z0 && z <= TERRACE.z1) return TERRACE.h
  if (x > STEPS.x0 && x < STEPS.x1 && z > STEPS.z0 && z < STEPS.z0 + STEPS.tread * STEPS.count) {
    return TERRACE.h - STEPS.rise * (1 + Math.floor((z - STEPS.z0) / STEPS.tread))
  }
  if (x >= RAMP.x0 && x < RAMP.x1 && z > RAMP.z0 && z < RAMP.z1) return TERRACE.h * (RAMP.x1 - x) / (RAMP.x1 - RAMP.x0)
  return 0
}

/** Signed distance to the road centre line. */
export function roadDistance(x: number, z: number) {
  const qx = Math.abs(x - ROAD.cx) - (ROAD.hx - ROAD.r), qz = Math.abs(z - ROAD.cz) - (ROAD.hz - ROAD.r)
  const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - ROAD.r
  return Math.abs(d)
}

/** Obstacle: a circle (r) or a yaw-rotated box (hx, hz); y0..y1 is used by the simulated LiDAR. */
export interface Solid { x: number; z: number; r?: number; hx?: number; hz?: number; yaw?: number; y0: number; y1: number; noNav?: boolean }

export function solidDistance(s: Solid, x: number, z: number) {
  const dx = x - s.x, dz = z - s.z
  if (s.r !== undefined) return Math.hypot(dx, dz) - s.r
  const c = Math.cos(s.yaw ?? 0), n = Math.sin(s.yaw ?? 0)
  const qx = Math.abs(dx * c - dz * n) - s.hx!, qz = Math.abs(dx * n + dz * c) - s.hz!
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0)
}

export interface PlanOptions {
  radius: number
  kind: 'legs' | 'wheels'
  preferRoad?: number
  extra?: { x: number; z: number; r: number }[]
  /** Soft penalties; used to draw alternative "imagined" routes. */
  avoid?: { x: number; z: number; r: number; w: number }[]
}

const CELL = 0.25
export class NavGrid {
  readonly nx = Math.round((BOARD.hx * 2) / CELL)
  readonly nz = Math.round((BOARD.hz * 2) / CELL)
  private clear: Record<'legs' | 'wheels', Float32Array>
  private road: Float32Array

  constructor(private solids: Solid[]) {
    const n = this.nx * this.nz
    const base = new Float32Array(n), h = new Float32Array(n)
    this.road = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const p = this.point(i)
      let d = Math.min(BOARD.hx - 0.45 - Math.abs(p.x), BOARD.hz - 0.45 - Math.abs(p.z))
      for (const s of solids) if (!s.noNav) d = Math.min(d, solidDistance(s, p.x, p.z))
      base[i] = d
      h[i] = heightAt(p.x, p.z)
      this.road[i] = roadDistance(p.x, p.z)
    }
    const withCliffs = (maxStep: number, inflate: number) => {
      const cliffs: P2[] = []
      for (let i = 0; i < n; i++) {
        const cx = i % this.nx, cz = Math.floor(i / this.nx)
        const near = (dx: number, dz: number) => {
          const x = clamp(cx + dx, 0, this.nx - 1), z = clamp(cz + dz, 0, this.nz - 1)
          return Math.abs(h[z * this.nx + x] - h[i]) > maxStep
        }
        if (near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1)) cliffs.push(this.point(i))
      }
      return base.map((d, i) => {
        const p = this.point(i)
        let m = d
        for (const c of cliffs) m = Math.min(m, dist2(c, p) + inflate)
        return m
      })
    }
    this.clear = { legs: withCliffs(0.27, 0.12), wheels: withCliffs(0.1, 0.1) }
  }

  private point(i: number): P2 { return { x: (i % this.nx + 0.5) * CELL - BOARD.hx, z: (Math.floor(i / this.nx) + 0.5) * CELL - BOARD.hz } }
  private index(p: P2) {
    const x = clamp(Math.floor((p.x + BOARD.hx) / CELL), 0, this.nx - 1), z = clamp(Math.floor((p.z + BOARD.hz) / CELL), 0, this.nz - 1)
    return z * this.nx + x
  }

  clearance(p: P2, o: PlanOptions) {
    let d = this.clear[o.kind][this.index(p)]
    if (o.extra) for (const e of o.extra) d = Math.min(d, Math.hypot(p.x - e.x, p.z - e.z) - e.r)
    return d
  }
  free(p: P2, o: PlanOptions) { return this.clearance(p, o) > o.radius }

  nearestFree(p: P2, o: PlanOptions): P2 | null {
    if (this.free(p, o)) return p
    let best: P2 | null = null, bd = Infinity
    for (let i = 0; i < this.nx * this.nz; i++) {
      const q = this.point(i), d = dist2(p, q)
      if (d < bd && this.free(q, o)) { bd = d; best = q }
    }
    return best
  }

  lineFree(a: P2, b: P2, o: PlanOptions) {
    const n = Math.max(1, Math.ceil(dist2(a, b) / 0.12))
    for (let i = 0; i <= n; i++) if (!this.free({ x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n }, o)) return false
    return true
  }

  plan(from: P2, to: P2, o: PlanOptions): P2[] | null {
    const start = this.nearestFree(from, o), goal = this.nearestFree(to, o)
    if (!start || !goal) return null
    const n = this.nx * this.nz, s = this.index(start), g = this.index(goal), gp = this.point(g)
    const cost = new Float32Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n)
    const heap: [number, number][] = [[0, s]]
    const push = (f: number, i: number) => {
      heap.push([f, i])
      let k = heap.length - 1
      while (k > 0) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q }
    }
    const pop = () => {
      const top = heap[0], last = heap.pop()!
      if (heap.length) {
        heap[0] = last
        for (let k = 0; ;) {
          let m = k
          for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c
          if (m === k) break
          ;[heap[m], heap[k]] = [heap[k], heap[m]]; k = m
        }
      }
      return top[1]
    }
    cost[s] = 0
    while (heap.length) {
      const i = pop()
      if (done[i]) continue
      done[i] = 1
      if (i === g) break
      const cx = i % this.nx, cz = Math.floor(i / this.nx)
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue
        const x = cx + dx, z = cz + dz
        if (x < 0 || z < 0 || x >= this.nx || z >= this.nz) continue
        const j = z * this.nx + x
        if (done[j]) continue
        const p = this.point(j), c = this.clearance(p, o)
        if (c <= o.radius && j !== g) continue
        let w = 1 + 1.6 * Math.max(0, 0.45 - (c - o.radius))
        if (o.preferRoad) w *= 1 + o.preferRoad * clamp((this.road[j] - 0.2) / 0.7, 0, 1)
        if (o.avoid) for (const a of o.avoid) w += a.w * Math.max(0, 1 - Math.hypot(p.x - a.x, p.z - a.z) / a.r)
        const next = cost[i] + w * Math.hypot(dx, dz)
        if (next < cost[j]) { cost[j] = next; prev[j] = i; push(next + Math.hypot(p.x - gp.x, p.z - gp.z) / CELL, j) }
      }
    }
    if (prev[g] < 0 && g !== s) return null
    const raw: P2[] = []
    for (let i = g; i >= 0; i = prev[i]) raw.push(this.point(i))
    raw.reverse()
    raw[0] = { ...from }
    raw[raw.length - 1] = { ...goal }
    return this.smoothPath(raw, o)
  }

  private smoothPath(raw: P2[], o: PlanOptions) {
    let path: P2[] = []
    if (o.preferRoad || o.avoid) path = raw.filter((_, i) => i % 3 === 0 || i === raw.length - 1)
    else {
      for (let i = 0; i < raw.length - 1;) {
        path.push(raw[i])
        let j = Math.min(raw.length - 1, i + 60)
        while (j > i + 1 && !this.lineFree(raw[i], raw[j], o)) j--
        i = j
      }
      path.push(raw[raw.length - 1])
    }
    for (let pass = 0; pass < 3; pass++) {
      const next: P2[] = [path[0]]
      for (let i = 1; i < path.length - 1; i++) {
        const a = path[i - 1], b = path[i], c = path[i + 1]
        const t1 = Math.min(0.5, 1 / Math.max(0.01, dist2(a, b))) * 0.6, t2 = Math.min(0.5, 1 / Math.max(0.01, dist2(b, c))) * 0.6
        const q = { x: b.x + (a.x - b.x) * t1, z: b.z + (a.z - b.z) * t1 }, r = { x: b.x + (c.x - b.x) * t2, z: b.z + (c.z - b.z) * t2 }
        if (this.lineFree(q, r, o)) next.push(q, r)
        else next.push(b)
      }
      if (path.length > 1) next.push(path[path.length - 1])
      path = next
    }
    return path
  }

  get all() { return this.solids }
}

export const pathLength = (p: P2[]) => p.slice(1).reduce((s, q, i) => s + dist2(p[i], q), 0)

/** Walks along a polyline: exposes a look-ahead point and the distance left. */
export class PathCursor {
  private seg = 0
  private lens: number[]
  readonly total: number
  done = 0
  constructor(readonly pts: P2[]) {
    this.lens = [0]
    for (let i = 1; i < pts.length; i++) this.lens.push(this.lens[i - 1] + dist2(pts[i - 1], pts[i]))
    this.total = this.lens[this.lens.length - 1]
  }
  at(s: number): P2 {
    s = clamp(s, 0, this.total)
    let i = 1
    while (i < this.pts.length - 1 && this.lens[i] < s) i++
    if (this.pts.length < 2) return this.pts[0]
    const l = this.lens[i] - this.lens[i - 1], t = l > 0 ? (s - this.lens[i - 1]) / l : 1
    return { x: this.pts[i - 1].x + (this.pts[i].x - this.pts[i - 1].x) * t, z: this.pts[i - 1].z + (this.pts[i].z - this.pts[i - 1].z) * t }
  }
  /** Advance to the closest point of the next stretch; returns the distance left. */
  track(p: P2) {
    let best = Infinity, at = this.done, seg = this.seg
    for (let i = this.seg; i < this.pts.length - 1 && this.lens[i] < this.done + 1.2; i++) {
      const a = this.pts[i], b = this.pts[i + 1], l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2
      const t = l2 ? clamp(((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2, 0, 1) : 1
      const d = Math.hypot(a.x + (b.x - a.x) * t - p.x, a.z + (b.z - a.z) * t - p.z)
      if (d < best) { best = d; at = this.lens[i] + t * Math.sqrt(l2); seg = i }
    }
    if (at > this.done) { this.done = at; this.seg = seg }
    return this.total - this.done
  }
  rest(from = this.done, step = 0.25) {
    const out: P2[] = []
    for (let s = from; s < this.total; s += step) out.push(this.at(s))
    out.push(this.at(this.total))
    return out
  }
}
