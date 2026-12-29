import * as THREE from 'three';

export const TIME = { value: 0 };

// Firelight falls off more softly than inverse-square, so rooms get generous warm
// pools without blowing out the stone right next to a flame.
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(
  'float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );',
  'float distanceFalloff = 1.0 / ( 2.5 + 0.28 * lightDistance * lightDistance );');

const LIGHTS_VIEW = THREE.ShaderChunk.lights_pars_begin.replace(
  'float lightDistance = length( lVector );',
  'float lightDistance = max( length( lVector ), uNear );');

/**
 * The one lit material. All variants share a single patched MeshStandard program and
 * differ only by uniforms, which keeps shader compilation (and first-frame hitches) low.
 */
export function lit(opts = {}) {
  const { macro = 0, rim = 0, rimColor = '#6f8fb8', near = 0, view = 0, wob = 0, normalScale = 1, share = null, ...rest } = opts;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...rest });
  m.normalScale.set(normalScale, normalScale);
  const u = m.userData.u = {
    uMacro: { value: macro }, uRim: { value: rim }, uRimCol: { value: new THREE.Color(rimColor) }, uFlash: { value: 0 },
    uNear: { value: near }, uView: { value: view }, uWob: { value: wob }, uTime: TIME, uHeat: { value: 0 }, uShape: { value: new THREE.Vector4(1, 1, 0, 0) },
  };
  if (share) Object.assign(u, share); // e.g. one flash uniform for all materials of a monster
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; uniform float uView, uWob, uTime; uniform vec4 uShape;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (uWob > 0.) {
          float hh = clamp(position.y, 0., 1.6);
          float w = sin(uTime*2.6 + position.y*5.5 + position.x*2.5)*.55 + sin(uTime*3.7 + position.z*6.3 - position.y*3.1)*.45;
          transformed += normal * w * uWob * (.35 + hh);
          transformed.xz *= uShape.x * mix(1.18, .84, smoothstep(0., 1.2, position.y * uShape.y));
          transformed.y *= uShape.y;
          transformed.z += uShape.z * hh * hh;
          transformed.x += uShape.w * hh * hh;
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wpT = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wpT = instanceMatrix * wpT;
        #endif
        vWP = (modelMatrix * wpT).xyz;
        if (uView > .5) gl_Position.z = gl_Position.z * .08 - gl_Position.w * .92;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; uniform float uMacro, uRim, uFlash, uNear, uHeat; uniform vec3 uRimCol;
        float mh(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float mn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
          return mix(mix(mix(mh(i),mh(i+vec3(1,0,0)),f.x),mix(mh(i+vec3(0,1,0)),mh(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(mh(i+vec3(0,0,1)),mh(i+vec3(1,0,1)),f.x),mix(mh(i+vec3(0,1,1)),mh(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <lights_pars_begin>', LIGHTS_VIEW)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uMacro > 0.) {
          float mm = mn(vWP*.62)*.6 + mn(vWP*1.7+4.)*.4;
          diffuseColor.rgb *= mix(1., .55 + .9*mm, uMacro);
          float damp_ = smoothstep(.75, 0., vWP.y + (mn(vWP*2.3)-.5)*.7);
          diffuseColor.rgb *= mix(vec3(1.), vec3(.66,.72,.68), damp_*uMacro);
        }`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_NORMALMAP
          roughnessFactor *= texture2D(normalMap, vNormalMapUv).a;
        #endif`)
      .replace('#include <opaque_fragment>', `
        float fr = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
        outgoingLight += uRimCol * fr * uRim;
        outgoingLight = mix(outgoingLight, vec3(1.9,1.8,1.6)*(.55+.45*fr), uFlash);
        outgoingLight += vec3(1.5,.42,.06) * uHeat * (.25 + fr);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'lit';
  return m;
}

/** Unlit HDR material for glowing things (eyes, runes, coals). */
export function glow(color, k = 1, o = {}) {
  const c = new THREE.Color(color).multiplyScalar(k);
  return new THREE.MeshBasicMaterial({ color: c, fog: false, ...o });
}

const FLAME_FRAG = /* glsl */`
  varying vec2 vP; varying float vSeed; varying vec3 vTint; uniform float uTime, uGain;
  float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
  float fb(vec2 p){ return n(p)*.55+n(p*2.1+3.)*.3+n(p*4.3+7.)*.15; }
  void main(){
    vec2 p = vP; float t = uTime*1.55 + vSeed*17.;
    float y = p.y; // 0 base .. 1 tip
    float a = fb(vec2(p.x*2.4+vSeed*5., y*2.0 - t*1.7)), b = fb(vec2(p.x*4.6-vSeed*3., y*3.4 - t*2.9));
    float x = p.x + (a-.5)*1.05*y + sin(t*2.1+y*4.)*.07*y;
    float wid = .60*pow(clamp(y*5.+.18,0.,1.),.6)*pow(clamp(1.-y,0.,1.),.78);
    float body = 1. - abs(x)/max(wid,.001);
    float f = body + (b-.5)*1.05*smoothstep(.05,.75,y) - .05;
    f *= smoothstep(1.02,.62,y + (1.-a)*.28);
    if (f < .02) discard;
    float core = clamp(f*1.22 - y*.55 + (b-.5)*.35, 0., 1.);
    core = floor(core*7.+.5)/7.;
    vec3 c = mix(vec3(.95,.055,.004), vec3(2.1,.34,.022), smoothstep(.0,.36,core));
    c = mix(c, vec3(2.9,1.05,.13), smoothstep(.34,.72,core));
    c = mix(c, vec3(3.3,2.2,.75), smoothstep(.74,1.,core));
    float blue = smoothstep(.13,.0,y)*.5; c = mix(c, vec3(.35,.45,1.1), blue*(1.-core));
    float al = smoothstep(.02,.20,f);
    gl_FragColor = vec4(c*vTint*uGain*al, al*.55);
  }`;

export function flameMaterial(view = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: TIME, uGain: { value: 1 }, uView: { value: view }, uLean: { value: new THREE.Vector2() } },
    vertexShader: /* glsl */`
      attribute vec3 iPos; attribute vec4 iPar; attribute vec3 iTint; varying vec2 vP; varying float vSeed; varying vec3 vTint;
      uniform float uView; uniform vec2 uLean;
      void main(){
        vP = vec2(position.x*2., position.y); vSeed = iPar.z; vTint = iTint;
        vec4 mv = modelViewMatrix * vec4(iPos,1.);
        vec3 upv = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);
        vec3 rt = normalize(cross(upv, normalize(-mv.xyz)));
        float yy = position.y;
        float sc = length(modelMatrix[1].xyz);
        mv.xyz += rt*position.x*iPar.x*sc + upv*(yy-.06)*iPar.y*sc + rt*uLean.x*yy*yy*iPar.y + vec3(0.,uLean.y*yy*yy*iPar.y,0.);
        gl_Position = projectionMatrix*mv;
        if (uView > .5) gl_Position.z = gl_Position.z*.08 - gl_Position.w*.92;
      }`,
    fragmentShader: FLAME_FRAG, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, side: THREE.DoubleSide,
  });
}

/** One draw call for a whole list of flames: {x,y,z,w,h,seed,tint}. */
export function flameMesh(list, mat) {
  const q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry();
  g.index = q.index; g.setAttribute('position', q.attributes.position);
  const p = new Float32Array(list.length * 3), a = new Float32Array(list.length * 4), c = new Float32Array(list.length * 3);
  list.forEach((f, i) => { p.set([f.x, f.y, f.z], i * 3); a.set([f.w, f.h, f.seed ?? i * 0.37, 0], i * 4); c.set(f.tint ?? [1, 1, 1], i * 3); });
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(p, 3));
  g.setAttribute('iPar', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('iTint', new THREE.InstancedBufferAttribute(c, 3));
  g.instanceCount = list.length;
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 5;
  return m;
}
