// Generates thousands of floors without a browser and checks that each can be finished.
import { Dungeon, STAIRS } from '../src/dungeon.js';
export function layout(n = 700) {
  let bad = 0, floors = 0; const t0 = performance.now(), tiles = [];
  for (let s = 1; s <= n; s++) for (const d of [1, 2, 3, 4, 6]) { floors++; try { const D = new Dungeon(d, s * 7919 + d); if (!D.completable() || D.t(D.stairs.x, D.stairs.z) !== STAIRS || D.altars.length !== 3 || !D.spawns.length || (d % 3 === 0) !== D.spawns.some(q => q.type === 'boss')) bad++; for (const a of D.areas) if (a.kind !== 'corr') { const l = D.torches.filter(q => q.area === a.id).length; if (l < 2 || l > 4) bad++; } tiles.push(D.areas.filter(a => a.kind !== 'corr').length); } catch (e) { bad++; if (bad < 4) console.log(d, s, e.message); } }
  return { floors, bad, rooms: `${Math.min(...tiles)}-${Math.max(...tiles)}`, ms: Math.round(performance.now() - t0) };
}
if (process.argv[1].endsWith('layout.mjs')) { const r = layout(); console.log(r); process.exit(r.bad ? 1 : 0); }
