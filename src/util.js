export const PI = Math.PI, TAU = Math.PI * 2;
export const TILE = 2.4; // metres per grid tile
export const DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0]; // facing 0=N 1=E 2=S 3=W
export const FACING = ['north', 'east', 'south', 'west'];

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => t * t * (3 - 2 * t);
export const easeOut = t => 1 - (1 - t) * (1 - t) * (1 - t);
export const easeIn = t => t * t * t;
export const easeBack = t => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; };
export const yawOf = f => -f * PI / 2; // camera yaw for a facing

/** Seeded generator (mulberry32). Every gameplay roll goes through one of these. */
export class RNG {
  constructor(seed) { this.s = seed >>> 0; }
  f() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  r(a, b) { return a + (b - a) * this.f(); }
  i(a, b) { return a + Math.floor(this.f() * (b - a + 1)); }
  chance(p) { return this.f() < p; }
  pick(arr) { return arr[Math.floor(this.f() * arr.length)]; }
  weighted(pairs) {
    let sum = 0; for (const p of pairs) sum += p[1];
    let v = this.f() * sum;
    for (const p of pairs) { v -= p[1]; if (v <= 0) return p[0]; }
    return pairs[pairs.length - 1][0];
  }
  shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = this.i(0, i); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
}

/** Stable pseudo-random from integers, for cosmetic variation. */
export const hash = (x, y = 0, z = 0) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647 - 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
