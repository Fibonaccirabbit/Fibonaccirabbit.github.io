// Screens and posters in the lab show the site's own titles and figures, painted onto textures.
import * as THREE from 'three'
import { withWorldShader } from './kit'

export interface Sheet { title: string; note?: string; image?: string; body?: string }
export type SheetKind = 'poster' | 'screen'

function wrap(g: CanvasRenderingContext2D, text: string, width: number, lines: number) {
  const out: string[] = []
  let line = ''
  // Break Latin text at spaces and Chinese text anywhere.
  for (const w of text.match(/[\u3000-\u9fff\uff00-\uffef]|[^\s\u3000-\u9fff\uff00-\uffef]+\s*|\s+/g) ?? []) {
    if (line && g.measureText(line + w.trimEnd()).width > width) { out.push(line.trimEnd()); line = '' }
    line += w
  }
  out.push(line.trimEnd())
  if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/\s?\S{0,2}$/, '…') }
  return out
}

const FONT = '"Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif'

/** A flat panel of w x h world units facing +z; `paint` draws on its canvas. */
function panel(kind: SheetKind, w: number, h: number, paint: (g: CanvasRenderingContext2D, W: number, H: number) => void) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, dark = kind === 'screen'
  c.width = Math.min(1024, Math.round(w * 460))
  c.height = Math.round(c.width * h / w)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const draw = () => {
    g.fillStyle = dark ? '#0f1519' : '#f5f6f6'
    g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = dark ? '#7de0d2' : '#24496f'
    g.fillRect(0, 0, c.width, Math.max(5, c.height * 0.012))
    g.textBaseline = 'top'
    paint(g, c.width, c.height)
    tex.needsUpdate = true
  }
  draw()
  const material = dark
    ? new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: tex, emissiveIntensity: 0.95, roughness: 0.18 })
    : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: '#fff', emissiveMap: tex, emissiveIntensity: 0.22 })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), withWorldShader(material, 0))
  mesh.receiveShadow = !dark
  return { mesh, draw }
}

/** One entry: title, a line of detail and its figure. */
export function sheetMesh(sheet: Sheet, kind: SheetKind, w: number, h: number) {
  const dark = kind === 'screen'
  let img: HTMLImageElement | null = null
  const { mesh, draw } = panel(kind, w, h, (g, W, H) => {
    const pad = W * 0.055, size = Math.min(W * (img ? 0.05 : 0.085), H * 0.13)
    let y = pad
    g.font = `600 ${size}px ${FONT}`
    g.fillStyle = dark ? '#eef3f5' : '#15202b'
    for (const l of wrap(g, sheet.title, W - pad * 2, img ? 3 : 5)) { g.fillText(l, pad, y); y += size * 1.25 }
    if (sheet.note) {
      g.font = `${size * 0.6}px ${FONT}`
      g.fillStyle = dark ? '#9db0ba' : '#52606b'
      for (const l of wrap(g, sheet.note, W - pad * 2, 2)) { g.fillText(l, pad, y + size * 0.12); y += size * 0.85 }
    }
    if (!img?.complete || !img.width) return
    const top = y + pad * 0.6, bw = W - pad * 2, bh = H - top - pad, k = Math.min(bw / img.width, bh / img.height), iw = img.width * k, ih = img.height * k, x = (W - iw) / 2, iy = dark ? top + (bh - ih) / 2 : top
    g.fillStyle = '#fff'
    g.fillRect(x - 6, iy - 6, iw + 12, ih + 12)
    g.drawImage(img, x, iy, iw, ih)
    if (dark || !sheet.body) return
    const small = size * 0.95, from = iy + ih + pad * 0.8, room = Math.floor((H - from - pad * 0.5) / (small * 1.4))
    if (room < 2) return
    g.font = `${small}px ${FONT}`
    g.fillStyle = '#2b3742'
    wrap(g, sheet.body, W - pad * 2, room).forEach((l, i) => g.fillText(l, pad, from + i * small * 1.4))
  })
  const set = ([next]: Sheet[]) => {
    const same = img && next.image === sheet.image
    sheet = next
    if (!same) { img = next.image ? new Image() : null; if (img) { img.onload = draw; img.src = next.image! } }
    draw()
  }
  set([sheet])
  return { mesh, set }
}

/** Titles of several entries, as many as fit. */
export function listMesh(sheets: Sheet[], kind: SheetKind, w: number, h: number) {
  const dark = kind === 'screen'
  const { mesh, draw } = panel(kind, w, h, (g, W, H) => {
    const pad = W * 0.07, size = Math.min(W * 0.062, H * 0.085)
    let y = pad
    for (const s of sheets) {
      g.font = `600 ${size}px ${FONT}`
      const title = wrap(g, s.title, W - pad * 2, 3), need = title.length * size * 1.25 + (s.note ? size : 0)
      if (y + need > H - pad * 0.5) break
      g.fillStyle = dark ? '#eef3f5' : '#15202b'
      for (const l of title) { g.fillText(l, pad, y); y += size * 1.25 }
      if (s.note) { g.font = `${size * 0.66}px ${FONT}`; g.fillStyle = dark ? '#9db0ba' : '#52606b'; g.fillText(wrap(g, s.note, W - pad * 2, 1)[0], pad, y + size * 0.1); y += size }
      y += size * 0.75
    }
  })
  return { mesh, set: (next: Sheet[]) => { sheets = next; draw() } }
}
