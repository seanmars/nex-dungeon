import * as THREE from 'three';
import { Batch, M, merge, box, cyl, sph, ico, torus, tube, sculpt, boneGeo, chip, uvBox, lathe } from './geo.js';
import { PI, TAU, hash } from './util.js';

export const BONE = [0.56, 0.49, 0.375], BONE_D = [0.40, 0.34, 0.26], IRON = [0.62, 0.64, 0.68], RUST = [0.62, 0.42, 0.30], GOLD = [1.25, 0.86, 0.30];

const g2 = (v, x, y, z, s) => { const d = (v.x - x) ** 2 + (v.y - y) ** 2 + (v.z - z) ** 2; return Math.exp(-d / (s * s)); };

let _skull = null;
/** Skull facing +Z, about 0.27 m tall, origin at the base of the cranium. */
export function skullGeo() {
  if (_skull) return _skull;
  const head = sculpt(9, v => {
    const x = Math.abs(v.x), y = v.y, z = v.z;
    let r = 0.132;
    r += 0.020 * Math.max(0, -z) - 0.004;                                   // long cranium
    const sock = Math.exp(-(((x - 0.37) / 0.23) ** 2 + ((y + 0.03) / 0.22) ** 2)) * (z > 0 ? 1 : 0);
    r -= 0.058 * sock;
    r += 0.012 * Math.exp(-(((y - 0.24) / 0.10) ** 2)) * Math.max(0, z);      // brow ridge
    r += 0.016 * Math.exp(-(((x - 0.62) / 0.2) ** 2 + ((y + 0.34) / 0.14) ** 2)) * (z > 0 ? 1 : 0); // cheekbones
    r -= 0.040 * Math.exp(-((x / 0.10) ** 2 + ((y + 0.33) / 0.15) ** 2)) * (z > 0 ? 1 : 0);          // nose
    r -= 0.022 * Math.exp(-(((x - 0.75) / 0.22) ** 2 + ((y + 0.1) / 0.25) ** 2));                     // temples
    if (y < -0.42) r *= 1 - 0.10 * (z > 0.2 ? 0 : 1);
    v.multiplyScalar(r); v.z *= 1.10; v.y *= 1.02;
    if (y < -0.35) v.x *= 0.82;
    v.y += 0.115;
  });
  const b = new Batch();
  b.add(head, M(), BONE, { s: 2.2 });
  b.add(box(0.105, 0.045, 0.06), M(0, 0.005, 0.088), BONE, { s: 2 });
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.24; b.add(box(0.014, 0.026, 0.012), M(Math.sin(a) * 0.066, -0.024, 0.058 + Math.cos(a) * 0.062, 0, a, 0), [0.66, 0.58, 0.42], { s: 2 }); }
  for (const s of [-1, 1]) b.add(sph(0.041, 10, 8), M(s * 0.051, 0.108, 0.092, 0, 0, s * 0.35, 1, 0.92, 0.75), [0.022, 0.016, 0.014]);
  b.add(box(0.108, 0.030, 0.05), M(0, -0.036, 0.086), [0.02, 0.014, 0.012]);
  b.add(cyl(0.001, 0.018, 0.04, 3), M(0, 0.066, 0.128, 0.1, PI / 6, 0), [0.022, 0.016, 0.014]);
  return (_skull = b.build());
}
let _jaw = null;
/** Lower jaw, hinged at its origin (just below the ears). */
export function jawGeo() {
  if (_jaw) return _jaw;
  const b = new Batch();
  b.add(torus(0.064, 0.015, 5, 12, PI), M(0, -0.050, 0.060, PI / 2, 0, 0, 1, 1.25, 1.5), BONE, { s: 2 });
  for (const s of [-1, 1]) b.add(box(0.018, 0.07, 0.034), M(s * 0.064, -0.022, 0.046, 0.4, 0, 0), BONE, { s: 2 });
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.25; b.add(box(0.013, 0.022, 0.011), M(Math.sin(a) * 0.060, -0.028, 0.066 + Math.cos(a) * 0.070, 0, a, 0), [0.66, 0.58, 0.42], { s: 2 }); }
  return (_jaw = b.build());
}
export const longBone = () => boneGeo(0.34, 0.021, 7);
let _rib = null;
export function ribGeo() { return _rib ||= merge([[tube([[0, 0, 0], [0.10, 0.02, 0.03], [0.17, 0, 0.11], [0.15, -0.03, 0.20]], 0.013, 8, 5), M(), BONE]]); }

/** A litter pile: skulls and bones heaped on the floor. */
export function bonePile(b, x, z, seed, n = 10, spread = 0.5) {
  const lb = longBone(), rb = ribGeo(), sk = skullGeo();
  for (let i = 0; i < n; i++) {
    const a = hash(seed, i, 1) * TAU, r = Math.sqrt(hash(seed, i, 2)) * spread, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, h = (1 - r / spread) * 0.16;
    const k = hash(seed, i, 3), t = [0.75 + hash(seed, i, 4) * 0.3]; const c = [t[0], t[0], t[0]];
    if (k < 0.24) b.add(sk, M(px, h * 0.8, pz, -0.3 + hash(seed, i, 5) * 0.9, a, hash(seed, i, 6) * 1.2 - 0.6), c, { s: 2.2 });
    else if (k < 0.75) b.add(lb, M(px, 0.03 + h, pz, PI / 2 + (hash(seed, i, 7) - 0.5) * 0.4, 0, a), [BONE[0] * t[0], BONE[1] * t[0], BONE[2] * t[0]], { s: 2 });
    else b.add(rb, M(px, 0.04 + h, pz, PI / 2, a, 0), c, { s: 2 });
  }
}

export function rubble(b, x, z, seed, n = 6, spread = 0.45, size = 0.13, uv = { s: 0.8 }) {
  for (let i = 0; i < n; i++) {
    const a = hash(seed, i, 11) * TAU, r = Math.sqrt(hash(seed, i, 12)) * spread, s = size * (0.35 + hash(seed, i, 13) * 0.9), t = 0.7 + hash(seed, i, 14) * 0.45;
    b.add(chip(ico(s, 1), s * 0.22, seed + i), M(x + Math.cos(a) * r, s * 0.45, z + Math.sin(a) * r, a, a * 2, 0, 1.2, 0.75, 1), [t, t, t], uv);
  }
}

export function barrel(W, I, x, y, z, r, h, seed, rx = 0, ry = 0) {
  const t = 0.8 + hash(seed, 1) * 0.35, base = M(x, y, z, rx, ry, 0);
  const g = lathe([[0, 0.03], [r * 0.80, 0.03], [r * 0.82, 0], [r * 0.93, h * 0.2], [r, h * 0.5], [r * 0.93, h * 0.8], [r * 0.82, h], [r * 0.78, h], [r * 0.76, h - 0.035], [0, h - 0.035]], 18);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.5 + hash(seed, 2), p.getY(i) * 0.8);
  W.add(g, base, [t, t, t]);
  for (const k of [0.10, 0.30, 0.70, 0.90]) { const rr = r * (1 - 0.72 * Math.pow(Math.abs(k - 0.5), 2)) + 0.004; const hoop = cyl(rr, rr, 0.055, 18, 1, true); I.add(hoop, base.clone().multiply(M(0, h * k, 0)), RUST, { s: 1.2 }); }
}

export function crate(W, I, x, y, z, s, ry, seed) {
  const t = 0.78 + hash(seed, 1) * 0.35, c = [t, t, t], d = [t * 0.8, t * 0.8, t * 0.8], base = M(x, y + s / 2, z, 0, ry, 0), f = 0.10 * s / 0.85, e = s / 2;
  W.add(uvBox(box(s * 0.94, s * 0.94, s * 0.94), 0.8, seed % 2 ? 'x' : 'y', hash(seed, 2), hash(seed, 3)), base, d);
  const bar = (lx, ly, lz, w, h, dd, gr) => W.add(uvBox(box(w, h, dd), 0.8, gr, hash(seed, lx * 9 | 0), 0.3), base.clone().multiply(M(lx, ly, lz)), c);
  for (const a of [-1, 1]) for (const q of [-1, 1]) {
    bar(a * (e - f / 2), 0, q * (e - f / 2), f, s, f, 'y'); bar(0, a * (e - f / 2), q * (e - f / 2), s, f, f * 0.9, 'x'); bar(a * (e - f / 2), q * (e - f / 2), 0, f * 0.9, f, s, 'z');
  }
  for (const [ax, az, r] of [[0, 1, 0], [0, -1, 0], [1, 0, PI / 2], [-1, 0, PI / 2]]) W.add(uvBox(box(s * 1.18, f, 0.03), 0.8, 'x'), base.clone().multiply(M(ax * e * 0.96, 0, az * e * 0.96, 0, r, 0)).multiply(M(0, 0, 0, 0, 0, PI / 4)), c);
  for (const a of [-1, 1]) for (const q of [-1, 1]) for (const v of [-1, 1]) I.add(box(f * 1.12, f * 1.12, f * 1.12), base.clone().multiply(M(a * (e - f / 2), v * (e - f / 2), q * (e - f / 2))), IRON, { s: 1.4 });
}

/** The golden key, about 0.42 m tall. */
export function keyGeo() {
  return merge([
    [torus(0.085, 0.020, 6, 16), M(0, 0.30, 0), GOLD], [torus(0.032, 0.013, 5, 10), M(0, 0.30, 0), GOLD], [box(0.018, 0.12, 0.02), M(0, 0.30, 0), GOLD], [box(0.12, 0.018, 0.02), M(0, 0.30, 0), GOLD],
    [cyl(0.019, 0.019, 0.30, 8), M(0, 0.07, 0), GOLD], [cyl(0.032, 0.032, 0.022, 8), M(0, 0.195, 0), GOLD],
    [box(0.085, 0.034, 0.022), M(0.045, -0.06, 0), GOLD], [box(0.060, 0.030, 0.022), M(0.035, 0.0, 0), GOLD],
  ]);
}
