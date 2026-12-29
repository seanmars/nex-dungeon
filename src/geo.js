import * as THREE from 'three';
import { hash, TAU, PI } from './util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _n3 = new THREE.Matrix3();

/** Compose a matrix from position, Euler rotation and scale. */
export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

/** Box-project UVs by dominant normal. grain: axis that maps to V (for wood boards). */
export function uvBox(g, scale = 1, grain = 'y', ox = 0, oy = 0) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (grain === 'y') { if (ax >= ay && ax >= az) { u = z; v = y; } else if (ay >= az) { u = x; v = z; } else { u = x; v = y; } }
    else if (grain === 'x') { if (ax >= ay && ax >= az) { u = y; v = z; } else if (ay >= az) { u = z; v = x; } else { u = y; v = x; } }
    else { if (ax >= ay && ax >= az) { u = y; v = z; } else if (ay >= az) { u = x; v = z; } else { u = x; v = y; } }
    uv[i * 2] = u * scale + ox; uv[i * 2 + 1] = v * scale + oy;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Knock vertices about so nothing looks machine-made. Shared corners stay welded. */
export function chip(g, amt, seed = 0, flat = true) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.round(p.getX(i) * 500), b = Math.round(p.getY(i) * 500), c = Math.round(p.getZ(i) * 500);
    p.setXYZ(i, p.getX(i) + (hash(a + seed, b, c) - 0.5) * amt * 2, p.getY(i) + (hash(a, b + seed + 9, c) - 0.5) * amt * 2, p.getZ(i) + (hash(a, b, c + seed + 17) - 0.5) * amt * 2);
  }
  if (flat && g.index) g = g.toNonIndexed();
  g.computeVertexNormals();
  return g;
}

export const box = (w, h, d, sx = 1, sy = 1, sz = 1) => new THREE.BoxGeometry(w, h, d, sx, sy, sz);
export const cyl = (rt, rb, h, seg = 10, hs = 1, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, hs, open);
export const sph = (r, w = 12, h = 8) => new THREE.SphereGeometry(r, w, h);
export const ico = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);
export const torus = (r, t, rs = 6, ts = 16, arc = TAU) => new THREE.TorusGeometry(r, t, rs, ts, arc);
export const lathe = (pts, seg = 12) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p[0], 0.0001), p[1])), seg);
export const tube = (pts, r, seg = 12, rs = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, rs, false);

/** Sculpt an icosphere by a radial displacement function of the unit direction. */
export function sculpt(detail, fn) {
  const g = ico(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
  // icosahedrons are non-indexed: smooth the normals by welding on position
  g.computeVertexNormals();
  return weldNormals(g);
}
export function weldNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal, map = new Map();
  const key = i => Math.round(p.getX(i) * 2000) + ',' + Math.round(p.getY(i) * 2000) + ',' + Math.round(p.getZ(i) * 2000);
  for (let i = 0; i < p.count; i++) { const k = key(i); let e = map.get(k); if (!e) map.set(k, e = [0, 0, 0]); e[0] += n.getX(i); e[1] += n.getY(i); e[2] += n.getZ(i); }
  for (let i = 0; i < p.count; i++) { const e = map.get(key(i)), l = Math.hypot(...e) || 1; n.setXYZ(i, e[0] / l, e[1] / l, e[2] / l); }
  return g;
}

/** Accumulates transformed geometry into one mesh. */
export class Batch {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.count = 0; }
  /** col: [r,g,b] multiplier. uv: 'keep' | {s: world scale} for world-space triplanar. ao: fn(x,y,z)->mult */
  add(g, m, col = [1, 1, 1], uv = 'keep', ao = null) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color, base = this.count;
    _n3.getNormalMatrix(m || _m.identity());
    const mm = m || _m, det = mm.determinant() < 0;
    const ox = uv.ox || 0, oy = uv.oy || 0;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(mm); this.p.push(_v.x, _v.y, _v.z);
      const x = _v.x, y = _v.y, z = _v.z;
      _v.fromBufferAttribute(N, i).applyMatrix3(_n3).normalize(); this.n.push(_v.x, _v.y, _v.z);
      if (uv === 'keep') this.u.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
      else {
        const ax = Math.abs(_v.x), ay = Math.abs(_v.y), az = Math.abs(_v.z), s = uv.s;
        if (ay > ax && ay > az) this.u.push(x * s + ox, z * s + oy); else if (ax > az) this.u.push(z * s + ox, y * s + oy); else this.u.push(x * s + ox, y * s + oy);
      }
      const k = ao ? ao(x, y, z) : 1;
      this.c.push(col[0] * k * (C ? C.getX(i) : 1), col[1] * k * (C ? C.getY(i) : 1), col[2] * k * (C ? C.getZ(i) : 1));
    }
    if (g.index) { const I = g.index; for (let i = 0; i < I.count; i += 3) det ? this.i.push(base + I.getX(i), base + I.getX(i + 2), base + I.getX(i + 1)) : this.i.push(base + I.getX(i), base + I.getX(i + 1), base + I.getX(i + 2)); }
    else for (let i = 0; i < P.count; i += 3) det ? this.i.push(base + i, base + i + 2, base + i + 1) : this.i.push(base + i, base + i + 1, base + i + 2);
    this.count += P.count;
    return this;
  }
  /** Quad from corner o along edges a and b, subdivided; the normal is a x b. */
  quad(o, a, b, na, nb, uvs, ao = null, col = [1, 1, 1]) {
    const base = this.count, nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0], l = Math.hypot(nx, ny, nz);
    for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) {
      const s = i / na, t = j / nb, x = o[0] + a[0] * s + b[0] * t, y = o[1] + a[1] * s + b[1] * t, z = o[2] + a[2] * s + b[2] * t;
      this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.u.push(uvs[0] + uvs[2] * s, uvs[1] + uvs[3] * t);
      const k = ao ? ao(x, y, z) : 1; this.c.push(col[0] * k, col[1] * k, col[2] * k);
    }
    const w = na + 1;
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) { const q = base + j * w + i; this.i.push(q, q + 1, q + w + 1, q, q + w + 1, q + w); }
    this.count += (na + 1) * (nb + 1);
    return this;
  }
  /** Same faces seen from behind, for cloth and other thin sheets. */
  twoSided() {
    const n = this.count, ni = this.i.length;
    for (let k = 0; k < n * 3; k++) { this.p.push(this.p[k]); this.n.push(-this.n[k]); this.c.push(this.c[k]); }
    for (let k = 0; k < n * 2; k++) this.u.push(this.u[k]);
    for (let k = 0; k < ni; k += 3) this.i.push(this.i[k] + n, this.i[k + 2] + n, this.i[k + 1] + n);
    this.count *= 2; return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  mesh(mat, cast = true, recv = true) { const m = new THREE.Mesh(this.build(), mat); m.castShadow = cast; m.receiveShadow = recv; return m; }
}

/** parts: [[geometry, matrix, colour, uv]...] -> single geometry */
export function merge(parts) { const b = new Batch(); for (const [g, m, c, uv] of parts) b.add(g, m || M(), c || [1, 1, 1], uv || { s: 1.6 }); return b.build(); }

/** A long bone with knuckled ends, hanging down -Y from the origin. */
export function boneGeo(len, r, seg = 8) {
  const k = r * 1.75;
  return lathe([[0, 0.012], [k * 0.7, 0.008], [k, -k * 0.55], [k * 0.86, -k * 1.2], [r * 0.95, -k * 2.1], [r * 0.78, -len * 0.5], [r * 0.95, -len + k * 2.1], [k * 0.9, -len + k * 1.1], [k * 0.96, -len + k * 0.45], [k * 0.55, -len + 0.002], [0, -len]].reverse(), seg);
}
export { PI };
