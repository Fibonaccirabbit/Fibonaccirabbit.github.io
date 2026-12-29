// The lab itself: concrete hall with two walls, marked delivery lane, stair-and-ramp test platform,
// workstations built from content/world.json and a few props.
import * as THREE from 'three'
import { box, C, cyl, Kit, puck, torus, withWorldShader, type P2 } from './kit'
import { BOARD, RAMP, ROAD, STEPS, TERRACE, heightAt, type Solid } from './nav'
import { BENCH } from './arm'
import { concreteMaterial } from './robots/look'
import { STOPS, TABLE, tableAt } from './robots/stretch'
import { listMesh, sheetMesh, type Sheet } from './sheets'
import { PLOTS, STYLES, solidFor, type Plot, type StationStyle } from './stations'

export interface LabPlace { id: string; style: StationStyle; color?: string; plot?: number; sheets: Sheet[] }
export interface PlacedStation { id: string; group: THREE.Group; plot: Plot; top: number; style: StationStyle }

export const CENTER = { x: ROAD.cx, z: ROAD.cz }
export const PLATFORM_TOUR: P2[] = [{ x: -6.6, z: -4.6 }, { x: -4.4, z: -6.3 }, { x: 0.9, z: -5.6 }]
/** Haze around the lab by day and at night: the page background of the light and dark themes. */
export const HALL = '#f8f9fa', HALL_NIGHT = '#0d1117'
const WALL_H = 5.4, X0 = -BOARD.hx - 0.1, Z0 = -BOARD.hz - 0.1
const GANTRY = { x: -1.35, z: 1.0, w: 2.3, h: 3.7 }

function ringShape(grow: number, width: number) {
  const outline = (w: number, d: number, r: number, path: THREE.Path) => {
    const x = ROAD.cx - w / 2, y = -ROAD.cz - d / 2
    path.moveTo(x + r, y); path.lineTo(x + w - r, y); path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false)
    path.lineTo(x + w, y + d - r); path.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false)
    path.lineTo(x + r, y + d); path.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false)
    path.lineTo(x, y + r); path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false)
    return path
  }
  const s = outline(ROAD.hx * 2 + grow + width, ROAD.hz * 2 + grow + width, ROAD.r + (grow + width) / 2, new THREE.Shape()) as THREE.Shape
  s.holes.push(outline(ROAD.hx * 2 + grow - width, ROAD.hz * 2 + grow - width, ROAD.r + (grow - width) / 2, new THREE.Path()))
  return new THREE.ShapeGeometry(s, 16).rotateX(-Math.PI / 2)
}

/** Soft sky seen through frosted glass. */
function daylight() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!
  c.width = 8; c.height = 128
  const f = g.createLinearGradient(0, 0, 0, 128)
  f.addColorStop(0, '#8fc3ee'); f.addColorStop(0.6, '#cfe6f7'); f.addColorStop(1, '#f6fafc')
  g.fillStyle = f
  g.fillRect(0, 0, 8, 128)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  return withWorldShader(new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: map, emissiveIntensity: 0.95, roughness: 0.2 }), 0)
}

export function buildLab(scene: THREE.Group, places: LabPlace[]) {
  const solids: Solid[] = [
    { x: 0, z: Z0 - 0.1, hx: BOARD.hx, hz: 0.1, y0: 0, y1: WALL_H, noNav: true },
    { x: X0 - 0.1, z: 0, hx: 0.1, hz: BOARD.hz, y0: 0, y1: WALL_H, noNav: true },
  ]
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), concreteMaterial(20))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)
  // The floor fades into the haze around the lab.
  const shade = document.createElement('canvas'), sg = shade.getContext('2d')!
  shade.width = shade.height = 256
  const fall = sg.createRadialGradient(128, 128, 38, 128, 128, 100)
  fall.addColorStop(0, 'rgba(255,255,255,0)'); fall.addColorStop(0.45, 'rgba(255,255,255,.62)'); fall.addColorStop(1, 'rgba(255,255,255,1)')
  sg.fillStyle = fall
  sg.fillRect(0, 0, 256, 256)
  const dusk = new THREE.Mesh(new THREE.PlaneGeometry(112, 92), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shade), color: HALL, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 }))
  dusk.rotation.x = -Math.PI / 2
  dusk.position.set(-0.5, 0.012, -1.5)
  dusk.renderOrder = 1
  scene.add(dusk)

  const k = new Kit(), tape = (w: number, d: number, x: number, z: number, color: string, y = 0.006) => k.add(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), color, { p: [x, y, z] })
  // Slab joints.
  for (let x = -9; x <= 21; x += 6) tape(0.02, 60, x, 15, '#b3b9bd', 0.003)
  for (let z = -5; z <= 25; z += 6) tape(60, 0.02, 15, z, '#b3b9bd', 0.003)

  // ── Walls: panels, skirting, cable tray and a light line ──
  const wall = (len: number, along: 'x' | 'z') => {
    const n = Math.round(len / 2.4), step = len / n
    for (let i = 0; i < n; i++) {
      const u = -13 + step * (i + 0.5), ry = along === 'x' ? 0 : Math.PI / 2, at = (y: number, off: number): [number, number, number] => (along === 'x' ? [u, y, Z0 - off] : [X0 - off, y, u + 4])
      k.add(box(step - 0.025, 3.6, 0.1, 0.012), C.wall, { p: at(3.55, 0.05), r: [0, ry, 0] }).add(box(step - 0.025, 1.7, 0.12, 0.012), C.wallDark, { p: at(0.87, 0.04), r: [0, ry, 0] })
    }
    const mid = -13 + len / 2, strip = (y: number, off: number, h: number, d: number, color: string, finish: 'matte' | 'metal' | 'glow' = 'matte') => k.add(along === 'x' ? box(len, h, d, 0.006) : box(d, h, len, 0.006), color, { p: along === 'x' ? [mid, y, Z0 + off] : [X0 + off, y, mid + 4] }, finish)
    strip(0.09, 0.03, 0.18, 0.05, '#8794a0')
    strip(4.62, 0.17, 0.05, 0.34, C.alu, 'metal'); strip(4.7, 0.33, 0.12, 0.02, C.alu, 'metal')
    strip(4.67, 0.12, 0.05, 0.06, C.dark); strip(4.67, 0.2, 0.05, 0.06, C.blue); strip(4.56, 0.3, 0.025, 0.05, '#dfeaf5', 'glow')
    strip(5.4, 0, 0.1, 0.16, C.alu); strip(1.76, 0.03, 0.07, 0.03, C.blue)
  }
  wall(28.8, 'x'); wall(19.2, 'z')
  // Behind the panels, so seams stay dark.
  k.add(box(28.9, 5.4, 0.1, 0.01), '#aeb7be', { p: [1.4, 2.7, Z0 - 0.17] }).add(box(0.1, 5.4, 19.3, 0.01), '#aeb7be', { p: [X0 - 0.17, 2.7, 0.6] })
  // Clerestory windows: daylight above the stations.
  const sky = daylight()
  for (const [along, from, count] of [['x', -11.8, 11], ['z', -7.8, 7]] as const) for (let i = 0; i < count; i++) {
    const u = from + i * 2.4, ry = along === 'x' ? 0 : Math.PI / 2, at = (off: number, y = 3.72): [number, number, number] => (along === 'x' ? [u, y, Z0 + off] : [X0 + off, y, u])
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.15), sky)
    glass.position.set(...at(0.035)); glass.rotation.y = ry
    scene.add(glass)
    for (const e of [-1, 1]) {
      k.add(box(2.12, 0.06, 0.09, 0.008), C.white, { p: at(0.04, 3.72 + e * 0.6), r: [0, ry, 0] })
      const side = at(0.04); if (along === 'x') side[0] += e * 1.03; else side[2] += e * 1.03
      k.add(box(0.06, 1.2, 0.09, 0.008), C.white, { p: side, r: [0, ry, 0] })
    }
    k.add(box(0.035, 1.15, 0.05, 0.004), C.white, { p: at(0.05), r: [0, ry, 0] })
  }
  // Extinguisher and socket boxes.
  k.add(cyl(0.13, 0.13, 0.62, 18), C.red, { p: [X0 + 0.2, 1.1, 4.95] }).add(cyl(0.05, 0.1, 0.12, 14), C.dark, { p: [X0 + 0.2, 1.46, 4.95] }).add(box(0.02, 0.4, 0.4, 0.004), C.red, { p: [X0 + 0.04, 2.2, 4.95] })
  for (const x of [0.6, 4.7, 8.8]) k.add(box(0.3, 0.42, 0.1, 0.012), C.white, { p: [x, 2.0, Z0 + 0.08] }).add(cyl(0.03, 0.03, 2.5, 8), C.alu, { p: [x, 3.4, Z0 + 0.06] }, 'metal')

  // ── Delivery lane and handover tables ──
  for (const g of [ROAD.w, -ROAD.w]) k.add(ringShape(g, 0.075), C.safety, { p: [0, 0.007, 0] })
  STOPS.forEach((s, i) => {
    const t = tableAt(i), c = Math.cos(s.yaw), n = Math.sin(s.yaw)
    for (const e of [-1, 1]) { k.add(new THREE.PlaneGeometry(0.06, 1.1).rotateX(-Math.PI / 2), C.blue, { p: [s.x + n * e * 0.75, 0.008, s.z + c * e * 0.75], r: [0, s.yaw + Math.PI / 2, 0] }) }
    k.add(box(TABLE.hx * 2, 0.05, TABLE.hz * 2, 0.01), C.benchTop, { p: [t.x, TABLE.top - 0.025, t.z] }).add(box(TABLE.hx * 2 - 0.1, 0.03, TABLE.hz * 2 - 0.1, 0.006), C.panel, { p: [t.x, 0.3, t.z] })
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.add(box(0.06, TABLE.top - 0.05, 0.06, 0.006), C.alu, { p: [t.x + x * (TABLE.hx - 0.05), (TABLE.top - 0.05) / 2, t.z + z * (TABLE.hz - 0.05)] }, 'metal')
    solids.push({ x: t.x, z: t.z, hx: TABLE.hx, hz: TABLE.hz, y0: 0, y1: TABLE.top })
  })

  // ── Test platform: steel frame, plywood deck, stairs and ramp ──
  const tw = TERRACE.x1 - TERRACE.x0, td = TERRACE.z1 - TERRACE.z0, tx = (TERRACE.x0 + TERRACE.x1) / 2, tz = (TERRACE.z0 + TERRACE.z1) / 2, edge = TERRACE.z1
  k.add(box(tw - 0.1, 0.9, td - 0.1, 0.01), '#d5dbe0', { p: [tx, 0.45, tz] }).add(box(tw, 0.07, td, 0.008), '#d3b995', { p: [tx, 0.965, tz] })
  for (let i = 0; i <= 5; i++) { const x = TERRACE.x0 + 0.04 + i * (tw - 0.08) / 5; k.add(box(0.08, 0.93, 0.08, 0.008), C.alu, { p: [x, 0.465, edge - 0.02] }, 'metal') }
  for (const y of [0.1, 0.88]) k.add(box(tw, 0.08, 0.06, 0.008), C.alu, { p: [tx, y, edge - 0.01] }, 'metal')
  k.add(box(tw, 0.012, 0.09, 0.003), C.safety, { p: [tx, 1.002, edge - 0.06] }).add(box(0.09, 0.012, td, 0.003), C.safety, { p: [TERRACE.x1 - 0.06, 1.002, tz] })
  for (let i = 1; i < 4; i++) k.add(box(0.012, 0.006, td - 0.2, 0.001), '#a98f6c', { p: [TERRACE.x0 + i * tw / 4, 1.0, tz] })
  const sx = (STEPS.x0 + STEPS.x1) / 2, sw = STEPS.x1 - STEPS.x0
  for (let i = 0; i < STEPS.count; i++) {
    const h = TERRACE.h - STEPS.rise * (i + 1), z = STEPS.z0 + STEPS.tread * (i + 0.5)
    k.add(box(sw, h, STEPS.tread, 0.006), '#d3b995', { p: [sx, h / 2, z] }).add(box(sw, 0.012, 0.05, 0.003), C.safety, { p: [sx, h + 0.002, z + STEPS.tread / 2 - 0.035] })
  }
  const wedge = new THREE.Shape([new THREE.Vector2(RAMP.x0, 0), new THREE.Vector2(RAMP.x1 + 0.05, 0), new THREE.Vector2(RAMP.x1 + 0.05, 0.012), new THREE.Vector2(RAMP.x0, TERRACE.h)])
  k.add(new THREE.ExtrudeGeometry(wedge, { depth: RAMP.z1 - RAMP.z0, bevelEnabled: false }), '#8b969f', { p: [0, 0, RAMP.z0] })
  const slope = Math.atan2(TERRACE.h, RAMP.x1 - RAMP.x0), rz = (RAMP.z0 + RAMP.z1) / 2
  for (let i = 0; i < 9; i++) { const x = RAMP.x0 + 0.2 + i * 0.4; k.add(box(0.05, 0.014, RAMP.z1 - RAMP.z0 - 0.3, 0.003), '#5f6a73', { p: [x, heightAt(x, rz) + 0.004, rz], r: [0, 0, -slope] }) }
  for (const z of [RAMP.z0 + 0.05, RAMP.z1 - 0.05]) k.add(box(3.72, 0.012, 0.08, 0.003), C.safety, { p: [(RAMP.x0 + RAMP.x1) / 2, 0.505, z], r: [0, 0, -slope] })

  // ── Centre: rubber test mat with a cross, and a safety gantry ──
  k.add(box(3.7, 0.02, 3.7, 0.006), C.arena, { p: [CENTER.x, 0.008, CENTER.z] })
  for (const s of [-1, 1]) { tape(3.55, 0.05, CENTER.x, CENTER.z + s * 1.75, C.white, 0.021); tape(0.05, 3.55, CENTER.x + s * 1.75, CENTER.z, C.white, 0.021) }
  tape(0.5, 0.04, CENTER.x, CENTER.z, C.white, 0.021); tape(0.04, 0.5, CENTER.x, CENTER.z, C.white, 0.021)
  for (const s of [-1, 1]) {
    const z = GANTRY.z + s * GANTRY.w / 2
    k.add(box(0.1, GANTRY.h, 0.1, 0.01), C.alu, { p: [GANTRY.x, GANTRY.h / 2, z] }, 'metal').add(box(1.3, 0.09, 0.1, 0.01), C.alu, { p: [GANTRY.x, 0.14, z] }, 'metal')
    for (const e of [-1, 1]) {
      k.add(box(0.07, 0.95, 0.07, 0.008), C.alu, { p: [GANTRY.x + e * 0.3, 0.5, z], r: [0, 0, e * 0.72] }, 'metal').add(puck(0.075, 0.05, 0.012), C.rubber, { p: [GANTRY.x + e * 0.58, 0.075, z], r: [Math.PI / 2, 0, 0] })
      solids.push({ x: GANTRY.x + e * 0.42, z, hx: 0.25, hz: 0.1, y0: 0, y1: 0.3 })
    }
    solids.push({ x: GANTRY.x, z, r: 0.08, y0: 0, y1: GANTRY.h })
  }
  k.add(box(0.12, 0.16, GANTRY.w + 0.3, 0.012), C.safety, { p: [GANTRY.x, GANTRY.h + 0.05, GANTRY.z] }).add(box(0.2, 0.24, 0.3, 0.02), C.dark, { p: [GANTRY.x, GANTRY.h - 0.12, GANTRY.z] })
    .add(cyl(0.012, 0.012, 0.75, 6), C.dark, { p: [GANTRY.x, GANTRY.h - 0.6, GANTRY.z] }).add(torus(0.06, 0.014), C.steel, { p: [GANTRY.x, GANTRY.h - 1.03, GANTRY.z] }, 'metal')

  // ── Props ──
  const prop = (x: number, z: number, hx: number, hz: number, y1: number) => solids.push({ x, z, hx, hz, y0: 0, y1 })
  for (const [x, z] of [[0.75, -4.6], [0.75, -7.75], [-8.3, -1.95]]) {
    k.add(box(0.36, 0.03, 0.36, 0.01), '#ee6a22', { p: [x, 0.015, z] }).add(cyl(0.03, 0.13, 0.6, 20), '#ee6a22', { p: [x, 0.32, z] }).add(cyl(0.066, 0.094, 0.16, 20), C.white, { p: [x, 0.36, z] })
    solids.push({ x, z, r: 0.18, y0: 0, y1: 0.6 })
  }
  // Pallet with totes, and a charging pad.
  for (const z of [-0.5, 0, 0.5]) k.add(box(1.7, 0.09, 0.2, 0.006), C.wood, { p: [11.7, 0.05, 5.7 + z] })
  for (let i = -3; i <= 3; i++) k.add(box(0.18, 0.04, 1.3, 0.004), C.wood, { p: [11.7 + i * 0.25, 0.12, 5.7] })
  for (const [x, y, z] of [[11.3, 0, 5.4], [12.1, 0, 5.4], [11.3, 0, 6.0], [12.1, 0, 6.0], [11.3, 1, 5.4], [12.1, 1, 6.0]]) tote(k, x, 0.14 + 0.24 + y * 0.49, z, 0.74, 0.48, 0.54)
  prop(11.7, 5.7, 0.9, 0.7, 1.1)
  k.add(box(1.0, 0.05, 0.8, 0.01), C.dark, { p: [-4.9, 0.025, -1.6] }).add(box(0.9, 0.5, 0.1, 0.012), C.panel, { p: [-4.9, 0.27, -1.98] }).add(box(0.5, 0.02, 0.01, 0.002), '#4fd0a8', { p: [-4.9, 0.42, -1.925] }, 'glow')
  prop(-4.9, -1.98, 0.45, 0.06, 0.5)

  // ── Stations from data ──
  const refresh: { id: string; set: (sheets: Sheet[]) => void }[] = []
  const stations: PlacedStation[] = [], used = new Set(places.map(p => p.plot).filter(p => p !== undefined))
  for (const place of places) {
    let index = place.plot
    if (index === undefined) { index = PLOTS.findIndex((_, i) => !used.has(i)); used.add(index) }
    const plot = PLOTS[index], spec = STYLES[place.style]
    if (!plot || !spec) continue
    const y = heightAt(plot.x, plot.z), kit = new Kit()
    spec.draw(kit, place.color ?? spec.color)
    const group = kit.build()
    spec.panels.forEach((p, i) => {
      if (!place.sheets.length) return
      // With more panels than entries, repeat; figures go first.
      const made = p.list ? listMesh(place.sheets, p.kind, p.w, p.h) : sheetMesh(place.sheets[i % place.sheets.length], p.kind, p.w, p.h), s = made.mesh
      refresh.push({ id: place.id, set: sheets => { if (sheets.length) made.set(p.list ? sheets : [sheets[i % sheets.length]]) } })
      s.position.set(p.x, p.y, p.z)
      s.rotation.set(p.tilt ?? 0, p.ry ?? 0, 0, 'YXZ')
      group.add(s)
    })
    group.position.set(plot.x, y, plot.z)
    group.rotation.y = plot.yaw
    scene.add(group)
    stations.push({ id: place.id, group, plot, top: y + spec.height, style: place.style })
    solids.push(solidFor(place.style, plot, y))
  }
  solids.push({ x: BENCH.x, z: BENCH.z, hx: BENCH.w / 2, hz: BENCH.d / 2, y0: 0, y1: BENCH.top })
  scene.add(k.build())
  /** New text (another language) on every screen and poster. */
  const setSheets = (next: { id: string; sheets: Sheet[] }[]) => { for (const r of refresh) { const p = next.find(n => n.id === r.id); if (p) r.set(p.sheets) } }
  return { solids, stations, setSheets, dusk: dusk.material, sky }
}

/** Plastic Euro container centred at x, y, z. */
export function tote(k: Kit, x: number, y: number, z: number, w: number, h: number, d: number) {
  k.add(box(w * 0.94, h * 0.96, d * 0.94, 0.02), C.tote, { p: [x, y - h * 0.02, z] }).add(box(w, h * 0.13, d, 0.012), C.tote, { p: [x, y + h * 0.42, z] }).add(box(w * 0.88, 0.01, d * 0.86, 0.003), C.totedark, { p: [x, y + h * 0.487, z] })
  for (const s of [-1, 1]) {
    k.add(box(w * 0.3, h * 0.14, 0.012, 0.004), C.totedark, { p: [x, y + h * 0.18, z + s * d * 0.472] }).add(box(0.012, h * 0.14, d * 0.36, 0.004), C.totedark, { p: [x + s * w * 0.472, y + h * 0.18, z] })
    for (const e of [-1, 1]) k.add(box(w * 0.05, h * 0.76, 0.02, 0.004), C.tote, { p: [x + e * w * 0.3, y - h * 0.06, z + s * d * 0.472] })
  }
  return k
}
