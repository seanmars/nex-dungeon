// The first floor has to demonstrate every core mechanic within about 60 seconds.
import { open } from './browser.mjs';
export async function firstMinute(seeds) {
  const { browser, page, errors, act } = await open({ w: 480, h: 270 }); await page.waitForFunction(() => window.__game?.debug?.game.world);
  await page.evaluate(() => { const g = window.__game.debug.game, W = (k, f) => { const p = g[k].bind(g); g[k] = (...a) => { f(...a); return p(...a); }; }; window.E = {}; const e = k => { if (window.E[k] === undefined) window.E[k] = +(g.time - window.T0).toFixed(1); };
    const sub = g.submit.bind(g); g.submit = a => { const r = sub(a); if (r) e(a === 'forward' ? 'move' : a); return r; }; W('hurtHero', () => e('damage')); W('kill', () => e('kill')); W('gainGold', () => e('gold')); W('use', p => { if (p.type === 'chest') e('chest'); }); W('chooseIntent', m => { if (m.skip) e('stagger'); }); });
  const out = []; for (const s of seeds) { await page.evaluate(() => { window.E = {}; window.T0 = window.__game.debug.game.time; }); await act('restart', { seed: s }); await act('speed', { n: 12 }); await page.waitForFunction(() => window.__game.debug.game.time - window.T0 > 75, null, { timeout: 15000, polling: 30 }); await act('speed', { n: 1 }); out.push([s, await page.evaluate(() => window.E)]); }
  await browser.close(); return { out, errors };
}
export const NEED = ['move', 'attack', 'block', 'stagger', 'damage', 'kill', 'gold', 'chest'];
if (process.argv[1].endsWith('first-minute.mjs')) { const all = (await Promise.all([[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18]].map(firstMinute))).flatMap(r => { if (r.errors.length) console.log(r.errors[0]); return r.out; }); for (const [s, e] of all) console.log(s, NEED.map(k => `${k}:${e[k] ?? '--'}`).join(' ')); }
