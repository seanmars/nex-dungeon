import { N, id, DOOR, STAIRS } from './dungeon.js';
import { RNG, DX, DZ, clamp } from './util.js';

const F6 = 6, STATES = N * N * 4 * F6, COST = { forward: 10, turn: 9, strafe: 13, back: 17, danger: 70 };

/**
 * Plays through the same submit() door as a human. It knows only tiles in `game.seen`,
 * and trap timing it could read off the visible rhythm.
 */
export class AI {
  constructor(game) { this.g = game; this.rng = new RNG(1); this.dist = new Int32Array(STATES); this.gen = new Int32Array(STATES); this.par = new Int32Array(STATES); this.act = new Uint8Array(STATES); this.tag = 0; this.goal = null; this.ban = new Map(); this.last = 0; this.visits = new Map(); }
  floor() { this.goal = null; this.ban.clear(); this.visits.clear(); this.last = this.g.time; this.thorough = this.rng.chance(0.55); this.area = -1; this.bias = new Map(); }
  reset() { this.goal = null; this.last = this.g.time; }
  progress() { this.last = this.g.time; }
  visited(x, z) { const k = id(x, z), n = (this.visits.get(k) || 0) + 1; this.visits.set(k, n); if (n <= 2) this.progress(); }
  get label() { return this.g.inCombat ? 'fight ' + (this.g.foe?.type || '') : this.goal ? this.goal.kind : 'look around'; }

  // --- combat: read the intent, weigh the trade ---------------------------------------
  fight() {
    const g = this.g, m = g.foe, h = g.hero, r = this.rng, delay = r.r(0.42, 0.78), say = act => ({ act, delay });
    const guard = m.intent === 'GUARD' && !m.staggered, hit = Math.round(g.dmg * (m.vulnerable ? 2 : 1) * (guard ? 0.25 : 1)), kills = hit >= m.hp, ratio = h.hp / h.max, fresh = h.blocks === 0;
    if (m.staggered || m.intent === 'OPEN' || guard || kills) return say('attack');
    const s = m.strike;
    if (m.intent === 'HEAVY') return say(fresh ? 'block' : ratio > 0.6 && h.hp > s * 3 ? 'attack' : 'block');
    if (!fresh) return say(h.hp > s * 1.5 ? 'attack' : 'block');           // a second block only halves it: trade instead
    const beast = m.type !== 'skeleton' && m.type !== 'boss', boss = m.type === 'boss', trade = boss ? (h.hp > s * 2 ? 1 : 0) /* its HEAVY follows: save the block */ : beast ? (ratio > 0.8 ? 0.35 : 0.08) : ratio === 1 ? 0.95 : ratio > 0.85 ? 0.7 : ratio > 0.55 ? 0.34 : 0.05;
    return say(h.hp > s && r.chance(trade) ? 'attack' : 'block');
  }

  // --- exploration ----------------------------------------------------------------------
  known(x, z) { return this.g.seen.has(id(x, z)); }
  goals() {
    const g = this.g, D = g.D, h = g.hero, out = [], add = (kind, x, z, w, enter = true) => { const k = kind + ':' + x + ',' + z; if ((this.ban.get(k) || 0) > g.time) return; if (!this.bias.has(k)) this.bias.set(k, this.rng.r(0, 14)); out.push({ kind, x, z, enter, key: k, w: w + this.bias.get(k) }); };
    for (const m of g.monsters) if (m.alive && m.spotted) add('monster', ...m.spotted, m.noticed ? -400 : -120);
    for (const p of D.props.values()) { if (!p.use || !this.known(p.x, p.z)) continue; if (p.type === 'chest') add('chest', p.x, p.z, -60); else if (p.type === 'key') add('key', p.x, p.z, -40); else if (p.type === 'altar' && h.gold >= g.price(p.kind)) add('shrine', p.x, p.z, -30 + (this.want() === p.kind ? 0 : 60)); }
    const front = h.key && !this.thorough ? 160 : 0; for (const k of g.seen) { const x = k % N, z = Math.floor(k / N), door = D.t(x, z) === DOOR ? D.doorAt(x, z) : null; if (door && !door.open) { if (!door.locked) add('door', x, z, 20 + front); else if (h.key) add('unlock', x, z, this.thorough ? 120 : 10); continue; } if (D.t(x, z) === STAIRS) { if (!(D.boss && g.monsters.some(m => m.alive && m.type === 'boss'))) add('stairs', x, z, 140 + (this.thorough && !h.key ? 60 : 0)); continue; } if (D.prop(x, z)) continue; for (let d = 0; d < 4; d++) { const X = x + DX[d], Z = z + DZ[d]; if (D.open(X, Z) && !this.known(X, Z)) { const same = D.a(X, Z) === D.a(x, z); add('explore', X, Z, (same ? 70 : 15) + front); } } }
    return out;
  }
  want() { const h = this.g.hero; if (this.wantFor !== h.sword + h.heart + h.torch + h.depth * 100) { this.wantFor = h.sword + h.heart + h.torch + h.depth * 100; this.wanted = this.rng.weighted([['heart', h.max < 32 ? 3 : 1.5], ['sword', h.sword <= h.heart ? 4 : 2], ['torch', h.torch < 3 ? 1.6 : 0.4]]); } return this.wanted; }

  /** Uniform-cost search over (tile, facing, trap phase). Returns {cost, first} per reachable goal. */
  search(goals) {
    const g = this.g, h = g.hero, D = g.D, T = new Map(goals.map(q => [id(q.x, q.z), q])), tag = ++this.tag, B = [], best = new Map(), start = (id(h.x, h.z) * 4 + h.f) * F6; const push = (s, c, p, a) => { if (this.gen[s] === tag && this.dist[s] <= c) return; this.gen[s] = tag; this.dist[s] = c; this.par[s] = p; this.act[s] = a; (B[c] ||= []).push(s); };
    const first = (s, a) => { while (s !== start) { a = this.act[s]; s = this.par[s]; } return a; }; push(start, 0, -1, 0); let left = T.size;
    for (let c = 0; c < B.length && c < 1400 && left > 0; c++) { const L = B[c]; if (!L) continue; for (let i = 0; i < L.length; i++) { const s = L[i]; if (this.dist[s] !== c) continue; const ph = s % F6, r = (s - ph) / F6, f = r % 4, k = (r - f) / 4, x = k % N, z = (k - x) / N;
      for (const [rel, a, w] of [[0, 1, COST.forward], [1, 2, COST.strafe], [3, 3, COST.strafe], [2, 4, COST.back]]) { const d = (f + rel) % 4, X = x + DX[d], Z = z + DZ[d], K = id(X, Z), goal = T.get(K); if (goal && rel === 0 && !best.has(goal.key)) { best.set(goal.key, { cost: c + w, first: first(s, a) }); left--; } if (!this.known(X, Z) || !g.walk(X, Z) || g.at(X, Z)) continue; const np = (ph + 1) % F6, t = D.trapAt(X, Z); let cost = w + Math.min(12, (this.visits.get(K) || 0)); if (t && g.constructor.danger(t, (t.phase + np) % 6)) cost += COST.danger; push((K * 4 + f) * F6 + np, c + cost, s, a); }
      push((k * 4 + (f + 1) % 4) * F6 + ph, c + COST.turn, s, 5); push((k * 4 + (f + 3) % 4) * F6 + ph, c + COST.turn, s, 6); } }
    return best;
  }
  explore() {
    const g = this.g, r = this.rng, h = g.hero, names = [null, 'forward', 'strafeRight', 'strafeLeft', 'back', 'turnRight', 'turnLeft'], stuck = g.time - this.last > 6;
    if (stuck) { if (this.goal) this.ban.set(this.goal.key, g.time + 20); this.goal = null; this.last = g.time; }
    const goals = this.goals(), best = this.search(goals); let pick = null, ps = 1e9; for (const q of goals) { const b = best.get(q.key); if (!b) continue; let s = b.cost + q.w; if (this.goal && this.goal.key === q.key) s -= 25; if (s < ps) { ps = s; pick = { q, b }; } }
    const a = g.D.a(h.x, h.z), arrive = a !== this.area && g.D.areas[a].kind !== 'corr'; this.area = a;
    if (!pick) { this.goal = null; const o = ['forward', 'strafeLeft', 'strafeRight', 'back'].filter((n, i) => { const d = (h.f + [0, 3, 1, 2][i]) % 4; return g.walk(h.x + DX[d], h.z + DZ[d]); }); return { act: o.length && r.chance(0.6) ? r.pick(o) : 'turnRight', delay: 0.2 }; }
    const same = this.goal && this.goal.key === pick.q.key; this.goal = pick.q; const kind = pick.q.kind, close = pick.b.cost <= 10; return { act: names[pick.b.first], delay: stuck ? 0 : arrive ? r.r(0.10, 0.28) : close && kind === 'shrine' ? 0.45 : close && (kind === 'chest' || kind === 'door' || kind === 'key') ? 0.12 : same ? 0 : r.r(0, 0.10) };
  }
}
