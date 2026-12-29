import { Dungeon, SOLID, FLOOR, DOOR, STAIRS, N, id } from './dungeon.js';
import { World, PALETTE } from './world.js';
import { AI } from './ai.js';
import { RNG, DX, DZ, TILE, FACING, PI, TAU, clamp, lerp, smooth, easeOut, easeIn, damp, angDiff, yawOf } from './util.js';

// Health is counted in quarter hearts. dist = how far the enemy stands from the eyes in a fight.
export const FOES = {
  skeleton: { hp: 22, strike: 4, dist: 2.20, h: 1.80, cam: 1.60, gold: [4, 7], alert: 'rattle', hit: 'hitBone', die: 'bones' },
  rat: { hp: 10, strike: 2, dist: 1.72, h: 1.38, cam: 1.42, gold: [1, 3], alert: 'squeal', hit: 'hitFlesh', die: 'splat' },
  slime: { hp: 20, strike: 4, dist: 1.98, h: 1.32, cam: 1.45, gold: [2, 4], alert: 'gurgle', hit: 'hitFlesh', die: 'splat' },
  slimelet: { hp: 8, strike: 2, dist: 1.46, h: 0.92, cam: 1.28, gold: [1, 3], alert: 'gurgle', hit: 'hitFlesh', die: 'splat' },
  boss: { hp: 72, strike: 4, dist: 3.35, h: 3.05, cam: 1.62, gold: [38, 50], alert: 'roar', hit: 'hitBone', die: 'bones' },
};
const STEP = 0.35;
const BOSS_1 = ['STRIKE', 'HEAVY', 'GUARD', 'OPEN'], BOSS_2 = ['STRIKE', 'HEAVY', 'GUARD', 'STRIKE', 'HEAVY', 'GUARD', 'HEAVY', 'STRIKE', 'OPEN'];

/**
 * All rules live here. One coroutine (`main`) owns the turn order; it only ever advances by
 * asking `awaitAction()` for the next action, whether that comes from the AI or the player.
 */
export class Game {
  constructor(v, seed) {
    this.v = v; this.time = 0; this.dt = 0; this.over = 0; this.stop = 0; this.anims = [];
    this.mode = 'attract'; this.idle = 0; this.phase = 'explore'; this.accept = false; this.pending = null; this.held = null;
    this.seed = seed >>> 0; this.runs = 0; this.monsters = []; this.round = 0; this.foe = null; this.inCombat = false;
    this.cam = { x: 0, z: 0, h: 1.6, yaw: 0, pitch: -0.05, roll: 0, back: 0, sx: 0, sz: 0, hT: 1.6, pT: -0.05, rT: 0, backT: 0, k: 6, kick: 0, kickV: 0, shake: 0, walk: 0, stepPhase: 0, yawVel: 0 };
    this.fade = 1; this.hurt = 0; this.torchK = 1; this.shownGold = 0; this.vis = new Map();
    this.ai = new AI(this); this.flow = this.main(); this.flow.next();
  }

  // --- coroutine plumbing ------------------------------------------------------
  *tween(d, fn) { let t = this.over; this.over = 0; for (;;) { if (t >= d) { fn(1); this.over = Math.min(t - d, 0.05); return; } fn(t / d); yield; t += this.dt; } }
  *wait(d) { yield* this.tween(d, () => {}); }
  *until(f, max = 3) { let t = 0; while (!f() && t < max) { yield; t += this.dt; } this.over = 0; }
  anim(d, fn, done) { const a = { t: 0, d, fn, done }; this.anims.push(a); return a; }
  tick(dt) {
    this.time += dt; if (this.mode === 'player') { this.idle += dt; if (this.idle >= 15) { this.mode = 'attract'; this.held = null; this.think = 0; this.ai.reset(); } }
    let s = dt; if (this.stop > 0) { this.stop -= dt; s = this.stop > 0 ? 0 : -this.stop; }
    this.dt = s; for (let i = 0; i < this.anims.length; i++) { const a = this.anims[i]; a.t += s; const k = Math.min(1, a.t / a.d); a.fn(k); if (k >= 1) { a.dead = true; a.done?.(); } } this.anims = this.anims.filter(a => !a.dead);
    this.flow.next(); this.updateCam(s);
  }

  // --- input ---------------------------------------------------------------------
  /** The first human input only hands over control; it never triggers an action. */
  takeover() { if (this.mode === 'player') { this.idle = 0; return false; } this.mode = 'player'; this.idle = 0; this.held = null; return true; }
  press(action) { if (this.takeover()) return false; return this.submit(action); }
  /** Single entry point for player, AI and tests. Refused unless the game is waiting for exactly this kind of choice. */
  submit(a) {
    if (!this.accept || this.pending) return false; const fight = a === 'attack' || a === 'block';
    if ((this.phase === 'choose') !== fight || (this.phase !== 'choose' && this.phase !== 'explore')) return false;
    this.pending = a; this.accept = false; return true;
  }
  *awaitAction() {
    this.accept = true; this.pending = null; this.think = 0; this.over = 0; let delay = null;
    for (;;) {
      if (this.pending) { const a = this.pending; this.pending = null; return a; }
      if (this.mode === 'attract') { if (delay === null) { this.plan = this.phase === 'choose' ? this.ai.fight() : this.ai.explore(); delay = this.plan.delay; } this.think += this.dt; if (this.think >= delay) { const a = this.plan.act; delay = null; this.think = 0; if (a && this.submit(a)) continue; } }
      else { delay = null; this.think = 0; if (this.held && this.phase === 'explore' && this.time - this.held.t > this.held.wait) this.submit(this.held.a); }
      yield;
    }
  }

  // --- run and floor ----------------------------------------------------------------
  *main() {
    for (;;) {
      this.newRun(); yield* this.enterFloor(this.startDepth || 1); this.startDepth = 0;
      for (;;) { const r = yield* this.explore(); if (r === 'dead') break; yield* this.descend(); }
      yield* this.die();
    }
  }
  newRun() {
    const s = (this.seed + this.runs * 2654435761) >>> 0; this.runs++; this.runSeed = s; this.rng = new RNG(s ^ 0x5bd1e995); this.ai.rng = new RNG(s ^ 0x1b873593);
    this.hero = { x: 0, z: 0, f: 0, hp: 20, max: 20, gold: 0, slain: 0, depth: 1, sword: 0, torch: 0, heart: 0, potions: 0, key: false, blocks: 0 }; this.shownGold = 0; this.v.hands.setSword(0); this.v.hands.setTorch(0); this.v.lights.torchLv = 0; this.syncHud();
  }
  get dmg() { return 8 + this.hero.sword * 4; }
  *enterFloor(depth) {
    this.phase = 'resolve'; this.fade = 1; yield; const h = this.hero, v = this.v; h.depth = depth; h.key = false;
    for (const m of this.monsters) { v.scene.remove(m.body.group); m.body.dispose(); } this.world?.dispose(); v.fx.reset();
    this.D = new Dungeon(depth, (this.runSeed + depth * 40503) >>> 0); this.world = new World(this.D, v.mats, v.scene); v.puddles.set(v.scene, this.world.puddleGeo); this.world.puddleGeo = null;
    const pal = PALETTE[this.D.theme]; v.lights.setTheme(pal, depth); v.post.u.uCold.value = clamp((depth - 1) / 8); v.fx.dustU.uCol.value.setRGB(...pal.torch);
    this.monsters = this.D.spawns.map((s, i) => this.spawn(s.type, s.x, s.z, s.group, i));
    if (depth === 1) { const m = this.monsters.find(q => q.type === 'skeleton' && this.D.a(q.x, q.z) === this.D.start.id); if (m) { m.hp = m.max = 30; m.script = ['HEAVY', 'STRIKE', 'GUARD']; } } // the first fight introduces the rules this.uid = 1000;
    h.x = this.D.hero.x; h.z = this.D.hero.z; h.f = this.D.hero.f; const c = this.cam; c.x = c.sx = h.x * TILE; c.z = c.sz = h.z * TILE; c.yaw = yawOf(h.f); c.pitch = c.pT = -0.06; c.h = c.hT = 1.6; c.roll = c.rT = 0; c.back = c.backT = 0; c.k = 6; v.hands.to('rest'); v.hands.sword.visible = true; v.hands.flask.visible = false; this.torchK = 1;
    this.seen = new Set(); this.known = new Set(); this.ai.floor(); this.priceAltars(); this.reveal(); this.syncHud(); this.world.group.updateMatrixWorld(true); yield; yield;
    this.anim(0.7, k => { this.fade = 1 - k; }); yield* this.wait(0.15);
  }
  spawn(type, x, z, group, uid) {
    const s = FOES[type], r = this.rng, body = this.v.factory.make(type, PALETTE[this.D.theme]), hp = Math.round(s.hp * Math.pow(1.17, this.hero.depth - 1) * (type === 'rat' ? r.r(0.8, 1.2) : 1));
    const m = { uid, type, spec: s, x, z, group, hp, max: hp, strike: Math.round(s.strike * Math.pow(1.125, this.hero.depth - 1)), body, vx: x * TILE, vz: z * TILE, yaw: r.f() * TAU, noticed: false, alive: true, intent: null, skip: false, vulnerable: false, step: 0, last: null, moving: 0 };
    body.group.position.set(m.vx, 0, m.vz); body.group.rotation.y = m.yaw; body.pose('idle', 0.01); this.v.scene.add(body.group); return m;
  }
  syncHud() { const h = this.hero, u = this.v.hud; u.setHearts(Math.max(0, h.hp), h.max); u.setPotions(h.potions); u.set('gold', this.shownGold); u.set('depth', h.depth); u.set('slain', h.slain); }

  // --- queries ------------------------------------------------------------------------
  at(x, z) { return this.monsters.find(m => m.alive && m.x === x && m.z === z) || null; }
  walk(x, z) { const D = this.D; if (!D.open(x, z) || D.t(x, z) === STAIRS || D.prop(x, z)) return false; const d = D.t(x, z) === DOOR && D.doorAt(x, z); return !d || d.open; }
  opaque(x, z) { const D = this.D; if (!D.open(x, z)) return true; const d = D.t(x, z) === DOOR && D.doorAt(x, z); return !!d && !d.open; }
  los(x0, z0, x1, z1) { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 5); for (let i = 1; i < n; i++) { const x = Math.round(lerp(x0, x1, i / n)), z = Math.round(lerp(z0, z1, i / n)); if ((x !== x0 || z !== z0) && (x !== x1 || z !== z1) && this.opaque(x, z)) return false; } return true; }
  /** Record what the hero can actually see: field of view plus line of sight. */
  reveal() {
    const h = this.hero, D = this.D, fx = DX[h.f], fz = DZ[h.f]; let fresh = 0;
    for (let z = h.z - 10; z <= h.z + 10; z++) for (let x = h.x - 10; x <= h.x + 10; x++) {
      const k = id(x, z); if (this.seen.has(k) || !D.open(x, z)) continue; const dx = x - h.x, dz = z - h.z, d = Math.hypot(dx, dz);
      if (d > 10 || (d > 0.1 && (dx * fx + dz * fz) / d < 0.60 && !(d < 1.1 && dx * fx + dz * fz >= 0))) continue; if (this.los(h.x, h.z, x, z)) { this.seen.add(k); fresh++; }
    }
    for (const m of this.monsters) { if (!m.alive) continue; const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz), see = d < 11 && (d < 1.1 || (dx * fx + dz * fz) / d >= 0.60) && this.los(h.x, h.z, m.x, m.z); if (see) m.spotted = [m.x, m.z]; else if (m.spotted && m.noticed && d < 7) m.spotted = [m.x, m.z]; else if (m.spotted && (m.spotted[0] !== m.x || m.spotted[1] !== m.z) && this.los(h.x, h.z, ...m.spotted)) m.spotted = null; }
    if (fresh) this.ai.progress(); this.vis = this.world.visibleFrom(h.x, h.z); return fresh;
  }
  adjacent() { const h = this.hero; let best = null; for (let i = 0; i < 4; i++) { const d = (h.f + [0, 1, 3, 2][i]) % 4, m = this.at(h.x + DX[d], h.z + DZ[d]); if (m) { best = { m, d }; break; } } return best; }
  /** Breadth-first distances from a tile, for monsters. */
  field(sx, sz, blocked) { const F = new Map([[id(sx, sz), 0]]), q = [[sx, sz]]; while (q.length) { const [x, z] = q.shift(), d = F.get(id(x, z)); if (d > 24) break; for (let k = 0; k < 4; k++) { const nx = x + DX[k], nz = z + DZ[k], i = id(nx, nz); if (!F.has(i) && this.walk(nx, nz) && !(blocked && blocked(nx, nz))) { F.set(i, d + 1); q.push([nx, nz]); } } } return F; }
  pan(x, z) { const c = this.cam, dx = x * TILE - c.x, dz = z * TILE - c.z, d = Math.hypot(dx, dz) || 1; return (dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)) / d * 0.8; }
  sfx(n, m, vol = 1) { if (!m) return this.v.sound.play(n, 0, vol); const d = Math.hypot(m.x - this.hero.x, m.z - this.hero.z); this.v.sound.play(n, d < 0.1 ? 0 : this.pan(m.x, m.z), vol / (1 + d * 0.16)); }

  // --- exploration ---------------------------------------------------------------------
  *explore() {
    const h = this.hero;
    for (;;) {
      if (h.hp <= 0) return 'dead';
      const a = this.adjacent(); if (a) { this.phase = 'resolve'; yield* this.until(() => !a.m.moving); yield* this.combat(a.m, a.d); continue; }
      if (h.potions > 0 && h.hp <= h.max / 2) { yield* this.drink(); continue; }
      this.phase = 'explore'; const act = yield* this.awaitAction(); this.phase = 'resolve'; const r = yield* this.perform(act); if (r) return r;
    }
  }
  *perform(a) {
    const h = this.hero;
    if (a === 'turnLeft') return yield* this.turn(-1); if (a === 'turnRight') return yield* this.turn(1);
    const rel = { forward: 0, back: 2, strafeLeft: 3, strafeRight: 1 }[a]; if (rel === undefined) return; const d = (h.f + rel) % 4, x = h.x + DX[d], z = h.z + DZ[d], D = this.D, t = D.t(x, z), p = D.prop(x, z), door = t === DOOR ? D.doorAt(x, z) : null;
    if (p && p.use && rel === 0) return yield* this.use(p);
    if (door && !door.open && rel === 0) return yield* this.openDoor(door);
    if (t === STAIRS && !(D.boss && this.monsters.some(m => m.alive && m.type === 'boss'))) { if (rel !== 0) { yield* this.bump(d); return; } this.exitDir = d; return 'stairs'; }
    if (!this.walk(x, z) || this.at(x, z)) { yield* this.bump(d); return; }
    // one step = one turn
    const x0 = h.x * TILE, z0 = h.z * TILE, x1 = x * TILE, z1 = z * TILE, c = this.cam; h.x = x; h.z = z; this.tickTraps(); let foot = false; const ph = c.stepPhase; c.walk = 1; c.walkT = this.time;
    yield* this.tween(STEP, k => { c.sx = lerp(x0, x1, k); c.sz = lerp(z0, z1, k); c.stepPhase = ph + k * PI; if (k > 0.45 && !foot) { foot = true; this.sfx('step'); } c.walkT = this.time; });
    this.ai.visited(x, z); this.reveal(); this.trapHero(); if (h.hp > 0) this.monstersTurn();
  }
  *turn(s) {
    const h = this.hero, c = this.cam; h.f = (h.f + s + 4) % 4; yield* this.yawTo(yawOf(h.f)); this.reveal(); }
  *yawTo(y) { const c = this.cam, a = c.yaw, d = angDiff(a, y); if (Math.abs(d) < 0.001) return; const dur = STEP * (Math.abs(d) > 2 ? 1.5 : 1); let last = a; yield* this.tween(dur, k => { c.yaw = a + d * smooth(k); }); c.yaw = y; }
  *bump(d) { const c = this.cam, h = this.hero; this.sfx('bump'); yield* this.tween(0.18, k => { const e = Math.sin(k * PI) * 0.10; c.sx = h.x * TILE + DX[d] * e; c.sz = h.z * TILE + DZ[d] * e; }); }
  tickTraps() { for (const v of this.world.traps) { v.t.phase = (v.t.phase + 1) % 6; this.world.syncTrap(v); const d = Math.hypot(v.t.x - this.hero.x, v.t.z - this.hero.z); if (d < 5 && this.vis.has(this.D.a(v.t.x, v.t.z))) { if (v.t.kind === 'spikes') this.sfx('spikes', v.t); else if (v.t.phase % 3 === 2) this.sfx('blade', v.t); } } }
  static danger(t, phase) { return t.kind === 'spikes' ? phase % 2 === 1 : phase % 3 === 2; }
  trapHero() { const h = this.hero, t = this.D.trapAt(h.x, h.z); if (t && Game.danger(t, t.phase)) this.hurtHero(Math.round(3 + h.depth * 0.4), 0.8); }
  trapMonster(m) { const t = this.D.trapAt(m.x, m.z); if (!m.alive || !t || !Game.danger(t, t.phase)) return; m.hp -= 10 + this.hero.depth * 2; m.body.hit(1); this.sfx(m.spec.hit, m, 0.8); this.v.fx.spark(m.vx, 0.5, m.vz, 14, { col: [2, 1.3, 0.7] }); if (m.hp <= 0) this.kill(m, [0, 0]); }
  notice(m) { for (const o of this.monsters) if (o.alive && !o.noticed && (o === m || (o.group === m.group && Math.hypot(o.x - m.x, o.z - m.z) < 6))) { o.noticed = true; o.body.alertK = 1; this.sfx(o.spec.alert, o); } }
  monstersTurn() {
    const h = this.hero, F = this.field(h.x, h.z), dist = m => F.get(id(m.x, m.z)) ?? 99, near = (x, z) => Math.abs(x - h.x) + Math.abs(z - h.z) === 1; let engaged = this.monsters.some(m => m.alive && near(m.x, m.z));
    for (const m of this.monsters.filter(q => q.alive).sort((a, b) => dist(a) - dist(b))) {
      const d = dist(m); if (!m.noticed) { if (d <= (m.type === 'boss' ? 7 : 6) && this.los(m.x, m.z, h.x, h.z)) this.notice(m); continue; }
      if (d <= 1 || d === 99) continue; let best = null, bd = d; for (let k = 0; k < 4; k++) { const x = m.x + DX[k], z = m.z + DZ[k], q = F.get(id(x, z)); if (q === undefined || q >= bd || q < 1 || this.at(x, z) || (engaged && near(x, z))) continue; best = [x, z]; bd = q; }
      if (best) { this.moveMonster(m, best[0], best[1]); if (near(best[0], best[1])) engaged = true; }
    }
  }
  moveMonster(m, x, z, dur = STEP * 0.92, arc = 0, ox = 0, oz = 0) {
    const x0 = m.vx, z0 = m.vz, x1 = x * TILE + ox, z1 = z * TILE + oz, dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1; m.x = x; m.z = z; m.moving++; m.lookAt = arc ? null : Math.atan2(dx, dz); const ph = m.body.walkPhase || 0;
    this.anim(dur, k => { const s = Math.sin(k * PI) * arc; m.vx = x0 + dx * k - dz / L * s; m.vz = z0 + dz * k + dx / L * s; m.body.walk = Math.min(1, Math.sin(k * PI) * 2.2); m.body.walkPhase = ph + k * L * 2.7; }, () => { m.moving--; m.lookAt = null; m.body.walk = 0; this.trapMonster(m); });
  }
  *openDoor(door) {
    const h = this.hero, v = this.world.doorMap.get(id(door.x, door.z)), sg = door.dir === h.f ? 1 : -1;
    if (door.locked) { if (!h.key) { this.sfx('deny'); yield* this.bump(h.f); return; } this.v.hands.to('use', 10); yield* this.wait(0.30); this.sfx('unlock'); this.v.hud.say('DOOR UNLOCKED'); h.key = false; door.locked = false; const p = v.lock; if (p) this.anim(0.4, k => { p.position.y = 1.18 - k * k * 1.1; p.rotation.z = k * 1.4; }, () => { p.visible = false; }); yield* this.wait(0.42); this.v.hands.to('rest'); }
    door.open = true; this.vis = this.world.visibleFrom(h.x, h.z); this.sfx('door', door); this.ai.progress(); this.tickTraps(); this.anim(0.62, k => { v.leaf.rotation.y = sg * 1.6 * (k < 0.8 ? easeOut(k / 0.8) * 1.02 : lerp(1.02, 1, (k - 0.8) / 0.2)); }); yield* this.wait(0.42); this.reveal(); this.monstersTurn();
  }
  *use(p) {
    const D = this.D, W = this.world, h = this.hero, v = this.v, c = this.cam; this.ai.progress();
    if (p.type === 'chest') {
      if (p.opened) return yield* this.bump(h.f); p.opened = true; c.pT = -0.42; this.sfx('chest'); v.hands.to('use', 8); yield* this.wait(0.22); W.chestMap.get(id(p.x, p.z)).target = 1; yield* this.wait(0.34); const x = p.x * TILE, z = p.z * TILE; this.gainGold(p.gold, x, 0.7, z); if (p.potions) this.gainPotion(x, 0.6, z); this.anim(0.5, k => { W.chestMap.get(id(p.x, p.z)).gold.scale.y = 1 - k * 0.55; }); yield* this.wait(0.62); c.pT = -0.06; v.hands.to('rest'); p.use = false; this.endUse();
    } else if (p.type === 'key') {
      h.key = true; const m = W.keyMesh; W.keyMesh = null; this.sfx('key'); v.hud.say('KEY FOUND'); v.hands.to('use', 8); const a = m.position.clone(), fwd = [DX[h.f], DZ[h.f]]; this.anim(0.55, k => { const e = smooth(k); m.position.set(lerp(a.x, h.x * TILE + fwd[0] * 0.55, e), a.y + Math.sin(k * PI) * 0.18 - k * 0.12, lerp(a.z, h.z * TILE + fwd[1] * 0.55, e)); m.rotation.y += 0.16; m.scale.setScalar(1.25 * (1 - k * 0.7)); }, () => { m.visible = false; }); yield* this.wait(0.5); p.use = false; p.taken = true; v.hands.to('rest'); this.endUse();
    } else if (p.type === 'altar') {
      const cost = this.price(p.kind), a = W.altarMap.get(p.kind); if (h.gold < cost) { this.sfx('deny'); a.pulse = 0.4; yield* this.bump(h.f); return; }
      h.gold -= cost; this.shownGold = h.gold; a.pulse = 1; this.sfx('shrine'); const base = p.x * TILE + DX[p.d] * 0.8, bz = p.z * TILE + DZ[p.d] * 0.8; v.fx.spark(base, 1.7, bz, 60, { col: p.kind === 'heart' ? [2.6, 0.4, 0.3] : p.kind === 'sword' ? [1.4, 1.8, 2.6] : [3, 1.5, 0.4], sp: 1.8, g: 0.6, life: 1.1 });
      if (p.kind === 'heart') { h.heart++; h.max += 4; h.hp = Math.min(h.max, h.hp + 8); v.hands.to('use', 7); yield* this.wait(0.75); }
      else { const sw = p.kind === 'sword'; v.hands.to(sw ? 'down' : 'use', 9); yield* this.wait(0.36); if (sw) { h.sword++; v.hands.setSword(h.sword); } else { h.torch++; v.hands.setTorch(h.torch); v.lights.torchLv = h.torch; v.lights.flash = 1; } v.hands.to('use', 8); yield* this.wait(0.7); }
      v.hands.to('rest'); this.priceAltars(); this.syncHud(); this.endUse();
    }
  }
  endUse() { this.tickTraps(); this.reveal(); this.monstersTurn(); }
  price(kind) { const h = this.hero; return kind === 'heart' ? 16 + h.heart * 11 : kind === 'sword' ? 22 + h.sword * 17 : 10 + h.torch * 9; }
  priceAltars() { for (const k of ['heart', 'sword', 'torch']) this.world.setAltar(k, this.price(k), this.hero.gold >= this.price(k)); }
  gainGold(n, x, y, z) { this.hero.gold += n; const c = clamp(Math.round(n * 0.7), 3, 16); this.coinV = Math.max(1, Math.ceil(n / c)); this.v.fx.coins(x, y, z, c); this.priceAltars(); }
  onCoin() { this.shownGold = Math.min(this.hero.gold, this.shownGold + this.coinV); this.sfx('coin'); }
  gainPotion(x, y, z) { this.hero.potions++; this.v.flyFlask(this, x, y, z); }
  *drink() {
    this.phase = 'resolve'; const h = this.hero, H = this.v.hands, c = this.cam; H.to('down', 13); yield* this.wait(0.26); H.sword.visible = false; H.flask.visible = true; H.cork.visible = true; H.drink = 0; H.to('flask', 9); yield* this.wait(0.34); H.cork.visible = false; this.sfx('potion'); H.to('sip', 9); c.pT = 0.10; const hp0 = h.hp, hp1 = Math.min(h.max, h.hp + Math.max(10, Math.round(h.max * 0.45))); h.potions--; this.v.hud.setPotions(h.potions);
    yield* this.tween(0.85, k => { h.hp = Math.round(lerp(hp0, hp1, k)); this.v.hud.setHearts(h.hp, h.max); }); c.pT = -0.06; H.to('down', 11); yield* this.wait(0.28); H.flask.visible = false; H.sword.visible = true; H.to('rest', 9); yield* this.wait(0.12); this.ai.progress();
  }

  // --- combat -----------------------------------------------------------------------------
  /** Turn to the enemy and settle it at its fighting distance, centred in view. */
  *face(m, d) {
    const h = this.hero, c = this.cam, s = m.spec; h.f = d; if (!m.noticed) this.notice(m); m.body.fight = 1; m.front = true;
    let off = s.dist - TILE, back = 0; if (off > 0 && !this.walk(m.x + DX[d], m.z + DZ[d])) { const b = (d + 2) % 4, room = this.walk(h.x + DX[b], h.z + DZ[b]) && !this.at(h.x + DX[b], h.z + DZ[b]) ? 0.95 : 0.35; back = Math.min(room, off - 0.15); off = 0.15; }
    c.hT = s.cam; c.pT = Math.atan2(s.h * 0.55 - s.cam, s.dist) * 0.62; c.backT = back; c.k = 6; this.v.hands.to('fight', 7); m.off = off; this.moveMonster(m, m.x, m.z, 0.3, 0, DX[d] * off, DZ[d] * off); m.lookAt = null; m.body.pose('idle', 0.25);
    this.v.hud.showFoe(m.type === 'boss'); this.v.hud.setFoeHp(m.hp / m.max); this.v.hud.setIntent(null); this.v.hud.buttons(true, false); yield* this.yawTo(yawOf(d)); yield* this.until(() => !m.moving, 0.5);
  }
  *combat(m, d) {
    const h = this.hero, hud = this.v.hud; this.inCombat = true; this.round = 0; h.blocks = 0; let foe = m; this.foe = foe; this.ai.progress(); yield* this.face(foe, d); this.shuffle(foe);
    for (;;) {
      this.round++; this.ai.progress();
      // (a) the enemy shows its intent
      this.chooseIntent(foe); yield* this.wait(0.30);
      // (b) the hero chooses
      this.phase = 'choose'; hud.buttons(true, true); const act = yield* this.awaitAction(); this.phase = 'resolve'; hud.buttons(true, false); hud.choose(act);
      // (c) the hero's action resolves
      const block = act === 'block'; if (block) { h.blocks++; yield* this.raiseBlock(); } else { h.blocks = 0; foe = yield* this.heroAttack(foe); }
      // (d) the enemy's intent resolves, if it is still alive
      if (foe.alive) yield* this.foeActs(foe, block);
      if (block) { this.v.hands.to('fight', 10); this.torchK = 1; }
      if (h.hp <= 0) break;
      // (e) next round, or the next in line steps up
      if (!foe.alive) { const nx = this.nextFoe(foe); if (!nx) break; this.foe = foe = nx.m; yield* this.stepUp(nx); }
      else if (foe.type === 'rat' && foe.struck) { foe = yield* this.ratSwap(foe); }
      foe.struck = false; this.shuffle(foe);
    }
    hud.hideFoe(); hud.buttons(false, false); hud.unchoose(); this.inCombat = false; this.foe = null; h.blocks = 0; const c = this.cam; c.hT = 1.6; c.pT = -0.06; c.backT = 0; for (const o of this.monsters) { o.front = false; o.body.fight = 0; }
    if (h.hp > 0) { this.v.hands.to('rest', 6); yield* this.wait(0.34); this.reveal(); }
  }
  chooseIntent(m) {
    const r = this.rng; m.staggered = m.skip; let i;
    if (m.skip) i = 'OPEN';
    else if (m.type === 'boss') { const pat = m.hp <= m.max / 2 ? BOSS_2 : BOSS_1; if (m.hp <= m.max / 2 && !m.rage) { m.rage = true; m.step = 0; m.body.rage = 1; this.sfx('roar', m); this.shake(0.5); } i = pat[m.step++ % pat.length]; }
    else if (m.type === 'rat') i = m.last === 'OPEN' ? 'STRIKE' : r.weighted([['STRIKE', 0.8], ['OPEN', 0.2]]);
    else if (m.type === 'slime' || m.type === 'slimelet') { if (m.step === 0 && m.last === null) m.step = r.i(0, 1); i = m.step++ % 2 ? 'STRIKE' : 'OPEN'; }
    else if (m.script && m.script.length) i = m.script.shift();
    else i = r.weighted([['STRIKE', 0.42], ['HEAVY', m.last === 'HEAVY' ? 0.08 : 0.34], ['GUARD', m.last === 'GUARD' ? 0 : 0.24]]);
    if (!m.skip) m.last = i; m.intent = i; const show = m.staggered ? 'STAGGER' : i; m.body.setIntent(show, i === 'HEAVY' ? 0.42 : 0.24); this.v.hud.setIntent(show);
  }
  *raiseBlock() { this.v.hands.to('block', 17); this.torchK = 1.12; yield* this.wait(0.20); }
  *heroAttack(m) {
    const H = this.v.hands, h = this.hero, i = this.rng.i(0, 2), guard = m.intent === 'GUARD' && !m.staggered; H.startSwing(i); this.sfx('swing'); yield* this.tween(0.17, k => H.setSwing(0, k)); yield* this.tween(0.075, k => H.setSwing(1, k));
    // exactly one hit, at exactly one moment
    let d = this.dmg; if (m.vulnerable) { d *= 2; m.vulnerable = false; } if (guard) d = Math.max(1, Math.round(d / 4)); m.hp = Math.max(0, m.hp - d); this.v.hud.setFoeHp(m.hp / m.max);
    const dir = [DX[h.f], DZ[h.f]], y = m.spec.h * 0.62, px = m.vx - dir[0] * 0.35, pz = m.vz - dir[1] * 0.35, big = d >= this.dmg * 2; this.stop = big ? 0.12 : 0.075; this.shake(big ? 0.55 : 0.32); m.body.hit(guard ? 0.4 : big ? 1.7 : 1); this.sfx(guard ? 'hitGuard' : m.spec.hit);
    if (guard) this.v.fx.spark(px, y, pz, 16, { sp: 2.6 }); else if (m.spec.hit === 'hitBone') { this.v.fx.spark(px, y, pz, 20, { sp: 3 }); for (let k = 0; k < (big ? 5 : 3); k++) this.v.fx.toss(k % 2 ? 'rib' : 'bone', px, y, pz, { s: 0.42, dir: [-dir[0] * 1.1, -dir[1] * 1.1], r: 0.02, life: 16 }); } else { const c = this.gooCol(m); this.v.fx.spark(px, y, pz, 16, { col: [c[0] * 8, c[1] * 8, c[2] * 8], sp: 2.4, size: 0.026 }); for (let k = 0; k < 4; k++) this.v.fx.toss('goo', px, y, pz, { s: 0.05, col: c, r: 0.02, life: 16 }); }
    if (m.hp <= 0) { this.kill(m, [dir[0] * 1.6, dir[1] * 1.6]); this.v.hud.setIntent(null); }
    yield* this.tween(0.17, k => H.setSwing(2, k)); H.endSwing(); H.to('fight', 9);
    if (m.alive && m.type === 'slime' && !m.split) return yield* this.splitSlime(m); yield* this.wait(m.alive ? 0.13 : 0.10); return m;
  }
  gooCol(m) { return m.type === 'rat' ? [0.060, 0.012, 0.010] : PALETTE[this.D.theme].slime.map(v => v * 0.16); }
  kill(m, dir) {
    m.alive = false; m.hp = 0; const h = this.hero, r = this.rng, s = m.spec, boss = m.type === 'boss'; h.slain++; this.ai.progress(); this.sfx(s.die, m); this.v.scene.remove(m.body.group);
    if (s.hit === 'hitBone') this.v.fx.burstBones(m.vx, m.vz, s.h * 0.85, dir, boss ? 3 : 1); else { this.v.fx.burstGoo(m.vx, m.vz, s.h * 0.8, dir, this.gooCol(m), m.type === 'slime' ? 18 : 12); if (m.type === 'rat') for (let i = 0; i < 6; i++) this.v.fx.toss(i % 3 ? 'bone' : 'rib', m.vx, 0.5, m.vz, { s: 0.45, dir, r: 0.02 }); }
    this.gainGold(Math.round(r.i(...s.gold) * (1 + (h.depth - 1) * 0.12)), m.vx, s.h * 0.5, m.vz); if (boss || r.chance(m.type === 'slimelet' ? 0.03 : 0.09)) this.gainPotion(m.vx, s.h * 0.5, m.vz); if (boss) { this.shake(1); if (this.world.gate) { this.world.gate.target = 1; this.sfx('gate', this.D.stairs); } } this.syncHud();
  }
  *foeActs(m, block) {
    if (m.staggered) { m.skip = false; m.staggered = false; m.body.setIntent(null, 0.3); this.v.hud.setIntent(null); yield* this.wait(0.22); return; }
    if (m.intent === 'GUARD' || m.intent === 'OPEN') { yield* this.wait(block ? 0.34 : 0.16); m.body.setIntent(null, 0.24); this.v.hud.setIntent(null); return; }
    const h = this.hero, heavy = m.intent === 'HEAVY', b = m.body, dir = [DX[h.f], DZ[h.f]], reach = m.type === 'boss' ? 0.75 : m.type === 'skeleton' ? 0.42 : m.type === 'rat' ? 0.25 : 0.2, x0 = m.vx, z0 = m.vz;
    b.pose(heavy ? 'windup' : 'cock', heavy ? 0.34 : 0.12); this.sfx('whoosh', m, heavy ? 1 : 0.7); yield* this.wait(heavy ? 0.36 : 0.13); b.pose(heavy ? 'heavyHit' : 'strikeHit', 0.11, easeIn); yield* this.tween(0.105, k => { m.vx = x0 - dir[0] * reach * k; m.vz = z0 - dir[1] * reach * k; }); m.struck = true;
    const full = m.strike * (heavy ? 2 : 1), first = h.blocks === 1, beast = m.type !== 'skeleton' && m.type !== 'boss'; let push = 0;
    if (block && first) { // clean block
      this.stop = 0.07; this.shake(heavy ? 0.5 : 0.28); this.v.hands.kick(heavy ? 3.4 : 2.1); const p = this.v.guardPoint(); this.v.fx.spark(p.x, p.y, p.z, heavy ? 46 : 28, { sp: heavy ? 4.4 : 3.4, size: 0.015, dir: [dir[0] * 0.2, 0.4, dir[1] * 0.2] }); if (beast) { this.sfx('half', null, 0.6); this.sfx('burn'); this.sfx(m.type === 'rat' ? 'squeal' : 'gurgle', m); m.skip = true; m.struck = false; b.burn(); this.v.lights.flash = 0.9; this.v.fx.spark(m.vx - dir[0] * 0.3, m.spec.h * 0.65, m.vz - dir[1] * 0.3, 40, { col: [3.2, 1.2, 0.2], sp: 2, g: -0.6, life: 0.8 }); b.pose('STAGGER', 0.16); push = 0.30; } else { this.sfx('clang'); if (heavy) { m.skip = true; m.vulnerable = true; this.sfx('stagger'); b.hit(0.8); b.flash = 0.5; b.pose('STAGGER', 0.18); push = 0.28; } }
    } else if (block) { this.stop = 0.05; this.shake(0.45); this.v.hands.kick(3.6); const p = this.v.guardPoint(); this.v.fx.spark(p.x, p.y, p.z, 12, { sp: 2.4 }); this.sfx('half'); this.hurtHero(Math.ceil(full / 2), 0.6); }
    else { this.hurtHero(full, heavy ? 1.3 : 1); }
    yield* this.wait(0.09); if (!push) b.setIntent(null, 0.26); this.v.hud.setIntent(null); yield* this.tween(0.24, k => { const e = easeOut(k); m.vx = lerp(x0 - dir[0] * reach, x0 + dir[0] * push, e); m.vz = lerp(z0 - dir[1] * reach, z0 + dir[1] * push, e); }); if (push) this.anim(0.4, k => { if (!m.alive) return; const e = smooth(k); m.vx = lerp(x0 + dir[0] * push, x0, e); m.vz = lerp(z0 + dir[1] * push, z0, e); });
  }
  hurtHero(d, k = 1) { const h = this.hero; h.hp = Math.max(0, h.hp - d); this.hurt = Math.min(1, 0.65 + k * 0.35); this.cam.kickV += 1.5 * k; this.cam.rollV = (this.cam.rollV || 0) + (this.rng.f() < 0.5 ? -1 : 1) * 0.7 * k; this.shake(0.5 * k); this.sfx('hurt'); this.syncHud(); }
  shake(a) { this.cam.shake = Math.min(1, Math.max(this.cam.shake, a)); }
  /** Monsters that wait their turn: noticed, close by, and not the front one. */
  waiting(foe) { const F = this.field(foe.x, foe.z, (x, z) => x === this.hero.x && z === this.hero.z); return this.monsters.filter(m => m.alive && m !== foe && m.noticed && (F.get(id(m.x, m.z)) ?? 99) <= 6).sort((a, b) => F.get(id(a.x, a.z)) - F.get(id(b.x, b.z))); }
  /** Waiting monsters drift, one tile per round, to spots visibly behind the front enemy. */
  shuffle(foe) {
    const h = this.hero, d = h.f, L = (d + 1) % 4, near = (x, z) => Math.abs(x - h.x) + Math.abs(z - h.z) <= 1, spots = [[1, 0], [1, 1], [1, -1], [2, 0], [2, 1], [2, -1], [3, 0]].map(([a, b]) => [foe.x + DX[d] * a + DX[L] * b, foe.z + DZ[d] * a + DZ[L] * b]).filter(([x, z]) => this.walk(x, z) && !near(x, z)), F = this.field(foe.x, foe.z, near); const list = this.waiting(foe), free = spots.filter(([x, z]) => F.has(id(x, z)));
    for (const m of list) {
      const g = free.shift(); if (!g || (m.x === g[0] && m.z === g[1])) continue; const G = this.field(g[0], g[1], (x, z) => near(x, z) || (x === foe.x && z === foe.z)); let bd = G.get(id(m.x, m.z)) ?? 99, best = null; if (bd === 99) { const q = this.field(g[0], g[1]); bd = q.get(id(m.x, m.z)) ?? 99; }
      for (let k = 0; k < 4; k++) { const x = m.x + DX[k], z = m.z + DZ[k], q = G.get(id(x, z)); if (q !== undefined && q < bd && !this.at(x, z)) { bd = q; best = [x, z]; } } if (best) this.moveMonster(m, best[0], best[1], 0.42);
    }
  }
  nextFoe(dead) {
    const h = this.hero, a = this.adjacent(); if (a) return { m: a.m, d: a.d, path: [] };
    const F = this.field(h.x, h.z), c = this.monsters.filter(m => m.alive && m.noticed && (F.get(id(m.x, m.z)) ?? 99) <= 4).sort((p, q) => F.get(id(p.x, p.z)) - F.get(id(q.x, q.z)));
    for (const m of c) { const path = []; let x = m.x, z = m.z, d = F.get(id(x, z)), ok = true; while (d > 1) { let n = null; for (let k = 0; k < 4; k++) { const X = x + DX[k], Z = z + DZ[k]; if (F.get(id(X, Z)) === d - 1 && !this.at(X, Z)) { n = [X, Z]; if (X === dead.x && Z === dead.z) break; } } if (!n) { ok = false; break; } path.push(n); [x, z] = n; d--; } if (ok) { let f = h.f; for (let k = 0; k < 4; k++) if (h.x + DX[k] === x && h.z + DZ[k] === z) f = k; return { m, d: f, path }; } }
    return null;
  }
  *stepUp({ m, d, path }) { this.v.hud.hideFoe(); yield* this.wait(0.12); yield* this.until(() => !m.moving); this.sfx(m.spec.alert, m, 0.8); for (const [x, z] of path) { this.moveMonster(m, x, z, 0.26); yield* this.wait(0.26); } yield* this.until(() => !m.moving); if (!m.alive) { const n = this.nextFoe(m); if (n) { this.foe = n.m; yield* this.stepUp(n); } return; } yield* this.face(m, d); }
  *ratSwap(front) {
    const nx = this.waiting(front).find(m => m.type === 'rat' && !m.moving && Math.abs(m.x - front.x) + Math.abs(m.z - front.z) <= 2); if (!nx) return front; const fx = front.x, fz = front.z, d = this.hero.f, off = nx.spec.dist - TILE; this.sfx('squeak', front); this.v.hud.hideFoe(); front.front = false; front.body.fight = 0; nx.body.fight = 1; nx.front = true;
    this.moveMonster(front, nx.x, nx.z, 0.40, 0.55); this.moveMonster(nx, fx, fz, 0.40, 0.55, DX[d] * off, DZ[d] * off); nx.body.pose('idle', 0.3); front.body.pose('idle', 0.3); this.foe = nx; yield* this.wait(0.40); yield* this.until(() => !nx.moving && !front.moving); if (!nx.alive || !front.alive) return nx.alive ? nx : front; this.v.hud.showFoe(false); this.v.hud.setFoeHp(nx.hp / nx.max); return nx;
  }
  *splitSlime(big) {
    const h = this.hero, d = h.f, r = this.rng, hp = Math.max(2, Math.round(big.hp * 0.62)); big.alive = false; big.split = true; this.v.scene.remove(big.body.group); this.sfx('splat'); this.v.fx.burstGoo(big.vx, big.vz, 1, [0, 0], this.gooCol(big), 9);
    const F = this.field(big.x, big.z, (x, z) => Math.abs(x - h.x) + Math.abs(z - h.z) <= 1), slots = [...F.entries()].filter(([k, v]) => v > 0).sort((a, b) => a[1] - b[1]).map(([k]) => [k % N, Math.floor(k / N)]).filter(([x, z]) => !this.at(x, z)); const back = slots.find(([x, z]) => x === big.x + DX[d] && z === big.z + DZ[d]) || slots[0];
    const mk = (x, z) => { const s = this.spawn('slimelet', x, z, big.group, this.uid++); s.hp = s.max = hp; s.noticed = true; s.vx = big.vx; s.vz = big.vz; s.yaw = big.yaw; this.monsters.push(s); return s; }; const a = mk(big.x, big.z), off = a.spec.dist - TILE; a.front = true; a.intent = big.intent; a.staggered = false; a.last = big.intent; a.step = big.intent === 'STRIKE' ? 0 : 1; a.body.fight = 1; this.foe = a;
    this.moveMonster(a, a.x, a.z, 0.32, 0, DX[d] * off, DZ[d] * off); if (back) { const b = mk(back[0], back[1]); b.step = 0; b.last = 'STRIKE'; this.moveMonster(b, back[0], back[1], 0.36, 0.3); } this.cam.hT = a.spec.cam; this.cam.pT = Math.atan2(a.spec.h * 0.55 - a.spec.cam, a.spec.dist) * 0.62; this.v.hud.setFoeHp(1); a.body.setIntent(a.intent, 0.2); yield* this.wait(0.36); return a;
  }

  // --- leaving ----------------------------------------------------------------------------
  *descend() {
    this.phase = 'resolve'; const h = this.hero, c = this.cam, d = this.exitDir, x0 = c.sx, z0 = c.sz; this.sfx('stairs'); c.k = 8; const ph = c.stepPhase; c.pT = -0.30; let n = 0; const st = this.D.stairs; yield* this.tween(1.75, k => { const s = k * 4.3; c.sx = x0 + DX[d] * s; c.sz = z0 + DZ[d] * s; const fall = Math.max(0, s - 1.0); c.hT = 1.6 - fall * 0.675; c.h = damp(c.h, c.hT, 14, this.dt || 0.016); c.stepPhase = ph + k * PI * 4.5; c.walk = 1; c.walkT = this.time; this.fade = clamp((k - 0.48) / 0.46); if (Math.floor(k * 5) > n) { n++; this.sfx('step', null, 0.8); } }); yield* this.enterFloor(h.depth + 1);
  }
  *die() {
    const c = this.cam, h = this.hero, v = this.v; this.phase = 'resolve'; this.sfx('death'); v.hands.to('dead', 5); c.hT = 0.24; c.pT = 0.16; c.rT = 0.95; c.k = 3.2; this.anim(1.3, k => { this.torchK = 1 - k * 0.62; }); yield* this.wait(1.15); this.shake(0.4); this.sfx('bump'); v.hud.death(h.depth, h.slain); yield* this.wait(3.4); this.anim(0.5, k => { this.fade = k; }); yield* this.wait(0.55); v.hud.hideDeath();
  }

  updateCam(dt) {
    const c = this.cam; if (dt <= 0) return; const k = 1 - Math.exp(-26 * dt); c.x += (c.sx - c.x) * k; c.z += (c.sz - c.z) * k; c.h = damp(c.h, c.hT, c.k, dt); c.pitch = damp(c.pitch, c.pT, c.k, dt); c.roll = damp(c.roll, c.rT, c.k, dt); c.back = damp(c.back, c.backT, 6, dt); c.shake = Math.max(0, c.shake - dt * 3.6); if (this.time - (c.walkT || 0) > 0.05) c.walk = 0;
    c.kickV += (-c.kick * 190 - c.kickV * 17) * dt; c.kick += c.kickV * dt; c.rollV = (c.rollV || 0) + (-(c.rollK || 0) * 170 - (c.rollV || 0) * 15) * dt; c.rollK = (c.rollK || 0) + c.rollV * dt; c.yawVel = damp(c.yawVel, angDiff(c.lastYaw ?? c.yaw, c.yaw) / dt, 20, dt); c.lastYaw = c.yaw; this.hurt = Math.max(0, this.hurt - dt * 2.4);
    for (const m of this.monsters) { if (!m.alive) continue; const want = m.lookAt ?? (m.noticed ? Math.atan2(c.x - m.vx, c.z - m.vz) : m.yaw); m.yaw += angDiff(m.yaw, want) * (1 - Math.exp(-12 * dt)); m.body.group.position.set(m.vx, 0, m.vz); m.body.group.rotation.y = m.yaw; }
    if (this.shownGold !== this.hero.gold && !this.v.fx.kinds.coin.list.length) this.shownGold = this.hero.gold; this.v.hud.set('gold', this.shownGold);
  }
}
