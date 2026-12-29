// Shared look of the lab: palette, painted metal / plastic materials and
// a small kit that merges many primitives into a few vertex-coloured meshes.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export const C = {
  wall: '#edf0f2', wallDark: '#dbe3ea', panel: '#c3cbd2', alu: '#c4cace', steel: '#b4bbc0', dark: '#2b3036', rubber: '#33393f', arena: '#2b68a3', mat: '#3a4148', benchTop: '#e3e6e8',
  white: '#fafbfb', wood: '#cfb08a', tote: '#3f7fc0', totedark: '#2c619a', safety: '#f5b51e', red: '#d8452f', blue: '#2f74c0', cyan: '#7de0d2', glass: '#cfe3ec', amber: '#f07a2a',
} as const

export type Finish = 'matte' | 'gloss' | 'metal' | 'glow'
export type Vec3 = [number, number, number]

// ── Robot-vision look is injected into every material, driven by these uniforms ──
/** The one colour of robot vision: reserved for what has not happened yet. */
export const SIGNAL = '#ff4f1f'
export const visionUniforms = {
  uVOrigin: { value: new THREE.Vector3() },
  uVRadius: { value: 0 },
  uVOn: { value: 0 },
  uVSweep: { value: 0 },
  uVDots: { value: 1 },
  uVPx: { value: 1 },
  uVSignal: { value: new THREE.Color(SIGNAL) },
}

/** Things are drawn as dots on their surface; robots (`solid`) as plain grey clay.
 *  `flat` is the unlit version that takes over once robot vision covers everything. */
export function withWorldShader<T extends THREE.Material>(material: T, grain = 1, solid = false, glow = false, flat = false): T {
  if (!flat) material.userData.world = { solid, glow }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, visionUniforms, { uGrain: { value: grain } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vLPos; varying vec3 vFlatN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLPos = position;
        vFlatN = normalMatrix * normal;
        vec4 wPos4 = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wPos4 = instanceMatrix * wPos4;
        #endif
        vWPos = (modelMatrix * wPos4).xyz;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; varying vec3 vLPos; varying vec3 vFlatN;
        uniform vec3 uVOrigin, uVSignal; uniform float uVRadius, uVOn, uGrain, uVSweep, uVDots, uVPx;
        float gHash(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float gNoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
          return mix(mix(mix(gHash(i),gHash(i+vec3(1,0,0)),f.x),mix(gHash(i+vec3(0,1,0)),gHash(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(gHash(i+vec3(0,0,1)),gHash(i+vec3(1,0,1)),f.x),mix(gHash(i+vec3(0,1,1)),gHash(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', flat || !grain ? '#include <color_fragment>' : `#include <color_fragment>
        float gFade = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition));
        float g = (gNoise(vLPos*46.)-.5)*.07*gFade + (gNoise(vLPos*2.3)-.5)*.055;
        diffuseColor.rgb *= 1.0 + g*uGrain;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow ? 'totalEmissiveRadiance += vColor.rgb * 1.15;' : ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        if (uVOn > 0.001) {
          vec2 away = vWPos.xz - uVOrigin.xz;
          float d = length(away), v;
          float inside = uVOn * (1.0 - smoothstep(uVRadius-.5, uVRadius, d));
          float ring = uVOn * exp(-pow((d-uVRadius)*3.2, 2.0));
          ${solid ? `
          vec3 nn = normalize(${flat ? 'vFlatN' : 'normal'});
          v = .10 + .47*max(dot(nn, normalize(vec3(.35,.8,.5))), 0.) + .10*max(dot(nn, normalize(vec3(-.8,.1,.35))), 0.);
          ` : `
          vec3 fn = abs(cross(dFdx(vWPos), dFdy(vWPos)));
          float lum = clamp(dot(gl_FragColor.rgb, vec3(.3,.6,.1))${flat && !glow ? ' * (.62 + .38 * fn.y / max(length(fn), 1e-9))' : ''}, 0., 1.);
          vec2 uv = fn.y > fn.x && fn.y > fn.z ? vWPos.xz : fn.x > fn.z ? vWPos.zy : vWPos.xy;
          vec2 du = dFdx(uv), dv = dFdy(uv);
          // World units per pixel; the grid halves or doubles so that dots keep their distance on screen.
          float px = sqrt(max(length(vec2(du.x,dv.x)) * length(vec2(du.y,dv.y)), 1e-9));
          float ground = 1. - step(.03, vWPos.y);
          float cell = .05 * exp2(ceil(log2(px * uVPx * mix(3.0, 5.2, ground) / .05)));
          vec2 q = (fract(uv/cell) - .5) * cell;
          float det = du.x*dv.y - du.y*dv.x;
          // Distance to the dot in pixels, so that dots are round on every surface.
          float r = length(vec2(dv.y*q.x - dv.x*q.y, du.x*q.y - du.y*q.x)) / max(abs(det), 1e-9);
          float R = clamp(cell/px*.17, .75*uVPx, 1.9*uVPx) * (.72 + .5*lum);
          float spot = 1. - smoothstep(R-.55, R+.55, r);
          float behind = mod(uVSweep - atan(away.x, away.y), 6.28318);
          float sweep = exp(-behind*2.6) * smoothstep(16., 3., d);
          float far = mix(1., 1. - smoothstep(10., 19., length(vWPos.xz - vec2(0., .5))), ground);
          // Walls stay in the background; furniture and what hangs on them stands out.
          float wall = 1. - step(-9.05, vWPos.z) * step(-13.05, vWPos.x);
          v = spot * (mix(.36 + .62*lum, .17 + .2*lum, ground) * (1. - .55*wall) + .5*sweep) * far * uVDots;
          `}
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.0024,.0027,.003) + vec3(.97,.97,.95)*pow(max(v,0.), 2.2), inside) + ring*uVSignal;
        }`)
  }
  material.customProgramCacheKey = () => `world-${grain}-${solid}-${glow}-${flat}`
  return material
}

const twins = new Map<THREE.Material, THREE.MeshBasicMaterial>()
/** The unlit twin of a world material: robot vision throws the lighting away, so it need not be worked out. */
export function flatTwin(m: THREE.Material) {
  const w = m.userData.world as { solid: boolean; glow: boolean } | undefined
  if (!w) return null
  let t = twins.get(m)
  if (!t) twins.set(m, t = withWorldShader(new THREE.MeshBasicMaterial({ vertexColors: m.vertexColors }), 0, w.solid, w.glow, true))
  const s = m as THREE.MeshStandardMaterial
  if (!w.solid) { t.map = s.map ?? s.emissiveMap; if (s.map || !s.emissiveMap) t.color.copy(s.color) }
  return t
}
export function dropTwins() { twins.forEach(t => t.dispose()); twins.clear() }

export const materials: Record<Finish, THREE.MeshStandardMaterial> = {
  matte: withWorldShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }), 0.25),
  gloss: withWorldShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.05 }), 0),
  metal: withWorldShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.75 }), 0.2),
  /** Glow parts emit their own vertex colour. */
  glow: withWorldShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.0 }), 0, false, true),
}
// ── Geometry shorthands ──
export const box = (w: number, h: number, d: number, r = 0.04, seg = 2) =>
  new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01))
export const cyl = (rt: number, rb: number, h: number, seg = 20) => new THREE.CylinderGeometry(rt, rb, h, seg)
export const ball = (r: number, seg = 18) => new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7))
export const torus = (r: number, t: number, arc = Math.PI * 2, seg = 28) => new THREE.TorusGeometry(r, t, 8, seg, arc)
/** Cylinder with a softened rim. */
export const puck = (r: number, h: number, bevel = 0.03, seg = 28) => new THREE.LatheGeometry([
  new THREE.Vector2(0, -h / 2), new THREE.Vector2(r - bevel, -h / 2), new THREE.Vector2(r - bevel * 0.3, -h / 2 + bevel * 0.3), new THREE.Vector2(r, -h / 2 + bevel),
  new THREE.Vector2(r, h / 2 - bevel), new THREE.Vector2(r - bevel * 0.3, h / 2 - bevel * 0.3), new THREE.Vector2(r - bevel, h / 2), new THREE.Vector2(0, h / 2),
], seg)
interface Place { p?: Vec3; r?: Vec3; s?: number | Vec3 }

export class Kit {
  private parts = new Map<Finish, THREE.BufferGeometry[]>()

  add(geometry: THREE.BufferGeometry, color: string, place: Place = {}, finish: Finish = 'matte') {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
    const { p = [0, 0, 0], r = [0, 0, 0], s = 1 } = place
    const scale = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s)
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), scale))
    const c = new THREE.Color(color), n = g.attributes.position.count, colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const list = this.parts.get(finish) ?? []
    list.push(g)
    this.parts.set(finish, list)
    return this
  }

  /** Darken vertices near the ground: a cheap stand-in for contact occlusion. */
  build({ groundShade = 0, shadow = true } = {}) {
    const group = new THREE.Group()
    for (const [finish, list] of this.parts) {
      const g = mergeGeometries(list)
      list.forEach(item => item.dispose())
      if (groundShade > 0) {
        const pos = g.attributes.position, col = g.attributes.color
        for (let i = 0; i < pos.count; i++) {
          const k = 1 - groundShade * (1 - THREE.MathUtils.smoothstep(pos.getY(i), 0, 0.9))
          col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k)
        }
      }
      const mesh = new THREE.Mesh(g, materials[finish])
      mesh.castShadow = shadow
      mesh.receiveShadow = true
      group.add(mesh)
    }
    this.parts.clear()
    return group
  }
}

// ── Small maths helpers ──
export interface P2 { x: number; z: number }
export const clamp = THREE.MathUtils.clamp
export const lerp = THREE.MathUtils.lerp
export const smooth = (t: number) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k) }
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt))
export const dist2 = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z)
export const angleDiff = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
export function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
}
