import * as THREE from 'three';
import { clamp, damp, lerp } from './util.js';

const POOL = 6, COLD = 3;

/**
 * Hero torch (live shadows) + a pool of shadow-casting lights that follow the nearest
 * visible wall torches. Light counts never change, so shaders never recompile.
 */
export class Lights {
  constructor(scene) {
    this.scene = scene; const mk = (size, dist, shadow) => { const l = new THREE.PointLight(0xffffff, 0, dist, 1); l.castShadow = shadow; if (shadow) { l.shadow.mapSize.set(size, size); l.shadow.camera.near = 0.12; l.shadow.bias = -0.0012; l.shadow.normalBias = 0.035; l.shadow.radius = size > 400 ? 2.2 : 1.8; l.shadow.autoUpdate = false; } scene.add(l); return l; };
    this.torch = mk(640, 13, true); this.pool = []; for (let i = 0; i < POOL; i++) this.pool.push({ l: mk(320, 11, true), src: null, k: 0 });
    this.cold = []; for (let i = 0; i < COLD; i++) this.cold.push({ l: mk(0, 5.5, false), src: null, k: 0 });
    this.hemi = new THREE.HemisphereLight(0x5a7096, 0x2b3142, 1); scene.add(this.hemi); this.rr = 0; this.flash = 0; this.torchLv = 0; this.timer = 0; this.dim = 1;
  }
  setTheme(p, depth) { this.pal = p; this.dim = Math.max(0.62, 1 - (depth - 1) * 0.035); this.hemi.color.set(p.sky); this.hemi.groundColor.set(p.ground); this.hemi.intensity = 1.18 * p.amb * Math.max(0.6, 1 - (depth - 1) * 0.03); for (const s of this.pool.concat(this.cold)) { s.src = null; s.k = 0; s.l.intensity = 0; } this.timer = 0; }
  assign(slots, cand) {
    const want = cand.slice(0, slots.length); for (const s of slots) s.want = want.includes(s.src); const have = new Set(slots.filter(s => s.want).map(s => s.src));
    for (const c of want) { if (have.has(c)) continue; const s = slots.find(q => !q.want && q.k <= 0.02); if (!s) continue; s.src = c; s.want = true; s.fresh = true; s.l.position.set(c.x, c.y, c.z); s.l.color.setRGB(...c.col); }
  }
  update(dt, t, o) { // o: {flame: Vector3 world, hero:{x,z}, area, yaw, world, vis}; the hero's own room comes first, then what lies ahead
    this.timer -= dt; const T = o.world; if (this.timer <= 0) { this.timer = 0.12; const by = l => l.filter(c => o.vis.has(c.area)).map(c => ({ c, d: Math.hypot(c.x - o.hero.x, c.z - o.hero.z) + o.vis.get(c.area) * 0.25 - (c.area === o.area ? 50 : 0) + ((c.x - o.hero.x) * -Math.sin(o.yaw) + (c.z - o.hero.z) * -Math.cos(o.yaw) < -1 ? 8 : 0) })).sort((a, b) => a.d - b.d).map(q => q.c); this.assign(this.pool, by(T.lights)); this.assign(this.cold, by(T.cold)); }
    const n = (s, a) => Math.sin(t * 11.3 * a + s) * 0.5 + Math.sin(t * 17.9 * a + s * 2.1) * 0.3 + Math.sin(t * 5.1 * a + s * 3.7) * 0.6;
    let fl = 1 + n(1, 1) * 0.055 + n(7, 0.37) * 0.05; this.flash = Math.max(0, this.flash - dt * 3.2); const L = this.torch, lv = this.torchLv;
    L.color.setRGB(1.0, lerp(0.54, 0.62, clamp(lv / 4)), lerp(0.225, 0.33, clamp(lv / 4))); L.intensity = (21 + lv * 4.5) * fl * lerp(1, this.dim, 0.5) * (1 + this.flash * 0.9) * (o.torchK ?? 1); L.distance = 12.5 + lv * 1.8; L.position.copy(o.flame); L.position.y += 0.05 + n(3, 0.8) * 0.012; L.position.x += n(5, 0.7) * 0.012; L.position.z += n(9, 0.7) * 0.012; L.shadow.needsUpdate = true;
    for (const s of this.pool) { s.k = clamp(s.k + (s.want ? dt * 3.2 : -dt * 4)); if (!s.src) continue; const f = 1 + n(s.src.seed, 0.9) * 0.07 + n(s.src.seed * 1.7, 0.31) * 0.06; s.l.intensity = 18.5 * s.src.k * f * s.k * this.dim; s.l.position.y = s.src.y + n(s.src.seed + 2, 0.7) * 0.01; }
    for (const s of this.cold) { s.k = clamp(s.k + (s.want ? dt * 2.5 : -dt * 4)); if (!s.src) continue; s.l.intensity = 5.2 * s.src.k * s.k * (s.src.pulse ? 0.82 + 0.18 * Math.sin(t * 1.6 + s.src.x) : 1); }
    // refresh one wall torch per frame, or any that was just reassigned
    for (const s of this.pool) if (s.fresh) { s.l.shadow.needsUpdate = true; s.fresh = false; }
    for (let i = 0; i < POOL; i++) { this.rr = (this.rr + 1) % POOL; const s = this.pool[this.rr]; if (s.src && s.k > 0.05) { s.l.shadow.needsUpdate = true; break; } }
  }
}
