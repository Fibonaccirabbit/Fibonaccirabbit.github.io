// Compact post pipeline: MSAA scene -> depth-based ambient occlusion -> tilt-shift composite.
// Normals come from depth, so the scene is drawn only once.
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const viewPos = `uniform sampler2D tDepth; uniform mat4 uProj, uInv; varying vec2 vUv;
  vec3 at(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uInv * vec4(vec3(uv, d)*2.-1., 1.); return p.xyz/p.w; }`

export class Post {
  amount = 1
  tilt = 1
  private scene: THREE.WebGLRenderTarget
  private ao = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
  private aoBlur = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
  private aoQuad: FullScreenQuad
  private blurQuad: FullScreenQuad
  private outQuad: FullScreenQuad
  private u = {
    tDepth: { value: null as THREE.Texture | null }, uProj: { value: new THREE.Matrix4() }, uInv: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() },
    uDir: { value: new THREE.Vector2() }, tAo: { value: null as THREE.Texture | null }, tColor: { value: null as THREE.Texture | null }, uAo: { value: 1 }, uTilt: { value: 1 }, uOut: { value: new THREE.Vector2() },
  }

  constructor() {
    this.scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
    this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
    const make = (fragmentShader: string, extra: THREE.ShaderMaterialParameters = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra }))
    this.aoQuad = make(`${viewPos} uniform vec2 uPx;
      void main(){
        vec3 p = at(vUv);
        vec3 r = at(vUv+vec2(uPx.x,0.))-p, l = p-at(vUv-vec2(uPx.x,0.)), t = at(vUv+vec2(0.,uPx.y))-p, b = p-at(vUv-vec2(0.,uPx.y));
        vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
        float radius = .75, spin = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))*6.2832;
        float pr = radius*uProj[1][1]*.5/-p.z, sum = 0.;
        for(int i=0;i<12;i++){
          float a = float(i)*2.399963+spin, k = (float(i)+.5)/12.;
          vec2 o = vec2(cos(a),sin(a))*k*pr; o.x *= uPx.x/uPx.y;
          vec3 v = at(vUv+o)-p; float vv = dot(v,v);
          sum += max(0., dot(v,n)-.012)/(vv+.02) * smoothstep(radius*radius*1.6, radius*radius*.4, vv);
        }
        gl_FragColor = vec4(vec3(clamp(1.-sum*.115,0.,1.)),1.);
      }`)
    this.blurQuad = make(`${viewPos} uniform sampler2D tAo; uniform vec2 uDir;
      void main(){ float z = at(vUv).z, s = 0., w = 0.;
        for(int i=-3;i<=3;i++){ vec2 q = vUv+uDir*float(i); float k = exp(-abs(at(q).z-z)*5.)*exp(-float(i*i)*.12); s += texture2D(tAo,q).r*k; w += k; }
        gl_FragColor = vec4(vec3(s/w),1.); }`)
    this.outQuad = make(`uniform sampler2D tColor, tAo; uniform float uAo, uTilt; uniform vec2 uOut; varying vec2 vUv;
      vec3 px(vec2 uv){ float a = mix(1., texture2D(tAo,uv).r, uAo); return texture2D(tColor,uv).rgb*mix(vec3(.30,.25,.27), vec3(1.), a); }
      void main(){
        vec3 c = px(vUv); float b = smoothstep(.29,.66,abs(vUv.y-.46))*uTilt;
        if(b>.03){ float n = 1.; for(int i=0;i<16;i++){ float a = float(i)*2.399963, r = sqrt(float(i)+.6)*1.7*b; c += px(vUv+vec2(cos(a),sin(a))*r*uOut); n += 1.; } c /= n; }
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, { toneMapped: true })
  }
  setSize(w: number, h: number, dpr: number) {
    this.scene.setSize(Math.round(w * dpr), Math.round(h * dpr))
    const k = Math.min(1, dpr), aw = Math.round(w * k), ah = Math.round(h * k)
    this.ao.setSize(aw, ah)
    this.aoBlur.setSize(aw, ah)
    this.u.uPx.value.set(1 / aw, 1 / ah)
    this.u.uOut.value.set(1 / w, 1 / h)
  }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    r.setRenderTarget(this.scene)
    r.render(scene, camera)
    const u = this.u, auto = r.shadowMap.autoUpdate
    r.shadowMap.autoUpdate = false
    u.tDepth.value = this.scene.depthTexture
    u.uProj.value.copy(camera.projectionMatrix)
    u.uInv.value.copy(camera.projectionMatrixInverse)
    if (this.amount > 0.01) {
      r.setRenderTarget(this.ao); this.aoQuad.render(r)
      u.tAo.value = this.ao.texture; u.uDir.value.set(u.uPx.value.x, 0)
      r.setRenderTarget(this.aoBlur); this.blurQuad.render(r)
      u.tAo.value = this.aoBlur.texture; u.uDir.value.set(0, u.uPx.value.y)
      r.setRenderTarget(this.ao); this.blurQuad.render(r)
    }
    u.tAo.value = this.ao.texture
    u.tColor.value = this.scene.texture
    u.uAo.value = this.amount
    u.uTilt.value = this.tilt
    r.setRenderTarget(null)
    this.outQuad.render(r)
    r.shadowMap.autoUpdate = auto
  }
  dispose() {
    this.scene.depthTexture?.dispose()
    for (const t of [this.scene, this.ao, this.aoBlur]) t.dispose()
    for (const q of [this.aoQuad, this.blurQuad, this.outQuad]) { (q.material as THREE.Material).dispose(); q.dispose() }
  }
}
