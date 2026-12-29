// The diorama itself: plywood base, felt lawn, layered-cork terrace, road, trees and props.
import * as THREE from 'three'
import { ball, box, C, capsule, clamp, cone, cyl, Kit, puck, rng, roundRect, sheet, torus, type P2 } from './kit'
import { BOARD, RAMP, ROAD, STEPS, TERRACE, heightAt, roadDistance, type Solid } from './nav'
import { BENCH } from './arm'
import { PLOTS, STYLES, solidFor, type BuildingStyle, type Plot } from './buildings'

export interface TownPlace { id: string; style: BuildingStyle; color?: string; plot?: number }
export interface PlacedBuilding { id: string; group: THREE.Group; plot: Plot; top: number; style: BuildingStyle }

const TREES: [number, number, number, number][] = [
  // x, z, kind, scale
  [-12, -2.4, 0, 1.0], [-11.2, -2.6, 1, 0.9], [-8.6, -7.6, 1, 1.05], [-8.4, -4.6, 0, 0.8], [-4.2, -7.7, 0, 0.9], [-4.1, -4.1, 1, 0.7],
  [-1.6, -8.1, 1, 1.1], [0.4, -8.0, 0, 1.0], [1.5, -7.2, 1, 0.85], [6.9, -7.7, 0, 1.15], [7.7, -6.9, 1, 1.0], [12.1, -7.6, 1, 1.05], [12.2, -3.4, 0, 0.95], [12.0, -2.4, 1, 0.8],
  [12.1, 3.0, 0, 1.0], [11.7, 4.3, 1, 0.9], [12.1, 7.9, 0, 1.0], [10.8, 8.1, 1, 0.75], [4.9, 8.0, 1, 0.8], [-0.9, 8.2, 0, 0.85], [-4.3, 8.1, 1, 1.0], [-9.4, 8.0, 0, 1.05], [-12.1, 7.8, 1, 1.0],
  [-12.2, 2.9, 1, 0.95], [-8.7, -1.0, 1, 0.8], [-2.4, -4.3, 0, 0.75], [9.0, 2.7, 2, 0.8], [-8.3, 4.2, 2, 0.95],
  [3.9, -0.9, 2, 0.72], [4.4, 2.6, 2, 0.75], [-1.7, 2.9, 0, 0.7], [5.5, -0.6, 0, 0.8],
]
const LAMPS: P2[] = [{ x: -4.7, z: -1.0 }, { x: 8.5, z: -2.3 }, { x: 4.7, z: 5.0 }, { x: -4.8, z: 4.6 }, { x: 7.9, z: 3.0 }]
export const FLOWERS: P2 = { x: -0.9, z: 0.9 }
export const PANELS: P2 = { x: 7.6, z: -4.4 }
export const PLAZA = { x: ROAD.cx, z: ROAD.cz, r: 1.7 }
const POND = { x: -10.9, z: 5.2, r: 1.25 }

export function buildTown(scene: THREE.Group, places: TownPlace[]) {
  const solids: Solid[] = []
  const rand = rng(7)
  const flat = new Kit()

  // Plywood base with visible plies, cork edge and lawn.
  for (let i = 0; i < 7; i++) flat.add(sheet(roundRect(BOARD.hx * 2 + 0.9 + (i % 2) * 0.012, BOARD.hz * 2 + 0.9 + (i % 2) * 0.012, 1.3), 0.115, 0.004), i % 2 ? C.woodDark : C.ply, { p: [0, -0.16 - (i + 1) * 0.112, 0] })
  flat.add(sheet(roundRect(BOARD.hx * 2 + 0.9, BOARD.hz * 2 + 0.9, 1.3), 0.06, 0.03), C.ply, { p: [0, -0.165, 0] })
  flat.add(sheet(roundRect(BOARD.hx * 2 + 0.1, BOARD.hz * 2 + 0.1, 1.05), 0.12, 0.035), C.grass, { p: [0, -0.12, 0] })
  // Darker felt patches.
  for (let i = 0; i < 16; i++) flat.add(puck(0.7 + rand() * 1.1, 0.012, 0.004, 26), i % 3 ? '#bbd1a7' : '#a9c294', { p: [(rand() - 0.5) * 23, 0.002, (rand() - 0.5) * 15], s: [1, 1, 0.6 + rand() * 0.5], r: [0, rand() * 3, 0] })

  // Terrace: stacked cork contour sheets.
  const tw = TERRACE.x1 - TERRACE.x0, td = TERRACE.z1 - TERRACE.z0, tx = (TERRACE.x0 + TERRACE.x1) / 2, tz = (TERRACE.z0 + TERRACE.z1) / 2
  for (let i = 0; i < 5; i++) flat.add(sheet(roundRect(tw + (i % 2 ? 0 : 0.03), td + (i % 2 ? 0 : 0.03), 0.22), 0.19, 0.015), i % 2 ? C.corkDark : C.cork, { p: [tx, i * 0.19, tz] })
  flat.add(sheet(roundRect(tw, td, 0.22), 0.055, 0.02), '#bfd4ab', { p: [tx, 0.948, tz] })
  for (let k = 0; k < STEPS.count; k++) {
    const h = TERRACE.h - STEPS.rise * (k + 1), len = STEPS.tread
    flat.add(box(STEPS.x1 - STEPS.x0, h, len + 0.02, 0.018), k % 2 ? C.ply : C.wood, { p: [(STEPS.x0 + STEPS.x1) / 2, h / 2, STEPS.z0 + len * (k + 0.5)] })
  }
  for (const x of [STEPS.x0 - 0.07, STEPS.x1 + 0.07]) {
    flat.add(cyl(0.035, 0.035, 0.85, 8), C.woodDark, { p: [x, 0.42, STEPS.z0 + STEPS.tread * 4 - 0.1] }).add(cyl(0.035, 0.035, 0.85, 8), C.woodDark, { p: [x, 1.35, STEPS.z0 - 0.05] })
    flat.add(cyl(0.028, 0.028, 1.94, 8), C.woodDark, { p: [x, 1.3, STEPS.z0 + 0.78], r: [1.05 + Math.PI / 2 - 0.52, 0, 0] })
  }
  const ramp = new THREE.Shape([new THREE.Vector2(RAMP.x0 - 0.05, 0), new THREE.Vector2(RAMP.x1 + 0.05, 0), new THREE.Vector2(RAMP.x1 + 0.05, 0.02), new THREE.Vector2(RAMP.x0 - 0.05, TERRACE.h)])
  flat.add(new THREE.ExtrudeGeometry(ramp, { depth: RAMP.z1 - RAMP.z0, bevelEnabled: false }), C.wood, { p: [0, 0, RAMP.z0] })
  const slope = Math.atan2(TERRACE.h, RAMP.x1 - RAMP.x0)
  for (let i = 0; i < 8; i++) { const x = RAMP.x0 + 0.3 + i * 0.44; flat.add(box(0.05, 0.03, RAMP.z1 - RAMP.z0 - 0.2, 0.01), C.ply, { p: [x, heightAt(x, -6) + 0.012, (RAMP.z0 + RAMP.z1) / 2], r: [0, 0, -slope] }) }

  // Ring road, dashes, plaza.
  const ring = roundRect(ROAD.hx * 2 + ROAD.w, ROAD.hz * 2 + ROAD.w, ROAD.r + ROAD.w / 2, ROAD.cx, ROAD.cz)
  ring.holes.push(roundRect(ROAD.hx * 2 - ROAD.w, ROAD.hz * 2 - ROAD.w, ROAD.r - ROAD.w / 2, ROAD.cx, ROAD.cz))
  flat.add(sheet(ring, 0.045, 0.012), C.road)
  const kerb = (grow: number) => { const s = roundRect(ROAD.hx * 2 + grow + 0.13, ROAD.hz * 2 + grow + 0.13, ROAD.r + grow / 2 + 0.065, ROAD.cx, ROAD.cz); s.holes.push(roundRect(ROAD.hx * 2 + grow - 0.03, ROAD.hz * 2 + grow - 0.03, ROAD.r + grow / 2 - 0.015, ROAD.cx, ROAD.cz)); return s }
  flat.add(sheet(kerb(ROAD.w), 0.065, 0.015), C.path).add(sheet(kerb(-ROAD.w - 0.1), 0.065, 0.015), C.path)
  const dash = (x: number, z: number, yaw: number) => flat.add(box(0.36, 0.012, 0.07, 0.004), C.roadLine, { p: [x, 0.05, z], r: [0, yaw, 0] })
  for (let x = -ROAD.hx + ROAD.r; x <= ROAD.hx - ROAD.r + 0.01; x += 0.745) { dash(ROAD.cx + x, ROAD.cz - ROAD.hz, 0); dash(ROAD.cx + x, ROAD.cz + ROAD.hz, 0) }
  for (let z = -ROAD.hz + ROAD.r; z <= ROAD.hz - ROAD.r + 0.01; z += 0.8) { dash(ROAD.cx - ROAD.hx, ROAD.cz + z, Math.PI / 2); dash(ROAD.cx + ROAD.hx, ROAD.cz + z, Math.PI / 2) }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const a of [0.42, 1.15]) dash(ROAD.cx + sx * (ROAD.hx - ROAD.r + Math.cos(a) * ROAD.r), ROAD.cz + sz * (ROAD.hz - ROAD.r + Math.sin(a) * ROAD.r), sx * sz * (Math.PI / 2 - a))
  flat.add(puck(PLAZA.r, 0.06, 0.02, 48), C.plaza, { p: [PLAZA.x, 0.025, PLAZA.z] }).add(torus(PLAZA.r * 0.72, 0.03, Math.PI * 2, 48), C.wood, { p: [PLAZA.x, 0.05, PLAZA.z], r: [Math.PI / 2, 0, 0], s: [1, 1, 0.4] })
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; flat.add(box(i % 2 ? 0.28 : 0.5, 0.014, 0.075, 0.005), i % 2 ? C.wood : C.accent, { p: [PLAZA.x + Math.cos(a) * 0.72, 0.058, PLAZA.z + Math.sin(a) * 0.72], r: [0, -a, 0] }) }

  // Stepping stones from the road to each door.
  const stone = (a: P2, b: P2) => {
    const n = Math.floor(Math.hypot(b.x - a.x, b.z - a.z) / 0.52)
    for (let i = 0; i <= n; i++) {
      const x = a.x + (b.x - a.x) * i / n + (rand() - 0.5) * 0.14, z = a.z + (b.z - a.z) * i / n + (rand() - 0.5) * 0.14
      if (roadDistance(x, z) < ROAD.w / 2 + 0.24) continue
      flat.add(puck(0.17 + rand() * 0.06, 0.035, 0.012, 14), rand() > 0.5 ? C.path : '#e3d8c3', { p: [x, heightAt(x, z) + 0.012, z], s: [1.15, 1, 0.9], r: [0, rand() * 3, 0] })
    }
  }

  // Buildings from data.
  const buildings: PlacedBuilding[] = []
  const used = new Set(places.map(p => p.plot).filter(p => p !== undefined))
  for (const place of places) {
    let index = place.plot
    if (index === undefined) { index = PLOTS.findIndex((_, i) => !used.has(i)); used.add(index) }
    const plot = PLOTS[index], spec = STYLES[place.style]
    if (!plot || !spec) continue
    const y = heightAt(plot.x, plot.z), kit = new Kit()
    spec.draw(kit, place.color ?? spec.color)
    const group = kit.build({ groundShade: 0.2 })
    group.position.set(plot.x, y, plot.z)
    group.rotation.y = plot.yaw
    group.userData.place = place.id
    scene.add(group)
    buildings.push({ id: place.id, group, plot, top: y + spec.height, style: place.style })
    solids.push(solidFor(place.style, plot, y))
    const near = { x: clamp(plot.door.x, ROAD.cx - ROAD.hx, ROAD.cx + ROAD.hx), z: clamp(plot.door.z, ROAD.cz - ROAD.hz, ROAD.cz + ROAD.hz) }
    if (y === 0) stone(plot.door, near)
  }
  stone({ x: -6.6, z: -5.0 }, { x: -6.6, z: -3.7 }); stone({ x: -9.6, z: -4.3 }, { x: -6.9, z: -4.1 }); stone({ x: -6.6, z: -1.4 }, { x: -4.4, z: -0.6 }); stone({ x: 0.5, z: -6.2 }, { x: 2.2, z: -3.4 })
  stone({ x: 5.4, z: 5.6 }, { x: 5.4, z: 4.8 })

  // Trees are obstacles; keep clear of whatever plots are in use.
  const trees = new Kit()
  for (const [x, z, kind, s] of TREES) {
    if (solids.some(o => Math.hypot(o.x - x, o.z - z) < 1.1)) continue
    const y = heightAt(x, z), lean = (rand() - 0.5) * 0.08, tone = [C.leaf, C.leafLight, '#8fb78a'][Math.floor(rand() * 3)]
    if (kind === 0) trees.add(cyl(0.07 * s, 0.09 * s, 0.7 * s, 10), C.trunk, { p: [x, y + 0.35 * s, z] }).add(ball(0.55 * s, 18), tone, { p: [x + lean, y + 1.12 * s, z], s: [1, 1.08, 1] }).add(ball(0.3 * s, 14), tone, { p: [x + 0.34 * s, y + 0.86 * s, z + 0.16 * s] })
    if (kind === 1) trees.add(cyl(0.06 * s, 0.08 * s, 0.4 * s, 10), C.trunk, { p: [x, y + 0.2 * s, z] }).add(cone(0.56 * s, 0.8 * s), C.leaf, { p: [x, y + 0.72 * s, z] }).add(cone(0.45 * s, 0.7 * s), '#8db585', { p: [x, y + 1.14 * s, z] }).add(cone(0.31 * s, 0.6 * s), C.leafLight, { p: [x, y + 1.54 * s, z] })
    if (kind === 2) trees.add(cyl(0.06 * s, 0.08 * s, 0.8 * s, 10), C.trunk, { p: [x, y + 0.4 * s, z] }).add(ball(0.5 * s, 18), C.leafWarm, { p: [x, y + 1.18 * s, z] }).add(ball(0.34 * s, 14), '#e9c57e', { p: [x - 0.28 * s, y + 0.98 * s, z + 0.2 * s] })
    solids.push({ x, z, r: 0.2 * s, y0: y + 0.3, y1: y + 1.6 * s })
  }
  // Bushes hug the terrace wall.
  for (let i = 0; i < 9; i++) { const x = TERRACE.x0 + 0.4 + i * 0.52; if (x < STEPS.x0 - 0.3) trees.add(ball(0.2 + rand() * 0.1, 12), rand() > 0.5 ? C.leaf : C.leafLight, { p: [x, 0.12, TERRACE.z1 + 0.22 + rand() * 0.12], s: [1.1, 0.85, 1] }) }
  for (const x of [-5.1, -4.6, -4.1, -3.6]) trees.add(ball(0.2 + rand() * 0.09, 12), rand() > 0.5 ? C.leaf : C.leafLight, { p: [x, 0.12, TERRACE.z1 + 0.24], s: [1.1, 0.85, 1] })
  // Flower bed the guide waters.
  trees.add(box(1.3, 0.16, 0.62, 0.05), C.wood, { p: [FLOWERS.x, 0.07, FLOWERS.z] }).add(box(1.16, 0.06, 0.48, 0.02), C.trunk, { p: [FLOWERS.x, 0.14, FLOWERS.z] })
  for (let i = 0; i < 12; i++) {
    const x = FLOWERS.x - 0.5 + (i % 6) * 0.2, z = FLOWERS.z + (i < 6 ? -0.11 : 0.12), h = 0.2 + rand() * 0.14
    trees.add(cyl(0.012, 0.012, h, 6), C.leaf, { p: [x, 0.16 + h / 2, z] }).add(ball(0.065, 10), [C.coral, C.mustard, C.paper, C.plum][i % 4], { p: [x, 0.18 + h, z], s: [1, 0.7, 1] })
  }
  solids.push({ x: FLOWERS.x, z: FLOWERS.z, hx: 0.68, hz: 0.34, y0: 0, y1: 0.4 })

  // Street furniture.
  const props = new Kit()
  for (const l of LAMPS) {
    props.add(cyl(0.035, 0.05, 1.5, 10), C.joint, { p: [l.x, 0.75, l.z] }).add(ball(0.13, 14), '#fff3cf', { p: [l.x, 1.58, l.z] }).add(cone(0.18, 0.12, 16), C.joint, { p: [l.x, 1.71, l.z] })
    solids.push({ x: l.x, z: l.z, r: 0.08, y0: 0, y1: 1.7 })
  }
  // Solar panels next to the garage: something to inspect.
  for (const dx of [-0.55, 0.55]) props.add(box(0.94, 0.05, 0.72, 0.012), '#3c5478', { p: [PANELS.x + dx, 0.62, PANELS.z], r: [0.55, 0, 0] }, 'gloss').add(box(1.0, 0.035, 0.78, 0.012), C.steel, { p: [PANELS.x + dx, 0.6, PANELS.z - 0.012], r: [0.55, 0, 0] }).add(cyl(0.035, 0.045, 0.58, 8), C.joint, { p: [PANELS.x + dx, 0.29, PANELS.z] })
  solids.push({ x: PANELS.x, z: PANELS.z, hx: 1.05, hz: 0.32, y0: 0, y1: 0.85 })
  // Pond with a toy boat.
  props.add(puck(POND.r + 0.14, 0.07, 0.03, 40), C.path, { p: [POND.x, 0.02, POND.z], s: [1, 1, 0.8] }).add(puck(POND.r, 0.03, 0.01, 40), C.water, { p: [POND.x, 0.05, POND.z], s: [1, 1, 0.78] }, 'gloss')
  props.add(box(0.42, 0.1, 0.2, 0.045), C.coral, { p: [POND.x + 0.3, 0.1, POND.z - 0.1], r: [0, 0.5, 0] }).add(cyl(0.01, 0.01, 0.4, 6), C.wood, { p: [POND.x + 0.3, 0.32, POND.z - 0.1] }).add(cone(0.15, 0.3, 3), C.paper, { p: [POND.x + 0.32, 0.34, POND.z - 0.1], s: [1, 1, 0.12], r: [0, 0.5, 0] })
  solids.push({ x: POND.x, z: POND.z, r: POND.r + 0.05, y0: 0, y1: 0.05 })
  // Park bench.
  props.add(box(1.1, 0.06, 0.34, 0.02), C.wood, { p: [-0.1, 0.36, -0.75], r: [0, 0.7, 0] }).add(box(1.1, 0.26, 0.05, 0.02), C.wood, { p: [-0.21, 0.62, -0.88], r: [0, 0.7, 0] })
  for (const d of [-0.42, 0.42]) props.add(box(0.06, 0.36, 0.3, 0.02), C.joint, { p: [-0.1 + d * 0.76, 0.18, -0.75 - d * 0.64], r: [0, 0.7, 0] })
  solids.push({ x: -0.13, z: -0.79, hx: 0.6, hz: 0.24, yaw: 0.7, y0: 0, y1: 0.75 })
  solids.push({ x: BENCH.x, z: BENCH.z, hx: BENCH.w / 2, hz: BENCH.d / 2, y0: 0.7, y1: 0.95 }, { x: BENCH.x, z: BENCH.z - 0.66, r: 0.28, y0: 0.9, y1: 2.1, noNav: true })
  // Tools left on the table around the model: they give away the scale.
  const penY = -0.79
  props.add(cyl(0.2, 0.2, 7.5, 6), C.mustard, { p: [-7.5, penY, 11.6], r: [0, 0.16, Math.PI / 2] }).add(cyl(0.2, 0.03, 0.62, 6), C.ply, { p: [-11.5, penY, 12.25], r: [0, 0.16, -Math.PI / 2] }).add(cyl(0.21, 0.21, 0.5, 14), C.coral, { p: [-3.6, penY, 10.97], r: [0, 0.16, Math.PI / 2] })
  props.add(box(9, 0.07, 1.0, 0.02), C.steel, { p: [15.6, -0.93, 1.5], r: [0, 1.42, 0] }, 'metal')
  for (let i = 0; i < 28; i++) { const u = -4.2 + i * 0.31; props.add(box(0.025, 0.012, i % 5 ? 0.24 : 0.46, 0.003), C.joint, { p: [15.6 + Math.cos(1.42) * u - Math.sin(1.42) * -0.3 * -1, -0.89, 1.5 - Math.sin(1.42) * u + Math.cos(1.42) * -0.3 * -1], r: [0, 1.42, 0] }) }
  props.add(box(0.9, 0.9, 0.9, 0.06), C.teal, { p: [9.2, -0.52, 11.4], r: [0, 0.5, 0] }).add(capsule(0.3, 0.5, 14), C.coral, { p: [11.2, -0.67, 11.1], r: [0, 0.9, Math.PI / 2] })

  const groups = [flat.build(), trees.build({ groundShade: 0.16 }), props.build()]
  groups.forEach(g => scene.add(g))
  const table = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(260, 260))
  table.rotation.x = -Math.PI / 2
  table.position.y = -0.98
  return { solids, buildings, table }
}
