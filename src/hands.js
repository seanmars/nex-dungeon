import * as THREE from 'three';
import { Batch, M, merge, box, cyl, sph, ico, torus, tube, lathe, chip, uvBox } from './geo.js';
import { PI, TAU, clamp, lerp, smooth, easeOut, damp, hash } from './util.js';
import { lit, glow, flameMaterial, flameMesh, TIME } from './materials.js';
import { IRON, RUST, GOLD } from './parts.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const P = (r, rr, l, lr) => ({ r: V(...r), rr: Q(...rr), l: V(...l), lr: Q(...lr) });

// Camera-space poses: right hand (sword), left hand (torch). Tools point along local +Y.
const POSE = {
  rest: P([0.50, -0.42, -0.74], [-0.42, 0, -0.02], [-0.53, -0.335, -0.74], [-0.10, 0, 0.10]),
  fight: P([0.53, -0.37, -0.70], [-0.34, 0, -0.20], [-0.56, -0.30, -0.72], [-0.12, 0, 0.13]),
  block: P([0.40, -0.235, -0.62], [-0.22, 0.10, 1.28], [-0.52, -0.22, -0.98], [-0.62, 0, -0.06]),
  down: P([0.46, -1.15, -0.55], [0.2, 0, -0.3], [-0.53, -0.335, -0.74], [-0.10, 0, 0.10]),
  dead: P([0.62, -1.3, -0.5], [0.8, 0, -1.2], [-0.7, -1.2, -0.5], [0.5, 0, 0.9]),
  flask: P([0.20, -0.27, -0.62], [0.10, 0, 0.12], [-0.53, -0.335, -0.74], [-0.10, 0, 0.10]),
  sip: P([0.075, -0.175, -0.42], [1.05, 0, 0.10], [-0.55, -0.36, -0.74], [-0.10, 0, 0.12]),
  use: P([0.16, -0.22, -0.86], [-0.9, 0, 0.35], [-0.53, -0.33, -0.74], [-0.10, 0, 0.10]),
};
// Each swing: wind-up, contact, follow-through. Always one arc, one hit.
const SWINGS = [
  [[0.60, 0.10, -0.52, 0.55, 0.2, -0.85], [0.10, 0.02, -0.86, -1.15, 0.1, 0.75], [-0.42, -0.36, -0.66, -1.25, 0.3, 2.05]],
  [[0.36, 0.26, -0.50, 0.95, 0, -0.18], [0.12, 0.06, -0.88, -0.95, 0, 0.16], [0.02, -0.46, -0.72, -2.05, 0, 0.34]],
  [[0.66, -0.12, -0.50, 0.25, 0.5, -1.35], [0.14, -0.10, -0.86, -1.35, 0.4, 1.10], [-0.46, -0.16, -0.62, -0.95, 0.7, 2.00]],
].map(s => s.map(k => ({ p: V(k[0], k[1], k[2]), q: Q(k[3], k[4], k[5]) })));

export class Hands {
  constructor(camera, mats) {
    this.cam = camera; this.g = new THREE.Group(); camera.add(this.g); this.mats = mats;
    const o = { view: 1, near: 2.7 }; this.leather = lit({ ...mats.grainTex, ...o, normalScale: 0.55 }); this.steel = lit({ ...mats.steelTex, ...o, metalness: 0.62, normalScale: 0.7 }); this.blade = lit({ ...mats.bladeTex, ...o, metalness: 0.45, normalScale: 0.35 }); this.cloth = lit({ ...mats.grainTex, ...o, normalScale: 0.8 });
    const w = mats.baker.cache.get('wood'); this.wood = lit({ map: w.a.texture, normalMap: w.n.texture, ...o });
    this.runeMat = glow('#ff7a2a', 2.2); this.emberMat = glow('#ff6a1c', 2.6); for (const m of [this.runeMat, this.emberMat]) viewDepth(m);
    this.R = new THREE.Group(); this.L = new THREE.Group(); this.fR = new THREE.Group(); this.fL = new THREE.Group(); this.g.add(this.R, this.L, this.fR, this.fL);
    this.buildGlove(this.R, 1); this.buildGlove(this.L, -1); this.buildArm(this.fR, 1); this.buildArm(this.fL, -1);
    this.sword = new THREE.Group(); this.torch = new THREE.Group(); this.flask = new THREE.Group(); this.R.add(this.sword, this.flask); this.L.add(this.torch); this.flask.visible = false; this.buildFlask();
    this.flameMat = flameMaterial(1); this.flame = flameMesh([{ x: 0, y: 0, z: 0, w: 0.21, h: 0.34, seed: 0.3 }], this.flameMat); this.g.add(this.flame);
    this.setSword(0); this.setTorch(0); this.buildTrail();
    this.pose = 'rest'; this.cur = { r: POSE.rest.r.clone(), rr: POSE.rest.rr.clone(), l: POSE.rest.l.clone(), lr: POSE.rest.lr.clone() };
    this.k = 9; this.recoil = 0; this.recoilV = 0; this.sway = new THREE.Vector2(); this.bob = 0; this.bobK = 0; this.swing = null; this.flamePos = V(-0.6, 0.2, -0.8); this.world = V(0, 0, 0); this.lift = 0;
    this.g.traverse(m => { if (m.isMesh) { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.layers.set(1); m.renderOrder = Math.max(m.renderOrder, 6); } });
  }
  mesh(b, m, p) { const o = new THREE.Mesh(b.build ? b.build() : b, m); p.add(o); o.frustumCulled = false; o.layers.set(1); o.renderOrder = 6; return o; }
  /** A gloved fist closed around the local Y axis. s=1 right, -1 left. */
  buildGlove(g, s) {
    const b = new Batch(), I = new Batch(), c = [0.265, 0.155, 0.090], d = [0.20, 0.12, 0.072], u = { s: 5 };
    for (let i = 0; i < 4; i++) { const y = 0.036 - i * 0.0265, r = 0.0375 - (i === 3 ? 0.004 : 0); b.add(torus(r, 0.0162 - i * 0.0005, 8, 16, PI * 1.22), M(0, y, 0, PI / 2, 0, s > 0 ? -PI * 1.08 : PI * 0.86), i % 2 ? c : [c[0] * 1.12, c[1] * 1.12, c[2] * 1.12], u); b.add(sph(0.0168, 8, 6), M(-s * 0.0368, y, 0.0095), c, u); }
    b.add(torus(0.040, 0.0175, 8, 14, PI * 0.80), M(0, 0.040, 0.006, PI / 2 + 0.30, 0, s > 0 ? PI * 0.06 : PI * 0.14), c, u); b.add(sph(0.0182, 8, 6), M(-s * 0.0335, 0.0465, 0.026), c, u);                                                // thumb
    b.add(chip(box(0.052, 0.112, 0.052, 3, 4, 3), 0.004, 3, false), M(s * 0.036, -0.006, 0.030, 0, -s * 0.7, 0), d, u);                                                         // back of the hand
    b.add(sph(0.036, 10, 8), M(s * 0.040, 0.030, 0.022), c, u); b.add(sph(0.034, 10, 8), M(s * 0.042, -0.040, 0.030), c, u);
    for (let i = 0; i < 4; i++) { const y = 0.036 - i * 0.0265; I.add(chip(box(0.021, 0.022, 0.030, 1, 1, 1), 0.002, i), M(s * 0.046, y, -0.016, 0, s * 0.45, 0), IRON, { s: 2.4 }); }
    I.add(chip(box(0.012, 0.085, 0.052, 1, 2, 1), 0.003, 5), M(s * 0.066, -0.004, 0.032, 0, -s * 0.55, 0), IRON, { s: 2 }); for (const y of [-0.034, 0.026]) I.add(sph(0.0058, 6, 4), M(s * 0.073, y, 0.034), GOLD, { s: 2 });
    this.mesh(b, this.leather, g); this.mesh(I, this.steel, g);
  }
  /** Forearm hanging along -Y from the wrist: cuff, sleeve, bracer plates and a fold of cloak. */
  buildArm(g, s) {
    const b = new Batch(), I = new Batch(), C = new Batch(), u = { s: 2.4 };
    b.add(cyl(0.050, 0.058, 0.09, 14, 2), M(0, -0.065, 0), [0.30, 0.19, 0.115], u); b.add(torus(0.054, 0.011, 6, 18), M(0, -0.030, 0, PI / 2, 0, 0), [0.20, 0.13, 0.08], u); for (const y of [-0.135, -0.27]) b.add(torus(0.066 + (-y - 0.13) * 0.06, 0.0085, 6, 18), M(0, y, 0, PI / 2, 0, 0), [0.17, 0.10, 0.06], u);
    const sl = cyl(0.058, 0.104, 0.62, 18, 10), p = sl.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), w = 1 + Math.sin(y * 42 + Math.sin(a * 2) * 2) * 0.045 + Math.sin(a * 5 + y * 11) * 0.03; p.setX(i, p.getX(i) * w); p.setZ(i, p.getZ(i) * w); } sl.computeVertexNormals(); C.add(sl, M(0, -0.40, 0), [0.24, 0.20, 0.185], { s: 2.6 });
    for (let i = 0; i < 3; i++) { const h = 0.115, y = -0.150 - i * 0.092, r = 0.069 + i * 0.0085; const pl = new THREE.CylinderGeometry(r, r + 0.009, h, 12, 1, true, -1.15, 2.3); I.add(pl, M(0, y, 0.0, 0.03, s * 0.45, 0), [0.62, 0.63, 0.67], { s: 2 }); const back = new THREE.CylinderGeometry(r - 0.004, r + 0.005, h, 12, 1, true, -1.15, 2.3); I.add(back, M(0, y, 0, 0.03, s * 0.45, 0, -1, 1, 1).multiply(M(0, 0, 0, 0, PI, 0)), [0.2, 0.2, 0.2], { s: 2 }); I.add(torus(r + 0.001, 0.0045, 5, 14, 2.3), M(0, y + h / 2, 0, PI / 2, 0, 0.42 - s * 0.45), [0.78, 0.60, 0.34], { s: 2 }); for (const q of [-0.85, 0.85]) I.add(sph(0.0065, 6, 4), M(Math.sin(q + s * 0.45) * (r + 0.006), y, Math.cos(q + s * 0.45) * (r + 0.006)), GOLD, { s: 2 }); }
    const cl = new THREE.PlaneGeometry(0.46, 0.74, 14, 12), q = cl.attributes.position; for (let i = 0; i < q.count; i++) { const x = q.getX(i) / 0.23, t = 0.5 - q.getY(i) / 0.74, a = x * 1.5; q.setXYZ(i, Math.sin(a) * (0.108 + t * 0.10) + Math.sin(x * 9 + t * 2) * (0.007 + 0.022 * t), -0.40 - t * 0.55 + Math.abs(x) * 0.07 + (hash(Math.round(x * 7) + 9, 3) - 0.3) * 0.085 * Math.max(0, 1 - t * 6), Math.cos(a) * (0.112 + t * 0.10) + Math.cos(x * 13 + t * 3) * (0.007 + 0.024 * t)); } cl.computeVertexNormals(); const cb = new Batch(); cb.add(cl, M(0, 0, 0, 0, s * 0.4, 0), [0.125, 0.030, 0.024], { s: 2.4 }); cb.twoSided();
    this.mesh(b, this.leather, g); this.mesh(I, this.steel, g); this.mesh(C, this.cloth, g); this.mesh(cb, this.cloth, g);
  }
  clear(g) { for (const c of [...g.children]) { c.geometry.dispose(); g.remove(c); } }
  setSword(lv) {
    this.clear(this.sword); this.swordLv = lv; const t = Math.min(lv, 4), L = [0.62, 0.72, 0.78, 0.84, 0.90][t], w = [0.026, 0.027, 0.031, 0.033, 0.037][t], S = new Batch(), BL = new Batch(), B = new Batch(), R = new Batch(), col = [[0.80, 0.72, 0.66], [0.62, 0.65, 0.72], [0.74, 0.77, 0.84], [0.70, 0.78, 0.94], [0.84, 0.80, 0.80]][t], y0 = 0.115;
    const pts = [[-w, 0]]; for (let i = 1; i < 12; i++) { const k = i / 12; pts.push([-w * (1 - k * 0.22) - (t === 0 && hash(i, 4) < 0.45 ? -0.006 * hash(i, 5) : 0), L * 0.86 * k]); } pts.push([-w * 0.72, L * 0.88], [0, L]); for (let i = 11; i > 0; i--) { const k = i / 12; pts.push([w * (1 - k * 0.22) - (t === 0 && hash(i, 7) < 0.45 ? 0.007 * hash(i, 8) : 0), L * 0.86 * k]); } pts.push([w, 0]);
    // diamond section with a real edge: two bevelled faces each side
    for (const f of [1, -1]) { const g = new THREE.BufferGeometry(), v = [], th = 0.0065; const half = pts.slice(0, Math.floor(pts.length / 2) + 1), other = pts.slice(Math.floor(pts.length / 2)).reverse(); const strip = (E, sgn) => { for (let i = 0; i < E.length - 1; i++) { const a = E[i], b = E[i + 1], za = th * f * (1 - a[1] / L * 0.6), zb = th * f * (1 - b[1] / L * 0.6), q = [[a[0], a[1], 0], [0, a[1], za], [0, Math.min(b[1], L), b[1] >= L ? 0 : zb], [b[0], b[1], 0]]; const tri = (x, y, z) => (sgn * f > 0 ? v.push(...x, ...y, ...z) : v.push(...x, ...z, ...y)); tri(q[0], q[1], q[2]); tri(q[0], q[2], q[3]); } }; strip(half, 1); strip(other, -1); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); BL.add(g, M(0, y0, 0), col, { s: 1.7 }); }
    const brass = t >= 2 ? GOLD : t === 1 ? [0.72, 0.74, 0.78] : RUST, gw = [0.085, 0.10, 0.115, 0.125, 0.135][t];
    if (t < 2) S.add(chip(box(gw * 2, 0.024, 0.030, 4, 1, 1), 0.002, 2), M(0, y0 - 0.010, 0), brass, { s: 2 }); else { S.add(tube([[-gw, y0 + 0.030, 0], [-gw * 0.7, y0 - 0.006, 0], [0, y0 - 0.012, 0], [gw * 0.7, y0 - 0.006, 0], [gw, y0 + 0.030, 0]], 0.0125, 16, 7), M(), brass, { s: 2 }); for (const s of [-1, 1]) S.add(sph(0.018, 8, 6), M(s * gw, y0 + 0.034, 0), brass, { s: 2 }); S.add(box(0.045, 0.040, 0.034), M(0, y0 - 0.004, 0), brass, { s: 2 }); }
    B.add(cyl(0.0165, 0.0185, 0.185, 10, 1), M(0, 0.0, 0), [0.24, 0.14, 0.085], { s: 3 }); for (let i = 0; i < 7; i++) B.add(torus(0.0185, 0.0035, 5, 10), M(0, -0.075 + i * 0.026, 0, PI / 2 + 0.25, 0, 0), [0.34, 0.22, 0.13], { s: 3 }); S.add(sph(t >= 2 ? 0.029 : 0.024, 10, 8), M(0, -0.112, 0), brass, { s: 2 });
    if (t >= 2) R.add(ico(0.0115, 1), M(0, y0 - 0.002, 0.020)); if (t >= 3) for (let i = 0; i < 6; i++) for (const f of [-1, 1]) { const y = y0 + 0.08 + i * 0.085; R.add(box(0.0045, 0.040, 0.0016), M(0, y, f * 0.0068, 0, 0, i % 2 ? 0.5 : -0.5)); R.add(box(0.0045, 0.026, 0.0016), M(0.004, y + 0.010, f * 0.0068, 0, 0, i % 2 ? -0.9 : 0.9)); }
    if (t >= 4) for (const f of [-1, 1]) R.add(box(0.0030, L * 0.74, 0.0014), M(0, y0 + L * 0.40, f * 0.0072));
    this.mesh(S, this.steel, this.sword); this.mesh(BL, t ? this.blade : this.steel, this.sword); this.mesh(B, this.leather, this.sword); if (R.count) this.mesh(R, this.runeMat, this.sword); this.bladeA = y0 + 0.05; this.bladeB = y0 + L;
  }
  setTorch(lv) {
    this.clear(this.torch); this.torchLv = lv; const t = Math.min(lv, 4), W = new Batch(), I = new Batch(), C = new Batch(), E = new Batch(), brass = t >= 3 ? GOLD : t >= 1 ? IRON : RUST;
    W.add(uvBox(chip(cyl(0.0215, 0.0175, 0.52, 9, 6), 0.0022, 4, false), 1.4), M(0, 0.06, 0), [1.0, 0.95, 0.9]); W.add(uvBox(chip(cyl(0.012, 0.007, 0.05, 6), 0.002, 5, false), 1.4), M(0.018, 0.16, 0.006, 0, 0, -1), [0.9, 0.9, 0.9]);
    const y = 0.315; C.add(chip(cyl(0.038, 0.030, 0.095, 12, 3), 0.0035, 3, false), M(0, y, 0), [0.26, 0.20, 0.15], { s: 3 }); for (let i = 0; i < 4; i++) C.add(torus(0.036 + (i % 2) * 0.002, 0.0075, 6, 14), M(0, y - 0.034 + i * 0.022, 0, PI / 2 + 0.16 * (i % 2 ? 1 : -1), 0, 0), [0.32, 0.25, 0.18], { s: 3 });
    for (const q of [0.236, 0.254]) I.add(torus(0.0235, 0.0052, 6, 14), M(0, q, 0, PI / 2, 0, 0), brass, { s: 2 });
    if (t >= 1) { const n = t >= 2 ? 8 : 6, r = 0.052 + t * 0.003; for (let i = 0; i < n; i++) { const a = i * TAU / n; I.add(tube([[Math.cos(a) * 0.022, 0.250, Math.sin(a) * 0.022], [Math.cos(a) * r, 0.290, Math.sin(a) * r], [Math.cos(a) * r * 1.02, 0.350, Math.sin(a) * r * 1.02], [Math.cos(a) * r * 1.18, 0.392 + (t >= 3 ? 0.022 : 0), Math.sin(a) * r * 1.18]], 0.0048, 8, 5), M(), brass, { s: 2 }); } for (const [q, k] of [[0.300, 1], [0.352, 1.03]]) I.add(torus(r * k, 0.0050, 6, 20), M(0, q, 0, PI / 2, 0, 0), brass, { s: 2 }); }
    if (t >= 2) { for (const q of [-0.02, 0.15]) I.add(cyl(0.0235, 0.0225, 0.020, 12), M(0, q + 0.06, 0), GOLD, { s: 2 }); I.add(sph(0.026, 10, 8), M(0, -0.205, 0), GOLD, { s: 2 }); }
    for (let i = 0; i < 12; i++) { const a = hash(i, 3) * TAU, r = hash(i, 4) * 0.026; E.add(ico(0.0125, 0), M(Math.cos(a) * r, y + 0.050 + hash(i, 5) * 0.008, Math.sin(a) * r)); }
    this.mesh(W, this.wood, this.torch); this.mesh(C, this.cloth, this.torch); this.mesh(I, this.steel, this.torch); this.mesh(E, this.emberMat, this.torch);
    const a = this.flame.geometry.attributes.iPar; a.setXY(0, 0.205 + t * 0.022, 0.33 + t * 0.040); a.needsUpdate = true; const c = this.flame.geometry.attributes.iTint; c.setXYZ(0, 1, 1 + t * 0.03, 1 + t * 0.22); c.needsUpdate = true;
  }
  buildFlask() {
    const g = lathe([[0, -0.085], [0.045, -0.082], [0.060, -0.045], [0.050, -0.005], [0.022, 0.030], [0.019, 0.070], [0.025, 0.076], [0.025, 0.084], [0.016, 0.084]], 18), b = new Batch(); b.add(g, M(0, 0.01, 0), [0.50, 0.035, 0.030], { s: 2 }); const m = lit({ ...this.mats.grainTex, view: 1, near: 2.7, roughness: 0.45, emissive: new THREE.Color(0.055, 0.003, 0.002), normalScale: 0.2 }); this.mesh(b, m, this.flask);
    const c = new Batch(); c.add(torus(0.024, 0.007, 6, 14), M(0, 0.062, 0, PI / 2, 0, 0), [0.45, 0.30, 0.18], { s: 3 }); this.mesh(c, this.leather, this.flask); const ck = new Batch(); ck.add(cyl(0.016, 0.014, 0.030, 8), M(0, 0.105, 0), [0.62, 0.46, 0.30], { s: 3 }); this.cork = this.mesh(ck, this.leather, this.flask);
  }
  buildTrail() {
    const n = 18, g = new THREE.BufferGeometry(); this.tp = new Float32Array(n * 6); this.ta = new Float32Array(n * 2); g.setAttribute('position', new THREE.BufferAttribute(this.tp, 3)); g.setAttribute('a', new THREE.BufferAttribute(this.ta, 1)); const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) uv[i * 2 + 1] = 1; g.setAttribute('e', new THREE.BufferAttribute(uv, 1)); const ix = []; for (let i = 0; i < n - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(ix);
    this.trail = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(0.95, 0.80, 0.58) } }, vertexShader: 'attribute float a,e; varying float va,ve; void main(){ va=a; ve=e; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float va,ve; uniform vec3 c; void main(){ float k=va*va*(.03+.97*pow(ve,6.)); gl_FragColor=vec4(c*k*.60,1.); }' }));
    this.g.add(this.trail); this.trailPts = []; this.trailN = n; this.trail.visible = false; this.trail.renderOrder = 7;
  }
  to(name, k = 9) { this.pose = name; this.k = k; }
  /** One full slash. Returns timings; `u` is advanced by the caller through setSwing. */
  startSwing(i) { this.swing = { keys: SWINGS[i % SWINGS.length], from: { p: this.cur.r.clone(), q: this.cur.rr.clone() } }; this.trailPts.length = 0; }
  setSwing(stage, u) {
    const s = this.swing; if (!s) return; const [A, B, C] = s.keys;
    if (stage === 0) { const e = smooth(u); this.cur.r.lerpVectors(s.from.p, A.p, e); this.cur.rr.slerpQuaternions(s.from.q, A.q, e); }
    else if (stage === 1) { this.cur.r.lerpVectors(A.p, B.p, u); this.cur.rr.slerpQuaternions(A.q, B.q, u); }
    else { const e = easeOut(u); this.cur.r.lerpVectors(B.p, C.p, e); this.cur.rr.slerpQuaternions(B.q, C.q, e); }
    if (stage > 0) this.trailOn = 1;
  }
  endSwing() { this.swing = null; this.trailOn = 0; }
  kick(v) { this.recoilV += v; }
  update(dt, t, m) {
    // m: {walk 0..1, stepPhase, yawVel, aspect, vel}
    const c = this.cur, T = POSE[this.pose], k = 1 - Math.exp(-this.k * dt);
    if (!this.swing) { c.r.lerp(T.r, k); c.rr.slerp(T.rr, k); } c.l.lerp(T.l, k); c.lr.slerp(T.lr, k);
    this.recoilV += (-this.recoil * 170 - this.recoilV * 17) * dt; this.recoil += this.recoilV * dt;
    this.bobK = damp(this.bobK, m.walk, 9, dt); const s1 = Math.sin(m.stepPhase), c2 = Math.cos(m.stepPhase * 2), br = Math.sin(t * 1.7), b = this.bobK;
    this.sway.x = damp(this.sway.x, clamp(m.yawVel * 0.030, -0.12, 0.12), 12, dt); const fx = clamp((m.aspect - 0.45) / 1.1), ax = lerp(0.36, 1, fx), sz = lerp(0.60, 1, fx), dy = (1 - fx) * -0.10; for (const g of [this.R, this.L, this.fR, this.fL, this.flame]) g.scale.setScalar(sz);
    const wx = s1 * 0.016 * b + this.sway.x, wy = -Math.abs(c2) * 0.014 * b + br * 0.0055, wz = this.recoil;
    this.R.position.set(c.r.x * ax + wx, c.r.y + dy + wy + Math.sin(t * 1.7 + 0.6) * 0.004, c.r.z + wz); this.R.quaternion.copy(c.rr); this.R.rotateZ(-this.sway.x * 1.2 + s1 * 0.018 * b); this.R.rotateX(wz * 1.4 + br * 0.008);
    this.L.position.set(c.l.x * ax + s1 * 0.014 * b + this.sway.x, c.l.y + dy - Math.abs(Math.sin(m.stepPhase)) * 0.012 * b + Math.sin(t * 1.7 + 1.4) * 0.006, c.l.z + wz * 0.8); this.L.quaternion.copy(c.lr); this.L.rotateZ(-this.sway.x * 1.4 + Math.sin(t * 1.1) * 0.012 - s1 * 0.02 * b);
    // forearms reach from the wrist to an elbow that stays just off screen
    for (const [h, f, s] of [[this.R, this.fR, 1], [this.L, this.fL, -1]]) { const e = _v.set(s * (0.66 * ax), -0.98 + h.position.y * 0.28, -0.22 + (h.position.z + 0.74) * 0.5); f.position.copy(h.position).add(_w.set(s * 0.024 * sz, -0.048 * sz, 0.030 * sz).applyQuaternion(h.quaternion)); f.quaternion.setFromUnitVectors(_d, e.sub(f.position).normalize()); }
    // flame rides the torch head and trails behind movement
    this.flamePos.set(0, 0.362 * sz, 0).applyQuaternion(this.L.quaternion).add(this.L.position); this.flame.position.copy(this.flamePos); const lean = this.flameMat.uniforms.uLean.value; lean.x = damp(lean.x, clamp(m.yawVel * 0.10, -0.5, 0.5), 8, dt); lean.y = damp(lean.y, -m.walk * 0.10, 5, dt);
    this.updateTrail(dt);
  }
  updateTrail(dt) {
    for (const p of this.trailPts) p.a -= dt * 4.6; while (this.trailPts.length && this.trailPts[0].a <= 0) this.trailPts.shift();
    if (this.trailOn) { const A = V(0, this.bladeA, 0).applyQuaternion(this.R.quaternion).add(this.R.position), B = V(0, this.bladeB, 0).applyQuaternion(this.R.quaternion).add(this.R.position); const l = this.trailPts[this.trailPts.length - 1]; if (!l || l.B.distanceTo(B) > 0.03) { // fill gaps so the arc stays smooth at low frame rates
      if (l) { const n = Math.min(4, Math.floor(l.B.distanceTo(B) / 0.14)); for (let i = 1; i <= n; i++) { const u = i / (n + 1), mb = l.B.clone().lerp(B, u), len = lerp(l.B.length(), B.length(), u); this.trailPts.push({ A: l.A.clone().lerp(A, u), B: mb.setLength(len), a: lerp(l.a, 1, u) }); } } this.trailPts.push({ A, B, a: 1 }); } while (this.trailPts.length > this.trailN) this.trailPts.shift(); }
    const n = this.trailPts.length; this.trail.visible = n > 1; if (n < 2) return; for (let i = 0; i < this.trailN; i++) { const p = this.trailPts[Math.min(i, n - 1)]; this.tp.set([p.A.x, p.A.y, p.A.z, p.B.x, p.B.y, p.B.z], i * 6); this.ta[i * 2] = this.ta[i * 2 + 1] = Math.max(0, p.a); } this.trail.geometry.attributes.position.needsUpdate = true; this.trail.geometry.attributes.a.needsUpdate = true;
  }
}
const _v = V(0, 0, 0), _w = V(0, 0, 0), _d = V(0, -1, 0);
function viewDepth(m) { m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n gl_Position.z = gl_Position.z * .08 - gl_Position.w * .92;'); }; m.customProgramCacheKey = () => 'viewglow'; }
