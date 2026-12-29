import { DX, DZ, RNG } from './util.js';

export const SOLID = 0, FLOOR = 1, DOOR = 2, STAIRS = 3, CELL = 4, SHAFT = 5;
export const N = 56;
export const id = (x, z) => z * N + x;

export const THEMES = ['halls', 'cells', 'crypt', 'forge'];

/** Pure data: the grid, areas, props, traps and monster spawns of one floor. */
export class Dungeon {
  constructor(depth, seed) {
    this.depth = depth; this.rng = new RNG(seed); this.theme = THEMES[(depth - 1) % 4]; this.boss = depth % 3 === 0;
    for (let tries = 0; tries < 60; tries++) if (this.build()) return;
    throw new Error('floor generation failed');
  }
  t(x, z) { return x < 0 || z < 0 || x >= N || z >= N ? SOLID : this.tiles[id(x, z)]; }
  a(x, z) { return x < 0 || z < 0 || x >= N || z >= N ? -1 : this.area[id(x, z)]; }
  prop(x, z) { return this.props.get(id(x, z)) || null; }
  open(x, z) { const t = this.t(x, z); return t === FLOOR || t === DOOR || t === STAIRS; }

  build() {
    const r = this.rng;
    this.tiles = new Uint8Array(N * N); this.area = new Int16Array(N * N).fill(-1);
    this.areas = []; this.props = new Map(); this.slots = new Map(); this.doors = []; this.traps = []; this.spawns = []; this.torches = []; this.colds = []; this.reserve = new Set(); this.hero = this.stairs = this.key = this.altars = null;
    const d = this.depth, big = Math.min(2, Math.floor((d - 1) / 3));
    // --- rooms -------------------------------------------------------------
    const w0 = 5, h0 = d === 1 ? 6 : r.i(5, 6);
    const start = this.room(Math.floor(N / 2) - 3, Math.floor(N / 2) - 3, w0, h0, 'start');
    const count = d === 1 ? 4 : r.i(4, 5) + (d > 4 && r.chance(0.5) ? 1 : 0);
    const mids = [start];
    for (let i = 1; i < count - 1; i++) {
      const parent = i === 1 ? start : i === 2 ? (r.chance(0.6) ? mids[1] : start) : r.pick(mids.slice(-2));
      const nr = this.attach(parent, r.i(4, 5 + (big > 0 ? 1 : 0)), r.i(4, 6), 'room'); if (!nr) return false;
      mids.push(nr);
    }
    const deg = a => a.links.length;
    const hosts = mids.slice(0, -1); // never hang the exit off the last room: its key would be next door
    const host = r.pick(hosts.length > 1 ? hosts.slice(1).concat(hosts[0]) : hosts);
    const exit = this.boss ? this.attach(host, 7, 7, 'boss', true) : this.attach(host, r.i(5, 6), r.i(5, 6), 'exit', true);
    if (!exit) return false;
    // key room: a leaf as far as possible from the exit
    const dist = this.graphDist(exit.id); let key = null, best = -1;
    for (const m of mids) if (m !== start) { const s = dist[m.id] + (deg(m) === 1 ? 2 : 0) + r.f() * 0.5; if (s > best) { best = s; key = m; } }
    this.start = start; this.exit = exit; this.keyRoom = key;
    // --- hero start --------------------------------------------------------
    if (!this.placeHero(start)) return false;
    // --- wall features -----------------------------------------------------
    if (!this.carveStairs(exit)) return false;
    if (!this.placeAltars(exit)) return false;
    for (const a of this.areas) if (a.kind !== 'corr') this.decorateWalls(a);
    // --- props -------------------------------------------------------------
    if (!this.placeKey(key)) return false;
    this.placeChests(mids, exit);
    for (const a of this.areas) if (a.kind !== 'corr') this.furnish(a);
    this.placeTraps();
    this.placeMonsters(mids, exit);
    return this.completable();
  }
  /** Everything the run depends on must be reachable on foot, and the key without its own door. */
  completable() {
    const flood = locked => { const seen = new Set([id(this.hero.x, this.hero.z)]), q = [[this.hero.x, this.hero.z]]; while (q.length) { const [x, z] = q.pop(); for (let d = 0; d < 4; d++) { const X = x + DX[d], Z = z + DZ[d], k = id(X, Z), t = this.t(X, Z); if (seen.has(k) || (t !== FLOOR && t !== DOOR) || this.prop(X, Z) || (!locked && t === DOOR && this.doorAt(X, Z).locked)) continue; seen.add(k); q.push([X, Z]); } } return seen; };
    const touch = (S, p) => [0, 1, 2, 3].some(d => S.has(id(p.x + DX[d], p.z + DZ[d]))), early = flood(false), all = flood(true);
    return touch(early, this.key) && all.has(id(this.stairs.fx, this.stairs.fz)) && [...this.props.values()].every(p => !p.use || touch(all, p)) && this.spawns.every(s => all.has(id(s.x, s.z)));
  }

  room(x0, z0, w, h, kind) {
    const a = { id: this.areas.length, kind, x0, z0, x1: x0 + w - 1, z1: z0 + h - 1, w, h, links: [], tiles: [] };
    const r = this.rng, vault = kind === 'boss' ? true : this.theme === 'crypt' ? r.chance(0.8) : this.theme === 'halls' ? r.chance(0.35) : r.chance(0.5);
    a.ceil = vault ? 'vault' : 'beam'; a.axis = w >= h ? 'x' : 'z';
    a.spring = kind === 'boss' ? 3.5 : 3.0; a.H = vault ? (kind === 'boss' ? 5.8 : 4.5) : r.r(3.6, 3.9);
    this.areas.push(a);
    for (let z = z0; z <= a.z1; z++) for (let x = x0; x <= a.x1; x++) { this.tiles[id(x, z)] = FLOOR; this.area[id(x, z)] = a.id; a.tiles.push([x, z]); }
    return a;
  }
  attach(p, w, h, kind, locked = false) {
    const r = this.rng;
    for (let t = 0; t < 90; t++) {
      const d = r.i(0, 3), L = locked ? 2 : r.i(2, 3), alongX = d === 0 || d === 2;
      const cx = alongX ? r.i(p.x0, p.x1) : d === 1 ? p.x1 + 1 : p.x0 - 1, cz = alongX ? (d === 2 ? p.z1 + 1 : p.z0 - 1) : r.i(p.z0, p.z1);
      const ex = cx + DX[d] * (L - 1), ez = cz + DZ[d] * (L - 1);
      let x0, z0;
      if (alongX) { x0 = cx - r.i(0, w - 1); z0 = d === 0 ? ez - h : ez + 1; } else { z0 = cz - r.i(0, h - 1); x0 = d === 3 ? ex - w : ex + 1; }
      if (x0 < 3 || z0 < 3 || x0 + w > N - 3 || z0 + h > N - 3) continue;
      if (kind === 'boss') { const mid = Math.floor(w / 2); if (alongX) x0 = cx - mid; else z0 = cz - mid; }
      let ok = true;
      for (let z = z0 - 1; z <= z0 + h && ok; z++) for (let x = x0 - 1; x <= x0 + w; x++) if (this.t(x, z) !== SOLID) { ok = false; break; }
      const lx = DX[(d + 1) % 4], lz = DZ[(d + 1) % 4];
      for (let k = 0; k < L && ok; k++) for (let s = -1; s <= 1; s++) if (this.t(cx + DX[d] * k + lx * s, cz + DZ[d] * k + lz * s) !== SOLID) { ok = false; break; }
      if (!ok) continue;
      const c = { id: this.areas.length, kind: 'corr', dir: d, tiles: [], links: [], H: 2.7, ceil: 'low', L }; this.areas.push(c);
      for (let k = 0; k < L; k++) { const x = cx + DX[d] * k, z = cz + DZ[d] * k; this.tiles[id(x, z)] = FLOOR; this.area[id(x, z)] = c.id; c.tiles.push([x, z]); }
      const nr = this.room(x0, z0, w, h, kind);
      const di = locked ? 0 : r.chance(0.6) ? 0 : L - 1;
      if (locked || r.chance(0.82)) {
        const [x, z] = c.tiles[di]; this.tiles[id(x, z)] = DOOR;
        const door = { x, z, dir: d, locked, open: false, area: c.id }; this.doors.push(door); c.door = door;
      }
      p.links.push(c.id); c.links.push(p.id, nr.id); nr.links.push(c.id);
      nr.entry = { x: ex, z: ez, d };
      return nr;
    }
    return null;
  }
  graphDist(from) {
    const D = new Array(this.areas.length).fill(99); D[from] = 0; const q = [from];
    while (q.length) { const a = q.shift(); for (const b of this.areas[a].links) if (D[b] > D[a] + 1) { D[b] = D[a] + 1; q.push(b); } }
    return D;
  }
  trapAt(x, z) { return this.traps.find(t => t.x === x && t.z === z); }
  doorAt(x, z) { return this.doors.find(d => d.x === x && d.z === z); }
  slotKey(x, z, d) { return id(x, z) * 4 + d; }
  /** Wall slots of a room: floor tile + direction facing solid rock. */
  wallSlots(a) {
    const out = [];
    for (const [x, z] of a.tiles) for (let d = 0; d < 4; d++) if (this.t(x + DX[d], z + DZ[d]) === SOLID && !this.slots.has(this.slotKey(x, z, d))) out.push({ x, z, d });
    return out;
  }
  nearOpening(x, z, pad = 1) {
    for (let d = 0; d < 4; d++) for (let k = 1; k <= pad; k++) {
      const X = x + DX[d] * k, Z = z + DZ[d] * k;
      if (this.open(X, Z) && this.a(X, Z) !== this.a(x, z)) return true;
      if (this.t(X, Z) === SOLID) break;
    }
    return false;
  }
  /** Would blocking (x,z) keep every walkable tile of the floor reachable? */
  canBlock(x, z) {
    if (this.t(x, z) !== FLOOR || this.prop(x, z) || this.nearOpening(x, z) || (this.hero && this.hero.x === x && this.hero.z === z)) return false;
    if (this.trapAt(x, z) || (this.stairs && this.stairs.fx === x && this.stairs.fz === z)) return false;
    const a = this.areas[this.a(x, z)], free = a.tiles.filter(([X, Z]) => (X !== x || Z !== z) && !this.prop(X, Z));
    if (!free.length) return false;
    const seen = new Set([id(...free[0])]), q = [free[0]];
    while (q.length) { const [X, Z] = q.pop(); for (let d = 0; d < 4; d++) { const nx = X + DX[d], nz = Z + DZ[d], k = id(nx, nz); if (this.a(nx, nz) === a.id && !(nx === x && nz === z) && !this.prop(nx, nz) && !seen.has(k)) { seen.add(k); q.push([nx, nz]); } } }
    if (seen.size !== free.length) return false;
    // interactive props must keep a free tile in front of them
    for (const [X, Z] of a.tiles) { const p = this.prop(X, Z); if (p && p.use && ![0, 1, 2, 3].some(d => { const nx = X + DX[d], nz = Z + DZ[d]; return this.t(nx, nz) === FLOOR && !this.prop(nx, nz) && !(nx === x && nz === z); })) return false; }
    return true;
  }
  put(x, z, p) { this.props.set(id(x, z), Object.assign(p, { x, z })); return p; }

  placeHero(a) {
    const r = this.rng;
    // Stand against a wall with the longest clear view ahead.
    let best = null, bs = -1;
    for (const { x, z, d } of this.wallSlots(a)) {
      if (this.nearOpening(x, z)) continue;
      const f = (d + 2) % 4; let len = 0; while (this.a(x + DX[f] * (len + 1), z + DZ[f] * (len + 1)) === a.id) len++;
      const lat = Math.min(x - a.x0, a.x1 - x) * Math.abs(DZ[f]) + Math.min(z - a.z0, a.z1 - z) * Math.abs(DX[f]);
      const s = len * 2 + lat * 1.5 + r.f();
      if (s > bs) { bs = s; best = { x, z, f }; }
    }
    if (!best) return false;
    this.hero = best; return true;
  }
  carveStairs(a) {
    const r = this.rng, e = a.entry;
    const c = this.wallSlots(a).filter(s => {
      if (this.nearOpening(s.x, s.z)) return false;
      const lx = DX[(s.d + 1) % 4], lz = DZ[(s.d + 1) % 4];
      if (this.a(s.x + lx, s.z + lz) !== a.id || this.a(s.x - lx, s.z - lz) !== a.id) return false;
      for (let k = 1; k <= 3; k++) for (let q = -1; q <= 1; q++) if (this.t(s.x + DX[s.d] * k + lx * q, s.z + DZ[s.d] * k + lz * q) !== SOLID) return false;
      return true;
    });
    if (!c.length) return false;
    const score = s => Math.abs(s.x - e.x) + Math.abs(s.z - e.z) + (s.d === e.d ? 3 : 0) + r.f();
    c.sort((p, q) => score(q) - score(p)); const s = c[0];
    const sx = s.x + DX[s.d], sz = s.z + DZ[s.d];
    this.tiles[id(sx, sz)] = STAIRS; this.area[id(sx, sz)] = a.id; this.tiles[id(sx + DX[s.d], sz + DZ[s.d])] = SHAFT;
    this.stairs = { x: sx, z: sz, d: s.d, fx: s.x, fz: s.z, area: a.id };
    this.slots.set(this.slotKey(s.x, s.z, s.d), 'stairs');
    for (const q of [-1, 1]) this.reserve.add(id(s.x + DX[(s.d + 1) % 4] * q, s.z + DZ[(s.d + 1) % 4] * q));
    return true;
  }
  placeAltars(a) {
    const r = this.rng, st = this.stairs;
    const ok = [];
    for (const s of this.wallSlots(a)) {
      const lx = DX[(s.d + 1) % 4], lz = DZ[(s.d + 1) % 4]; let good = true;
      for (let q = -1; q <= 1 && good; q++) {
        const x = s.x + lx * q, z = s.z + lz * q;
        if (this.a(x, z) !== a.id || this.t(x + DX[s.d], z + DZ[s.d]) !== SOLID || this.nearOpening(x, z) || (x === st.fx && z === st.fz) || this.prop(x, z)) good = false;
        const f = [x - DX[s.d], z - DZ[s.d]]; if (this.a(...f) !== a.id) good = false;
      }
      if (good) ok.push({ s, v: Math.abs(s.x - st.fx) + Math.abs(s.z - st.fz) + r.f() });
    }
    if (!ok.length) return false;
    ok.sort((p, q) => p.v - q.v); const { s } = ok[0], lx = DX[(s.d + 1) % 4], lz = DZ[(s.d + 1) % 4];
    this.altars = ['heart', 'sword', 'torch'].map((kind, i) => {
      const x = s.x + lx * (i - 1), z = s.z + lz * (i - 1); this.slots.set(this.slotKey(x, z, s.d), 'altar');
      return this.put(x, z, { type: 'altar', kind, d: s.d, use: true });
    });
    return true;
  }
  decorateWalls(a) {
    const r = this.rng, th = this.theme;
    // barred cells
    const cells = th === 'cells' ? r.i(1, 3) : r.chance(a.kind === 'start' ? 1 : 0.45) ? 1 : 0;
    const cand = r.shuffle(this.wallSlots(a).filter(s => !(this.hero && this.hero.x === s.x && this.hero.z === s.z)));
    let made = 0;
    for (const s of cand) {
      if (made >= cells) break;
      const lx = DX[(s.d + 1) % 4], lz = DZ[(s.d + 1) % 4]; let ok = true;
      for (let k = 1; k <= 2 && ok; k++) for (let q = -1; q <= 1; q++) if (this.t(s.x + DX[s.d] * k + lx * q, s.z + DZ[s.d] * k + lz * q) !== SOLID) { ok = false; break; }
      if (!ok || this.prop(s.x, s.z)) continue;
      const x = s.x + DX[s.d], z = s.z + DZ[s.d]; this.tiles[id(x, z)] = CELL; this.area[id(x, z)] = a.id;
      this.slots.set(this.slotKey(s.x, s.z, s.d), 'cell'); (a.cells ||= []).push({ x, z, d: s.d, rune: r.chance(0.35) }); made++;
    }
    // torches spread as far apart as possible
    const want = a.kind === 'boss' ? 4 : a.w * a.h <= 20 ? r.i(2, 3) : r.i(3, 4);
    const free = this.wallSlots(a), braz = a.w >= 5 && a.h >= 5 && r.chance(this.theme === 'forge' ? 0.7 : 0.3) ? 1 : 0, picks = [];
    a.wantBrazier = braz;
    for (let k = 0; k < want - braz && free.length; k++) {
      let bi = 0, bs = -1;
      free.forEach((s, i) => {
        const cx = s.x + DX[s.d] * 0.45, cz = s.z + DZ[s.d] * 0.45;
        let m = 9; for (const p of picks) m = Math.min(m, Math.hypot(p.x + DX[p.d] * 0.45 - cx, p.z + DZ[p.d] * 0.45 - cz));
        if (this.prop(s.x, s.z)?.type === 'altar') m -= 20;
        const corner = this.wallSlotCount(s.x, s.z) > 1 ? -1.2 : 0;
        const facing = a.kind === 'start' && this.hero && k === 0 ? (s.d === this.hero.f ? 4 : 0) : a.entry && k < (a.kind === 'boss' ? 2 : 1) && s.d === a.entry.d ? 5 : 0; // a flame ahead as you walk in
        const v = m + corner + facing + r.f() * 0.8; if (v > bs) { bs = v; bi = i; }
      });
      const s = free.splice(bi, 1)[0]; picks.push(s); this.slots.set(this.slotKey(s.x, s.z, s.d), 'torch'); this.torches.push({ x: s.x, z: s.z, d: s.d, area: a.id, kind: 'wall' });
    }
    // banners / niches / runes on what is left
    for (const s of r.shuffle(this.wallSlots(a))) {
      const v = r.f();
      if (th === 'halls' && v < 0.30) this.slots.set(this.slotKey(s.x, s.z, s.d), 'banner');
      else if (th === 'crypt' && v < 0.42) this.slots.set(this.slotKey(s.x, s.z, s.d), 'niche');
      else if (th === 'cells' && v < 0.30) this.slots.set(this.slotKey(s.x, s.z, s.d), 'chains');
      else if (th === 'forge' && v < 0.26) this.slots.set(this.slotKey(s.x, s.z, s.d), 'chains');
      else if (v < 0.36 && v > 0.32) this.slots.set(this.slotKey(s.x, s.z, s.d), 'banner');
    }
    // one cold accent per room at most: a rune wall or moonlight through a grate
    if (r.chance(a.kind === 'boss' ? 1 : 0.62)) {
      if (a.ceil === 'beam' && r.chance(0.65)) {
        const c = a.tiles.filter(([x, z]) => !this.nearOpening(x, z) && x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1);
        if (c.length) { const [x, z] = r.pick(c); a.grate = { x, z }; this.colds.push({ x, z, area: a.id, kind: 'moon' }); }
      } else {
        const c = this.wallSlots(a).filter(s => !this.prop(s.x, s.z));
        if (c.length) { const s = r.pick(c); this.slots.set(this.slotKey(s.x, s.z, s.d), 'rune'); this.colds.push({ x: s.x, z: s.z, d: s.d, area: a.id, kind: 'rune' }); }
      }
    }
  }
  wallSlotCount(x, z) { let n = 0; for (let d = 0; d < 4; d++) if (!this.open(x + DX[d], z + DZ[d])) n++; return n; }
  placeKey(a) {
    const r = this.rng, e = a.entry;
    const c = a.tiles.filter(([x, z]) => this.canBlock(x, z)).map(([x, z]) => ({ x, z, v: Math.hypot(x - e.x, z - e.z) + r.f() * 1.2 })).sort((p, q) => q.v - p.v);
    if (!c.length) return false;
    this.key = this.put(c[0].x, c[0].z, { type: 'key', use: true }); return true;
  }
  placeChests(mids, exit) {
    const r = this.rng;
    mids.forEach((a, i) => {
      if (!(i === 0 ? this.depth === 1 || r.chance(0.35) : r.chance(0.7))) return;
      const c = a.tiles.filter(([x, z]) => this.canBlock(x, z) && this.wallSlotCount(x, z) > 0);
      if (i === 0) { const h = this.hero; c.sort((p, q) => Math.abs(Math.hypot(p[0] - h.x, p[1] - h.z) - 3.2) - Math.abs(Math.hypot(q[0] - h.x, q[1] - h.z) - 3.2)); }
      else r.shuffle(c);
      if (!c.length) return;
      const [x, z] = c[0]; let d = 0; for (let k = 0; k < 4; k++) if (this.t(x + DX[k], z + DZ[k]) === SOLID) d = k;
      const front = (d + 2) % 4; if (this.prop(x + DX[front], z + DZ[front])) return;
      this.put(x, z, { type: 'chest', d, use: true, opened: false, gold: r.i(9, 15) + this.depth * 2, potions: i === 0 || r.chance(0.45) ? 1 : 0 });
    });
  }
  furnish(a) {
    const r = this.rng, th = this.theme;
    if (a.w >= 5 && a.h >= 5) {
      const ins = a.kind === 'boss' ? 1 : 1, spots = [[a.x0 + ins, a.z0 + ins], [a.x1 - ins, a.z1 - ins], [a.x1 - ins, a.z0 + ins], [a.x0 + ins, a.z1 - ins]];
      const n = a.kind === 'boss' ? 4 : r.pick([0, 2, 2, 4]);
      for (let i = 0; i < n; i++) if (this.canBlock(...spots[i]) && !this.lane(...spots[i])) this.put(...spots[i], { type: 'pillar' });
    }
    if (a.wantBrazier) {
      const c = r.shuffle(a.tiles.filter(([x, z]) => this.canBlock(x, z) && !this.lane(x, z) && !(a.grate && a.grate.x === x && a.grate.z === z)));
      if (c.length) { this.put(...c[0], { type: 'brazier' }); this.torches.push({ x: c[0][0], z: c[0][1], area: a.id, kind: 'brazier' }); }
    }
    const kinds = { halls: ['barrel', 'crate', 'crate', 'barrels'], cells: ['barrel', 'barrels', 'crate', 'bones'], crypt: ['tomb', 'bones', 'bones', 'tomb'], forge: ['anvil', 'crate', 'coal', 'barrels'] }[th];
    const n = a.kind === 'boss' ? 2 : r.i(2, 3);
    const c = r.shuffle(a.tiles.filter(([x, z]) => this.wallSlotCount(x, z) > 0)); let k = 0;
    for (const [x, z] of c) {
      if (k >= n) break;
      if (!this.canBlock(x, z) || this.lane(x, z) || this.reserve.has(id(x, z))) continue;
      let blocked = false; for (let d = 0; d < 4; d++) { const s = this.slots.get(this.slotKey(x, z, d)); if (s === 'torch' || s === 'cell' || s === 'rune') blocked = true; }
      if (blocked) continue;
      this.put(x, z, { type: r.pick(kinds) }); k++;
    }
  }
  /** Keep the hero's opening line of sight clear. */
  lane(x, z) { const h = this.hero; if (!h || this.a(x, z) !== this.a(h.x, h.z)) return false; const dx = x - h.x, dz = z - h.z; return (DX[h.f] ? dz === 0 && dx * DX[h.f] >= 0 : dx === 0 && dz * DZ[h.f] >= 0); }
  placeTraps() {
    const r = this.rng;
    const cs = r.shuffle(this.areas.filter(a => a.kind === 'corr')); let kinds = this.depth === 1 ? ['spikes', 'blade'] : r.shuffle(['spikes', 'blade', 'spikes']);
    let n = Math.min(cs.length, this.depth === 1 ? 2 : 2 + (r.chance(0.5) ? 1 : 0));
    for (const c of cs) {
      if (n <= 0) break;
      const free = c.tiles.filter(([x, z]) => this.t(x, z) === FLOOR); if (!free.length) continue;
      const [x, z] = r.pick(free), kind = kinds.shift(); n--;
      this.traps.push({ kind, x, z, dir: c.dir, phase: r.i(0, 5) });
    }
    // one spike plate out in the open on deeper floors
    if (this.depth > 1) {
      const a = r.pick(this.areas.filter(q => q.kind === 'room')); if (!a) return;
      const c = a.tiles.filter(([x, z]) => !this.prop(x, z) && !(a.grate && a.grate.x === x && a.grate.z === z));
      if (c.length) { const [x, z] = r.pick(c); this.traps.push({ kind: 'spikes', x, z, dir: 0, phase: r.i(0, 5) }); }
    }
  }
  placeMonsters(mids, exit) {
    const r = this.rng, d = this.depth; let gid = 0;
    const put = (list, a, near, minHero) => {
      const g = gid++, spots = a.tiles.filter(([x, z]) => this.t(x, z) === FLOOR && !this.prop(x, z) && !this.traps.some(t => t.x === x && t.z === z) && !this.spawns.some(s => s.x === x && s.z === z) && Math.abs(x - this.hero.x) + Math.abs(z - this.hero.z) >= minHero);
      if (!spots.length) return;
      const c = near || r.pick(spots); spots.sort((p, q) => Math.hypot(p[0] - c[0], p[1] - c[1]) - Math.hypot(q[0] - c[0], q[1] - c[1]));
      list.forEach((type, i) => { const s = spots[i]; if (s) this.spawns.push({ type, x: s[0], z: s[1], group: g, area: a.id }); });
    };
    const packs = {
      1: [[['skeleton'], 4], [['rat', 'rat'], 4], [['slime'], 3]],
      2: [[['skeleton'], 3], [['rat', 'rat', 'rat'], 3], [['slime'], 3], [['skeleton', 'rat'], 2]],
      3: [[['skeleton', 'rat'], 3], [['rat', 'rat', 'rat'], 3], [['slime', 'rat'], 2], [['skeleton', 'skeleton'], 2], [['slime'], 2]],
      4: [[['skeleton', 'skeleton'], 3], [['rat', 'rat', 'rat'], 3], [['slime', 'skeleton'], 3], [['slime', 'slime'], 1], [['skeleton', 'rat', 'rat'], 2]],
    }[Math.min(4, d)];
    let last = null;
    const pack = () => { let p; do p = r.weighted(packs); while (p === last && r.chance(0.85)); last = p; return p; };
    mids.forEach((a, i) => {
      if (i === 0) {
        const h = this.hero; let k = 1; while (this.a(h.x + DX[h.f] * (k + 1), h.z + DZ[h.f] * (k + 1)) === a.id && k < 4) k++;
        put(d === 1 ? ['skeleton'] : pack(), a, [h.x + DX[h.f] * k, h.z + DZ[h.f] * k], 3);
      } else {
        put(d === 1 && i === 1 ? ['rat', 'rat'] : d === 1 && i === 2 ? ['slime'] : pack(), a, a === this.keyRoom ? [this.key.x, this.key.z] : null, 3);
        if (d > 2 && r.chance(Math.min(0.6, (d - 2) * 0.12))) put([r.pick(['rat', 'slime', 'skeleton'])], a, null, 3);
      }
    });
    if (this.boss) { const cx = Math.round((exit.x0 + exit.x1) / 2), cz = Math.round((exit.z0 + exit.z1) / 2); put(['boss'], exit, [cx, cz], 3); }
    else put(d === 1 ? ['skeleton'] : pack(), exit, null, 3);
    for (const c of this.areas.filter(a => a.kind === 'corr')) {
      if (c.door && c.door.locked) continue;
      if (r.chance(d === 1 ? 0.75 : 0.85)) put([r.weighted([['rat', 4], ['slimelet', 2], ['skeleton', d > 2 ? 2 : 0.6]])], c, null, 3);
    }
  }
}
