import * as THREE from 'three';
import { M, merge, ico, cyl, chip, sculpt } from './geo.js';
import { PI, TAU, TILE, clamp, lerp, hash } from './util.js';
import { skullGeo, ribGeo, longBone, BONE, GOLD } from './parts.js';
import { lit, TIME } from './materials.js';

const MAX = 1100, R = Math.random, rr = (a, b) => a + (b - a) * R();

/** Sparks, embers and dust as chunky points; bones, goo and coins as instanced debris. */
export class Fx {
  constructor(scene, mats) {
    this.scene = scene; this.n = 0; this.p = [];
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 3); this.siz = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('size', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uH: { value: 540 } }, vertexShader: 'attribute float size; attribute vec3 color; varying vec3 c; uniform float uH; void main(){ c=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(size*uH*.72/max(.2,-mv.z),1.,uH*.06); }', fragmentShader: 'varying vec3 c; void main(){ vec2 p=abs(gl_PointCoord-.5); if(p.x+p.y>.62) discard; gl_FragColor=vec4(c,1.); }' });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 8; scene.add(this.pts);
    // dust: static cloud wrapped around the camera, lit by proximity to the torch
    const N = 420, dg = new THREE.BufferGeometry(), dp = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) dp[i] = R(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dustU = { uT: TIME, uCam: { value: new THREE.Vector3() }, uTorch: { value: new THREE.Vector3() }, uH: this.mat.uniforms.uH, uCol: { value: new THREE.Color(1, 0.62, 0.3) } };
    this.dust = new THREE.Points(dg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.dustU, vertexShader: 'uniform float uT,uH; uniform vec3 uCam,uTorch; varying float k; void main(){ vec3 b=vec3(7.,3.,7.); vec3 p=position*b+vec3(sin(uT*.21+position.y*40.)*.35+uT*.05,sin(uT*.17+position.x*50.)*.25-uT*.02,cos(uT*.19+position.z*45.)*.35); vec3 o=uCam-b*.5; o.y=0.; p=o+mod(p-o,b); float d=distance(p,uTorch); k=.30/(1.+d*d*1.1)*(.5+.5*sin(uT*1.3+position.x*90.)); vec4 mv=modelViewMatrix*vec4(p,1.); k*=smoothstep(.35,.9,-mv.z); gl_Position=projectionMatrix*mv; gl_PointSize=max(1.,.006*uH/max(.3,-mv.z)); }', fragmentShader: 'varying float k; uniform vec3 uCol; void main(){ gl_FragColor=vec4(uCol*k,1.); }' }));
    this.dust.frustumCulled = false; this.dust.renderOrder = 8; scene.add(this.dust);
    // instanced debris
    const bone = lit({ ...mats.grainTex }), goo = lit({ ...mats.grainTex, roughness: 0.75, rim: 0.05 }), gold = lit({ ...mats.grainTex, metalness: 0.5, roughness: 0.6, emissive: new THREE.Color(0.28, 0.15, 0.022) });
    const mk = (geo, mat, cap, cast) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; m.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(m); return { m, cap, list: [] }; };
    this.kinds = {
      bone: mk(merge([[longBone(), M(0, 0.17, 0, 0, 0, 0, 1), BONE, { s: 2 }]]), bone, 110, true), rib: mk(merge([[ribGeo(), M(-0.08, 0, -0.08), [1, 1, 1], { s: 2 }]]), bone, 60, true), skull: mk(merge([[skullGeo(), M(0, -0.1, 0), [1, 1, 1], { s: 2.2 }]]), bone, 14, true),
      goo: mk(merge([[sculpt(4, v => { const a = Math.atan2(v.z, v.x), k = 1 + 0.16 * Math.sin(a * 2 + 1) + 0.10 * Math.sin(a * 3 + 4) + 0.05 * Math.sin(a * 7); v.x *= k; v.z *= k; }), M(), [1, 1, 1], { s: 0.6 }]]), goo, 90, true), coin: mk(merge([[cyl(0.045, 0.045, 0.012, 10), M(), GOLD, { s: 3 }], [cyl(0.030, 0.030, 0.016, 8), M(), [0.9, 0.6, 0.2], { s: 3 }]]), gold, 70, false),
      stone: mk(chip(ico(1, 1), 0.18, 3), lit({ map: mats.stone.map, normalMap: mats.stone.normalMap }), 50, true),
    };
    { const g2 = this.kinds.stone.m.geometry; if (!g2.attributes.color) { g2.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g2.attributes.position.count * 3).fill(0.8), 3)); } }
    this.dummy = new THREE.Object3D(); this.color = new THREE.Color(); this.emit = 0;
  }
  reset() { for (const k in this.kinds) this.kinds[k].list.length = 0; this.p.length = 0; }
  spark(x, y, z, n, o = {}) {
    const { col = [3.2, 1.7, 0.55], sp = 3.2, size = 0.020, life = 0.45, g = 7, dir = [0, 0.4, 0], spread = 1 } = o;
    for (let i = 0; i < n && this.p.length < MAX; i++) { const a = R() * TAU, u = R() * 2 - 1, q = Math.sqrt(1 - u * u), s = sp * (0.25 + R()); this.p.push({ x, y, z, vx: (Math.cos(a) * q * spread + dir[0]) * s, vy: (u * spread + dir[1]) * s, vz: (Math.sin(a) * q * spread + dir[2]) * s, t: 0, l: life * (0.5 + R()), s: size * (0.6 + R() * 0.8), c: col, g, d: 1.6 }); }
  }
  ember(x, y, z, k = 1) { if (this.p.length < MAX - 80) this.p.push({ x: x + rr(-0.06, 0.06) * k, y, z: z + rr(-0.06, 0.06) * k, vx: rr(-0.12, 0.12), vy: rr(0.45, 1.0), vz: rr(-0.12, 0.12), t: 0, l: rr(0.7, 1.9), s: rr(0.008, 0.015), c: [2.6, rr(0.7, 1.2), 0.16], g: -0.25, d: 0.5, w: rr(2, 5) }); }
  toss(kind, x, y, z, o = {}) {
    const K = this.kinds[kind]; if (K.list.length >= K.cap) K.list.shift(); const a = R() * TAU, s = rr(0.6, 2.2) * (o.sp ?? 1), dir = o.dir || [0, 0];
    const e = { x, y, z, vx: Math.cos(a) * s + dir[0], vy: rr(1.4, 3.6) * (o.up ?? 1), vz: Math.sin(a) * s + dir[1], rx: R() * TAU, ry: R() * TAU, rz: R() * TAU, wx: rr(-9, 9), wy: rr(-9, 9), wz: rr(-9, 9), r: o.r ?? 0.05, s: o.s ?? 1, col: o.col || [1, 1, 1], t: 0, life: o.life ?? rr(34, 50), rest: false, flat: 1, kind }; K.list.push(e); return e;
  }
  coins(x, y, z, n) { for (let i = 0; i < n; i++) this.toss('coin', x, y, z, { r: 0.03, up: 1.05, sp: 0.8, life: 9 }).pull = rr(0.62, 0.95) + i * 0.03; }
  burstBones(x, z, h, dir, big = 1) { for (let i = 0; i < 9 * big; i++) this.toss('bone', x + rr(-0.15, 0.15), rr(0.3, h), z + rr(-0.15, 0.15), { s: rr(0.6, 1.05) * (big > 1 ? 1.4 : 1), dir, r: 0.035 }); for (let i = 0; i < 6 * big; i++) this.toss('rib', x, rr(0.8, h * 0.85), z, { s: rr(0.8, 1.1), dir, r: 0.03 }); this.toss('skull', x, h, z, { s: big > 1 ? 1.5 : 1, dir, r: 0.13 }); this.spark(x, h * 0.6, z, 26, { col: [0.7, 0.62, 0.48], sp: 2.4, size: 0.022, life: 0.6, g: 6 }); }
  burstGoo(x, z, h, dir, col, n = 12) { for (let i = 0; i < n; i++) this.toss('goo', x + rr(-0.2, 0.2), rr(0.15, h), z + rr(-0.2, 0.2), { s: rr(0.025, 0.085), col, dir, r: 0.03, up: 0.8 }); this.spark(x, h * 0.6, z, 18, { col: [col[0] * 7, col[1] * 7, col[2] * 7], sp: 2.2, size: 0.026, life: 0.55, g: 8 }); }
  update(dt, ctx) { // ctx: {open(x,z), hero:{x,y,z}, flames, cam, onCoin}
    // embers from nearby flames
    this.emit += dt; if (this.emit > 0.045) { this.emit = 0; if (ctx.flames.length) { const f = ctx.flames[Math.floor(R() * ctx.flames.length)], d = Math.hypot(f.x - ctx.hero.x, f.z - ctx.hero.z); if (d < 13 && f.w > 0.15) this.ember(f.x, f.y + f.h * 0.5, f.z, f.w * 2.2); } }
    const P = this.p; let n = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]; p.t += dt; if (p.t >= p.l) continue; const dr = Math.exp(-p.d * dt); p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.g * dt; if (p.w) { p.vx += Math.sin(p.t * p.w * 3 + p.w * 9) * dt * 0.9; p.vz += Math.cos(p.t * p.w * 2.6) * dt * 0.9; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < 0.02 && p.vy < 0) { p.y = 0.02; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      const k = 1 - p.t / p.l, b = k * (0.6 + 0.4 * k); P[n] = p; this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z; this.col[n * 3] = p.c[0] * b; this.col[n * 3 + 1] = p.c[1] * b * (0.5 + 0.5 * k); this.col[n * 3 + 2] = p.c[2] * b * k; this.siz[n] = p.s * (0.5 + 0.5 * k); n++;
    }
    P.length = n; const g = this.pts.geometry; g.setDrawRange(0, n); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.size.needsUpdate = true;
    for (const kn in this.kinds) {
      const K = this.kinds[kn], L = K.list; let m = 0;
      for (let i = 0; i < L.length; i++) {
        const e = L[i]; e.t += dt; if (e.t > e.life) continue;
        if (e.pull !== undefined && e.t > e.pull) { const tx = ctx.hero.x, ty = ctx.hero.y - 0.55, tz = ctx.hero.z, dx = tx - e.x, dy = ty - e.y, dz = tz - e.z, d = Math.hypot(dx, dy, dz), s = 3 + (e.t - e.pull) * 16; e.rest = false; if (d < 0.35 + s * dt) { ctx.onCoin(); continue; } e.x += dx / d * s * dt; e.y += dy / d * s * dt; e.z += dz / d * s * dt; e.rx += dt * 14; }
        else if (!e.rest) {
          e.vy -= 11 * dt; let nx = e.x + e.vx * dt, nz = e.z + e.vz * dt; if (!ctx.open(nx, e.z)) { e.vx *= -0.4; nx = e.x; } if (!ctx.open(nx, nz)) { e.vz *= -0.4; nz = e.z; } e.x = nx; e.z = nz; e.y += e.vy * dt; e.rx += e.wx * dt; e.ry += e.wy * dt; e.rz += e.wz * dt;
          const fl = e.r * (kn === 'goo' ? 0.4 : 1); if (e.y < fl) { e.y = fl; if (kn === 'goo') { e.rest = true; e.flat = 0.09; e.s *= 2.6; e.rx = e.rz = 0; } else if (Math.abs(e.vy) < 0.9) { e.rest = true; if (kn === 'bone') { e.rx = PI / 2; e.rz = e.ry; e.ry = 0; } else if (kn === 'coin') { e.rx = rr(-0.1, 0.1); e.rz = 0; } else if (kn === 'rib') { e.rx = PI / 2; e.ry = 0; } } else { e.vy *= -0.36; e.vx *= 0.62; e.vz *= 0.62; e.wx *= 0.6; e.wz *= 0.6; } }
        }
        const fade = clamp((e.life - e.t) / 1.5), q = this.dummy; q.position.set(e.x, e.y - (1 - fade) * 0.1, e.z); q.rotation.set(e.rx, e.ry, e.rz); const s = e.s * (0.2 + 0.8 * fade); q.scale.set(s, s * e.flat, s); q.updateMatrix(); K.m.setMatrixAt(m, q.matrix); K.m.setColorAt(m, this.color.setRGB(e.col[0], e.col[1], e.col[2])); L[m++] = e;
      }
      L.length = m; K.m.count = m; K.m.visible = m > 0; K.m.instanceMatrix.needsUpdate = true; if (K.m.instanceColor) K.m.instanceColor.needsUpdate = true;
    }
    this.dustU.uCam.value.copy(ctx.cam);
  }
}
