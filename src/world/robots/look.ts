// Realistic lab materials: painted plastic, polished concrete, white panels, LED-tube reflections.
import * as THREE from 'three'
import { rng, withWorldShader } from '../kit'

/** Paint a converted part from its original colour: light shells, dark plastic, metal greys. */
export function robotPaint(name: string): THREE.Material {
  if (name === 'c_ff_b8_c2') name = 'c_78_7a_7b'
  const [r, g, b] = name.slice(2).split('_').map(h => parseInt(h, 16) / 255), lo = Math.min(r, g, b), hi = Math.max(r, g, b), grey = hi - lo < 0.13
  const color = grey ? new THREE.Color().setScalar(lo > 0.8 ? 0.8 : lo > 0.6 ? 0.42 : Math.max(0.018, lo ** 2.2)) : new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace).multiplyScalar(0.8)
  const metal = grey && lo > 0.35 && lo < 0.8
  return new THREE.MeshPhysicalMaterial({ color, roughness: metal ? 0.36 : lo < 0.2 && grey ? 0.55 : 0.42, metalness: metal ? 0.55 : 0, clearcoat: grey && lo > 0.8 ? 0.3 : 0, clearcoatRoughness: 0.35 })
}
/** SO-101 is usually printed; a dark body with one signal colour reads better on the bench. */
export const armPaint = (name: string) => robotPaint(name === 'c_ff_d1_1e' ? 'c_f0_8a_1e' : name)

/** Image-based light: a white room with rows of LED tubes, so shells get long, readable highlights. */
export function labEnvironment(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene(), glow = (v: number, tint = '#ffffff') => new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(v) })
  s.add(new THREE.Mesh(new THREE.BoxGeometry(16, 7, 16), new THREE.MeshBasicMaterial({ color: '#c9d2d9', side: THREE.BackSide })))
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({ color: '#a9adb0' }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -3.4
  s.add(floor)
  for (const x of [-4.5, -1.5, 1.5, 4.5]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 12), glow(9, '#fffaf2')); t.position.set(x, 3.3, 0); s.add(t) }
  const side = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3, 7), glow(3, '#cfe4ff'))
  side.position.set(-7.8, 0.6, 0)
  s.add(side)
  const gen = new THREE.PMREMGenerator(renderer), map = gen.fromScene(s, 0.02).texture
  gen.dispose()
  return map
}

function noiseCanvas(size: number, base: number, marks: number, seed: number, amount: number) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, rand = rng(seed)
  c.width = c.height = size
  g.fillStyle = `rgb(${base},${base},${base})`
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < marks; i++) {
    const r = size * (0.02 + rand() ** 3 * 0.24), x = rand() * size, y = rand() * size, v = rand() > 0.5 ? 255 : 0, a = amount * (0.3 + rand() * 0.7)
    // Draw wrapped copies so the texture tiles.
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue
      const f = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
      f.addColorStop(0, `rgba(${v},${v},${v},${a})`); f.addColorStop(1, `rgba(${v},${v},${v},0)`)
      g.fillStyle = f
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2)
    }
  }
  const d = g.getImageData(0, 0, size, size)
  for (let i = 0; i < d.data.length; i += 4) { const n = (rand() - 0.5) * 11; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n }
  g.putImageData(d, 0, 0)
  return c
}
export function concreteMaterial(repeat: number) {
  const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t }
  return withWorldShader(new THREE.MeshStandardMaterial({ map: tex(noiseCanvas(1024, 232, 260, 3, 0.012), true), roughnessMap: tex(noiseCanvas(512, 122, 260, 9, 0.11), false), color: '#d0d4d5', roughness: 0.75, metalness: 0 }), 0)
}
