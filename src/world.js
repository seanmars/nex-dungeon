import * as THREE from 'three';
import { Batch, M, box, cyl, sph, ico, torus, tube, lathe, chip, uvBox, merge } from './geo.js';
import { SOLID, FLOOR, DOOR, STAIRS, CELL, SHAFT, id } from './dungeon.js';
import { TILE, DX, DZ, PI, TAU, hash, clamp, lerp, smooth, easeOut, damp } from './util.js';
import { skullGeo, jawGeo, bonePile, rubble, barrel, crate, keyGeo, BONE, IRON, RUST, GOLD } from './parts.js';
import { lit, glow, flameMaterial, flameMesh, TIME } from './materials.js';
import { ART, PAL } from './hud.js';

const H = TILE / 2;

export const PALETTE = {
  halls: {
    wall: { a: '#59616c', b: '#868b94', m: '#24262b', moss: 0.42, mossCol: '#39422a', wear: 0.5, seed: 3 }, floor: { a: '#565c66', b: '#7b8088', m: '#202226', moss: 0.40, mossCol: '#37402a', wear: 0.6, seed: 11 },
    stone: { a: '#565d68', b: '#858b95', moss: 0.25, mossCol: '#39422a', seed: 5 }, wood: { a: '#4c3420', b: '#775433' }, metal: { a: '#34373d', b: '#5a5f68', m: '#4c2c1b', wear: 0.8 },
    torch: [1.0, 0.52, 0.20], sky: '#5a7096', ground: '#2b3142', amb: 1.0, puddles: [1, 3], cloth: [0.42, 0.10, 0.08], cold: [0.36, 0.62, 1.0], slime: [0.22, 0.58, 0.14],
  },
  cells: {
    wall: { a: '#46585a', b: '#6f807c', m: '#1b2524', moss: 0.95, mossCol: '#34482a', wear: 0.8, seed: 8 }, floor: { a: '#43524f', b: '#64736e', m: '#161e1c', moss: 0.9, mossCol: '#2f4227', wear: 0.8, seed: 21 },
    stone: { a: '#43534f', b: '#6c7c76', moss: 0.7, mossCol: '#34482a', seed: 15 }, wood: { a: '#3a2f22', b: '#5b4a35' }, metal: { a: '#30383a', b: '#4c585a', m: '#4e3222', wear: 1.0 },
    torch: [1.0, 0.56, 0.24], sky: '#4b7a8c', ground: '#24363a', amb: 1.0, puddles: [5, 8], cloth: [0.16, 0.22, 0.20], cold: [0.30, 0.78, 0.92], slime: [0.12, 0.50, 0.44],
  },
  crypt: {
    wall: { a: '#62636b', b: '#92919a', m: '#28272a', moss: 0.12, mossCol: '#454531', wear: 0.9, seed: 14 }, floor: { a: '#5c5c63', b: '#83818a', m: '#212023', moss: 0.1, mossCol: '#454531', wear: 0.8, seed: 31 },
    stone: { a: '#62626a', b: '#98959a', moss: 0.08, mossCol: '#454531', seed: 25 }, wood: { a: '#3c2a1e', b: '#5c4632' }, metal: { a: '#38352f', b: '#635c4c', m: '#54402a', wear: 0.8 },
    torch: [1.0, 0.56, 0.25], sky: '#5e6a9a', ground: '#2d2f42', amb: 0.95, puddles: [0, 1], cloth: [0.30, 0.14, 0.32], cold: [0.42, 0.50, 1.0], slime: [0.50, 0.50, 0.24],
  },
  forge: {
    wall: { a: '#453d40', b: '#6b5d5c', m: '#170f0e', moss: 0, wear: 1.0, seed: 19 }, floor: { a: '#413a3c', b: '#5d5150', m: '#140d0c', moss: 0, wear: 1.0, seed: 41 },
    stone: { a: '#443c3f', b: '#6a5c5b', moss: 0, seed: 35 }, wood: { a: '#33241b', b: '#4e3729' }, metal: { a: '#2e2c2e', b: '#544e4c', m: '#512a18', wear: 0.9 },
    torch: [1.0, 0.42, 0.14], sky: '#4c5578', ground: '#33262c', amb: 0.95, puddles: [0, 1], cloth: [0.40, 0.16, 0.05], cold: [0.34, 0.55, 1.0], slime: [0.60, 0.24, 0.07],
  },
};

const BAYS = { 4: [1, 3], 5: [1, 4], 6: [1, 3, 5], 7: [2, 5] };

export class Materials {
  constructor(baker) {
    this.baker = baker;
    const g = baker.bake('grain', 'grain', 512, 26, { a: '#fff', seed: 2 }), st = baker.bake('steel', 'metal', 512, 14, { a: '#8d939c', b: '#c3c8d0', m: '#5a3a24', wear: 0.55, seed: 9 });
    this.grainTex = g; this.steelTex = st; this.bladeTex = baker.bake('blade', 'metal', 512, 7, { a: '#a2aab6', b: '#dfe5ee', m: '#777', wear: 0, seed: 12 }); this.gelTex = baker.bake('gel', 'gel', 512, 12, { a: '#fff', seed: 4 }); this.furTex = baker.bake('fur', 'fur', 512, 16, { a: '#fff', seed: 6 });
    const t = this.tex = {};
    const big = matchMedia('(pointer: coarse)').matches || baker.r.capabilities.maxTextureSize < 8192 ? 1024 : 2048; // phones get half-size stone
    for (const [k, kind, size, s] of [['wall', 'wall', big, 46 * big / 2048], ['floor', 'floor', big, 40 * big / 2048], ['stone', 'stone', 1024, 19], ['wood', 'wood', 1024, 22], ['metal', 'metal', 512, 15]]) t[k] = [kind, size, s];
    this.bakeTheme('halls');
    const q = k => this.baker.cache.get(k), mk = (k, o) => lit({ map: q(k).a.texture, normalMap: q(k).n.texture, ...o });
    this.wall = mk('wall', { macro: 1 }); this.floor = mk('floor', { macro: 1 }); this.stone = mk('stone', { macro: 0.8 });
    this.wood = mk('wood', { macro: 0.5 }); this.metal = mk('metal', { metalness: 0.55, macro: 0.3 }); this.grain = lit({ ...g });
    this.edge = lit({ ...st, metalness: 0.18, rim: 0.30, normalScale: 0.6 });
    this.gold = lit({ ...g, metalness: 0.55, emissive: new THREE.Color(0.16, 0.085, 0.012), roughness: 0.62 });
    this.ember = glow('#ff3a08', 2.4); this.coldGlow = glow('#6fb2ff', 1.6); this.black = new THREE.MeshBasicMaterial({ color: 0x010102 });
    this.flame = flameMaterial();
  }
  bakeTheme(name) { if (this.theme === name) return; this.theme = name; const p = PALETTE[name]; for (const k in this.tex) { const [kind, size, s] = this.tex[k]; this.baker.bake(k, kind, size, s, { seed: 7, wear: 0.5, ...p[k] }); } }
}

const DIG = ['###|#.#|#.#|#.#|###', '.#.|##.|.#.|.#.|###', '###|..#|###|#..|###', '###|..#|###|..#|###', '#.#|#.#|###|..#|..#', '###|#..|###|..#|###', '###|#..|###|#.#|###', '###|..#|..#|.#.|.#.', '###|#.#|###|#.#|###', '###|#.#|###|..#|###'].map(s => s.split('|'));

function drawArt(c, art, x, y, s, col) { c.fillStyle = col; art.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') c.fillRect(x + i * s, y + j * s, s, s); })); }

/** Everything visible of one floor. Areas hide behind closed doors. */
export class World {
  constructor(D, mats, scene, glowTint = 1) {
    this.D = D; this.m = mats; this.scene = scene; this.group = new THREE.Group(); scene.add(this.group);
    this.pal = PALETTE[D.theme]; mats.bakeTheme(D.theme);
    this.areas = D.areas.map(a => { const g = new THREE.Group(); this.group.add(g); return { a, g, b: {}, flames: [] }; });
    this.flames = []; this.lights = []; this.cold = []; this.puddleList = []; this.anims = [];
    this.doorMap = new Map(); this.chestMap = new Map(); this.altarMap = new Map();
    for (const A of this.areas) this.buildArea(A);
    for (const d of D.doors) this.buildDoor(d);
    for (const t of D.torches) this.buildTorch(t);
    for (const c of D.colds) this.buildCold(c);
    for (const p of D.props.values()) this.buildProp(p);
    this.buildStairs(D.stairs);
    this.traps = D.traps.map(t => this.buildTrap(t));
    for (const A of this.areas) this.finish(A);
    this.flameMesh = flameMesh(this.flames, mats.flame); this.group.add(this.flameMesh);
    this.buildPuddles();
  }
  dispose() { this.scene.remove(this.group); this.group.traverse(o => { if (o.geometry && !o.userData.keep) o.geometry.dispose(); if (o.userData.ownMat) { o.material.map?.dispose(); o.material.dispose(); } }); }
  B(A, key) { return (A.b[key] ||= new Batch()); }
  ceilY(a, x, z) { // x,z in world metres
    if (a.ceil !== 'vault') return a.H;
    const lat = a.axis === 'x' ? z - (a.z0 + a.z1) * H : x - (a.x0 + a.x1) * H, hw = (a.axis === 'x' ? a.h : a.w) * H;
    return a.spring + (a.H - a.spring) * Math.sqrt(Math.max(0, 1 - (lat / hw) ** 2));
  }
  finish(A) {
    const cast = { floor: false, black: false, ember: false, coldGlow: false };
    for (const k in A.b) { if (!A.b[k].count) continue; const m = A.b[k].mesh(this.m[k], cast[k] !== false); m.matrixAutoUpdate = false; A.g.add(m); }
  }
  buildArea(A) {
    const { a } = A, D = this.D, W = this.B(A, 'wall'), F = this.B(A, 'floor'), S = this.B(A, 'stone'), WD = this.B(A, 'wood'), I = this.B(A, 'metal');
    const ou = hash(a.id, 1, D.depth) * 2, ov = Math.floor(hash(a.id, 2) * 3) / 3, corr = a.kind === 'corr';
    const wallTop = d => corr ? a.H : a.ceil === 'vault' ? ((a.axis === 'x') === (d === 0 || d === 2) ? a.spring : a.H) : a.H;
    const wao = top => (x, y) => lerp(0.62, 1, smooth(clamp(y / 0.55))) * lerp(0.72, 1, smooth(clamp((top - y) / 0.9)));
    const wallQuad = (wx, wz, d, y0, y1, top, width = TILE, off = 0) => {
      const nx = -DX[d], nz = -DZ[d], ax = nz, az = -nx, px = wx + DX[d] * H, pz = wz + DZ[d] * H;
      const o = [px - ax * width / 2 + ax * off, y0, pz - az * width / 2 + az * off], along = o[0] * ax + o[2] * az;
      W.quad(o, [ax * width, 0, az * width], [0, y1 - y0, 0], 2, Math.max(2, Math.round((y1 - y0) * 2.2)), [along / 4.8 + ou, y0 / 4.8 + ov, width / 4.8, (y1 - y0) / 4.8], wao(top));
    };
    for (const [x, z] of a.tiles) {
      const wx = x * TILE, wz = z * TILE, solid = [0, 1, 2, 3].map(d => !D.open(x + DX[d], z + DZ[d]));
      const fao = (X, y, Z) => { let k = 1; if (solid[0]) k = Math.min(k, 0.62 + 0.38 * clamp((Z - wz + H) / 0.7)); if (solid[2]) k = Math.min(k, 0.62 + 0.38 * clamp((wz + H - Z) / 0.7)); if (solid[1]) k = Math.min(k, 0.62 + 0.38 * clamp((wx + H - X) / 0.7)); if (solid[3]) k = Math.min(k, 0.62 + 0.38 * clamp((X - wx + H) / 0.7)); return k; };
      F.quad([wx - H, 0, wz + H], [TILE, 0, 0], [0, 0, -TILE], 6, 6, [(wx - H) / 4.8 + ou, -(wz + H) / 4.8 + ov, 0.5, 0.5], fao);
      for (let d = 0; d < 4; d++) {
        const X = x + DX[d], Z = z + DZ[d], t = D.t(X, Z), top = wallTop(d), other = D.a(X, Z) !== a.id;
        if (t === SOLID || t === SHAFT) {
          wallQuad(wx, wz, d, 0, top, top); this.plinth(S, wx, wz, d, x * 7 + z * 13 + d);
          if (!corr && !D.slots.has(D.slotKey(x, z, d)) && hash(x, z, d + 40) < 0.42) this.jut(W, wx, wz, d, top, hash(x, z, d + 50) * 97, ou, ov);
        } else if (t === CELL) wallQuad(wx, wz, d, 2.45, top, top);
        else if (t === STAIRS) wallQuad(wx, wz, d, 2.7, top, top);
        else if (other && !corr) wallQuad(wx, wz, d, 2.7, top, top);
      }
      // litter
      const nSolid = solid.filter(Boolean).length, hv = hash(x, z, 60 + D.depth);
      if (nSolid && !D.prop(x, z) && !D.trapAt?.(x, z) && !(D.stairs.fx === x && D.stairs.fz === z)) {
        const d = solid.indexOf(true), d2 = solid.lastIndexOf(true), cx = wx + (DX[d] + (d2 !== d ? DX[d2] : 0)) * 0.86, cz = wz + (DZ[d] + (d2 !== d ? DZ[d2] : 0)) * 0.86;
        if (hv < 0.30) rubble(S, cx, cz, x * 31 + z, 7, 0.38, 0.12);
        else if (hv < (D.theme === 'crypt' ? 0.62 : 0.40)) bonePile(this.B(A, 'grain'), cx, cz, x * 17 + z * 3, D.theme === 'crypt' ? 8 : 5, 0.36);
      }
    }
    if (corr) {
      const [x0, z0] = a.tiles[0], [x1, z1] = a.tiles[a.L - 1], along = DX[a.dir] !== 0;
      const cx = (x0 + x1) * H, cz = (z0 + z1) * H, len = a.L * TILE;
      const w = along ? len : TILE, l = along ? TILE : len;
      W.quad([cx - w / 2, a.H, cz - l / 2], [w, 0, 0], [0, 0, l], Math.max(2, Math.round(w)), Math.max(2, Math.round(l)), [ou, ov, w / 4.8, l / 4.8], () => 0.7);
      for (let k = 0; k <= a.L; k++) { const px = x0 * TILE + DX[a.dir] * (k - 0.5) * TILE, pz = z0 * TILE + DZ[a.dir] * (k - 0.5) * TILE; S.add(chip(box(along ? 0.34 : TILE, 0.24, along ? TILE : 0.34, along ? 1 : 5, 1, along ? 5 : 1), 0.012, k + a.id), M(px, a.H - 0.10, pz), [0.9, 0.9, 0.9], { s: 0.42 }); for (const s of [-1, 1]) S.add(chip(box(0.34, a.H - 0.2, 0.34, 1, 5, 1), 0.014, k * 3 + s + a.id), M(px + (along ? 0 : s * (H - 0.09)), (a.H - 0.2) / 2, pz + (along ? s * (H - 0.09) : 0)), [0.95, 0.95, 0.95], { s: 0.42 }); }
      return;
    }
    this.roomCeiling(A, ou, ov);
    for (const c of a.cells || []) this.buildCell(A, c, ou, ov);
    // slots: banners, niches, chains, runes
    for (const [x, z] of a.tiles) for (let d = 0; d < 4; d++) {
      const s = D.slots.get(D.slotKey(x, z, d)); if (!s) continue;
      const base = M(x * TILE + DX[d] * H, 0, z * TILE + DZ[d] * H, 0, Math.atan2(-DX[d], -DZ[d]), 0);
      if (s === 'banner') this.banner(A, base, x * 3 + z * 7 + d);
      else if (s === 'niche') this.niche(A, base, x * 3 + z * 7 + d);
      else if (s === 'chains') this.chains(A, base, x * 3 + z * 7 + d);
    }
    // cobwebs in upper corners
    for (const [cx, cz, sx, sz] of [[a.x0, a.z0, -1, -1], [a.x1, a.z0, 1, -1], [a.x0, a.z1, -1, 1], [a.x1, a.z1, 1, 1]]) {
      if (hash(cx, cz, 71) > 0.75) continue; const y = (a.ceil === 'vault' ? a.spring : a.H) - 0.02;
      this.web(A, cx * TILE + sx * H, y, cz * TILE + sz * H, sx, sz, 0.8 + hash(cx, cz, 72) * 0.7);
    }
  }
  plinth(S, wx, wz, d, seed) {
    const along = DX[d] === 0, w = along ? TILE : 0.13, l = along ? 0.13 : TILE, t = 0.82 + hash(seed) * 0.2;
    S.add(chip(box(w, 0.32, l, along ? 6 : 1, 1, along ? 1 : 6), 0.013, seed, true), M(wx + DX[d] * (H - 0.045), 0.15, wz + DZ[d] * (H - 0.045)), [t, t, t], { s: 0.42 }, (x, y) => 0.6 + y);
  }
  /** A few blocks stand proud of the wall, so raking torchlight finds real relief. */
  jut(W, wx, wz, d, top, seed, ou, ov) {
    const n = 1 + Math.floor(hash(seed, 1) * 3), nx = -DX[d], nz = -DZ[d], ax = nz, az = -nx;
    for (let i = 0; i < n; i++) {
      const u = (hash(seed, i, 2) - 0.5) * 1.7, y = 0.55 + hash(seed, i, 3) * (Math.min(top, 3) - 1), w = 0.26 + hash(seed, i, 4) * 0.3, h = 0.18 + hash(seed, i, 5) * 0.12, dp = 0.028 + hash(seed, i, 6) * 0.03, t = 0.85 + hash(seed, i, 7) * 0.3;
      W.add(chip(box(Math.abs(ax) * w + Math.abs(nx) * dp * 2, h, Math.abs(az) * w + Math.abs(nz) * dp * 2, 2, 2, 2), 0.011, seed + i), M(wx + DX[d] * H + ax * u, y, wz + DZ[d] * H + az * u), [t, t, t], { s: 0.2, ox: hash(seed, i, 8), oy: hash(seed, i, 9) });
    }
  }
  roomCeiling(A, ou, ov) {
    const { a } = A, D = this.D, S = this.B(A, 'stone'), WD = this.B(A, 'wood'), W = this.B(A, 'wall');
    const X0 = a.x0 * TILE - H, X1 = a.x1 * TILE + H, Z0 = a.z0 * TILE - H, Z1 = a.z1 * TILE + H, w = X1 - X0, l = Z1 - Z0, axX = a.axis === 'x';
    const len = axX ? w : l, hw = (axX ? l : w) / 2, mid = axX ? (Z0 + Z1) / 2 : (X0 + X1) / 2, bays = BAYS[axX ? a.w : a.h] || [2, 4];
    if (a.ceil === 'vault') {
      const seg = 14, rise = a.H - a.spring; let arc = 0;
      for (let i = 0; i < seg; i++) {
        const t0 = PI * i / seg, t1 = PI * (i + 1) / seg, l0 = -Math.cos(t0) * hw, y0 = a.spring + Math.sin(t0) * rise, l1 = -Math.cos(t1) * hw, y1 = a.spring + Math.sin(t1) * rise, sl = Math.hypot(l1 - l0, y1 - y0);
        const ao = (x, y) => lerp(0.92, 0.66, clamp((y - a.spring) / rise));
        if (axX) W.quad([X0, y0, mid + l0], [len, 0, 0], [0, y1 - y0, l1 - l0], a.w, 1, [ou, arc / 4.8 + ov, len / 4.8, sl / 4.8], ao);
        else W.quad([mid + l0, y0, Z1], [0, 0, -len], [l1 - l0, y1 - y0, 0], a.h, 1, [ou, arc / 4.8 + ov, len / 4.8, sl / 4.8], ao);
        arc += sl;
        for (const b of bays) {
          const p = (axX ? X0 : Z0) + b * TILE, tm = (t0 + t1) / 2, lm = -Math.cos(tm) * (hw - 0.09), ym = a.spring + Math.sin(tm) * (rise - 0.09), ang = Math.atan2(y1 - y0, l1 - l0);
          const g = chip(box(axX ? 0.42 : sl * 1.05, 0.24, axX ? sl * 1.05 : 0.42), 0.012, i + b * 20);
          S.add(g, axX ? M(p, ym, mid + lm, -ang, 0, 0) : M(mid + lm, ym, p, 0, 0, ang), [0.95, 0.95, 0.95], { s: 0.42 });
        }
      }
    } else {
      const g = a.grate, planks = (x0, z0, x1, z1) => WD.quad([x0, a.H, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], 2, 2, axX ? [x0 / 1.2, z0 / 1.2, (x1 - x0) / 1.2, (z1 - z0) / 1.2] : [x0 / 1.2, z0 / 1.2, (x1 - x0) / 1.2, (z1 - z0) / 1.2], () => 0.62);
      if (g) { // leave a real hole for the moonlight
        const gx = g.x * TILE, gz = g.z * TILE, r = 0.62; planks(X0, Z0, X1, gz - r); planks(X0, gz + r, X1, Z1); planks(X0, gz - r, gx - r, gz + r); planks(gx + r, gz - r, X1, gz + r);
        for (const [dx, dz, ww, ll] of [[0, -r, r * 2 + 0.2, 0.12], [0, r, r * 2 + 0.2, 0.12], [-r, 0, 0.12, r * 2 + 0.2], [r, 0, 0.12, r * 2 + 0.2]]) S.add(chip(box(ww, 0.5, ll, 3, 1, 3), 0.01, 3), M(gx + dx, a.H + 0.12, gz + dz), [0.8, 0.8, 0.85], { s: 0.42 });
        const I = this.B(A, 'metal'); for (let i = -2; i <= 2; i++) { I.add(cyl(0.022, 0.022, r * 2, 6), M(gx + i * 0.24, a.H + 0.05, gz, PI / 2, 0, 0), IRON, { s: 1 }); I.add(cyl(0.022, 0.022, r * 2, 6), M(gx, a.H + 0.08, gz + i * 0.24, 0, 0, PI / 2), IRON, { s: 1 }); }
        this.B(A, 'coldGlow').quad([gx - r, a.H + 0.5, gz - r], [r * 2, 0, 0], [0, 0, r * 2], 1, 1, [0, 0, 1, 1], null, [0.32, 0.36, 0.46]);
      } else planks(X0, Z0, X1, Z1);
      for (const b of bays) { const p = (axX ? X0 : Z0) + b * TILE; WD.add(uvBox(chip(box(axX ? 0.30 : hw * 2, 0.36, axX ? hw * 2 : 0.30, axX ? 1 : 8, 1, axX ? 8 : 1), 0.012, b, false), 0.8, axX ? 'z' : 'x', hash(b, 4)), M(axX ? p : mid, a.H - 0.17, axX ? mid : p), [0.85, 0.85, 0.85]);
        for (const s of [-1, 1]) WD.add(uvBox(box(0.18, 1.0, 0.18), 0.8, 'y', hash(b, 5)), axX ? M(p, a.H - 0.62, mid + s * (hw - 0.36), s * PI / 4, 0, 0) : M(mid + s * (hw - 0.36), a.H - 0.62, p, 0, 0, -s * PI / 4), [0.8, 0.8, 0.8]); }
      for (const s of [-1, 0, 1]) { const q = mid + s * hw * 0.62; WD.add(uvBox(box(axX ? len : 0.20, 0.20, axX ? 0.20 : len), 0.8, axX ? 'x' : 'z', s * 0.3 + 1), M(axX ? (X0 + X1) / 2 : q, a.H - 0.08, axX ? q : (Z0 + Z1) / 2), [0.72, 0.72, 0.72]); }
    }
    // pilasters under every rib or beam
    for (const b of bays) for (const s of [0, 1]) {
      const [xa, za] = axX ? [a.x0 + b - 1, s ? a.z1 : a.z0] : [s ? a.x1 : a.x0, a.z0 + b - 1], [xb, zb] = axX ? [xa + 1, za] : [xa, za + 1], d = axX ? (s ? 2 : 0) : (s ? 1 : 3);
      const okA = D.t(xa + DX[d], za + DZ[d]) === SOLID, okB = D.t(xb + DX[d], zb + DZ[d]) === SOLID, top = a.ceil === 'vault' ? a.spring + 0.1 : a.H - 0.3;
      const px = (xa + xb) * H + DX[d] * (H - 0.10), pz = (za + zb) * H + DZ[d] * (H - 0.10), y0 = okA && okB ? 0 : 2.72; if (top - y0 < 0.2) continue;
      const ww = axX ? 0.48 : 0.26, ll = axX ? 0.26 : 0.48;
      S.add(chip(box(ww, top - y0, ll, 1, Math.max(1, Math.round((top - y0) * 2)), 1), 0.016, b * 9 + s), M(px, (top + y0) / 2, pz), [0.95, 0.95, 0.95], { s: 0.42 }, (x, y) => 0.65 + 0.35 * clamp(y / 0.7));
      S.add(chip(box(ww + 0.12, 0.2, ll + 0.10), 0.012, b + s), M(px, top - 0.1, pz), [1, 1, 1], { s: 0.42 });
      if (!y0) S.add(chip(box(ww + 0.12, 0.42, ll + 0.10), 0.014, b + s + 4), M(px, 0.2, pz), [0.85, 0.85, 0.85], { s: 0.42 });
    }
  }
  buildCell(A, c, ou, ov) {
    const D = this.D, W = this.B(A, 'wall'), F = this.B(A, 'floor'), S = this.B(A, 'stone'), I = this.B(A, 'metal'), G = this.B(A, 'grain'), wx = c.x * TILE, wz = c.z * TILE, top = 2.45, back = (c.d + 2) % 4, sd = hash(c.x, c.z) * 1000 | 0;
    F.quad([wx - H, 0, wz + H], [TILE, 0, 0], [0, 0, -TILE], 2, 2, [wx / 4.8 + ou, -wz / 4.8 + ov, 0.5, 0.5], () => 0.7);
    W.quad([wx - H, top, wz - H], [TILE, 0, 0], [0, 0, TILE], 1, 1, [ou, ov, 0.5, 0.5], () => 0.6);
    for (let d = 0; d < 4; d++) { if (d === back) continue; const nx = -DX[d], nz = -DZ[d], ax = nz, az = -nx; W.quad([wx + DX[d] * H - ax * H, 0, wz + DZ[d] * H - az * H], [ax * TILE, 0, az * TILE], [0, top, 0], 2, 4, [d * 0.3 + ou, ov, 0.5, top / 4.8], (x, y) => 0.55 + 0.4 * clamp(y)); }
    const base = M(wx + DX[back] * (H + 0.02), 0, wz + DZ[back] * (H + 0.02), 0, Math.atan2(DX[back], DZ[back]), 0), at = m => base.clone().multiply(m);
    for (let i = -5; i <= 5; i++) { const bent = hash(sd, i) < 0.12 ? 0.05 : 0; I.add(cyl(0.024, 0.024, top, 7, 3), at(M(i * 0.205, top / 2, 0, bent, 0, bent * 0.8)), IRON, { s: 1.1 }); }
    for (const y of [0.32, 1.25, 2.12]) I.add(box(TILE, 0.055, 0.035), at(M(0, y, 0.005)), IRON, { s: 1.1 });
    for (const s of [-1, 1]) S.add(chip(box(0.2, top + 0.2, 0.3, 1, 5, 1), 0.012, sd + s), at(M(s * (H - 0.04), top / 2, 0.02)), [0.95, 0.95, 0.95], { s: 0.42 });
    S.add(chip(box(TILE + 0.2, 0.28, 0.32, 5, 1, 1), 0.012, sd), at(M(0, top + 0.08, 0.02)), [1, 1, 1], { s: 0.42 });
    // an old prisoner, still chained to the back wall
    const sk = at(M(0.35 - hash(sd, 1) * 0.7, 0, -1.75, 0, 0.3, 0)), put = (g, m, col = BONE) => G.add(g, sk.clone().multiply(m), col, { s: 2 });
    put(skullGeo(), M(0, 0.62, 0.12, 0.6, 0.2, 0.25), [0.9, 0.9, 0.9]); put(jawGeo(), M(0, 0.62, 0.12, 0.8, 0.2, 0.25), [0.9, 0.9, 0.9]);
    for (let i = 0; i < 5; i++) put(torus(0.125 - i * 0.008, 0.013, 5, 12, PI * 1.6), M(0, 0.52 - i * 0.065, 0.03, PI / 2, 0, PI * 0.7));
    for (let i = 0; i < 7; i++) put(cyl(0.022, 0.022, 0.05, 6), M(0, 0.12 + i * 0.07, -0.08));
    const lb = cyl(0.018, 0.022, 0.42, 6); for (const s of [-1, 1]) { put(lb, M(s * 0.10, 0.12, 0.24, 1.25, 0, s * 0.25)); put(lb, M(s * 0.16, 0.08, 0.58, 1.75, 0, 0)); put(lb, M(s * 0.24, 0.72, -0.05, 0.2, 0, -s * 2.4)); }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) I.add(torus(0.034, 0.009, 5, 8), sk.clone().multiply(M(s * (0.40 + i * 0.012), 0.98 + i * 0.062, -0.18, 0, i % 2 ? PI / 2 : 0, 0, 1, 1.35, 1)), RUST, { s: 2 });
    if (c.rune) this.D.colds.push({ x: c.x, z: c.z, d: c.d, area: A.a.id, kind: 'cellrune' });
  }
  banner(A, base, seed) {
    const G = new Batch(), I = this.B(A, 'metal'), c = this.pal.cloth, nx = 12, ny = 20, w = 1.05, h = 2.0; I.add(cyl(0.024, 0.024, 1.3, 6), base.clone().multiply(M(0, 2.72, 0.10, 0, 0, PI / 2)), IRON, { s: 1 }); for (const s of [-1, 1]) I.add(sph(0.045, 6, 5), base.clone().multiply(M(s * 0.65, 2.72, 0.10)), IRON, { s: 1 });
    const g = new THREE.PlaneGeometry(w, h, nx, ny), p = g.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / w * 2, t = 0.5 - p.getY(i) / h, rag = 1 - Math.pow(hash(seed, Math.round(x * 6 + 7)), 2) * 0.28 - Math.abs(x) * 0.06, y = 2.71 - t * h * rag, wave = Math.sin(x * 5 + seed) * 0.035 * t + Math.sin(x * 9 + t * 3) * 0.015;
      p.setXYZ(i, p.getX(i) * (1 - t * 0.05), y, 0.11 + wave);
      const d = Math.abs(x) * 0.62 + Math.abs(t - 0.42) * 1.9, emblem = d < 0.42 && d > 0.24 || d < 0.10 || Math.abs(x) > 0.80 && Math.abs(x) < 0.92, s = 0.75 + hash(seed, i) * 0.35; const k = emblem ? [0.75, 0.55, 0.26] : c;
      col[i * 3] = k[0] * s; col[i * 3 + 1] = k[1] * s; col[i * 3 + 2] = k[2] * s;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    this.B(A, 'grain').add(g, base, [1, 1, 1], 'keep');
  }
  niche(A, base, seed) {
    const S = this.B(A, 'stone'), G = this.B(A, 'grain'), K = this.B(A, 'black'), at = m => base.clone().multiply(m);
    for (const y of [0.85, 1.55]) {
      K.add(new THREE.PlaneGeometry(1.5, 0.52), at(M(0, y + 0.26, 0.012)));
      S.add(chip(box(1.75, 0.10, 0.30, 5, 1, 1), 0.01, seed), at(M(0, y - 0.05, 0.12)), [1, 1, 1], { s: 0.42 }); S.add(chip(box(1.75, 0.12, 0.16, 5, 1, 1), 0.01, seed + 1), at(M(0, y + 0.56, 0.06)), [0.95, 0.95, 0.95], { s: 0.42 });
      for (let i = 0; i < 6; i++) { const t = 0.75 + hash(seed, i, y * 10) * 0.35; if (hash(seed, i, 3 + y * 10) < 0.88) G.add(skullGeo(), at(M(-0.62 + i * 0.25, y + 0.02, 0.10, (hash(seed, i, 8) - 0.5) * 0.3, (hash(seed, i, 7) - 0.5) * 0.9, 0, 0.98)), [t, t, t], { s: 2.2 }); }
    }
  }
  chains(A, base, seed) {
    const I = this.B(A, 'metal');
    for (const s of [-0.45, 0.4]) { const n = 9 + Math.floor(hash(seed, s * 10) * 8); I.add(torus(0.06, 0.016, 5, 10), base.clone().multiply(M(s, 2.55, 0.08)), IRON, { s: 2 }); for (let i = 0; i < n; i++) I.add(torus(0.036, 0.010, 5, 8), base.clone().multiply(M(s + Math.sin(i * 0.4) * 0.01, 2.47 - i * 0.082, 0.09, 0, i % 2 ? PI / 2 : 0.2, 0, 1, 1.45, 1)), RUST, { s: 2 }); I.add(torus(0.075, 0.018, 5, 12), base.clone().multiply(M(s, 2.40 - n * 0.082, 0.09, 0, 0.3, 0)), IRON, { s: 2 }); }
  }
  web(A, x, y, z, sx, sz, s) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([x, y, z, x - sx * s, y - 0.02, z - sz * 0.02, x - sx * 0.02, y - 0.02, z - sz * s, x - sx * 0.03, y - s, z - sz * 0.03], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 1, 3, 0, 3, 2, 1, 2, 3]);
    this.webMat ||= new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 v; void main(){ float a=atan(v.y,v.x), r=length(v); float rad=smoothstep(.10,.0,abs(fract(a*5.1)-.5)*r*1.2); float sag=r+.05*cos(a*32.); float ring=smoothstep(.16,.0,abs(fract(sag*8.)-.5)); float m=max(rad,ring)*smoothstep(1.05,.5,r); gl_FragColor=vec4(vec3(.16,.17,.19),m*.42); }' });
    const m = new THREE.Mesh(g, this.webMat); m.renderOrder = 2; A.g.add(m);
  }
  // --- doors ----------------------------------------------------------------
  buildDoor(d) {
    const A = this.areas[d.area], S = this.B(A, 'stone'), base = M(d.x * TILE, 0, d.z * TILE, 0, -d.dir * PI / 2, 0), at = m => base.clone().multiply(m); // local -Z = travel direction
    const ow = 1.62, oh = 2.28;
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const w = (TILE - ow) / 2 + (i % 2 ? 0.05 : 0); S.add(chip(box(w, 0.45, 0.46, 1, 2, 2), 0.014, i + s * 7 + d.x), at(M(s * (H - w / 2), 0.225 + i * 0.456, 0)), [0.92 + hash(i, s) * 0.15, 0.92, 0.92], { s: 0.42 }); }
    for (let i = 0; i < 5; i++) S.add(chip(box(0.50, 0.44, 0.5 + (i === 2 ? 0.08 : 0), 1, 1, 1), 0.014, i + d.z), at(M(-1.0 + i * 0.5, oh + 0.21, 0)), [1, 1, 0.98], { s: 0.42 });
    const pivot = new THREE.Group(); pivot.applyMatrix4(at(M(-ow / 2, 0, 0))); const leaf = new THREE.Group(); pivot.add(leaf); A.g.add(pivot);
    const W = new Batch(), I = new Batch(), lk = d.locked;
    for (let i = 0; i < 5; i++) { const t = 0.75 + hash(i, d.x, d.z) * 0.4; W.add(uvBox(chip(box(ow / 5 - 0.012, oh - 0.03, 0.075, 1, 4, 1), 0.006, i + d.x, false), 0.75, 'y', hash(i, d.x) * 3, hash(i, d.z)), M(ow / 10 + i * ow / 5, oh / 2, 0), [t, t, t]); }
    for (const y of [0.42, 1.18, 1.92]) { for (const s of [-1, 1]) { I.add(chip(box(ow * 0.9, 0.095, 0.022, 6, 1, 1), 0.004, y * 10), M(ow * 0.47, y, s * 0.046), IRON, { s: 1.2 }); for (let i = 0; i < 6; i++) I.add(sph(0.021, 6, 4), M(0.12 + i * 0.26, y, s * 0.060), IRON, { s: 1 }); } I.add(cyl(0.035, 0.035, 0.16, 8), M(0.01, y, 0), IRON, { s: 1 }); }
    for (const s of [-1, 1]) { I.add(torus(0.075, 0.014, 6, 14), M(ow - 0.20, 1.05, s * 0.075, 0.12 * s, 0, 0), IRON, { s: 1.5 }); I.add(sph(0.032, 6, 5), M(ow - 0.20, 1.13, s * 0.060), IRON, { s: 1 }); }
    if (lk) for (const s of [-1, 1]) { for (const q of [-1, 1]) I.add(box(2.1, 0.07, 0.024), M(ow / 2, 1.18, s * 0.066, 0, 0, q * 0.62), IRON, { s: 1.2 }); }
    leaf.add(W.mesh(this.m.wood), I.mesh(this.m.metal));
    let lock = null;
    if (lk) { lock = new THREE.Group(); const L = new Batch(), G = new Batch(); for (const s of [-1, 1]) { G.add(box(0.26, 0.24, 0.10), M(0, 0, s * 0.12), GOLD, { s: 2 }); L.add(torus(0.085, 0.022, 6, 14, PI), M(0, 0.11, s * 0.12), IRON, { s: 1 }); L.add(cyl(0.026, 0.026, 0.105, 8), M(0, 0.02, s * 0.12, PI / 2, 0, 0), [0.05, 0.05, 0.05]); L.add(box(0.022, 0.07, 0.105), M(0, -0.03, s * 0.12), [0.05, 0.05, 0.05]); } lock.add(L.mesh(this.m.metal), G.mesh(this.m.gold)); lock.position.set(ow / 2, 1.18, 0); leaf.add(lock); }
    this.doorMap.set(id(d.x, d.z), { d, leaf, lock, t: d.open ? 1 : 0 });
  }
  // --- torches, runes, moonlight ---------------------------------------------
  buildTorch(t) {
    const A = this.areas[t.area], I = this.B(A, 'metal'), W = this.B(A, 'wood'), E = this.B(A, 'ember'), x = t.x * TILE, z = t.z * TILE, sd = hash(t.x, t.z, t.d || 9);
    let L;
    if (t.kind === 'wall') {
      const base = M(x + DX[t.d] * H, 0, z + DZ[t.d] * H, 0, Math.atan2(-DX[t.d], -DZ[t.d]), 0), at = m => base.clone().multiply(m), y = 1.82;
      I.add(chip(box(0.17, 0.42, 0.035, 1, 2, 1), 0.006, 3), at(M(0, y - 0.05, 0.02)), IRON, { s: 1.4 }); I.add(box(0.035, 0.035, 0.24), at(M(0, y - 0.10, 0.13)), IRON, { s: 1 }); I.add(torus(0.062, 0.014, 6, 12), at(M(0, y - 0.09, 0.265, PI / 2 - 0.25, 0, 0)), IRON, { s: 1 }); I.add(box(0.03, 0.03, 0.28), at(M(0, y - 0.21, 0.11, -0.7, 0, 0)), IRON, { s: 1 });
      W.add(uvBox(cyl(0.040, 0.026, 0.62, 8), 0.8), at(M(0, y - 0.05, 0.27, 0.25, 0, 0)), [0.75, 0.75, 0.75]);
      const hx = at(M(0, y + 0.27, 0.35, 0.25, 0, 0)); I.add(cyl(0.085, 0.052, 0.15, 8, 1, true), hx, RUST, { s: 1 }); E.add(ico(0.058, 1), hx.clone().multiply(M(0, 0.03, 0)), [0.7, 0.55, 0.5]);
      const p = new THREE.Vector3().setFromMatrixPosition(at(M(0, y + 0.31, 0.365))); this.flames.push({ x: p.x, y: p.y, z: p.z, w: 0.40, h: 0.62, seed: sd });
      const lp = new THREE.Vector3().setFromMatrixPosition(at(M(0, y + 0.56, 0.50))); L = { x: lp.x, y: lp.y, z: lp.z, k: 1 };
    } else {
      for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + sd; I.add(cyl(0.022, 0.030, 0.98, 6), M(x + Math.cos(a) * 0.24, 0.46, z + Math.sin(a) * 0.24, Math.sin(a) * -0.26, 0, Math.cos(a) * 0.26), IRON, { s: 1 }); }
      I.add(lathe([[0.10, 0.72], [0.26, 0.76], [0.36, 0.90], [0.40, 1.02], [0.37, 1.02], [0.33, 0.92], [0.22, 0.84], [0, 0.82]], 14), M(x, 0, z), IRON, { s: 1.2 }); I.add(torus(0.39, 0.022, 6, 18), M(x, 1.02, z, PI / 2, 0, 0), RUST, { s: 1 }); I.add(torus(0.20, 0.014, 5, 14), M(x, 0.34, z, PI / 2, 0, 0), IRON, { s: 1 });
      for (let i = 0; i < 16; i++) { const a = hash(i, 5) * TAU, r = Math.sqrt(hash(i, 6)) * 0.29; const hot = hash(i, 7) < 0.55; this.B(A, hot ? 'ember' : 'grain').add(chip(ico(0.065, 1), 0.012, i), M(x + Math.cos(a) * r, 0.95, z + Math.sin(a) * r, a, a, 0), hot ? [0.85, 0.6, 0.5] : [0.10, 0.09, 0.09], { s: 2 }); }
      for (const [ox, oz, w, h] of [[0, 0, 0.62, 0.92], [0.12, 0.08, 0.42, 0.62], [-0.13, -0.05, 0.42, 0.66]]) this.flames.push({ x: x + ox, y: 0.98, z: z + oz, w, h, seed: sd + ox * 3 });
      L = { x, y: 1.62, z, k: 1.18 };
    }
    if (A.a.kind === 'boss') L.k *= 1.3; this.lights.push({ ...L, area: t.area, col: this.pal.torch, seed: sd * 50 });
  }
  buildCold(c) {
    const A = this.areas[c.area], x = c.x * TILE, z = c.z * TILE;
    if (c.kind === 'moon') {
      const y = A.a.H, mk = (g, frag, u = {}) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { t: TIME, ...u }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: frag })); m.renderOrder = 3; m.userData.ownMat = true; A.g.add(m); return m; };
      const tilt = 0.55;
      const pool = mk(new THREE.PlaneGeometry(1.7, 1.7), 'varying vec2 v; void main(){ vec2 p=(v-.5)*1.36; vec2 q=abs(p); float e=smoothstep(.52,.44,q.x)*smoothstep(.52,.44,q.y); vec2 g=abs(fract(p*5.+.5)-.5); float b=smoothstep(.07,.17,g.x)*smoothstep(.07,.17,g.y); gl_FragColor=vec4(vec3(.20,.32,.52)*e*b*.62,1.); }');
      pool.rotation.x = -PI / 2; pool.position.set(x + tilt, 0.02, z + 0.2);
      for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(1, 1, 1, 1), p = g.attributes.position, a = i * PI / 3 + 0.2, cx = Math.cos(a) * 0.55, cz = Math.sin(a) * 0.55; p.setXYZ(0, x - cx, y, z - cz); p.setXYZ(1, x + cx, y, z + cz); p.setXYZ(2, x - cx * 1.15 + tilt, 0.02, z - cz * 1.15 + 0.2); p.setXYZ(3, x + cx * 1.15 + tilt, 0.02, z + cz * 1.15 + 0.2);
        mk(g, 'varying vec2 v; uniform float t; void main(){ float e=smoothstep(0.,.35,v.x)*smoothstep(1.,.65,v.x); float s=.7+.3*sin(v.x*31.); gl_FragColor=vec4(vec3(.16,.25,.42)*e*s*(.25+.75*v.y)*.085,1.); }'); }
      this.cold.push({ x: x + tilt * 0.45, y: 1.6, z: z + 0.1, area: c.area, k: 0.95, col: [0.50, 0.68, 1.0] });
    } else {
      const back = c.kind === 'cellrune' ? 0.0 : 0, base = M(x + DX[c.d] * (H - back), 0, z + DZ[c.d] * (H - back), 0, Math.atan2(-DX[c.d], -DZ[c.d]), 0), K = this.B(A, 'coldGlow'), S = this.B(A, 'stone'), at = m => base.clone().multiply(m), col = this.pal.cold, y = c.kind === 'cellrune' ? 1.55 : 1.45, sd = (c.x * 31 + c.z) | 0;
      if (c.kind === 'rune') { S.add(chip(box(1.1, 1.9, 0.16, 4, 6, 1), 0.014, 5), at(M(0, 1.05, 0.05)), [0.7, 0.72, 0.78], { s: 0.42 }); }
      const zz = c.kind === 'rune' ? 0.142 : 0.02, bar = (px, py, w, h, r = 0) => K.add(box(w, h, 0.014), at(M(px, y + py, zz, 0, 0, r)), [col[0] * 1.2, col[1] * 1.1, col[2]]);
      K.add(torus(0.34, 0.014, 4, 28), at(M(0, y, zz)), col); K.add(torus(0.27, 0.008, 4, 28), at(M(0, y, zz)), col);
      bar(0, 0, 0.026, 0.46); for (let i = 0; i < 4; i++) { const s = hash(sd, i) < 0.5 ? -1 : 1; bar(s * 0.07, -0.16 + i * 0.105, 0.024, 0.17, s * (0.7 + hash(sd, i, 2) * 0.5)); }
      const lp = new THREE.Vector3().setFromMatrixPosition(at(M(0, y, 0.6))); this.cold.push({ x: lp.x, y: lp.y, z: lp.z, area: c.area, k: c.kind === 'rune' ? 1 : 0.8, col, pulse: true });
    }
  }
  // --- props -----------------------------------------------------------------
  buildProp(p) {
    const D = this.D, A = this.areas[D.a(p.x, p.z)], a = A.a, x = p.x * TILE, z = p.z * TILE, sd = p.x * 57 + p.z * 131, W = this.B(A, 'wood'), I = this.B(A, 'metal'), S = this.B(A, 'stone'), G = this.B(A, 'grain'), r = i => hash(sd, i);
    switch (p.type) {
      case 'pillar': {
        const top = this.ceilY(a, x, z), rad = a.kind === 'boss' ? 0.50 : 0.36, ao = (X, y) => 0.62 + 0.38 * clamp(y / 0.8);
        for (let y = 0.44, i = 0; y < top - 0.05; i++) { const h = Math.min(0.62, top - y); S.add(chip(cyl(rad, rad, h - 0.012, 10, 2), 0.013, sd + i), M(x, y + h / 2, z, 0, i * 0.7, 0), [0.92 + r(i) * 0.16, 0.92 + r(i) * 0.16, 0.92 + r(i) * 0.16], { s: 0.42, ox: r(i + 9) }, ao); y += h; }
        S.add(chip(box(rad * 2.7, 0.26, rad * 2.7, 2, 1, 2), 0.016, sd), M(x, 0.13, z), [0.85, 0.85, 0.85], { s: 0.42 }, ao); S.add(chip(cyl(rad * 1.1, rad * 1.28, 0.2, 10), 0.01, sd), M(x, 0.36, z), [0.9, 0.9, 0.9], { s: 0.42 }, ao);
        S.add(chip(cyl(rad * 1.42, rad * 1.02, 0.30, 10), 0.012, sd + 2), M(x, top - 0.42, z), [1, 1, 1], { s: 0.42 }); S.add(chip(box(rad * 2.9, 0.34, rad * 2.9, 2, 1, 2), 0.014, sd + 4), M(x, top - 0.14, z), [1, 1, 1], { s: 0.42 }); break;
      }
      case 'barrel': barrel(W, I, x, 0, z, 0.38, 1.0, sd, 0, r(1) * 6); break;
      case 'barrels': barrel(W, I, x - 0.42, 0, z - 0.34, 0.32, 0.88, sd, 0, r(1) * 6); barrel(W, I, x + 0.36, 0, z - 0.30, 0.34, 0.95, sd + 3, 0, r(2) * 6); barrel(W, I, x - 0.40, 0.31, z + 0.55, 0.31, 0.82, sd + 5, 0, 0); break;
      case 'crate': crate(W, I, x - 0.12, 0, z, 0.92, r(1) * 0.5 - 0.25, sd); crate(W, I, x + 0.02, 0.92, z - 0.04, 0.56, r(2) * 1.4, sd + 1); if (r(3) < 0.6) crate(W, I, x + 0.62, 0, z + 0.62, 0.46, r(4) * 1.5, sd + 2); break;
      case 'bones': bonePile(G, x, z, sd, 34, 0.75); bonePile(G, x, z, sd + 9, 14, 0.4); break;
      case 'tomb': {
        const ry = r(1) < 0.5 ? 0 : PI / 2, b = M(x, 0, z, 0, ry, 0), at = m => b.clone().multiply(m);
        S.add(chip(box(0.94, 0.16, 1.98, 2, 1, 4), 0.012, sd), at(M(0, 0.08, 0)), [0.85, 0.85, 0.85], { s: 0.42 }); S.add(chip(box(0.78, 0.62, 1.80, 2, 2, 4), 0.012, sd + 1), at(M(0, 0.46, 0)), [1, 1, 1], { s: 0.42 });
        S.add(chip(box(0.92, 0.15, 1.96, 2, 1, 4), 0.014, sd + 2), at(M(0.10 * r(2), 0.85, 0.05, 0, r(3) * 0.16, 0)), [1.05, 1.05, 1.05], { s: 0.42 }); S.add(chip(box(0.44, 0.10, 1.40, 2, 1, 4), 0.012, sd + 3), at(M(0.05, 0.97, 0.03, 0, r(3) * 0.16, 0)), [1.05, 1.05, 1.05], { s: 0.42 });
        G.add(skullGeo(), at(M(0.05, 1.0, 0.62, -0.5, 0, 0)), [1, 1, 1], { s: 2.2 }); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) S.add(box(0.03, 0.42, 0.34), at(M(s * 0.395, 0.46, -0.55 + i * 0.55)), [0.7, 0.7, 0.7], { s: 0.42 });
        for (let i = 0; i < 3; i++) { const cx = 0.28 - i * 0.02, cz = -0.62 + i * 0.13, h = 0.10 + r(i + 5) * 0.10, wp = new THREE.Vector3().setFromMatrixPosition(at(M(cx, 0.93 + h, cz))); G.add(cyl(0.026, 0.032, h, 7), at(M(cx, 0.93 + h / 2, cz)), [1.1, 1.0, 0.78], { s: 2 }); this.flames.push({ x: wp.x, y: wp.y, z: wp.z, w: 0.075, h: 0.13, seed: r(i) }); }
        break;
      }
      case 'anvil': {
        W.add(uvBox(chip(cyl(0.34, 0.38, 0.52, 12), 0.012, sd, false), 0.8), M(x, 0.26, z), [0.8, 0.8, 0.8]); const b = M(x, 0.52, z, 0, r(1) * PI, 0), at = m => b.clone().multiply(m);
        I.add(box(0.40, 0.09, 0.26), at(M(0, 0.045, 0)), IRON, { s: 1 }); I.add(box(0.20, 0.16, 0.16), at(M(0, 0.16, 0)), IRON, { s: 1 }); I.add(box(0.52, 0.13, 0.22), at(M(0.03, 0.30, 0)), [0.8, 0.82, 0.86], { s: 1 }); I.add(cyl(0.01, 0.075, 0.30, 8), at(M(-0.37, 0.305, 0, 0, 0, PI / 2)), [0.8, 0.82, 0.86], { s: 1 });
        I.add(box(0.13, 0.09, 0.09), at(M(0.10, 0.42, 0.02, 0, 0.5, 0)), IRON, { s: 1 }); W.add(uvBox(cyl(0.016, 0.018, 0.42, 6), 0.8), at(M(0.20, 0.42, 0.20, PI / 2 - 0.1, 0, -0.5)), [0.9, 0.9, 0.9]); this.B(A, 'ember').add(box(0.24, 0.022, 0.05), at(M(-0.10, 0.378, -0.02, 0, 0.3, 0)), [0.8, 0.5, 0.4]); break;
      }
      case 'coal': for (let i = 0; i < 60; i++) { const an = r(i) * TAU, rr = Math.sqrt(r(i + 100)) * 0.72, hh = (1 - rr / 0.75) * 0.5, hot = r(i + 200) < 0.16; this.B(A, hot ? 'ember' : 'grain').add(chip(ico(0.12 + r(i + 300) * 0.05, 1), 0.024, i), M(x + Math.cos(an) * rr, hh, z + Math.sin(an) * rr, an, an, 0), hot ? [0.45, 0.28, 0.2] : [0.13, 0.12, 0.13], { s: 1.6 }); } break;
      case 'chest': this.buildChest(A, p); break;
      case 'key': {
        S.add(chip(box(0.72, 0.16, 0.72, 2, 1, 2), 0.012, sd), M(x, 0.08, z), [0.85, 0.85, 0.85], { s: 0.42 }); S.add(chip(cyl(0.20, 0.25, 0.72, 8, 2), 0.012, sd), M(x, 0.52, z), [1, 1, 1], { s: 0.42 }); S.add(chip(box(0.56, 0.12, 0.56, 2, 1, 2), 0.012, sd + 1), M(x, 0.93, z), [1.05, 1.05, 1.05], { s: 0.42 });
        const m = new THREE.Mesh(keyGeo(), this.m.gold); m.castShadow = true; m.position.set(x, 1.22, z); m.scale.setScalar(1.25); A.g.add(m); this.keyMesh = m; break;
      }
      case 'altar': this.buildAltar(A, p); break;
    }
  }
  buildChest(A, p) {
    const g = new THREE.Group(), W = new Batch(), I = new Batch(), LW = new Batch(), LI = new Batch(), G = new Batch(), w = 0.98, d = 0.62, h = 0.46;
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) W.add(uvBox(box(w, h / 3 - 0.006, 0.05), 0.9, 'x', i * 0.17, s), M(0, h / 6 + i * h / 3, s * (d / 2 - 0.025)), [0.95, 0.9, 0.85]); for (const s of [-1, 1]) W.add(uvBox(box(0.05, h, d - 0.09), 0.9, 'z', 0.4), M(s * (w / 2 - 0.025), h / 2, 0), [0.9, 0.85, 0.8]);
    W.add(uvBox(box(w - 0.04, 0.05, d - 0.04), 0.9, 'x'), M(0, 0.03, 0), [0.6, 0.6, 0.6]);
    const lid = cyl(d / 2, d / 2, w, 14, 1, false).rotateZ(PI / 2), lp = lid.attributes.position; for (let i = 0; i < lp.count; i++) { if (lp.getY(i) < 0) lp.setY(i, 0); else lp.setY(i, lp.getY(i) * 0.82); } lid.computeVertexNormals();
    LW.add(uvBox(lid, 0.9, 'x'), M(0, 0, d / 2), [1, 0.95, 0.9]);
    for (const X of [-0.40, 0, 0.40]) { for (const s of [-1, 1]) I.add(box(0.085, h + 0.01, 0.016), M(X, h / 2, s * (d / 2 + 0.004)), IRON, { s: 1.4 }); const band = cyl(d / 2 + 0.014, d / 2 + 0.014, 0.085, 14, 1, false).rotateZ(PI / 2), bp = band.attributes.position; for (let i = 0; i < bp.count; i++) bp.setY(i, bp.getY(i) < 0 ? 0 : bp.getY(i) * 0.83); band.computeVertexNormals(); LI.add(band, M(X, 0, d / 2), IRON, { s: 1.4 }); }
    for (const X of [-1, 1]) for (const s of [-1, 1]) I.add(box(0.07, h + 0.02, 0.07), M(X * (w / 2 - 0.02), h / 2, s * (d / 2 - 0.02)), IRON, { s: 1.4 });
    I.add(box(0.17, 0.17, 0.04), M(0, h - 0.06, d / 2 + 0.022), GOLD, { s: 2 }); LI.add(box(0.09, 0.14, 0.03), M(0, 0.0, d + 0.022), GOLD, { s: 2 });
    for (let i = 0; i < 46; i++) G.add(cyl(0.034, 0.034, 0.010, 8), M((hash(i, 1) - 0.5) * 0.78, 0.30 + hash(i, 4) * 0.10, (hash(i, 2) - 0.5) * 0.44, hash(i, 3) * 0.9, 0, hash(i, 5) * 0.9), GOLD, { s: 2 }); G.add(box(0.84, 0.24, 0.48), M(0, 0.18, 0), GOLD, { s: 2 });
    const pivot = new THREE.Group(); pivot.position.set(0, h, -d / 2); pivot.add(LW.mesh(this.m.wood), LI.mesh(this.m.metal)); const gold = G.mesh(this.m.gold, false); g.add(W.mesh(this.m.wood), I.mesh(this.m.metal), pivot, gold);
    g.position.set(p.x * TILE + DX[p.d] * 0.42, 0, p.z * TILE + DZ[p.d] * 0.42); g.rotation.y = Math.atan2(-DX[p.d], -DZ[p.d]); A.g.add(g); this.chestMap.set(id(p.x, p.z), { g, pivot, gold, open: 0, target: 0 });
  }
  buildAltar(A, p) {
    const S = this.B(A, 'stone'), G = this.B(A, 'grain'), K = this.B(A, 'black'), base = M(p.x * TILE + DX[p.d] * H, 0, p.z * TILE + DZ[p.d] * H, 0, Math.atan2(-DX[p.d], -DZ[p.d]), 0), at = m => base.clone().multiply(m), sd = p.x * 9 + p.z, s1 = { s: 0.42 };
    S.add(chip(box(1.35, 0.18, 1.02, 3, 1, 2), 0.012, sd), at(M(0, 0.09, 0.50)), [0.85, 0.85, 0.85], s1); S.add(chip(box(1.05, 0.68, 0.72, 2, 2, 2), 0.014, sd + 1), at(M(0, 0.50, 0.40)), [0.95, 0.95, 0.95], s1); S.add(chip(box(1.22, 0.14, 0.88, 3, 1, 2), 0.012, sd + 2), at(M(0, 0.90, 0.44)), [1.05, 1.05, 1.05], s1);
    for (const s of [-1, 1]) { S.add(chip(box(0.18, 1.35, 0.26, 1, 4, 1), 0.012, sd + 3 + s), at(M(s * 0.54, 1.62, 0.14)), [1, 1, 1], s1); G.add(cyl(0.035, 0.042, 0.16, 8), at(M(s * 0.44, 1.05, 0.62)), [1.1, 1.0, 0.78], { s: 2 }); const wp = new THREE.Vector3().setFromMatrixPosition(at(M(s * 0.44, 1.13, 0.62))); this.flames.push({ x: wp.x, y: wp.y, z: wp.z, w: 0.10, h: 0.17, seed: s + sd }); }
    for (let i = 0; i < 7; i++) { const t = PI * (i + 0.5) / 7; S.add(chip(box(0.27, 0.22, 0.28), 0.012, sd + i + 20), at(M(-Math.cos(t) * 0.54, 2.28 + Math.sin(t) * 0.46, 0.15, 0, 0, t - PI / 2)), [1, 1, 1], s1); }
    K.add(new THREE.PlaneGeometry(0.92, 1.72), at(M(0, 1.72, 0.03)));
    S.add(lathe([[0.02, 0], [0.15, 0.01], [0.10, 0.06], [0.06, 0.12], [0.17, 0.20], [0.22, 0.27], [0.19, 0.27], [0.13, 0.22], [0, 0.20]], 12), at(M(0, 0.97, 0.36)), [1, 1, 1], s1);
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32; const tex = new THREE.CanvasTexture(cv); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace;
    const mk = (m, w) => { const s = new THREE.Mesh(new THREE.PlaneGeometry(w, w), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })); s.material.color.setScalar(0.95); s.applyMatrix4(m); s.renderOrder = 4; s.userData.ownMat = true; A.g.add(s); return s; };
    const icon = mk(at(M(0, 1.72, 0.36)), 0.88); this.altarMap.set(p.kind, { p, cv, tex, icon, y: 1.72, pulse: 0 });
  }
  /** Icon and price above an altar; dimmed while too expensive. */
  setAltar(kind, cost, afford) {
    const a = this.altarMap.get(kind); if (!a) return; const c = a.cv.getContext('2d'); c.clearRect(0, 0, 32, 32); const grey = h => { const n = parseInt(h.slice(1), 16), v = Math.round((((n >> 16) & 255) * 0.35 + ((n >> 8) & 255) * 0.5 + (n & 255) * 0.15) * 0.62); return `rgb(${v},${v},${Math.round(v * 1.06)})`; }; const put = (name, x, y) => ART[name].forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') { c.fillStyle = afford ? PAL[ch] : grey(PAL[ch]); c.fillRect(x + i, y + j, 1, 1); } }));
    const art = { heart: 'heart', sword: 'strike', torch: 'torch' }[kind]; put(art, 16 - Math.ceil(ART[art][0].length / 2), kind === 'heart' ? 6 : 3);
    const s = String(cost), w = s.length * 4 + 9, x0 = Math.floor((32 - w) / 2); put('coin', x0, 21); [...s].forEach((ch, i) => drawArt(c, DIG[+ch], x0 + 10 + i * 4, 23, 1, afford ? '#fff2cf' : '#a39a88')); a.tex.needsUpdate = true;
  }
  // --- stairs ----------------------------------------------------------------
  buildStairs(s) {
    const A = this.areas[s.area], W = this.B(A, 'wall'), S = this.B(A, 'stone'), base = M(s.fx * TILE + DX[s.d] * H, 0, s.fz * TILE + DZ[s.d] * H, 0, -s.d * PI / 2, 0), at = m => base.clone().multiply(m), run = 0.40, drop = 0.27; // local -Z goes down
    for (let i = 0; i < 12; i++) S.add(chip(box(TILE, 0.40, run + 0.03, 5, 1, 1), 0.010, i + 3), at(M(0, -0.20 - i * drop - (i ? 0 : 0.0), -run * (i + 0.5))), [1 - i * 0.05, 1 - i * 0.05, 1 - i * 0.05], { s: 0.42 });
    const g = new Batch(), L = 4.8, side = (sx) => { const y0 = -3.4, y1 = 2.7; if (sx < 0) g.quad([-H, y0, 0], [0, 0, -L], [0, y1 - y0, 0], 4, 6, [0, 0, 1, (y1 - y0) / 4.8]); else g.quad([H, y0, -L], [0, 0, L], [0, y1 - y0, 0], 4, 6, [0, 0, 1, (y1 - y0) / 4.8]); }; side(-1); side(1);
    g.quad([-H, 0, -L], [TILE, 0, 0], [0, 2.7, L], 2, 5, [0, 0, 0.5, 1.1], (x, y) => 0.55 + 0.12 * y); W.add(g.build(), base, [0.85, 0.85, 0.85], 'keep'); W.add(uvBox(new THREE.PlaneGeometry(TILE, 5.4), 0.21), at(M(0, -2.0, -L + 0.01)), [0.55, 0.55, 0.55]);
    // sloping rails and a torch part-way down, so the opening reads as a descent from across the room
    const slope = Math.atan2(drop, run), rl = 12 * Math.hypot(run, drop); for (const q of [-1, 1]) { S.add(chip(box(0.12, 0.16, rl, 1, 1, 10), 0.010, q + 5), at(M(q * (H - 0.05), 0.92 - 6 * drop, -6 * run, -slope, 0, 0)), [1.05, 1.05, 1.05], { s: 0.42 }); for (let i = 0; i < 6; i++) S.add(chip(box(0.10, 0.95, 0.12), 0.01, i), at(M(q * (H - 0.05), 0.40 - (i * 2 + 1) * drop, -(i * 2 + 1) * run)), [0.95, 0.95, 0.95], { s: 0.42 }); }
    { const I = this.B(A, 'metal'), WD = this.B(A, 'wood'), tb = at(M(H, 0, -1.75, 0, -PI / 2, 0)), y = 0.95; I.add(chip(box(0.17, 0.42, 0.035, 1, 2, 1), 0.006, 3), tb.clone().multiply(M(0, y, 0.02)), IRON, { s: 1.4 }); I.add(box(0.035, 0.035, 0.26), tb.clone().multiply(M(0, y - 0.05, 0.13)), IRON, { s: 1 }); WD.add(uvBox(cyl(0.040, 0.026, 0.56, 8), 0.8), tb.clone().multiply(M(0, y, 0.27, 0.25, 0, 0)), [0.75, 0.75, 0.75]); I.add(cyl(0.085, 0.052, 0.15, 8, 1, true), tb.clone().multiply(M(0, y + 0.30, 0.34, 0.25, 0, 0)), RUST, { s: 1 });
      const f = new THREE.Vector3().setFromMatrixPosition(tb.clone().multiply(M(0, y + 0.34, 0.355))), l = new THREE.Vector3().setFromMatrixPosition(tb.clone().multiply(M(0, y + 0.55, 0.55))); this.flames.push({ x: f.x, y: f.y, z: f.z, w: 0.40, h: 0.62, seed: 0.77 }); this.lights.push({ x: l.x, y: l.y, z: l.z, k: 0.95, area: s.area, col: this.pal.torch, seed: 31 }); }
    for (const q of [-1, 1]) for (let i = 0; i < 5; i++) S.add(chip(box(0.34, 0.5, 0.4, 1, 1, 1), 0.014, i + q * 4), at(M(q * (H - 0.05), 0.25 + i * 0.5, 0.03)), [1, 1, 1], { s: 0.42 });
    for (let i = 0; i < 5; i++) S.add(chip(box(0.52, 0.36, 0.42), 0.014, i + 31), at(M(-1.04 + i * 0.52, 2.68, 0.03)), [1.04, 1.04, 1.04], { s: 0.42 });
    this.cold.push({ x: s.x * TILE + DX[s.d] * 1.9, y: -0.9, z: s.z * TILE + DZ[s.d] * 0.6, area: s.area, k: 0.85, col: this.pal.cold, pulse: true });
    if (this.D.boss) { const grp = new THREE.Group(), I = new Batch(); for (let i = -5; i <= 5; i++) { I.add(cyl(0.030, 0.030, 2.6, 7), M(i * 0.2, 1.3, 0), IRON, { s: 1 }); I.add(cyl(0.03, 0.001, 0.12, 7), M(i * 0.2, -0.02, 0), IRON, { s: 1 }); } for (const y of [0.4, 1.2, 2.0]) I.add(box(2.2, 0.07, 0.05), M(0, y, 0), IRON, { s: 1 }); grp.add(I.mesh(this.m.metal)); grp.applyMatrix4(at(M(0, 0, -0.12))); A.g.add(grp); this.gate = { g: grp, open: 0, target: 0 }; }
  }
  // --- traps -----------------------------------------------------------------
  buildTrap(t) {
    const A = this.areas[this.D.a(t.x, t.z)], x = t.x * TILE, z = t.z * TILE, S = this.B(A, 'stone'), I = this.B(A, 'metal'), v = { t, y: 0 };
    if (t.kind === 'spikes') {
      I.add(chip(box(1.72, 0.035, 1.72, 4, 1, 4), 0.006, 4), M(x, 0.012, z), [0.55, 0.55, 0.58], { s: 0.9 }); for (const s of [-1, 1]) { I.add(box(1.84, 0.06, 0.08), M(x, 0.02, z + s * 0.88), IRON, { s: 1 }); I.add(box(0.08, 0.06, 1.84), M(x + s * 0.88, 0.02, z), IRON, { s: 1 }); }
      const B = new Batch(); for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const px = (i - 2) * 0.34, pz = (j - 2) * 0.34; this.B(A, 'black').add(new THREE.CircleGeometry(0.062, 8).rotateX(-PI / 2), M(x + px, 0.038, z + pz)); B.add(cyl(0.004, 0.036, 0.62, 6), M(px, -0.31, pz), [1.0, 1.02, 1.08], { s: 1.4 }); }
      const g = new THREE.Group(); g.position.set(x, 0, z); g.add(B.mesh(this.m.edge)); A.g.add(g); v.g = g; v.up = t.phase % 2 === 1 ? 1 : 0; v.cur = v.up;
    } else {
      const along = DX[t.dir] !== 0, piv = new THREE.Group(), B = new Batch(); piv.position.set(x, 2.62, z); piv.rotation.y = along ? PI / 2 : 0; const arm = new THREE.Group(); piv.add(arm); A.g.add(piv); // swings in local X
      B.add(cyl(0.045, 0.045, 0.5, 8), M(0, 0, 0, PI / 2, 0, 0), IRON, { s: 1 }); B.add(box(0.07, 1.25, 0.05), M(0, -0.62, 0), IRON, { s: 1 });
      const sh = new THREE.Shape(); sh.moveTo(-0.10, 0.10); sh.lineTo(0.10, 0.10); sh.lineTo(0.55, -0.14); sh.quadraticCurveTo(0.0, -0.66, -0.55, -0.14); sh.closePath();
      B.add(new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.02, bevelSegments: 1, curveSegments: 10 }), M(0, -1.33, -0.015), [1.25, 1.28, 1.36], { s: 1.2 }); B.add(sph(0.07, 8, 6), M(0, -1.24, 0), RUST, { s: 1 }); arm.add(B.mesh(this.m.edge));
      const K = this.B(A, 'black'), px = along ? 0 : 1, pz = along ? 1 : 0; for (const s of [-1, 1]) { const m = M(x + px * s * (H - 0.012), 1.72, z + pz * s * (H - 0.012), 0, along ? (s > 0 ? PI : 0) : (s > 0 ? -PI / 2 : PI / 2), 0); K.add(new THREE.PlaneGeometry(0.20, 1.55), m); for (const q of [-1, 1]) S.add(chip(box(along ? 0.12 : 0.10, 1.75, along ? 0.10 : 0.12, 1, 4, 1), 0.01, q + s), M(x + px * s * (H - 0.03) + pz * q * 0.16, 1.72, z + pz * s * (H - 0.03) + px * q * 0.16), [0.9, 0.9, 0.9], { s: 0.42 }); }
      this.B(A, 'black').add(new THREE.PlaneGeometry(along ? 0.2 : 2.1, along ? 2.1 : 0.2).rotateX(PI / 2), M(x, 2.692, z)); this.B(A, 'grain').add(new THREE.PlaneGeometry(along ? 0.5 : 1.7, along ? 1.7 : 0.5).rotateX(-PI / 2), M(x, 0.008, z), [0.055, 0.030, 0.024]);
      v.arm = arm; v.ang = 0; const p = t.phase % 6; v.side = p < 3 ? -1 : 1; v.from = v.to = v.side; v.k = 1; v.shake = p % 3 === 1;
    }
    return v;
  }
  /** Mirror a trap's logical state into its animation. */
  syncTrap(v) {
    if (v.t.kind === 'spikes') { v.up = v.t.phase % 2 === 1 ? 1 : 0; return; }
    const p = v.t.phase % 6, side = p < 2 || p === 5 ? -1 : 1; v.shake = p % 3 === 1; if (side !== v.to) { v.from = v.to; v.to = side; v.k = 0; }
  }
  // --- puddles ----------------------------------------------------------------
  buildPuddles() {
    const D = this.D, b = new Batch(), [lo, hi] = this.pal.puddles;
    for (const a of D.areas) {
      const corr = a.kind === 'corr'; let n = corr ? (hash(a.id, 5, D.depth) < 0.4 + lo * 0.15 ? 1 : 0) : Math.round(lerp(lo, hi, hash(a.id, 6, D.depth)));
      for (let i = 0; i < n; i++) {
        const [x, z] = a.tiles[Math.floor(hash(a.id, i, 7 + D.depth) * a.tiles.length)], s = corr ? 2.0 : (lo > 2 ? 3.0 : 2.2) + hash(a.id, i, 8) * (lo > 2 ? 2.8 : 1.7), rot = hash(a.id, i, 9) * TAU;
        const g = new THREE.PlaneGeometry(s, s).rotateX(-PI / 2); b.add(g, M(x * TILE + (hash(a.id, i, 10) - 0.5) * 0.8, 0.010 + i * 0.0015, z * TILE + (hash(a.id, i, 11) - 0.5) * 0.8, 0, rot, 0), [hash(a.id, i, 12), 0, 0], 'keep'); this.puddleList.push({ x: x * TILE, z: z * TILE, r: s / 2, area: a.id });
      }
    }
    this.puddleGeo = b.count ? b.build() : null;
  }
  update(dt, t) {
    if (this.keyMesh) { this.keyMesh.rotation.y = t * 1.3; this.keyMesh.position.y = 1.24 + Math.sin(t * 2) * 0.05; }
    for (const v of this.traps) {
      if (v.t.kind === 'spikes') { v.cur = damp(v.cur, v.up, v.up ? 26 : 20, dt); v.g.position.y = lerp(-0.06, 0.60, v.cur); }
      else { v.k = Math.min(1, v.k + dt / 0.42); const e = smooth(v.k), a = lerp(v.from, v.to, e) * 1.02; v.arm.rotation.z = a + (v.shake ? Math.sin(t * 46) * 0.018 : Math.sin(t * 1.7) * 0.012); }
    }
    for (const c of this.chestMap.values()) { c.open = damp(c.open, c.target, 7, dt); c.pivot.rotation.x = -c.open * 1.9; }
    for (const a of this.altarMap.values()) { a.pulse = damp(a.pulse, 0, 3, dt); a.icon.position.y = a.y + Math.sin(t * 1.8 + a.p.x) * 0.035; a.icon.scale.setScalar(1 + a.pulse * 0.5); }
    if (this.gate) { this.gate.open = damp(this.gate.open, this.gate.target, 2.2, dt); this.gate.g.position.y = this.gate.open * 2.55; }
  }
  setDoor(x, z, k) { const v = this.doorMap.get(id(x, z)); v.leaf.rotation.y = k * 1.60; }
  /** Areas visible from a tile: flood through open tiles, stopping at closed doors. Map of area id -> tile distance. */
  visibleFrom(x, z, max = 15) {
    const D = this.D, out = new Map(), seen = new Set([id(x, z)]), q = [[x, z, 0]];
    while (q.length) {
      const [cx, cz, d] = q.shift(), a = D.a(cx, cz); if (!out.has(a)) out.set(a, d);
      const door = D.t(cx, cz) === DOOR ? D.doorAt(cx, cz) : null; if (d >= max || (door && !door.open)) continue;
      for (let k = 0; k < 4; k++) { const nx = cx + DX[k], nz = cz + DZ[k], i = id(nx, nz); if (D.open(nx, nz) && !seen.has(i)) { seen.add(i); q.push([nx, nz, d + 1]); } }
    }
    return out;
  }
}
