import * as THREE from 'three';

const FRAG = /* glsl */`
precision highp float;
uniform sampler2D tCol, tDepth; uniform vec2 uLow; uniform float uScale, uNear, uFar, uBlur, uTime, uHurt, uFade, uExp, uCold;
float lin(float d){ return uNear*uFar/(uFar - d*(uFar-uNear)); }
float bayer2(vec2 a){ a = floor(a); return fract(a.x*.5 + a.y*a.y*.75); }
float bayer4(vec2 a){ return bayer2(.5*a)*.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(.5*a)*.25 + bayer2(a); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 at(ivec2 p){ return texelFetch(tCol, clamp(p, ivec2(0), ivec2(uLow)-1), 0).rgb; }
float dz(ivec2 p){ return lin(texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uLow)-1), 0).r); }
vec3 film(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
void main(){
  vec2 px = floor(gl_FragCoord.xy / uScale); ivec2 ip = ivec2(px);
  vec3 c = at(ip); float d = dz(ip);
  // only what lies beyond the current room goes soft
  float b = clamp((d-uBlur)/9., 0., 1.);
  if (b > .02) {
    vec3 s = c; float w = 1.; float r = .7 + b*1.6;
    for (int i=0;i<8;i++){ float a = float(i)*.7854+.39; ivec2 q = ip + ivec2(round(vec2(cos(a),sin(a))*r*(i%2==0?1.:1.7))); if (dz(q) > uBlur) { s += at(q); w += 1.; } }
    c = mix(c, s/w, smoothstep(0.,.35,b));
  }
  vec2 uv = (px+.5)/uLow; vec2 e = (uv-.5)*vec2(1.12,1.); float r = length(e)*1.42;
  c = film(c*uExp);
  c = pow(c, vec3(1./2.2));
  float l = dot(c, vec3(.299,.587,.114));
  c = mix(vec3(l), c, mix(.80, .93, smoothstep(.1,.6,l)));                    // muted, never candy-coloured
  c *= mix(mix(vec3(.93,.99,1.10), vec3(.88,.98,1.17), uCold), vec3(1.03,1.,.95), smoothstep(.10,.50,l)); // cold shadows, warm lights
  c = mix(c, c*c*(3.-2.*c), .30);
  c *= 1. - .46*smoothstep(.48,1.18,r);
  c = mix(c, vec3(.30,.012,.010), uHurt*smoothstep(.28,.98,r)*.92);
  c += (hash(px + floor(uTime*24.)*vec2(17.,31.)) - .5) * .026 * (1.-.5*l);
  float th = bayer8(px);
  c *= 1.-smoothstep(0.,1., uFade*1.35 - th*.35);
  const float L = 30.;
  c = floor(c*L + th)/L;
  gl_FragColor = vec4(c, 1.);
}`;

export class Post {
  constructor(renderer) {
    this.r = renderer; this.scale = 2; this.w = 2; this.h = 2; this.samples = 4;
    this.u = { tCol: { value: null }, tDepth: { value: null }, uLow: { value: new THREE.Vector2() }, uScale: { value: 2 }, uNear: { value: 0.05 }, uFar: { value: 60 }, uBlur: { value: 12 }, uTime: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 1 }, uExp: { value: 1.0 }, uCold: { value: 0 } };
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, glslVersion: null })); m.frustumCulled = false; this.scene.add(m);
  }
  resize(W, H, extra = 0) {
    this.scale = Math.max(2, Math.round(H / 540)) + extra; const w = Math.ceil(W / this.scale), h = Math.ceil(H / this.scale); if (this.rt && this.w === w && this.h === h && this.rtS === this.samples) { this.u.uScale.value = this.scale; return; } this.w = w; this.h = h; this.rtS = this.samples;
    this.rt?.dispose(); this.rt?.depthTexture?.dispose(); this.refl?.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.refl = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.u.tCol.value = this.rt.texture; this.u.tDepth.value = this.rt.depthTexture; this.u.uLow.value.set(w, h); this.u.uScale.value = this.scale;
  }
  render() { this.r.setRenderTarget(null); this.r.render(this.scene, this.cam); }
}

/** Mirror-camera reflection shared by every puddle on the floor plane. */
export class Puddles {
  constructor(TIME) {
    this.cam = new THREE.PerspectiveCamera(); this.tm = new THREE.Matrix4(); this.mesh = null;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tR: { value: null }, uM: { value: this.tm }, uT: TIME, uTint: { value: new THREE.Color(0.8, 0.88, 1) } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: 'attribute vec3 color; varying vec2 v; varying vec4 vR; varying vec3 wp; varying float sd; uniform mat4 uM; void main(){ v=uv-.5; sd=color.r*37.; vec4 w=modelMatrix*vec4(position,1.); wp=w.xyz; vR=uM*w; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `varying vec2 v; varying vec4 vR; varying vec3 wp; varying float sd; uniform sampler2D tR; uniform float uT; uniform vec3 uTint;
        float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec2 q=v*5.+sd; float s=n(q)*.6+n(q*2.3)*.28+n(q*6.)*.12; float m=smoothstep(.36,.44,s*(1.-smoothstep(.22,.5,length(v)))+.12); if(m<.01) discard;
          vec2 rp=vec2(n(wp.xz*7.+vec2(uT*.35,0.))-.5, n(wp.xz*7.+vec2(9.,uT*.31))-.5)*.013; vec2 uv=vR.xy/vR.w+rp; vec3 V=normalize(cameraPosition-wp); float f=.20+.80*pow(1.-clamp(V.y,0.,1.),2.4);
          vec3 r=texture2D(tR,uv).rgb; float edge=smoothstep(.0,.8,m); gl_FragColor=vec4(min(r,vec3(4.))*uTint*f*edge*1.15, m*mix(.55,.86,f)); }`,
    });
  }
  set(scene, geo) { if (this.mesh) { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; } if (geo) { this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.renderOrder = 1; scene.add(this.mesh); } }
  render(renderer, scene, camera, target, near) {
    if (!this.mesh) return; this.mesh.visible = near; if (!near) return;
    const c = this.cam, p = camera.getWorldPosition(new THREE.Vector3()), q = camera.getWorldQuaternion(new THREE.Quaternion()), f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    c.position.set(p.x, -p.y, p.z); c.up.set(u.x, -u.y, u.z); c.lookAt(p.x + f.x, -(p.y + f.y), p.z + f.z); c.near = camera.near; c.far = 26; c.fov = camera.fov; c.aspect = camera.aspect; c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    this.mesh.visible = false; renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, c); this.mesh.visible = true; this.mat.uniforms.tR.value = target.texture;
  }
}
