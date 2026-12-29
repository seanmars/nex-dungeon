import * as THREE from 'three';
import { Batch, M, merge, box, cyl, sph, ico, torus, tube, lathe, sculpt, boneGeo, chip } from './geo.js';
import { PI, TAU, clamp, lerp, smooth, damp, hash } from './util.js';
import { skullGeo, jawGeo, BONE, BONE_D, IRON, RUST, GOLD } from './parts.js';
import { lit, glow, TIME } from './materials.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);

/** Two-bone IK. upper/lower hang along -Y from their origins; returns the clamped end point. */
function ik(upper, lower, S, T, L1, L2, pole) {
  _a.copy(T).sub(S); let d = clamp(_a.length(), Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.002); _a.normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a)).normalize();
  _c.copy(S).addScaledVector(_a, a).addScaledVector(_b, h); _d.copy(S).addScaledVector(_a, d);
  upper.position.copy(S); upper.quaternion.setFromUnitVectors(DOWN, _e.copy(_c).sub(S).normalize());
  lower.position.copy(_c); lower.quaternion.setFromUnitVectors(DOWN, _e.copy(_d).sub(_c).normalize());
  return _d;
}

/** A pose is a dictionary of number arrays; everything blends linearly. */
class PoseMixer {
  constructor(base) { this.cur = {}; for (const k in base) this.cur[k] = base[k].slice(); this.base = base; this.from = this.cur; this.to = this.cur; this.t = 1; this.dur = 1; this.ease = smooth; }
  set(p, dur, ease = smooth) { this.from = {}; for (const k in this.cur) this.from[k] = this.cur[k].slice(); this.to = p; this.t = 0; this.dur = Math.max(dur, 0.001); this.ease = ease; }
  update(dt) {
    if (this.t >= 1) return; this.t = Math.min(1, this.t + dt / this.dur); const e = this.ease(this.t);
    for (const k in this.cur) { const a = this.from[k], b = this.to[k] || this.base[k], c = this.cur[k]; for (let i = 0; i < c.length; i++) c[i] = lerp(a[i], b[i], e); }
  }
}

const GEO = {};
const cached = (k, f) => (GEO[k] ||= f());

export class MonsterFactory {
  constructor(mats) { this.m = mats; }
  make(type, pal) {
    const o = type === 'rat' ? new Rat(this.m, pal) : type === 'slime' || type === 'slimelet' ? new Slime(this.m, pal, type === 'slimelet') : new Skeleton(this.m, pal, type === 'boss');
    o.group.traverse(c => { if (c.isMesh && c.castShadow !== false) { c.castShadow = !c.userData.noShadow; c.receiveShadow = true; } });
    return o;
  }
}

class Body {
  constructor(mats, pal) {
    this.mats = mats; this.pal = pal; this.group = new THREE.Group(); this.root = new THREE.Group(); this.group.add(this.root);
    this.share = { uFlash: { value: 0 }, uHeat: { value: 0 } }; this.flash = 0; this.heat = 0; this.kick = 0; this.kickV = 0; this.walk = 0; this.phase = Math.random() * TAU; this.intent = null; this.alertK = 0; this.mlist = [];
    this.scale = 1;
  }
  lit(o) { const m = lit({ rim: 0.16, rimColor: this.pal.sky, share: this.share, ...o }); this.mlist.push(m); return m; }
  glow(c, k) { const m = glow(c, k); this.mlist.push(m); return m; }
  mesh(g, m, parent, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; }
  hit(k = 1) { this.flash = 1; this.kickV = 7 * k; }
  burn() { this.heat = 1; this.kickV = 5; }
  base(dt) {
    this.flash = Math.max(0, this.flash - dt * 7.5); this.heat = Math.max(0, this.heat - dt * 1.4); this.share.uFlash.value = this.flash > 0.4 ? 0.80 : this.flash * 1.4; this.share.uHeat.value = this.heat * this.heat;
    this.kickV += (-this.kick * 130 - this.kickV * 15) * dt; this.kick += this.kickV * dt; this.alertK = Math.max(0, this.alertK - dt * 1.6);
  }
  setIntent(i, dur = 0.26) { this.intent = i; this.pose(i || 'idle', dur); }
  dispose() { for (const m of this.mlist) m.dispose(); }
}

// ---------------------------------------------------------------------------
// Skeleton warrior, and the Warden built on the same rig
// ---------------------------------------------------------------------------
const SK = {
  idle: { hips: [0, 0.90, 0, 0.04, 0.12, 0], chest: [0.14, 0.10, 0], head: [-0.14, -0.2, 0], jaw: [0.06], hr: [-0.34, 0.02, 0.30], wr: [0.42, 0, 0.18], hl: [0.30, 0.10, 0.30], wl: [0.05, 0.25, 0], fl: [0.15, 0, 0.12], fr: [-0.16, 0, -0.12] },
  STRIKE: { hips: [0, 0.86, 0.02, 0.06, -0.35, 0], chest: [0.10, -0.40, 0.04], head: [-0.10, 0.72, 0], jaw: [0.30], hr: [-0.46, 0.60, -0.10], wr: [-0.62, 0, 0.62], hl: [0.46, -0.06, 0.20], wl: [0.0, 1.0, -0.15], fl: [0.18, 0, 0.26], fr: [-0.20, 0, -0.26] },
  strikeHit: { hips: [0, 0.80, 0.42, 0.18, 0.35, 0], chest: [0.36, 0.50, 0], head: [-0.35, -0.7, 0], jaw: [0.45], hr: [0.02, 0.18, 0.56], wr: [1.65, 0, -0.55], hl: [0.36, 0.05, 0.02], wl: [0, 0.6, 0], fl: [0.18, 0, 0.46], fr: [-0.20, 0, -0.30] },
  HEAVY: { hips: [0, 0.88, -0.10, -0.10, 0, 0], chest: [-0.26, 0, 0], head: [0.28, 0, 0], jaw: [0.50], hr: [-0.10, 0.90, 0.02], wr: [-0.42, 0, 0.10], hl: [0.44, 0.28, 0.16], wl: [-0.2, 0.9, -0.3], fl: [0.20, 0, 0.16], fr: [-0.22, 0, -0.22] },
  heavyHit: { hips: [0, 0.72, 0.46, 0.35, 0, 0], chest: [0.62, 0.05, 0], head: [-0.75, 0, 0], jaw: [0.55], hr: [-0.04, 0.02, 0.56], wr: [1.75, 0, 0], hl: [0.36, 0.0, 0.1], wl: [0, 0.8, 0], fl: [0.20, 0, 0.55], fr: [-0.22, 0, -0.26] },
  GUARD: { hips: [0, 0.74, 0.02, 0.12, 0.32, 0], chest: [0.24, 0.10, 0], head: [-0.26, -0.40, 0], jaw: [0], hr: [-0.40, 0.08, 0.02], wr: [0.95, 0, 0.25], hl: [0.03, 0.22, 0.44], wl: [-0.12, -0.30, 0], fl: [0.19, 0, 0.22], fr: [-0.22, 0, -0.18] },
  OPEN: { hips: [0, 0.80, -0.04, 0.22, 0, 0.05], chest: [0.50, 0.08, 0.06], head: [0.30, 0.15, 0.15], jaw: [0.40], hr: [-0.28, -0.16, 0.28], wr: [2.55, 0, 0.2], hl: [0.32, -0.18, 0.16], wl: [0.5, 0.9, 0.3], fl: [0.18, 0, 0.12], fr: [-0.20, 0, -0.08] },
  STAGGER: { hips: [0.02, 0.76, -0.26, -0.18, 0.15, -0.08], chest: [-0.32, 0.25, -0.12], head: [-0.42, 0.2, 0.35], jaw: [0.55], hr: [-0.58, 0.22, -0.06], wr: [0.35, 0, 1.45], hl: [0.60, 0.30, -0.04], wl: [-0.3, 1.2, -0.3], fl: [0.22, 0, 0.24], fr: [-0.24, 0, -0.34] },
  windup: { hips: [0, 0.94, -0.18, -0.16, 0, 0], chest: [-0.36, 0, 0], head: [0.36, 0, 0], jaw: [0.6], hr: [-0.10, 0.94, -0.10], wr: [-0.85, 0, 0.10], hl: [0.46, 0.30, 0.10], wl: [-0.2, 0.9, -0.3], fl: [0.20, 0, 0.16], fr: [-0.22, 0, -0.26] },
  cock: { hips: [0, 0.86, -0.08, 0.02, -0.5, 0], chest: [0.02, -0.55, 0.04], head: [-0.05, 0.95, 0], jaw: [0.36], hr: [-0.46, 0.64, -0.20], wr: [-0.95, 0, 0.7], hl: [0.46, -0.06, 0.18], wl: [0.0, 1.0, -0.15], fl: [0.18, 0, 0.22], fr: [-0.20, 0, -0.30] },
};

// The Warden swings a two-handed maul, so its raised poses carry the head out to the side where it reads.
const WARDEN = { ...SK,
  STRIKE: { ...SK.STRIKE, hr: [-0.50, 0.34, 0.06], wr: [-0.25, 0, 0.92], hl: [0.44, -0.02, 0.18] }, cock: { ...SK.cock, hr: [-0.52, 0.42, -0.04], wr: [-0.40, 0, 1.15] },
  HEAVY: { ...SK.HEAVY, hr: [0.02, 0.78, 0.12], wr: [-0.10, 0, 1.18], hl: [0.46, 0.10, 0.14], wl: [-0.1, 1.0, -0.2] }, windup: { ...SK.windup, hr: [0.06, 0.82, 0.02], wr: [-0.35, 0, 1.32], hl: [0.46, 0.12, 0.10], wl: [-0.1, 1.0, -0.2] },
  idle: { ...SK.idle, hr: [-0.40, 0.02, 0.24], wr: [0.10, 0, 0.42], hl: [0.36, 0.04, 0.28], wl: [0.05, 0.5, 0] }, GUARD: { ...SK.GUARD, hr: [-0.46, 0.04, -0.06], wr: [-0.70, 0, 0.62], hl: [0.05, 0.10, 0.44] },
};

class Skeleton extends Body {
  constructor(mats, pal, boss) {
    super(mats, pal); this.boss = boss; this.type = boss ? 'boss' : 'skeleton'; this.scale = boss ? 1.62 : 1; this.root.scale.set(boss ? 1.98 : 1, this.scale, boss ? 1.85 : 1);
    const bone = this.lit({ ...mats.grainTex, normalScale: 0.9 }), iron = this.lit({ ...mats.steelTex, metalness: 0.6, normalScale: 0.5 }), J = this.j = {};
    const jt = (n, p, x = 0, y = 0, z = 0) => { const o = new THREE.Group(); o.position.set(x, y, z); p.add(o); return (J[n] = o); };
    jt('hips', this.root); jt('chest', J.hips, 0, 0.15, 0); jt('neck', J.chest, 0, 0.45, 0.02); jt('jaw', J.neck, 0, 0.055, 0.02);
    for (const s of ['R', 'L']) { jt('ua' + s, J.chest); jt('fa' + s, J.chest); jt('th' + s, this.root); jt('sh' + s, this.root); jt('ft' + s, this.root); }
    jt('wep', J.chest); jt('shd', J.chest);
    const col = boss ? [0.74, 0.66, 0.52] : BONE, u = { s: 2 };
    this.mesh(cached('sk_pelvis' + boss, () => { const b = new Batch(); for (const s of [-1, 1]) { b.add(torus(0.075, 0.026, 6, 12, PI * 1.3), M(s * 0.066, -0.01, 0, 0.3, s * 0.8, s * 0.5, 1, 1.15, 0.8), col, u); b.add(box(0.05, 0.09, 0.03), M(s * 0.10, 0.045, -0.02, 0, s * 0.6, s * 0.2), col, u); } b.add(box(0.055, 0.12, 0.05), M(0, 0.02, -0.05), col, u); for (let i = 0; i < 4; i++) b.add(cyl(0.028, 0.032, 0.036, 7), M(0, 0.06 + i * 0.046, -0.035), col, u); return b.build(); }), bone, J.hips);
    this.mesh(cached('sk_chest' + boss, () => {
      const b = new Batch(); for (let i = 0; i < 8; i++) b.add(cyl(0.026, 0.031, 0.040, 7), M(0, 0.03 + i * 0.052, -0.055 - Math.sin(i / 7 * PI) * 0.02), col, u);
      for (let i = 0; i < 6; i++) { const y = 0.36 - i * 0.052, w = [0.115, 0.145, 0.162, 0.168, 0.160, 0.140][i], dz = [0.075, 0.105, 0.118, 0.120, 0.104, 0.080][i], front = i < 5; for (const s of [-1, 1]) b.add(tube([[s * 0.02, y + 0.035, -0.065], [s * w * 0.72, y + 0.04, -0.075], [s * w, y + 0.005, 0.0], [s * w * 0.80, y - 0.035, dz * 0.75], front ? [s * 0.028, y - 0.045, dz] : [s * w * 0.52, y - 0.05, dz * 0.92]], 0.0125, 12, 5), M(), col, u); }
      b.add(box(0.044, 0.23, 0.020), M(0, 0.215, 0.112, 0.12, 0, 0), col, u);
      for (const s of [-1, 1]) { b.add(tube([[s * 0.02, 0.365, 0.075], [s * 0.10, 0.392, 0.055], [s * 0.195, 0.385, -0.01]], 0.013, 8, 5), M(), col, u); b.add(chip(box(0.10, 0.13, 0.016, 2, 2, 1), 0.006, s + 2), M(s * 0.115, 0.29, -0.095, 0.1, s * 0.25, s * 0.15), col, u); b.add(sph(0.034, 8, 6), M(s * 0.205, 0.365, -0.012), col, u); }
      for (let i = 0; i < 3; i++) b.add(cyl(0.024, 0.026, 0.030, 7), M(0, 0.41 + i * 0.035, -0.03 + i * 0.012), col, u);
      return b.build();
    }), bone, J.chest);
    this.mesh(skullGeo(), bone, J.neck, 0, 0.02, 0); this.mesh(jawGeo(), bone, J.jaw);
    if (boss) bone.color.setRGB(0.86, 0.80, 0.74);
    const ua = cached('sk_ua' + boss, () => merge([[boneGeo(0.29, 0.019), M(), col, u]])), fa = cached('sk_fa' + boss, () => merge([[boneGeo(0.265, 0.013), M(-0.013, 0, 0), col, u], [boneGeo(0.255, 0.011), M(0.015, 0, 0.004), col, u], [box(0.055, 0.06, 0.028), M(0, -0.285, 0.004), col, u]])), th = cached('sk_th' + boss, () => merge([[boneGeo(0.41, 0.023), M(), col, u]])), sh = cached('sk_sh' + boss, () => merge([[boneGeo(0.40, 0.018), M(-0.006, 0, 0.008), col, u], [boneGeo(0.38, 0.010), M(0.024, 0, -0.012), col, u], [sph(0.032, 7, 5), M(0, 0, 0.03), col, u]]));
    const ft = cached('sk_ft' + boss, () => { const b = new Batch(); b.add(sph(0.034, 7, 5), M(0, 0.045, -0.035), col, u); for (let i = 0; i < 4; i++) b.add(boneGeo(0.155, 0.0085, 5), M(-0.032 + i * 0.021, 0.048, 0.0, -PI / 2 + 0.24, (i - 1.5) * 0.06, 0), col, u); return b.build(); });
    for (const s of ['R', 'L']) { this.mesh(ua, bone, J['ua' + s]); this.mesh(fa, bone, J['fa' + s]); this.mesh(th, bone, J['th' + s]); this.mesh(sh, bone, J['sh' + s]); this.mesh(ft, bone, J['ft' + s]); }
    const hand = cached('sk_hand' + boss, () => { const b = new Batch(); for (let i = 0; i < 4; i++) b.add(torus(0.028, 0.0085, 5, 9, PI * 1.5), M(0, -0.032 + i * 0.021, 0, PI / 2, 0, i * 0.2), col, u); b.add(box(0.045, 0.085, 0.022), M(0, 0, -0.034), col, u); return b.build(); });
    this.mesh(hand, bone, J.wep); this.mesh(hand, bone, J.shd, 0, 0, -0.045);
    // eyes
    this.eyeMat = this.glow('#ffffff', 1); for (const s of [-1, 1]) { const e = this.mesh(cached('eye', () => ico(1, 1)), this.eyeMat, J.neck, s * 0.051, 0.127, boss ? 0.150 : 0.119); e.scale.set(boss ? 0.030 : 0.0185, boss ? 0.0125 : 0.0185, 0.014); if (boss) e.rotation.z = s * 0.32; e.userData.noShadow = true; }
    if (!boss) this.dress(bone, iron); else this.armour(bone, iron);
    this.mix = new PoseMixer(SK.idle); this.idleName = 'idle';
    this.vS = { R: new THREE.Vector3(-0.205, 0.365, -0.012), L: new THREE.Vector3(0.205, 0.365, -0.012) }; this.pole = { R: new THREE.Vector3(-0.8, -0.5, -0.6), L: new THREE.Vector3(0.8, -0.5, -0.6), K: new THREE.Vector3(0, 0, 1) }; this.T = new THREE.Vector3(); this.H = new THREE.Vector3();
  }
  dress(bone, iron) {
    const v = Math.floor(Math.random() * 3), J = this.j;
    this.mesh(cached('sk_rag', () => { const g = new THREE.CylinderGeometry(0.135, 0.20, 0.36, 18, 5, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), t = 0.5 - p.getY(i) / 0.36; if (t > 0.3) p.setY(i, p.getY(i) - hash(Math.round(a * 9), 3) * 0.16 * t + 0.05); const w = 1 + Math.sin(a * 7) * 0.10 * t; p.setX(i, p.getX(i) * w); p.setZ(i, p.getZ(i) * w * 0.8); } g.computeVertexNormals(); const b = new Batch(); b.add(g, M(0, -0.13, 0), [0.30, 0.22, 0.17], { s: 2 }); b.twoSided(); b.add(torus(0.142, 0.022, 6, 18), M(0, 0.045, 0, PI / 2, 0, 0, 1, 0.82, 1), [0.34, 0.20, 0.11], { s: 2 }); b.add(box(0.075, 0.065, 0.02), M(0, 0.045, 0.125), [0.8, 0.6, 0.32], { s: 2 }); return b.build(); }), bone, J.hips);
    this.mesh(cached('sk_strap', () => { const b = new Batch(); b.add(tube([[-0.15, 0.40, -0.06], [-0.12, 0.38, 0.09], [0.0, 0.22, 0.155], [0.14, 0.06, 0.12], [0.16, 0.0, 0.0]], 0.017, 16, 5), M(), [0.34, 0.20, 0.11], { s: 2 }); return b.build(); }), bone, J.chest);
    if (v !== 1) this.mesh(cached('sk_helm', () => { const b = new Batch(); b.add(new THREE.SphereGeometry(0.158, 18, 8, 0, TAU, 0, PI * 0.46), M(0, 0.128, -0.006, -0.06, 0, 0, 1, 1.05, 1.1), RUST, { s: 1.6 }); b.add(torus(0.158, 0.013, 5, 20), M(0, 0.146, -0.004, PI / 2 - 0.06, 0, 0, 1, 1.1, 1), IRON, { s: 2 }); b.add(box(0.024, 0.115, 0.013), M(0, 0.115, 0.172, -0.08, 0, 0), IRON, { s: 2 }); b.add(cyl(0.001, 0.016, 0.08, 6), M(0, 0.325, 0), IRON, { s: 2 }); return b.build(); }), iron, J.neck);
    if (v !== 0) this.mesh(cached('sk_paul', () => { const b = new Batch(); b.add(new THREE.SphereGeometry(0.105, 12, 6, 0, TAU, 0, PI * 0.5), M(-0.225, 0.345, -0.01, 0, 0, 0.5, 1, 0.9, 1.1), RUST, { s: 1.8 }); b.add(torus(0.105, 0.010, 5, 16), M(-0.225, 0.345, -0.01, PI / 2, 0.5, 0, 1, 1.1, 1), IRON, { s: 2 }); return b.build(); }), iron, J.chest);
    this.mesh(cached('sk_sword', () => { const b = new Batch(), sh = new THREE.Shape(); sh.moveTo(-0.030, 0); sh.lineTo(-0.031, 0.26); sh.lineTo(-0.024, 0.30); sh.lineTo(-0.030, 0.36); sh.lineTo(-0.027, 0.70); sh.lineTo(0, 0.82); sh.lineTo(0.027, 0.71); sh.lineTo(0.028, 0.52); sh.lineTo(0.021, 0.48); sh.lineTo(0.030, 0.43); sh.lineTo(0.031, 0); b.add(new THREE.ExtrudeGeometry(sh, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 1 }), M(0, 0.075, -0.0035), [1.05, 0.98, 0.92], { s: 1.5 }); b.add(box(0.20, 0.026, 0.034), M(0, 0.064, 0), RUST, { s: 2 }); b.add(cyl(0.015, 0.017, 0.15, 7), M(0, -0.018, 0), [0.35, 0.22, 0.13], { s: 2 }); b.add(sph(0.027, 8, 6), M(0, -0.10, 0), RUST, { s: 2 }); return b.build(); }), iron, J.wep);
    this.mesh(cached('sk_shieldW', () => { const b = new Batch(), R = 0.335; for (let i = 0; i < 6; i++) { const x = (i - 2.5) * R / 3, h = Math.sqrt(R * R - Math.min(Math.abs(x) + R / 6, R * 0.985) ** 2) * 2 + 0.05, t = 0.75 + hash(i, 3) * 0.4; b.add(box(R / 3 - 0.008, h, 0.026), M(x, 0, 0.012 - (x / R) ** 2 * 0.05), [0.26 * t, 0.155 * t, 0.080 * t], { s: 2.4, ox: i * 0.3 }); } return b.build(); }), bone, J.shd);
    this.mesh(cached('sk_shieldI', () => { const b = new Batch(), R = 0.335; b.add(torus(R, 0.019, 6, 26), M(0, 0, -0.002), IRON, { s: 1.6 }); b.add(new THREE.SphereGeometry(0.082, 14, 7, 0, TAU, 0, PI / 2), M(0, 0, 0.018, PI / 2, 0, 0, 1, 0.75, 1), RUST, { s: 1.8 }); b.add(torus(0.088, 0.010, 5, 16), M(0, 0, 0.026), IRON, { s: 2 }); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; b.add(sph(0.014, 6, 4), M(Math.cos(a) * R * 0.94, Math.sin(a) * R * 0.94, 0.016), IRON, { s: 2 }); } b.add(box(0.046, R * 1.9, 0.010), M(0, 0, 0.028), RUST, { s: 1.6 }); return b.build(); }), iron, J.shd);
  }
  armour(bone, iron) {
    const J = this.j; const dark = [0.25, 0.25, 0.285], trim = [0.52, 0.34, 0.14];
    this.mesh(cached('bs_cuir', () => {
      const b = new Batch(); const g = lathe([[0.150, -0.02], [0.175, 0.06], [0.205, 0.18], [0.225, 0.29], [0.205, 0.37], [0.13, 0.42], [0.10, 0.44]], 22), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * 0.80 + (p.getZ(i) > 0 ? 0.012 : 0)); g.computeVertexNormals(); b.add(g, M(), dark, { s: 1.5 });
      b.add(torus(0.158, 0.013, 5, 22), M(0, -0.01, 0, PI / 2, 0, 0, 1, 0.82, 1), trim, { s: 2 }); b.add(box(0.026, 0.40, 0.02), M(0, 0.19, 0.178, -0.06, 0, 0), trim, { s: 2 }); b.add(torus(0.115, 0.014, 5, 20), M(0, 0.425, 0, PI / 2, 0, 0, 1, 0.85, 1), trim, { s: 2 });
      for (const s of [-1, 1]) { for (let k = 0; k < 3; k++) b.add(new THREE.SphereGeometry(0.150 - k * 0.012, 14, 6, 0, TAU, 0, PI * 0.5), M(s * (0.245 + k * 0.030), 0.385 - k * 0.062, -0.01, 0, 0, -s * (0.45 + k * 0.2), 1, 0.85, 1.08), k ? dark : [0.48, 0.48, 0.52], { s: 1.5 }); for (let k = 0; k < 3; k++) b.add(cyl(0.001, 0.024, 0.15, 6), M(s * (0.20 + k * 0.065), 0.52 - k * 0.028, -0.02, 0, 0, -s * (0.1 + k * 0.45)), BONE_D, { s: 2 }); b.add(torus(0.148, 0.011, 5, 18), M(s * 0.245, 0.385, -0.01, PI / 2, -s * 0.45, 0, 1, 1.08, 1), trim, { s: 2 }); }
      return b.build();
    }), iron, J.chest);
    this.mesh(cached('bs_vent', () => { const b = new Batch(); for (let i = 0; i < 3; i++) for (const s of [-1, 1]) b.add(box(0.075, 0.012, 0.01), M(s * 0.085, 0.27 - i * 0.045, 0.168 - i * 0.008, 0, s * 0.45, s * 0.3)); return b.build(); }), this.ventMat = this.glow('#ff4a10', 3.2), J.chest).userData.noShadow = true;
    this.mesh(cached('bs_fauld', () => { const b = new Batch(); for (let i = 0; i < 9; i++) { const a = i * TAU / 9 + 0.35; b.add(chip(box(0.115, 0.27, 0.018, 1, 2, 1), 0.005, i), M(Math.sin(a) * 0.185, -0.10, Math.cos(a) * 0.155, 0, a, 0), dark, { s: 1.5 }); } b.add(torus(0.165, 0.026, 6, 20), M(0, 0.045, 0, PI / 2, 0, 0, 1, 0.85, 1), [0.42, 0.26, 0.14], { s: 2 }); b.add(skullGeo(), M(0, -0.015, 0.145, 0, 0, 0, 0.5), trim, { s: 3 }); return b.build(); }), iron, J.hips);
    this.mesh(cached('bs_cloth', () => { const g = new THREE.PlaneGeometry(0.60, 1.10, 14, 12), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 0.3, t = 0.5 - p.getY(i) / 1.1; p.setXYZ(i, p.getX(i) * (0.75 + t * 0.7), 0.40 - t * (1.22 - hash(Math.round(x * 7) + 9, 5) * 0.26), -0.16 - t * 0.20 + Math.sin(x * 6) * 0.035 * t + x * x * 0.05); } g.computeVertexNormals(); const b = new Batch(); b.add(g, M(), [0.115, 0.022, 0.018], { s: 2 }); b.twoSided(); const f = new THREE.PlaneGeometry(0.17, 0.50, 5, 6), q = f.attributes.position; for (let i = 0; i < q.count; i++) { const t = 0.5 - q.getY(i) / 0.5; q.setXYZ(i, q.getX(i), -0.10 - t * (0.52 - hash(Math.round(q.getX(i) * 40), 8) * 0.12), 0.19 + t * 0.03); } f.computeVertexNormals(); b.add(f, M(), [0.115, 0.022, 0.018], { s: 2 }); return b.build(); }), bone, J.chest);
    this.mesh(cached('bs_helm', () => {
      const b = new Batch(); b.add(new THREE.SphereGeometry(0.172, 20, 9, 0, TAU, 0, PI * 0.52), M(0, 0.118, -0.008, -0.04, 0, 0, 1, 1.12, 1.12), dark, { s: 1.6 }); b.add(torus(0.174, 0.016, 6, 22), M(0, 0.150, -0.006, PI / 2 - 0.04, 0, 0, 1, 1.12, 1), trim, { s: 2 });
      for (const s of [-1, 1]) { b.add(chip(box(0.075, 0.17, 0.024, 1, 2, 1), 0.004, s + 3), M(s * 0.112, 0.045, 0.112, 0, s * 0.85, 0), dark, { s: 1.6 }); const pts = [[s * 0.14, 0.20, 0], [s * 0.25, 0.24, 0.03], [s * 0.32, 0.36, 0.05], [s * 0.29, 0.50, 0.09]]; const h = tube(pts, 0.036, 14, 8), P = h.attributes.position, crv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))); for (let i = 0; i < P.count; i++) { const k = Math.floor(i / 9) / 14, c = crv.getPointAt(k), f = 1 - k * 0.92; P.setXYZ(i, c.x + (P.getX(i) - c.x) * f, c.y + (P.getY(i) - c.y) * f, c.z + (P.getZ(i) - c.z) * f); } h.computeVertexNormals(); b.add(h, M(), [0.62, 0.54, 0.42], { s: 2 }); }
      b.add(box(0.030, 0.15, 0.018), M(0, 0.115, 0.190, -0.05, 0, 0), trim, { s: 2 }); b.add(sph(0.128, 14, 10), M(0, 0.098, 0.030, 0, 0, 0, 0.98, 0.66, 0.98), [0.012, 0.010, 0.010]); return b.build();
    }), iron, J.neck);
    for (const s of ['R', 'L']) { this.mesh(cached('bs_vamb', () => merge([[cyl(0.056, 0.042, 0.20, 10, 1), M(0, -0.13, 0), dark, { s: 1.6 }], [torus(0.056, 0.008, 5, 12), M(0, -0.035, 0, PI / 2, 0, 0), trim, { s: 2 }]])), iron, J['fa' + s]); this.mesh(cached('bs_greave', () => merge([[cyl(0.066, 0.048, 0.30, 10, 1), M(0, -0.20, 0.006), dark, { s: 1.6 }], [sph(0.056, 8, 6), M(0, -0.01, 0.028), dark, { s: 2 }]])), iron, J['sh' + s]); }
    this.mesh(cached('bs_maul', () => { const b = new Batch(); b.add(cyl(0.019, 0.022, 1.02, 8), M(0, 0.28, 0), [0.42, 0.28, 0.17], { s: 2 }); b.add(chip(box(0.21, 0.20, 0.36, 2, 2, 3), 0.007, 4), M(0, 0.80, 0), [0.62, 0.62, 0.66], { s: 1.4 }); for (const s of [-1, 1]) { b.add(box(0.24, 0.23, 0.045), M(0, 0.80, s * 0.155), dark, { s: 1.6 }); b.add(cyl(0.001, 0.045, 0.10, 4), M(0, 0.80, s * 0.23, s * PI / 2, 0, 0), IRON, { s: 2 }); } b.add(cyl(0.001, 0.034, 0.14, 6), M(0, 0.97, 0), IRON, { s: 2 }); b.add(torus(0.026, 0.009, 5, 10), M(0, 0.10, 0, PI / 2, 0, 0), trim, { s: 2 }); b.add(sph(0.032, 8, 6), M(0, -0.24, 0), trim, { s: 2 }); return b.build(); }), iron, J.wep);
    this.mesh(cached('bs_tower', () => { const g = new THREE.BoxGeometry(0.52, 0.82, 0.030, 8, 8, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 0.26, y = p.getY(i) / 0.41; p.setZ(i, p.getZ(i) - x * x * 0.055); if (y < 0) p.setX(i, p.getX(i) * (1 - y * y * 0.42)); } g.computeVertexNormals(); const b = new Batch(); b.add(g, M(), dark, { s: 1.4 }); b.add(box(0.040, 0.80, 0.022), M(0, 0, 0.018), trim, { s: 2 }); b.add(box(0.50, 0.036, 0.02), M(0, 0.37, 0.0), trim, { s: 2 }); b.add(skullGeo(), M(0, 0.02, 0.012, 0, 0, 0, 0.95, 0.95, 0.62), [0.70, 0.62, 0.48], { s: 2 }); for (const s of [-1, 1]) for (const y of [-0.12, 0.22]) b.add(cyl(0.001, 0.030, 0.10, 5), M(s * 0.18, y, 0.03, PI / 2, 0, 0), IRON, { s: 2 }); return b.build(); }), iron, J.shd);
  }
  pose(n, dur, ease) { const set = this.boss ? WARDEN : SK; this.mix.set(set[n] || set.idle, dur, ease); this.poseName = n; }
  update(dt, t) {
    this.base(dt); this.mix.update(dt); const p = this.mix.cur, J = this.j, br = Math.sin(t * (this.boss ? 1.5 : 2.1) + this.phase), tense = this.poseName === 'HEAVY' || this.poseName === 'windup' ? Math.sin(t * 38) * 0.008 : 0, wob = this.poseName === 'STAGGER' ? Math.sin(t * 5) * 0.09 : 0, k = this.kick, w = this.walk, wp = this.walkPhase || 0;
    J.hips.position.set(p.hips[0], p.hips[1] + br * 0.010 + Math.abs(Math.sin(wp)) * 0.03 * w, p.hips[2] - k * 0.35); J.hips.rotation.set(p.hips[3] - k * 0.3, p.hips[4] + Math.sin(wp) * 0.12 * w, p.hips[5] + wob);
    J.chest.rotation.set(p.chest[0] + br * 0.025 - k * 0.6, p.chest[1] - Math.sin(wp) * 0.2 * w, p.chest[2] - wob * 0.6); J.neck.rotation.set(p.head[0] - br * 0.02 + k * 0.5 - this.alertK * 0.2, p.head[1] + Math.sin(t * 0.7 + this.phase) * 0.05, p.head[2] + wob + tense * 2); J.jaw.rotation.x = p.jaw[0] + Math.max(0, br) * 0.05 + this.alertK * 0.5;
    this.arm('R', 'wep', p.hr, p.wr, br, tense); this.arm('L', 'shd', p.hl, p.wl, br, 0); this.leg('R', p.fr, wp + PI, w); this.leg('L', p.fl, wp, w);
    const fl = 0.85 + 0.15 * Math.sin(t * 9 + this.phase) + this.alertK; this.eyeMat.color.setRGB(this.boss ? 4.2 * fl : 3.2 * fl, (this.boss ? 0.17 : 0.42) * fl, (this.boss ? 0.012 : 0.03) * fl); if (this.ventMat) this.ventMat.color.setRGB(2.2 * (0.7 + 0.3 * br) + (this.rage || 0) * 2, 0.22 + (this.rage || 0) * 0.25, 0.015);
  }
  arm(s, wn, h, r, br, tense) { const J = this.j; this.T.set(h[0] + tense, h[1] + br * 0.010 + tense, h[2]); const e = ik(J['ua' + s], J['fa' + s], this.vS[s], this.T, 0.29, 0.29, this.pole[s]), W = J[wn]; W.position.copy(e); if (wn === 'shd') W.position.z += 0.05; W.rotation.set(r[0] + br * 0.02, r[1], r[2] + tense * 2); }
  leg(s, f, ph, w) { const J = this.j, sx = s === 'R' ? -0.095 : 0.095; this.H.set(sx, -0.01, 0).applyEuler(J.hips.rotation).add(J.hips.position); const lift = Math.max(0, Math.sin(ph)) * 0.16 * w, st = Math.cos(ph) * 0.26 * w; this.T.set(f[0], f[1] + 0.055 + lift, f[2] * (1 - w) + st); const e = ik(J['th' + s], J['sh' + s], this.H, this.T, 0.41, 0.40, this.pole.K); J['ft' + s].position.set(e.x, e.y - 0.055, e.z); J['ft' + s].rotation.x = lift * 2; }
}

// ---------------------------------------------------------------------------
// Giant rat
// ---------------------------------------------------------------------------
const RT = {
  roam: { pel: [0, 0.36, 0, 0], spine: [-0.10, 0, 0], neck: [0.05, 0, 0], jaw: [0.05], pr: [-0.15, -0.36, 0.60], pl: [0.15, -0.36, 0.60], fr: [-0.19, 0, -0.02], fl: [0.19, 0, -0.02], tail: [0.05, 0.0] },
  idle: { pel: [0, 0.38, -0.05, 0], spine: [-0.98, 0, 0], neck: [1.10, 0, 0], jaw: [0.12], pr: [-0.15, -0.33, 0.58], pl: [0.15, -0.33, 0.58], fr: [-0.22, 0, 0.12], fl: [0.22, 0, 0.12], tail: [0.12, 0.2] },
  STRIKE: { pel: [0, 0.46, -0.10, 0], spine: [-1.20, 0, 0.05], neck: [1.38, 0, -0.05], jaw: [0.85], pr: [-0.25, -0.17, 0.86], pl: [0.24, -0.20, 0.84], fr: [-0.24, 0, 0.10], fl: [0.24, 0, 0.10], tail: [0.28, 0.5] },
  strikeHit: { pel: [0, 0.60, 0.30, 0], spine: [-0.86, 0, 0], neck: [0.80, 0, 0], jaw: [0.95], pr: [-0.20, -0.18, 0.92], pl: [0.20, -0.18, 0.92], fr: [-0.24, 0, -0.10], fl: [0.24, 0, -0.10], tail: [-0.1, 0.0] },
  OPEN: { pel: [0, 0.34, -0.05, 0], spine: [-0.42, 0.25, 0.10], neck: [0.95, 0.5, 0.35], jaw: [0.05], pr: [-0.12, -0.26, 0.42], pl: [0.13, -0.40, 0.55], fr: [-0.20, 0, 0.02], fl: [0.20, 0, 0.02], tail: [0.0, 0.0] },
  STAGGER: { pel: [0, 0.34, -0.42, 0], spine: [-0.72, -0.30, -0.20], neck: [0.62, -0.75, -0.30], jaw: [0.55], pr: [-0.02, -0.18, 0.72], pl: [0.12, -0.14, 0.74], fr: [-0.24, 0, -0.30], fl: [0.24, 0, -0.30], tail: [0.3, -0.4] },
};
class Rat extends Body {
  constructor(mats, pal) {
    super(mats, pal); this.type = 'rat'; const v = 0.8 + Math.random() * 0.45, hide = this.lit({ ...mats.furTex, normalScale: 0.8, rim: 0.20 }); hide.color.setRGB(v, v * 0.96, v * 0.92); const J = this.j = {}, sz = 1.12; this.scale = sz; this.root.scale.setScalar(sz);
    const jt = (n, p, x = 0, y = 0, z = 0) => { const o = new THREE.Group(); o.position.set(x, y, z); p.add(o); return (J[n] = o); }, F = [0.150, 0.116, 0.098], F2 = [0.100, 0.078, 0.068], SKN = [0.40, 0.215, 0.175], u = { s: 1.8 };
    jt('pel', this.root); jt('spine', J.pel); jt('neck', J.spine, 0, 0.06, 0.70); jt('jaw', J.neck, 0, -0.045, 0.09); for (const s of ['R', 'L']) { jt('ua' + s, J.spine); jt('fa' + s, J.spine); jt('hd' + s, J.spine); jt('th' + s, this.root); jt('sh' + s, this.root); jt('ft' + s, this.root); }
    this.mesh(cached('rt_body', () => {
      const b = new Batch(), R = (x, y, z) => { const t = clamp((z + 1) / 2); return [0.225 + 0.045 * Math.sin((1 - t) * PI * 0.9), 0.235 + 0.055 * Math.sin((1 - t) * PI * 0.8), 0.46]; };
      b.add(sculpt(8, v => { const r = R(v.x, v.y, v.z), n = 1 + 0.05 * Math.sin(v.x * 9 + v.z * 7) * Math.sin(v.y * 8); v.set(v.x * r[0] * n, v.y * r[1] * n + 0.03, v.z * r[2] + 0.30); }), M(), F, u);
      for (let i = 0; i < 430; i++) { const a = hash(i, 1) * TAU, z = hash(i, 2) * 2 - 1, q = Math.sqrt(1 - z * z), y = Math.sin(a) * q, x = Math.cos(a) * q; if (y < -0.55) continue; const r = R(x, y, z), l = 0.07 + hash(i, 3) * 0.085, k = 0.6 + hash(i, 4) * 0.8, belly = y < -0.1 ? 1.5 : 1; const m = M(x * r[0] * 0.95, y * r[1] * 0.95 + 0.03, z * r[2] * 0.96 + 0.30); const dir = new THREE.Vector3(x, y * 0.8, z * 0.3 - 0.95).normalize(); m.multiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir))); b.add(new THREE.ConeGeometry(0.020, l, 3, 1, true).translate(0, l * 0.36, 0), m, [F2[0] * k * belly, F2[1] * k * belly, F2[2] * k * belly], u); }
      return b.build();
    }), hide, J.spine);
    this.mesh(cached('rt_head', () => {
      const b = new Batch(); b.add(sculpt(7, v => { const t = clamp((v.z + 0.2) / 1.2); const w = lerp(0.128, 0.034, Math.pow(t, 0.85)), h = lerp(0.120, 0.036, Math.pow(t, 0.8)); v.set(v.x * w * 1.05, v.y * h + (v.y > 0 ? 0 : 0.012 * t), v.z * (v.z > 0 ? 0.31 : 0.12)); }), M(0, 0, 0.04), F, u);
      b.add(sph(0.026, 8, 6), M(0, 0.0, 0.345), SKN, { s: 2 }); for (const s of [-1, 1]) { b.add(sph(0.075, 12, 8), M(s * 0.105, 0.105, -0.02, -0.25, s * 0.55, 0, 0.95, 1.05, 0.22), SKN, { s: 2 }); b.add(torus(0.070, 0.012, 5, 14), M(s * 0.107, 0.107, -0.014, -0.25, s * 0.55, 0, 1, 1.08, 1), F, { s: 2 }); b.add(sph(0.030, 8, 6), M(s * 0.066, 0.040, 0.128, 0, 0, 0, 1, 1, 0.8), [0.05, 0.03, 0.03]); b.add(box(0.017, 0.060, 0.012), M(s * 0.011, -0.046, 0.315, -0.18, 0, 0), [1.0, 0.86, 0.52], { s: 2 }); for (let i = 0; i < 4; i++) b.add(box(0.0035, 0.0035, 0.17), M(s * 0.085, -0.012 + i * 0.010, 0.27, (i - 1.5) * 0.16, s * (1.2 + i * 0.12), 0), [0.5, 0.45, 0.4]); }
      for (let i = 0; i < 60; i++) { const a = hash(i, 21) * PI, l = 0.05 + hash(i, 23) * 0.05, z = -0.10 + hash(i, 22) * 0.16, x = Math.cos(a), y = Math.sin(a) * 0.9; const m = M(x * 0.11, y * 0.10, z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, -0.9).normalize()))); b.add(new THREE.ConeGeometry(0.016, l, 3, 1, true).translate(0, l * 0.3, 0), m, F2, u); }
      return b.build();
    }), hide, J.neck);
    this.mesh(cached('rt_jaw', () => { const b = new Batch(); b.add(sculpt(4, v => { const t = clamp((v.z + 0.4) / 1.4); v.set(v.x * lerp(0.070, 0.022, t), v.y * lerp(0.030, 0.014, t), v.z * 0.115 + 0.095); }), M(), F2, u); b.add(box(0.05, 0.010, 0.15), M(0, 0.016, 0.085), [0.5, 0.12, 0.11], { s: 2 }); for (const s of [-1, 1]) { b.add(box(0.013, 0.050, 0.010), M(s * 0.009, 0.034, 0.195, 0.2, 0, 0), [1.0, 0.86, 0.52], { s: 2 }); for (let i = 0; i < 3; i++) b.add(cyl(0.001, 0.007, 0.024, 4), M(s * 0.034, 0.024, 0.06 + i * 0.035), [1.0, 0.9, 0.7]); } return b.build(); }), hide, J.jaw);
    this.eyeMat = this.glow('#ff4326', 3); for (const s of [-1, 1]) { const e = this.mesh(cached('eye', () => ico(1, 1)), this.eyeMat, J.neck, s * 0.071, 0.047, 0.148); e.scale.setScalar(0.0165); e.userData.noShadow = true; }
    const ua = cached('rt_ua', () => merge([[sculpt(3, v => v.set(v.x * 0.060, v.y * 0.125 - 0.095, v.z * 0.075)), M(), F, u]])), fa = cached('rt_fa', () => merge([[cyl(0.034, 0.020, 0.21, 7), M(0, -0.10, 0), F2, u]])), paw = cached('rt_paw', () => { const b = new Batch(); b.add(sph(0.036, 8, 6), M(0, 0, 0.01, 0, 0, 0, 1, 0.7, 1.2), SKN, { s: 2 }); for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.36; b.add(cyl(0.010, 0.008, 0.055, 5), M(Math.sin(a) * 0.05, 0, 0.03 + Math.cos(a) * 0.035, PI / 2, 0, -a), SKN, { s: 2 }); b.add(cyl(0.010, 0.001, 0.055, 5), M(Math.sin(a) * 0.082, -0.012, 0.035 + Math.cos(a) * 0.075, PI / 2 + 0.5, 0, -a), [0.85, 0.78, 0.6], { s: 2 }); } return b.build(); });
    const th = cached('rt_th', () => merge([[sculpt(4, v => v.set(v.x * 0.095, v.y * 0.155 - 0.10, v.z * 0.135)), M(), F, u]])), sh = cached('rt_sh', () => merge([[cyl(0.044, 0.024, 0.23, 7), M(0, -0.105, 0), F2, u]])), ft = cached('rt_ft', () => { const b = new Batch(); b.add(box(0.062, 0.032, 0.17), M(0, 0.018, 0.04), SKN, { s: 2 }); for (let i = 0; i < 3; i++) b.add(cyl(0.011, 0.001, 0.06, 5), M((i - 1) * 0.023, 0.014, 0.15, PI / 2 + 0.25, 0, 0), [0.85, 0.78, 0.6], { s: 2 }); return b.build(); });
    for (const s of ['R', 'L']) { this.mesh(ua, hide, J['ua' + s]); this.mesh(fa, hide, J['fa' + s]); this.mesh(paw, hide, J['hd' + s]); this.mesh(th, hide, J['th' + s]); this.mesh(sh, hide, J['sh' + s]); this.mesh(ft, hide, J['ft' + s]); }
    let p = J.pel; this.tail = []; for (let i = 0; i < 9; i++) { const g = new THREE.Group(); g.position.set(0, i ? 0 : 0.02, i ? -0.105 : -0.12); p.add(g); this.mesh(cached('rt_tail' + i, () => merge([[cyl(0.036 - (i + 1) * 0.0036, 0.036 - i * 0.0036, 0.115, 7).rotateX(-PI / 2), M(0, 0, -0.052), SKN, { s: 2 }]])), hide, g); this.tail.push(g); p = g; }
    this.mix = new PoseMixer(RT.roam); this.vS = { R: new THREE.Vector3(-0.155, -0.04, 0.56), L: new THREE.Vector3(0.155, -0.04, 0.56) }; this.pole = { R: new THREE.Vector3(-0.7, -0.2, -0.8), L: new THREE.Vector3(0.7, -0.2, -0.8), KR: new THREE.Vector3(-0.35, 0.3, 1), KL: new THREE.Vector3(0.35, 0.3, 1) }; this.T = new THREE.Vector3(); this.H = new THREE.Vector3(); this.fight = 0;
  }
  pose(n, dur, ease) { if (n === 'idle' && !this.fight) n = 'roam'; this.mix.set(RT[n] || RT[n === 'HEAVY' || n === 'cock' || n === 'windup' ? 'STRIKE' : 'idle'], dur, ease); this.poseName = n; }
  update(dt, t) {
    this.base(dt); this.mix.update(dt); const p = this.mix.cur, J = this.j, w = this.walk, wp = this.walkPhase || 0, k = this.kick, tw = Math.sin(t * 7 + this.phase) * Math.max(0, Math.sin(t * 0.9 + this.phase)), br = Math.sin(t * 4.4 + this.phase), tense = this.poseName === 'STRIKE' ? Math.sin(t * 30) * 0.012 : 0;
    J.pel.position.set(p.pel[0], p.pel[1] + Math.abs(Math.sin(wp)) * 0.05 * w + br * 0.006, p.pel[2] - k * 0.4); J.pel.rotation.x = Math.sin(wp * 2) * 0.05 * w; J.spine.rotation.set(p.spine[0] + br * 0.018 - k * 0.5 + tense, p.spine[1] + Math.sin(wp) * 0.10 * w, p.spine[2]); J.neck.rotation.set(p.neck[0] + tw * 0.06 - k * 0.6, p.neck[1] + Math.sin(t * 1.3 + this.phase) * 0.10, p.neck[2] + tw * 0.05); J.jaw.rotation.x = p.jaw[0] + Math.abs(tw) * 0.12;
    for (const [s, h, ph] of [['R', p.pr, 0], ['L', p.pl, PI]]) { const lift = Math.max(0, Math.sin(wp + ph)) * 0.12 * w; this.T.set(h[0], h[1] + lift + br * 0.01 + tense, h[2] + Math.cos(wp + ph) * 0.13 * w); const e = ik(J['ua' + s], J['fa' + s], this.vS[s], this.T, 0.20, 0.21, this.pole[s]); J['hd' + s].position.copy(e); J['hd' + s].rotation.x = -p.spine[0] * 0.8 - 0.1; }
    for (const [s, f, ph] of [['R', p.fr, PI], ['L', p.fl, 0]]) { const lift = Math.max(0, Math.sin(wp + ph)) * 0.10 * w; this.H.set(s === 'R' ? -0.15 : 0.15, 0.02, 0.05).add(J.pel.position); this.T.set(f[0], 0.02 + lift, f[2] + Math.cos(wp + ph) * 0.15 * w); const e = ik(J['th' + s], J['sh' + s], this.H, this.T, 0.22, 0.24, this.pole['K' + s]); J['ft' + s].position.set(e.x, e.y - 0.02, e.z); }
    this.tail.forEach((g, i) => { g.rotation.set((i < 2 ? -0.06 : 0.02) + p.tail[0] * (i > 2 ? 0.7 : -0.5), Math.sin(t * 2.6 - i * 0.55 + this.phase) * 0.13 + p.tail[1] * 0.12, 0); });
    const f = 0.8 + 0.2 * Math.sin(t * 6 + this.phase) + this.alertK; this.eyeMat.color.setRGB(2.6 * f, 0.085 * f, 0.012 * f);
  }
}

// ---------------------------------------------------------------------------
// Slime
// ---------------------------------------------------------------------------
const SL = { // width, height, lean z, lean x, mouth, eye openness
  idle: { s: [1, 1, 0, 0, 0.18, 1] }, STRIKE: { s: [0.86, 1.26, -0.20, 0, 1.0, 1.15] }, strikeHit: { s: [1.12, 0.86, 0.62, 0, 1.15, 1.1] }, OPEN: { s: [1.16, 0.72, 0.02, 0.06, 0.06, 0.40] }, STAGGER: { s: [1.12, 0.78, -0.46, 0.18, 0.5, 0.55] },
};
class Slime extends Body {
  constructor(mats, pal, small) {
    super(mats, pal); this.type = small ? 'slimelet' : 'slime'; this.small = small; this.scale = small ? 0.70 : 1.06; this.root.scale.setScalar(this.scale); const c = pal.slime;
    const body = this.lit({ ...mats.gelTex, rim: 0.34, wob: 0.055, transparent: true, opacity: 0.70, roughness: 0.62, normalScale: 0.8 }); body.color.setRGB(c[0] * 0.30, c[1] * 0.30, c[2] * 0.30); body.emissive.setRGB(c[0] * 0.035, c[1] * 0.035, c[2] * 0.035); this.body = body; body.userData.u.uRimCol.value.setRGB(c[0] * 0.75, c[1] * 0.75, c[2] * 0.75);
    this.mesh(cached('sl_body', () => { const g = sculpt(14, v => { const y = v.y; let r = 0.72; const up = y > 0 ? 1 : 0.62; v.set(v.x * r * (1 + 0.05 * Math.sin(v.y * 9 + v.x * 6)), Math.max(-0.46, y) * 0.62 * (up === 1 ? 1.22 : 1) + 0.30, v.z * r * (1 + 0.04 * Math.sin(v.y * 7 + v.z * 8))); const f = clamp((0.16 - v.y) / 0.16); v.x *= 1 + f * 0.16; v.z *= 1 + f * 0.16; v.y = Math.max(0.0, v.y); }); return merge([[g, M(), [1, 1, 1], { s: 0.8 }]]); }), body, this.root).renderOrder = 2;
    const inn = this.inner = new THREE.Group(); this.root.add(inn); const bm = this.lit({ ...mats.grainTex }); bm.color.setRGB(0.55 + c[0] * 0.5, 0.5 + c[1] * 0.5, 0.35 + c[2] * 0.5);
    if (!small) { this.sk = this.mesh(skullGeo(), bm, inn, 0.20, 0.34, 0.10); this.sk.rotation.set(0.4, 0.5, 0.7); }
    this.bones = []; for (let i = 0; i < (small ? 2 : 5); i++) { const m = this.mesh(cached('sl_bone', () => merge([[boneGeo(0.26, 0.016), M(0, 0.13, 0), BONE, { s: 2 }]])), bm, inn); m.userData.a = i * 1.7; this.bones.push(m); } inn.traverse(o => { o.userData.noShadow = true; });
    this.eyeMat = this.glow('#d8ff8a', 2.4); this.eyeMat.color.setRGB(0.55 + c[0] * 0.8, 0.55 + c[1] * 0.9, 0.12 + c[2] * 0.5); this.eyes = [-1, 1].map(s => { const e = this.mesh(cached('sl_eye', () => ico(0.056, 2)), this.eyeMat, this.root); e.userData.noShadow = true; e.userData.s = s; e.renderOrder = 3; const pu = this.mesh(cached('sl_pup', () => ico(0.030, 1)), mats.black, e, 0, 0, 0.045); pu.scale.set(0.55, 1.25, 0.7); pu.userData.noShadow = true; pu.renderOrder = 3; return e; });
    const mm = this.lit({ ...mats.grainTex }); mm.color.setRGB(c[0] * 0.10, c[1] * 0.09, c[2] * 0.09); this.mouth = this.mesh(cached('sl_mouth', () => ico(0.20, 3)), mm, this.root); this.mouth.userData.noShadow = true; this.mouth.renderOrder = 3;
    this.strands = [-0.45, -0.15, 0.2, 0.5].map((x, i) => { const s = this.mesh(cached('sl_str', () => merge([[cyl(0.012, 0.018, 0.30, 5), M(), [1, 1, 1], { s: 2 }]])), body, this.mouth, x * 0.26, 0, 0.17); s.userData.noShadow = true; s.renderOrder = 4; return s; });
    this.mix = new PoseMixer(SL.idle);
  }
  pose(n, dur, ease) { this.mix.set(SL[n] || SL[n === 'HEAVY' || n === 'cock' || n === 'windup' ? 'STRIKE' : 'idle'], dur, ease); this.poseName = n; }
  update(dt, t) {
    this.base(dt); this.mix.update(dt); const [w0, h0, lz, lx, mo, ey] = this.mix.cur.s, w = this.walk, hop = Math.abs(Math.sin((this.walkPhase || 0) * 0.5)) * w, k = this.kick, br = Math.sin(t * 2.3 + this.phase) * 0.028;
    const sy = h0 * (1 + br + hop * 0.14 - Math.max(0, k) * 0.5), sx = w0 * (1 - br * 0.6 - hop * 0.07 + Math.max(0, k) * 0.35), U = this.body.userData.u.uShape.value; U.set(sx, sy, lz - k * 0.7 + hop * 0.12, lx + Math.sin(t * 1.4 + this.phase) * 0.025); this.root.position.y = hop * 0.08;
    const at = (o, x, y, z, push = 0) => { const s = sx * lerp(1.18, 0.84, smooth(clamp(y * sy / 1.2))), hh = clamp(y, 0, 1.6); o.position.set(x * s + U.w * hh * hh, y * sy, (z + push) * s + U.z * hh * hh); };
    for (const e of this.eyes) { at(e, e.userData.s * 0.19, 0.74, 0.60); e.scale.set(1, Math.max(0.12, ey * (Math.sin(t * 0.8 + this.phase) > 0.985 ? 0.15 : 1)), 0.7); e.rotation.set(-0.25, e.userData.s * 0.25, e.userData.s * (ey < 0.7 ? -0.25 : 0.22)); }
    at(this.mouth, 0, 0.43, 0.60); this.mouth.scale.set(0.72 + mo * 0.55, 0.10 + mo * 0.78, 0.45); this.mouth.rotation.x = -0.12; this.strands.forEach((s, i) => { s.scale.y = 1.0 + 0.1 * Math.sin(t * 3 + i); s.visible = mo > 0.4; });
    this.inner.scale.set(sx * 0.95, sy, sx * 0.95); this.bones.forEach((b, i) => { const a = b.userData.a + t * 0.16; b.position.set(Math.cos(a) * 0.30, 0.22 + 0.10 * i + Math.sin(t * 0.7 + i * 2) * 0.03, Math.sin(a) * 0.26); b.rotation.set(a * 1.3, i, a); }); if (this.sk) this.sk.position.y = 0.30 + Math.sin(t * 0.9) * 0.03;
  }
}
