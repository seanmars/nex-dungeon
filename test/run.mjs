// npm test: every suite at once, about a minute. Needs an installed Chrome and a fresh `npm run build`.
import { layout } from './layout.mjs';
import { rules } from './rules.mjs';
import { firstMinute, NEED } from './first-minute.mjs';
import { soak } from './soak.mjs';

const out = [], add = (name, ok, info = '') => { out.push(ok); console.log(ok ? ' ok ' : 'FAIL', name, ok ? '' : info); };
const l = layout(400); add(`layout: ${l.floors} floors can all be finished`, l.bad === 0, `${l.bad} bad`);
const [r, m, ...s] = await Promise.all([rules(), firstMinute([1, 2, 3, 4, 5, 6, 7, 8]), soak(41, 32), soak(42, 32)]);
for (const q of r) add(q.name, q.ok, q.info);
for (const k of NEED) { const late = m.out.filter(([, e]) => !(e[k] <= 60)); add(`first minute shows: ${k}`, late.length === 0, late.map(([q, e]) => `seed ${q}: ${e[k] ?? 'never'}`).join(', ')); } add('first minute: clean console', !m.errors.length, m.errors[0]);
for (const q of s) {
  const id = `soak seed ${q.seed} (${Math.round(q.t / 60)} min)`, floors = q.floors.filter(f => f[0] > 0).map(f => f[1]), mean = floors.reduce((a, b) => a + b, 0) / floors.length;
  add(`${id}: no rule or collision violations`, !q.bad.length, q.bad.slice(0, 3).join(' | ')); add(`${id}: fights ${Math.round(q.fightT / q.t * 100)}% of the time, gap at most ${Math.round(q.gapMax)} s`, q.fightT / q.t > 0.45 && q.gapMax < 40);
  add(`${id}: floors take ${Math.round(mean)} s on average`, mean > 55 && mean < 140); add(`${id}: runs end in a natural death, deepest ${Math.max(0, ...q.deaths.map(d => d[0]))}`, q.deaths.length > 0 && Math.max(...q.deaths.map(d => d[0])) >= 3); add(`${id}: never oscillates`, q.pingpong < 5 && q.flips / q.steps < 0.05, `${q.pingpong} ${q.flips}/${q.steps}`); add(`${id}: clean console`, !q.errors.length, q.errors[0]);
}
console.log(`${out.filter(Boolean).length}/${out.length} passed`); process.exit(out.every(Boolean) ? 0 : 1);
