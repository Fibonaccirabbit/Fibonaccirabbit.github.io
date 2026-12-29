// Building styles for places listed in content/world.json. Local space: door faces +z.
import { CylinderGeometry, LatheGeometry, Vector2 } from 'three'
import { ball, box, C, capsule, cone, cyl, gable, Kit, puck, torus } from './kit'
import type { Solid } from './nav'

export type BuildingStyle = 'observatory' | 'workshop' | 'garage' | 'office' | 'school' | 'pavilion' | 'board' | 'kiosk' | 'mailbox'
interface StyleSpec { round?: number; size: [number, number]; height: number; color: string; draw: (k: Kit, color: string) => void }

const win = (k: Kit, x: number, y: number, z: number, w = 0.34, h = 0.42, ry = 0) => {
  k.add(box(w + 0.09, h + 0.09, 0.05, 0.015), C.paper, { p: [x, y, z], r: [0, ry, 0] })
  k.add(box(w, h, 0.06, 0.012), C.glass, { p: [x, y, z], r: [0, ry, 0] }, 'gloss')
}
const door = (k: Kit, x: number, z: number, color: string, w = 0.52, h = 0.86) => {
  k.add(box(w + 0.12, h + 0.07, 0.06, 0.02), C.paper, { p: [x, h / 2 + 0.05, z] }).add(box(w, h, 0.09, 0.02), color, { p: [x, h / 2 + 0.05, z] })
    .add(ball(0.03, 8), C.mustard, { p: [x + w * 0.32, h * 0.5, z + 0.06] }).add(box(w + 0.35, 0.07, 0.34, 0.025), C.path, { p: [x, 0.035, z + 0.2] })
}

export const STYLES: Record<BuildingStyle, StyleSpec> = {
  // Round tower with a tracking dish.
  observatory: {
    round: 0.95, size: [1.15, 1.15], height: 3.95, color: C.coral, draw: (k, c) => {
      k.add(puck(1.12, 0.16), C.path, { p: [0, 0.08, 0] }).add(cyl(0.72, 0.9, 1.9, 36), C.paper, { p: [0, 1.08, 0] })
        .add(cyl(0.755, 0.785, 0.24, 36), c, { p: [0, 1.52, 0] }).add(puck(1.02, 0.12), C.wood, { p: [0, 2.08, 0] })
        .add(cyl(0.66, 0.68, 0.52, 36), C.glass, { p: [0, 2.38, 0] }, 'gloss').add(puck(0.86, 0.1), c, { p: [0, 2.68, 0] })
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; k.add(cyl(0.022, 0.022, 0.62, 8), C.paper, { p: [Math.cos(a) * 0.69, 2.38, Math.sin(a) * 0.69] }).add(cyl(0.016, 0.016, 0.26, 6), C.joint, { p: [Math.cos(a) * 0.94, 2.25, Math.sin(a) * 0.94] }) }
      k.add(torus(0.94, 0.018), C.joint, { p: [0, 2.38, 0], r: [Math.PI / 2, 0, 0] }).add(cyl(0.09, 0.13, 0.46), C.joint, { p: [0, 2.94, 0] })
      const curve = [0, 0.16, 0.32, 0.48, 0.62].map(r => new Vector2(r, r * r * 0.62)), dish = new LatheGeometry(curve, 36), inner = new LatheGeometry([...curve].reverse().map(q => new Vector2(q.x * 0.98, q.y + 0.02)), 36), tilt: [number, number, number] = [0.95, 0, -0.35]
      k.add(dish, C.shell, { p: [0, 3.22, 0], r: tilt }).add(inner, '#e6ecec', { p: [0, 3.22, 0], r: tilt })
        .add(torus(0.62, 0.028), c, { p: [0.082, 3.36, 0.19], r: [0.95 - Math.PI / 2, 0.33, 0] }).add(cyl(0.016, 0.016, 0.5, 6), C.joint, { p: [0.085, 3.36, 0.2], r: tilt }).add(ball(0.065, 10), C.accent, { p: [0.17, 3.5, 0.41] })
      k.add(box(0.56, 0.9, 0.12, 0.05), C.paper, { p: [0, 0.6, 0.86] }).add(box(0.44, 0.8, 0.12, 0.04), c, { p: [0, 0.55, 0.9] })
      win(k, 0.42, 1.12, 0.72, 0.2, 0.3, 0.52); win(k, -0.42, 1.12, 0.72, 0.2, 0.3, -0.52)
    },
  },
  // Pitched-roof workshop with a big lens on the gable.
  workshop: {
    size: [1.5, 1.0], height: 2.55, color: C.teal, draw: (k, c) => {
      k.add(box(3.0, 0.12, 2.0, 0.05), C.path, { p: [0, 0.06, 0] }).add(box(2.7, 1.35, 1.66, 0.05), C.paper, { p: [0, 0.75, 0] })
        .add(gable(2.98, 0.86, 2.0), c, { p: [0, 1.4, 0] }).add(box(0.24, 0.6, 0.24, 0.03), C.wood, { p: [-0.9, 2.08, -0.35] }).add(box(0.32, 0.08, 0.32, 0.02), C.paper, { p: [-0.9, 2.4, -0.35] })
      door(k, -0.72, 0.84, C.wood)
      win(k, 1.36, 0.85, 0, 0.6, 0.5, Math.PI / 2)
      // Lens.
      k.add(puck(0.47, 0.16), C.joint, { p: [0.62, 0.86, 0.86], r: [Math.PI / 2, 0, 0] }).add(torus(0.4, 0.06), C.mustard, { p: [0.62, 0.86, 0.95], r: [0, 0, 0] })
        .add(ball(0.36, 24), C.glass, { p: [0.62, 0.86, 0.84], s: [1, 1, 0.55] }, 'gloss')
      // Colour bands: a nod to spectra, purely decorative.
      ;[C.plum, C.blue, C.teal, C.leafLight, C.mustard, C.coral].forEach((b, i) => k.add(box(0.2, 0.05, 0.42, 0.015), b, { p: [0.12 + i * 0.21, 1.98 - 0.0, 0.42], r: [0.71, 0, 0] }))
    },
  },
  // Vaulted garage with a charging bay.
  garage: {
    size: [1.8, 1.15], height: 2.4, color: C.blue, draw: (k, c) => {
      k.add(box(3.6, 0.1, 2.3, 0.04), C.path, { p: [0, 0.05, 0] }).add(box(3.2, 1.1, 1.8, 0.05), C.paper, { p: [0, 0.62, -0.1] })
      const roof = new CylinderGeometry(0.98, 0.98, 3.4, 40, 1, false, 0, Math.PI)
      k.add(roof, c, { p: [0, 1.12, -0.1], r: [0, 0, Math.PI / 2], s: [0.82, 1, 1] })
      for (const x of [-1.2, -0.4, 0.4, 1.2]) k.add(torus(0.99, 0.035, Math.PI), C.paper, { p: [x, 1.12, -0.1], r: [0, Math.PI / 2, 0], s: [1, 0.83, 1] })
      k.add(box(1.35, 1.0, 0.1, 0.03), C.dark, { p: [-0.55, 0.6, 0.8] })
      for (let i = 0; i < 3; i++) k.add(box(1.3, 0.11, 0.08, 0.02), C.steel, { p: [-0.55, 1.04 - i * 0.12, 0.83] }, 'metal')
      // A small robot parked inside the bay.
      k.add(box(0.42, 0.26, 0.3, 0.08), C.shell, { p: [-0.55, 0.3, 0.84] }).add(box(0.28, 0.1, 0.05, 0.03), C.dark, { p: [-0.55, 0.33, 1.0] }, 'gloss').add(ball(0.022, 8), '#8ff2e4', { p: [-0.48, 0.33, 1.02] }, 'glow').add(ball(0.022, 8), '#8ff2e4', { p: [-0.62, 0.33, 1.02] }, 'glow')
      door(k, 0.95, 0.82, C.mustard, 0.5, 0.8)
      k.add(cyl(0.035, 0.035, 0.7, 10), C.joint, { p: [1.6, 0.4, 1.0] }).add(box(0.2, 0.3, 0.14, 0.04), C.accent, { p: [1.6, 0.82, 1.0] }).add(box(0.1, 0.1, 0.02, 0.01), '#7de0d2', { p: [1.6, 0.86, 1.08] }, 'glow')
    },
  },
  // Two stacked blocks with a roof garden.
  office: {
    size: [1.35, 1.1], height: 3.0, color: C.mustard, draw: (k, c) => {
      k.add(box(2.7, 0.1, 2.2, 0.04), C.path, { p: [0, 0.05, 0] }).add(box(2.3, 1.15, 1.7, 0.06), C.paper, { p: [0, 0.67, -0.1] }).add(box(2.42, 0.08, 1.82, 0.03), C.wood, { p: [0, 1.28, -0.1] })
        .add(box(1.75, 1.15, 1.5, 0.06), c, { p: [0.3, 1.88, -0.16] }).add(box(1.86, 0.08, 1.6, 0.03), C.paper, { p: [0.3, 2.48, -0.16] })
      door(k, -0.62, 0.76, C.blue)
      for (const x of [0.15, 0.7]) win(k, x, 0.75, 0.76, 0.4, 0.5)
      for (const x of [-0.15, 0.38, 0.9]) win(k, x, 1.92, 0.6, 0.36, 0.56)
      for (const z of [-0.5, 0.1]) win(k, 1.18, 1.92, z, 0.36, 0.56, Math.PI / 2)
      k.add(box(0.46, 0.12, 1.1, 0.03), C.woodDark, { p: [-0.86, 1.38, -0.15] })
      for (const z of [-0.5, -0.12, 0.24]) k.add(ball(0.15, 10), z < 0 ? C.leaf : C.leafLight, { p: [-0.86, 1.52, z] })
      k.add(box(0.7, 0.04, 0.5, 0.01), C.dark, { p: [0.35, 2.68, -0.2], r: [0.42, 0, 0] }, 'gloss').add(cyl(0.02, 0.02, 0.2, 6), C.joint, { p: [0.35, 2.58, -0.25] })
    },
  },
  // Little school with a clock tower.
  school: {
    size: [1.3, 0.95], height: 3.2, color: C.plum, draw: (k, c) => {
      k.add(box(2.6, 0.1, 1.9, 0.04), C.path, { p: [0, 0.05, 0] }).add(box(2.3, 1.05, 1.4, 0.05), C.paper, { p: [0, 0.62, -0.08] }).add(gable(2.5, 0.62, 1.72), c, { p: [0, 1.14, -0.08] })
        .add(box(0.72, 2.1, 0.74, 0.05), C.paper, { p: [0, 1.15, 0.36] }).add(cone(0.64, 0.72, 4), c, { p: [0, 2.56, 0.36], r: [0, Math.PI / 4, 0] }).add(ball(0.06, 10), C.mustard, { p: [0, 2.96, 0.36] })
        .add(puck(0.23, 0.06), C.wood, { p: [0, 1.76, 0.73], r: [Math.PI / 2, 0, 0] }).add(puck(0.19, 0.08), C.shell, { p: [0, 1.76, 0.73], r: [Math.PI / 2, 0, 0] })
        .add(box(0.024, 0.15, 0.02, 0.006), C.dark, { p: [0, 1.82, 0.78] }).add(box(0.1, 0.024, 0.02, 0.006), C.dark, { p: [0.04, 1.76, 0.78] })
      door(k, 0, 0.72, C.wood, 0.42, 0.78)
      for (const x of [-0.78, 0.78]) win(k, x, 0.68, 0.63, 0.36, 0.46)
      win(k, 1.16, 0.68, -0.08, 0.5, 0.46, Math.PI / 2)
      k.add(cyl(0.018, 0.018, 1.2, 8), C.wood, { p: [-1.12, 0.7, 0.78] }).add(box(0.3, 0.18, 0.012, 0.005), C.accent, { p: [-0.96, 1.2, 0.78] })
    },
  },
  // Open pavilion around a cup.
  pavilion: {
    round: 1.05, size: [1.05, 1.05], height: 2.7, color: C.mustard, draw: (k, c) => {
      k.add(puck(1.15, 0.12), C.path, { p: [0, 0.06, 0] }).add(puck(1.0, 0.12), C.paper, { p: [0, 0.16, 0] })
      for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * Math.PI * 2; k.add(cyl(0.06, 0.07, 1.3, 14), C.paper, { p: [Math.sin(a) * 0.82, 0.86, Math.cos(a) * 0.82] }).add(puck(0.1, 0.06), C.wood, { p: [Math.sin(a) * 0.82, 0.25, Math.cos(a) * 0.82] }) }
      k.add(puck(1.02, 0.12), C.wood, { p: [0, 1.56, 0] }).add(cone(1.1, 0.66, 36), c, { p: [0, 1.94, 0] }).add(ball(0.09, 12), C.paper, { p: [0, 2.32, 0] })
      k.add(box(0.36, 0.36, 0.36, 0.03), C.woodDark, { p: [0, 0.38, 0] })
        .add(cyl(0.05, 0.13, 0.12, 16), C.mustard, { p: [0, 0.62, 0] }, 'metal').add(cyl(0.2, 0.09, 0.3, 20), C.mustard, { p: [0, 0.83, 0] }, 'metal')
        .add(torus(0.1, 0.022), C.mustard, { p: [0.22, 0.85, 0] }, 'metal').add(torus(0.1, 0.022), C.mustard, { p: [-0.22, 0.85, 0] }, 'metal')
    },
  },
  // Notice board with pinned sheets; catches everything not assigned elsewhere.
  board: {
    size: [1.3, 0.3], height: 2.1, color: C.teal, draw: (k, c) => {
      for (const x of [-1.12, 1.12]) k.add(cyl(0.065, 0.075, 1.85, 12), C.woodDark, { p: [x, 0.92, 0] }).add(ball(0.09, 10), C.mustard, { p: [x, 1.88, 0] })
      k.add(box(2.3, 1.2, 0.1, 0.03), C.wood, { p: [0, 1.12, 0] }).add(box(2.12, 1.02, 0.12, 0.02), C.cork, { p: [0, 1.12, 0.01] }).add(box(2.62, 0.09, 0.5, 0.03), c, { p: [0, 1.84, 0.05], r: [0.22, 0, 0] })
      ;([[-0.72, 1.24, 0.42, 0.56, 0.05, C.paper], [-0.2, 1.05, 0.44, 0.58, -0.05, '#e9f1ee'], [0.33, 1.2, 0.4, 0.54, 0.03, C.paper], [0.8, 1.04, 0.36, 0.5, -0.04, '#f8ead2']] as const).forEach(([x, y, w, h, r, col], i) => {
        k.add(box(w, h, 0.016, 0.004), col, { p: [x, y, 0.085], r: [0, 0, r] }).add(ball(0.026, 8), [C.red, C.blue, C.mustard, C.teal][i], { p: [x, y + h / 2 - 0.05, 0.1] })
        k.add(box(w * 0.7, h * 0.3, 0.018, 0.003), [C.blue, C.coral, C.teal, C.plum][i], { p: [x, y + h * 0.12, 0.09], r: [0, 0, r] })
        for (let l = 0; l < 3; l++) k.add(box(w * 0.7, 0.016, 0.018, 0.003), C.steel, { p: [x, y - h * (0.14 + l * 0.09), 0.09], r: [0, 0, r] })
      })
    },
  },
  // Newsstand with a striped awning.
  kiosk: {
    size: [0.95, 0.8], height: 2.3, color: C.coral, draw: (k, c) => {
      k.add(box(1.9, 0.1, 1.6, 0.04), C.path, { p: [0, 0.05, 0] }).add(box(1.55, 0.78, 1.0, 0.05), C.wood, { p: [0, 0.48, -0.12] }).add(box(1.68, 0.07, 1.16, 0.025), C.paper, { p: [0, 0.9, -0.08] })
        .add(box(1.5, 0.8, 0.08, 0.02), C.paper, { p: [0, 1.3, -0.56] })
      for (const x of [-0.72, 0.72]) k.add(box(0.07, 0.9, 0.07, 0.02), C.wood, { p: [x, 1.35, 0.32] })
      for (let i = 0; i < 7; i++) k.add(box(0.262, 0.05, 1.42, 0.02), i % 2 ? C.paper : c, { p: [-0.78 + i * 0.26, 1.88, 0.0], r: [0.2, 0, 0] })
      ;[C.blue, C.mustard, C.teal, C.plum, C.coral].forEach((b, i) => k.add(box(0.2, 0.28, 0.03, 0.008), b, { p: [-0.54 + i * 0.27, 1.36, -0.49], r: [-0.08, 0, 0] }).add(box(0.24, 0.03, 0.3, 0.008), i % 2 ? C.paper : b, { p: [-0.54 + i * 0.27, 0.955, 0.16], r: [0, i * 0.3, 0] }))
    },
  },
  // Letterbox and signpost.
  mailbox: {
    size: [0.62, 0.42], height: 1.75, color: C.red, draw: (k, c) => {
      k.add(puck(0.72, 0.08), C.path, { p: [0, 0.04, 0] }).add(cyl(0.05, 0.06, 0.75, 12), C.woodDark, { p: [-0.22, 0.42, 0] })
      k.add(capsule(0.22, 0.42, 24), c, { p: [-0.22, 0.92, 0.02], r: [Math.PI / 2, 0, 0] }).add(box(0.3, 0.035, 0.02, 0.008), C.dark, { p: [-0.22, 0.98, 0.45] }).add(box(0.03, 0.26, 0.03, 0.008), C.paper, { p: [0.02, 1.08, 0.1] }).add(box(0.03, 0.1, 0.14, 0.008), C.paper, { p: [0.02, 1.18, 0.15] })
        .add(cyl(0.04, 0.05, 1.6, 12), C.woodDark, { p: [0.38, 0.8, 0] }).add(box(0.62, 0.17, 0.05, 0.02), C.teal, { p: [0.48, 1.48, 0.05], r: [0, 0.25, 0.03] }).add(box(0.56, 0.17, 0.05, 0.02), C.mustard, { p: [0.3, 1.24, 0.05], r: [0, -0.35, -0.03] })
    },
  },
}

// ── Plots: where the next building goes. `door` is where the guide stands. ──
export interface Plot { x: number; z: number; yaw: number; door: { x: number; z: number } }
export const PLOTS: Plot[] = [
  { x: -10.7, z: -6.3, yaw: 0.25, door: { x: -9.8, z: -4.4 } },
  { x: -6.4, z: -6.9, yaw: 0, door: { x: -6.6, z: -5.1 } },
  { x: 4.2, z: -6.5, yaw: 0, door: { x: 4.4, z: -4.3 } },
  { x: 10.4, z: -5.9, yaw: -0.12, door: { x: 9.6, z: -3.9 } },
  { x: 10.9, z: -0.5, yaw: -0.2, door: { x: 10.3, z: 1.3 } },
  { x: -10.6, z: 0.4, yaw: 0.3, door: { x: -9.1, z: 1.4 } },
  { x: -6.6, z: 2.2, yaw: 0.3, door: { x: -5.8, z: 3.6 } },
  { x: -7.3, z: 6.5, yaw: 0.5, door: { x: -5.6, z: 6.9 } },
  { x: 1.9, z: 7.3, yaw: 0.2, door: { x: 0.6, z: 7.2 } },
  // Spare plots for future work.
  { x: 1.8, z: 0.9, yaw: 0.3, door: { x: 2.8, z: 2.3 } },
  { x: -2.3, z: 7.2, yaw: 0.2, door: { x: -3.2, z: 5.9 } },
]

export function solidFor(style: BuildingStyle, p: Plot, y: number): Solid {
  const s = STYLES[style]
  if (s.round) return { x: p.x, z: p.z, r: s.round, y0: y, y1: y + s.height * 0.8 }
  return { x: p.x, z: p.z, hx: s.size[0], hz: s.size[1], yaw: p.yaw, y0: y, y1: y + s.height * 0.8 }
}
