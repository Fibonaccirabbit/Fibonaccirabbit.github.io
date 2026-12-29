// Lab stations for the places in content/world.json. Local space: the visitor stands at +z.
import { ball, box, C, cyl, Kit, puck, torus } from './kit'
import type { Solid } from './nav'
import type { SheetKind } from './sheets'

export type StationStyle = 'wallscreen' | 'optics' | 'racks' | 'desk' | 'whiteboard' | 'cabinet' | 'posters' | 'gallery' | 'totem' | 'counter'
/** `list` panels show the titles of every entry instead of one entry. */
export interface Panel { kind: SheetKind; list?: boolean; w: number; h: number; x: number; y: number; z: number; tilt?: number; ry?: number }
interface StyleSpec { size: [number, number]; height: number; color: string; draw: (k: Kit, color: string) => void; panels: Panel[] }

const legs = (k: Kit, w: number, d: number, h: number) => { for (const x of [-1, 1]) for (const z of [-1, 1]) k.add(box(0.07, h, 0.07, 0.008), C.alu, { p: [x * (w / 2 - 0.07), h / 2, z * (d / 2 - 0.07)] }, 'metal') }
const table = (k: Kit, w: number, d: number, h: number, top: string = C.benchTop) => { k.add(box(w, 0.07, d, 0.012), top, { p: [0, h - 0.035, 0] }).add(box(w - 0.1, 0.09, d - 0.1, 0.01), C.dark, { p: [0, h - 0.11, 0] }); legs(k, w, d, h - 0.07) }
const monitor = (k: Kit, x: number, y: number, z: number, w: number, h: number, ry = 0) => {
  const s = Math.sin(ry), c = Math.cos(ry)
  k.add(box(w + 0.05, h + 0.05, 0.05, 0.012), C.dark, { p: [x - s * 0.03, y, z - c * 0.03], r: [0, ry, 0] }).add(box(0.07, 0.34, 0.05, 0.01), C.dark, { p: [x - s * 0.08, y - h / 2 - 0.05, z - c * 0.08], r: [0, ry, 0] })
    .add(box(0.42, 0.02, 0.26, 0.008), C.dark, { p: [x - s * 0.08, y - h / 2 - 0.21, z - c * 0.08], r: [0, ry, 0] })
}
const tripod = (k: Kit, x: number, z: number, h: number) => {
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.4; k.add(cyl(0.018, 0.018, h * 0.72, 8), C.dark, { p: [x + Math.sin(a) * h * 0.13, h * 0.34, z + Math.cos(a) * h * 0.13], r: [Math.cos(a) * -0.38, 0, Math.sin(a) * 0.38] }) }
  k.add(cyl(0.024, 0.024, h * 0.4, 8), C.alu, { p: [x, h * 0.8, z] }, 'metal')
}

/** Centres of the frames along the wall. */
const GALLERY = [-3.55, -2.13, -0.71, 0.71, 2.13, 3.55]
export const STYLES: Record<StationStyle, StyleSpec> = {
  // Large display with a spinning-lidar mast next to it.
  wallscreen: {
    size: [1.75, 0.4], height: 3.15, color: C.blue, panels: [{ kind: 'screen', w: 3.1, h: 1.75, x: 0, y: 1.95, z: 0.05 }],
    draw: k => {
      k.add(box(3.2, 1.85, 0.09, 0.015), C.dark, { p: [0, 1.95, -0.01] })
      for (const x of [-0.9, 0.9]) k.add(box(0.09, 2.3, 0.09, 0.01), C.alu, { p: [x, 1.15, -0.12] }, 'metal').add(box(0.1, 0.06, 0.95, 0.01), C.dark, { p: [x, 0.03, 0] })
      k.add(box(1.9, 0.08, 0.06, 0.01), C.alu, { p: [0, 0.62, -0.12] }, 'metal')
      tripod(k, 2.15, 0.15, 1.7)
      k.add(puck(0.1, 0.15, 0.012), C.dark, { p: [2.15, 1.77, 0.15] }, 'gloss').add(puck(0.105, 0.03, 0.005), C.alu, { p: [2.15, 1.68, 0.15] }, 'metal')
    },
  },
  // Optical table: camera gantry, sample and light source, and a monitor.
  optics: {
    size: [1.55, 0.75], height: 2.5, color: C.cyan, panels: [{ kind: 'screen', w: 1.25, h: 0.76, x: -0.7, y: 1.98, z: -0.3 }],
    draw: k => {
      k.add(box(3.0, 0.2, 1.4, 0.015), C.steel, { p: [0, 1.28, 0] }, 'metal')
      for (let x = -13; x <= 13; x++) for (let z = -5; z <= 5; z += 2) k.add(cyl(0.009, 0.009, 0.004, 6), C.dark, { p: [x * 0.105, 1.382, z * 0.11] })
      for (const x of [-1.2, 1.2]) for (const z of [-0.5, 0.5]) k.add(cyl(0.085, 0.1, 1.18, 16), C.dark, { p: [x, 0.59, z] })
      monitor(k, -0.7, 1.98, -0.3, 1.25, 0.76)
      for (const x of [0.35, 1.25]) k.add(box(0.06, 0.95, 0.06, 0.006), C.alu, { p: [x, 1.85, -0.25] }, 'metal')
      k.add(box(1.0, 0.06, 0.06, 0.006), C.alu, { p: [0.8, 2.32, -0.25] }, 'metal').add(box(0.16, 0.2, 0.16, 0.012), C.dark, { p: [0.8, 2.2, -0.2] }).add(cyl(0.065, 0.065, 0.16, 20), C.dark, { p: [0.8, 2.03, -0.2] }, 'gloss')
        .add(box(0.4, 0.02, 0.3, 0.004), C.white, { p: [0.8, 1.39, -0.18] })
      ;['#8a3b34', '#9a7a2f', '#4a7a4a', '#33638a', '#5b4a7c', '#c9cccd'].forEach((c, i) => k.add(box(0.09, 0.012, 0.09, 0.002), c, { p: [0.69 + (i % 3) * 0.11, 1.405, -0.24 + Math.floor(i / 3) * 0.12] }))
      k.add(box(0.24, 0.16, 0.2, 0.01), C.dark, { p: [0.15, 1.46, 0.35], r: [0, 0.4, 0] }).add(box(0.52, 0.02, 0.2, 0.006), C.dark, { p: [-0.75, 1.392, 0.25] })
    },
  },
  // Equipment racks, a battery charger and a tool chest.
  racks: {
    size: [1.75, 0.65], height: 3.5, color: C.red, panels: [{ kind: 'screen', w: 0.92, h: 0.56, x: 1.12, y: 2.04, z: -0.12 }],
    draw: (k, color) => {
      for (const x of [-1.15, -0.05]) {
        k.add(box(1.02, 3.4, 1.05, 0.015), C.dark, { p: [x, 1.7, 0] })
        for (const s of [-1, 1]) k.add(box(0.05, 3.2, 0.03, 0.004), C.steel, { p: [x + s * 0.44, 1.7, 0.53] }, 'metal')
        for (let i = 0; i < 10; i++) {
          const y = 0.34 + i * 0.3, kind = (i * 3 + (x < -1 ? 0 : 1)) % 4
          k.add(box(0.82, kind === 3 ? 0.12 : 0.24, 0.05, 0.006), kind === 0 ? C.steel : kind === 1 ? C.panel : '#3b434b', { p: [x, y, 0.53] }, kind === 0 ? 'metal' : 'matte')
          if (kind === 1) for (let j = 0; j < 5; j++) k.add(box(0.1, 0.15, 0.02, 0.004), C.dark, { p: [x - 0.3 + j * 0.13, y, 0.56] })
          if (kind !== 3) k.add(box(0.014, 0.014, 0.01, 0.002), i % 3 ? '#4fd0a8' : C.amber, { p: [x + 0.36, y + 0.06, 0.56] }, 'glow').add(box(0.014, 0.014, 0.01, 0.002), '#4fd0a8', { p: [x + 0.32, y + 0.06, 0.56] }, 'glow')
        }
      }
      k.add(box(1.1, 1.5, 0.9, 0.02), color, { p: [1.12, 0.84, -0.02] }).add(box(1.14, 0.05, 0.94, 0.01), C.dark, { p: [1.12, 1.61, -0.02] })
      for (let i = 0; i < 6; i++) k.add(box(1.0, 0.19, 0.03, 0.006), color, { p: [1.12, 0.25 + i * 0.23, 0.44] }).add(box(0.8, 0.025, 0.04, 0.006), C.alu, { p: [1.12, 0.32 + i * 0.23, 0.46] }, 'metal')
      for (const x of [0.7, 1.54]) k.add(cyl(0.06, 0.06, 0.06, 14), C.rubber, { p: [x, 0.05, 0.3], r: [0, 0, Math.PI / 2] })
      monitor(k, 1.12, 2.04, -0.12, 0.92, 0.56)
    },
  },
  // Engineer's desk with two monitors and a chair.
  desk: {
    size: [1.55, 0.72], height: 2.5, color: C.blue, panels: [{ kind: 'screen', list: true, w: 1.2, h: 0.72, x: -0.62, y: 2.0, z: -0.28, ry: 0.12 }, { kind: 'screen', w: 1.2, h: 0.72, x: 0.68, y: 2.0, z: -0.28, ry: -0.12 }],
    draw: k => {
      table(k, 3.0, 1.35, 1.4, C.wood)
      monitor(k, -0.62, 2.0, -0.28, 1.2, 0.72, 0.12); monitor(k, 0.68, 2.0, -0.28, 1.2, 0.72, -0.12)
      k.add(box(0.8, 0.02, 0.26, 0.006), C.dark, { p: [-0.1, 1.415, 0.25] }).add(box(0.12, 0.035, 0.18, 0.016), C.dark, { p: [0.5, 1.42, 0.27] }).add(cyl(0.07, 0.06, 0.18, 20), C.white, { p: [1.2, 1.49, 0.2] }).add(torus(0.045, 0.012), C.white, { p: [1.28, 1.49, 0.2] })
      k.add(box(0.75, 1.1, 0.95, 0.015), C.panel, { p: [1.02, 0.62, -0.05] })
      for (let i = 0; i < 3; i++) k.add(box(0.68, 0.32, 0.02, 0.005), C.steel, { p: [1.02, 0.28 + i * 0.35, 0.43] }, 'metal')
    },
  },
  // Rolling whiteboard and a bookcase.
  whiteboard: {
    size: [1.7, 0.5], height: 3.1, color: C.white, panels: [{ kind: 'poster', list: true, w: 2.0, h: 1.3, x: -0.62, y: 2.05, z: 0.13 }],
    draw: k => {
      k.add(box(2.14, 1.44, 0.05, 0.01), C.alu, { p: [-0.62, 2.05, 0.09] }, 'metal').add(box(1.6, 0.03, 0.12, 0.006), C.alu, { p: [-0.62, 1.31, 0.17] }, 'metal')
      ;[C.blue, C.red, '#2b2f33'].forEach((c, i) => k.add(cyl(0.014, 0.014, 0.16, 8), c, { p: [-0.9 + i * 0.22, 1.34, 0.18], r: [0, 0, Math.PI / 2] }))
      for (const x of [-1.6, 0.36]) k.add(box(0.05, 2.7, 0.05, 0.006), C.alu, { p: [x, 1.4, 0.05] }, 'metal').add(box(0.06, 0.05, 0.85, 0.008), C.dark, { p: [x, 0.07, 0.05] })
      k.add(box(1.05, 3.0, 0.5, 0.01), C.white, { p: [1.15, 1.5, -0.1] }).add(box(0.95, 2.86, 0.02, 0.004), C.panel, { p: [1.15, 1.5, 0.152] })
      const tones = ['#3f78b5', '#d8553f', '#f0f1f1', '#4f9a78', '#34424f', '#f0b13c', '#7a86b8']
      for (let s = 0; s < 5; s++) { k.add(box(0.98, 0.03, 0.5, 0.004), C.steel, { p: [1.15, 0.12 + s * 0.57, -0.02] }, 'metal'); let x = 0.72; for (let i = 0; x < 1.52; i++) { const t = 0.045 + (i * 7 + s * 3) % 4 * 0.014, h = 0.32 + (i * 5 + s) % 4 * 0.035; k.add(box(t, h, 0.3, 0.004), tones[(i * 3 + s * 2) % 7], { p: [x + t / 2, 0.135 + s * 0.57 + h / 2, 0.05] }); x += t + 0.006 } }
    },
  },
  // Lit display cabinet with trophies and medals.
  cabinet: {
    size: [1.35, 0.5], height: 3.1, color: C.safety, panels: [{ kind: 'poster', list: true, w: 1.0, h: 0.62, x: 0, y: 2.36, z: -0.3 }],
    draw: (k, gold) => {
      k.add(box(2.5, 0.6, 0.9, 0.015), C.white, { p: [0, 0.3, 0] }).add(box(2.5, 0.12, 0.9, 0.012), C.white, { p: [0, 3.0, 0] }).add(box(2.42, 2.36, 0.04, 0.005), '#5b86ad', { p: [0, 1.76, -0.42] })
      for (const x of [-1.21, 1.21]) for (const z of [-0.41, 0.41]) k.add(box(0.05, 2.4, 0.05, 0.006), C.alu, { p: [x, 1.78, z] }, 'metal')
      k.add(box(2.3, 0.02, 0.05, 0.004), '#fff1d8', { p: [0, 2.92, 0.2] }, 'glow')
      for (const y of [0.62, 1.32]) k.add(box(2.36, 0.025, 0.78, 0.004), C.glass, { p: [0, y, 0] }, 'gloss')
      const cup = (x: number, y: number, s: number) => k.add(box(0.2 * s, 0.09 * s, 0.2 * s, 0.006), C.dark, { p: [x, y + 0.045 * s, 0.05] }).add(cyl(0.025 * s, 0.05 * s, 0.16 * s, 14), gold, { p: [x, y + 0.17 * s, 0.05] }, 'metal').add(cyl(0.13 * s, 0.05 * s, 0.22 * s, 24), gold, { p: [x, y + 0.36 * s, 0.05] }, 'metal').add(torus(0.075 * s, 0.013 * s, Math.PI), gold, { p: [x + 0.12 * s, y + 0.37 * s, 0.05], r: [0, 0, -Math.PI / 2] }, 'metal').add(torus(0.075 * s, 0.013 * s, Math.PI), gold, { p: [x - 0.12 * s, y + 0.37 * s, 0.05], r: [0, 0, Math.PI / 2] }, 'metal')
      cup(-0.8, 0.635, 1.1); cup(-0.2, 0.635, 0.9); cup(0.8, 1.335, 0.95)
      for (const [x, y] of [[0.4, 0.635], [0.85, 0.635], [-0.85, 1.335], [-0.35, 1.335], [0.2, 1.335]]) k.add(box(0.3, 0.38, 0.03, 0.006), C.dark, { p: [x, y + 0.2, -0.05], r: [-0.16, 0, 0] }).add(puck(0.09, 0.02, 0.004), gold, { p: [x, y + 0.23, -0.025], r: [Math.PI / 2 - 0.16, 0, 0] }, 'metal')
    },
  },
  // Poster wall.
  posters: {
    size: [2.35, 0.3], height: 3.2, color: C.alu, panels: [{ kind: 'poster', w: 1.35, h: 1.85, x: -1.5, y: 1.85, z: 0.07 }, { kind: 'poster', w: 1.35, h: 1.85, x: 0, y: 1.85, z: 0.07 }, { kind: 'poster', w: 1.35, h: 1.85, x: 1.5, y: 1.85, z: 0.07 }],
    draw: k => {
      for (const x of [-1.5, 0, 1.5]) k.add(box(1.46, 2.5, 0.07, 0.008), C.wallDark, { p: [x, 1.75, 0] }).add(box(1.4, 0.025, 0.05, 0.004), C.alu, { p: [x, 2.8, 0.05] }, 'metal').add(box(1.4, 0.025, 0.05, 0.004), C.alu, { p: [x, 0.9, 0.05] }, 'metal')
      for (const x of [-2.25, -0.75, 0.75, 2.25]) k.add(box(0.05, 3.1, 0.07, 0.006), C.alu, { p: [x, 1.55, 0] }, 'metal').add(box(0.07, 0.04, 0.6, 0.008), C.dark, { p: [x, 0.02, 0] })
    },
  },
  // Framed papers hung on the wall itself.
  gallery: {
    size: [4.3, 0.12], height: 2.95, color: C.dark, panels: GALLERY.map(x => ({ kind: 'poster' as const, w: 1.24, h: 1.72, x, y: 1.92, z: 0.075 })),
    draw: (k, color) => {
      for (const x of GALLERY) {
        k.add(box(1.34, 1.82, 0.06, 0.008), color, { p: [x, 1.92, 0.035] })
        // Picture light over each frame.
        k.add(box(0.5, 0.035, 0.05, 0.008), C.alu, { p: [x, 2.92, 0.2] }, 'metal').add(box(0.03, 0.03, 0.2, 0.004), C.alu, { p: [x, 2.94, 0.1] }, 'metal').add(box(0.46, 0.012, 0.03, 0.003), '#fff1d8', { p: [x, 2.9, 0.2] }, 'glow')
      }
    },
  },
  // Portrait display.
  totem: {
    size: [0.75, 0.4], height: 3.2, color: C.dark, panels: [{ kind: 'screen', list: true, w: 1.3, h: 2.25, x: 0, y: 1.9, z: 0.09 }],
    draw: k => { k.add(box(1.42, 2.95, 0.15, 0.03), C.dark, { p: [0, 1.62, 0] }).add(box(1.5, 0.06, 0.8, 0.015), C.steel, { p: [0, 0.03, 0] }, 'metal').add(box(1.0, 0.12, 0.12, 0.01), C.dark, { p: [0, 0.1, 0] }) },
  },
  // Standing counter with a laptop.
  counter: {
    size: [1.0, 0.45], height: 2.7, color: C.blue, panels: [{ kind: 'screen', w: 0.62, h: 0.38, x: -0.2, y: 2.29, z: 0.0, tilt: -0.22 }],
    draw: (k, color) => {
      k.add(box(1.9, 0.07, 0.85, 0.012), C.wood, { p: [0, 2.03, 0] }).add(box(1.7, 1.95, 0.6, 0.012), C.white, { p: [0, 1.0, -0.05] }).add(box(1.7, 0.05, 0.02, 0.004), color, { p: [0, 1.75, 0.26] })
        .add(box(0.66, 0.025, 0.44, 0.008), C.steel, { p: [-0.2, 2.08, 0.2] }, 'metal').add(box(0.66, 0.42, 0.02, 0.008), C.steel, { p: [-0.2, 2.285, -0.015], r: [-0.22, 0, 0] }, 'metal')
        .add(box(0.24, 0.06, 0.28, 0.012), C.dark, { p: [0.55, 2.1, 0.1], r: [0.15, -0.2, 0] }).add(box(0.09, 0.05, 0.3, 0.02), C.dark, { p: [0.48, 2.15, 0.1], r: [0.15, -0.2, 0] }).add(ball(0.02, 8), '#4fd0a8', { p: [0.63, 2.14, 0.17] }, 'glow')
    },
  },
}

// ── Plots: where the next station goes. `door` is where the guide stands. ──
export interface Plot { x: number; z: number; yaw: number; door: { x: number; z: number } }
const SIDE = Math.PI / 2
export const PLOTS: Plot[] = [
  { x: -8.4, z: -7.75, yaw: 0, door: { x: -8.4, z: -5.7 } },
  { x: 2.6, z: -7.9, yaw: 0, door: { x: 2.6, z: -6.1 } },
  { x: 6.7, z: -7.95, yaw: 0, door: { x: 6.7, z: -6.1 } },
  { x: 10.9, z: -7.8, yaw: 0, door: { x: 10.7, z: -6.0 } },
  { x: -12.2, z: -0.7, yaw: SIDE, door: { x: -10.5, z: -0.5 } },
  { x: -12.2, z: 3.0, yaw: SIDE, door: { x: -10.5, z: 3.0 } },
  { x: -12.4, z: 6.7, yaw: SIDE, door: { x: -10.5, z: 6.5 } },
  { x: -5.0, z: 7.0, yaw: 0.45, door: { x: -3.7, z: 8.2 } },
  { x: -1.0, z: 7.0, yaw: 0.35, door: { x: 0.4, z: 7.9 } },
  // Spare plots for future work.
  { x: 11.4, z: -2.3, yaw: -0.2, door: { x: 11.0, z: -0.6 } },
  { x: 11.4, z: 2.6, yaw: -0.2, door: { x: 11.0, z: 4.2 } },
  // 11: the back wall, for the gallery.
  { x: 4.5, z: -9.0, yaw: 0, door: { x: 4.5, z: -6.7 } },
]

export function solidFor(style: StationStyle, p: Plot, y: number): Solid {
  const s = STYLES[style]
  return { x: p.x, z: p.z, hx: s.size[0], hz: s.size[1], yaw: p.yaw, y0: y, y1: y + s.height * 0.95 }
}
