// Plays many runs at high speed and checks the invariants of the brief after every tick.
import { open } from './browser.mjs';
export async function soak(seed, seconds = 45, speed = 40, depth = 1) {
  const { browser, page, errors, act } = await open({ w: 640, h: 360, query: '?seed=' + seed });
  await page.waitForFunction(() => window.__game?.debug?.game.world);
  if (depth > 1) await act('restart', { seed, depth });
  await page.evaluate(() => {
    const g = window.__game.debug.game, S = window.S = { bad: [], floors: [], deaths: [], kills: {}, choices: { attack: 0, block: 0 }, hurt: 0, fights: 0, rounds: [], idleMax: 0, gapMax: 0, choseWhile: 0, drinks: 0, buys: 0, bossKills: 0, fightT: 0, banned: 0 }, bad = m => { if (S.bad.length < 25) S.bad.push(`t=${g.time.toFixed(1)} d=${g.hero.depth} ${m}`); };
    const W = (o, k, f) => { const p = o[k].bind(o); o[k] = (...a) => { f(...a); return p(...a); }; };
    let floorT = g.time, lastMove = g.time, pos = '', lastFight = g.time, hits = 0;
    W(g, 'kill', m => { S.kills[m.type] = (S.kills[m.type] || 0) + 1; }); W(g, 'hurtHero', d => { S.hurt += d; }); W(g, 'drink', () => { S.drinks++; }); W(g, 'enterFloor', d => { S.floors.push([d - 1, +(g.time - floorT).toFixed(0)]); floorT = g.time; lastMove = lastFight = g.time; }); W(g, 'die', () => { S.deaths.push([g.hero.depth, g.hero.slain, +(g.time).toFixed(0)]); }); W(g, 'combat', () => { S.fights++; });
    let la = null, trail = []; S.flips = S.pingpong = S.steps = 0; const opp = { turnLeft: 'turnRight', turnRight: 'turnLeft', strafeLeft: 'strafeRight', strafeRight: 'strafeLeft' };
    const sub = g.submit.bind(g); g.submit = a => { const ph = g.phase, r = sub(a); if (r && ph === 'explore') { S.steps++; if (opp[a] && opp[a] === la) S.flips++; la = a; trail.push(g.hero.x + ',' + g.hero.z); if (trail.length > 5) trail.shift(); if (trail.length === 5 && trail[0] === trail[2] && trail[2] === trail[4] && trail[1] === trail[3] && trail[0] !== trail[1]) S.pingpong++; } else la = null; if (r && (a === 'attack' || a === 'block')) { S.choices[a]++; if (ph !== 'choose') bad('combat action outside choose'); } if (r && a !== 'attack' && a !== 'block' && g.inCombat) bad('moved during a fight'); return r; };
    const tick = g.tick.bind(g); g.tick = dt => {
      tick(dt); const h = g.hero, D = g.D; if (!D || g.fade > 0.9) { lastMove = lastFight = g.time; return; } const p = h.x + ',' + h.z + ',' + h.f + ',' + g.phase + g.round;
      if (p !== pos) { pos = p; lastMove = g.time; } S.idleMax = Math.max(S.idleMax, g.time - lastMove); if (g.time - lastMove > 9) { bad('stuck ' + p + ' goal ' + g.ai.label); lastMove = g.time; }
      if (g.inCombat) { S.fightT += dt; S.gapMax = Math.max(S.gapMax, g.time - lastFight); lastFight = g.time; }
      if (!D.open(h.x, h.z) || D.prop(h.x, h.z)) bad('hero inside something at ' + p); const c = g.cam, tx = Math.round(c.x / 2.4), tz = Math.round(c.z / 2.4); if (!D.open(tx, tz) && D.t(tx, tz) !== 5) bad('camera in rock');
      const seen = new Set(); for (const m of g.monsters) if (m.alive) { const k = m.x + ',' + m.z; if (seen.has(k)) bad('two monsters on ' + k); seen.add(k); if (!D.open(m.x, m.z) || D.prop(m.x, m.z)) bad(m.type + ' inside something'); if (m.x === h.x && m.z === h.z) bad('monster on hero'); if (Math.hypot(m.vx - c.x, m.vz - c.z) < 0.8) bad(m.type + ' clips the camera'); }
      if (h.hp > h.max || h.gold < 0) bad('bad stats');
    };
  });
  await act('speed', { n: speed }); await page.waitForTimeout(seconds * 1000);
  const r = await page.evaluate(() => ({ ...window.S, t: window.__game.state().time })); await browser.close(); return { seed, ...r, errors };
}
if (process.argv[1].endsWith('soak.mjs')) {
  const seeds = (process.argv[2] || '1,2,3,4').split(',').map(Number), sec = +(process.argv[3] || 35), depth = +(process.argv[4] || 1); const rs = await Promise.all(seeds.map(s => soak(s, sec, 40, depth)));
  for (const r of rs) { const f = {}; for (const [d, t] of r.floors) if (d > 0) (f[d] ||= []).push(t); console.log(`seed ${r.seed}: ${(r.t / 60).toFixed(0)} min, fights ${r.fights}, fight share ${(r.fightT / r.t * 100).toFixed(0)}%, longest gap ${r.gapMax.toFixed(0)}s, idle max ${r.idleMax.toFixed(1)}s, atk/blk ${r.choices.attack}/${r.choices.block}, drinks ${r.drinks}, turn reversals ${(r.flips / r.steps * 100).toFixed(1)}%, ping-pong ${r.pingpong}, kills ${JSON.stringify(r.kills)}`); console.log('  floor seconds by depth', Object.entries(f).map(([d, t]) => `${d}:${Math.round(t.reduce((a, b) => a + b) / t.length)}`).join(' '), '| deaths at depth', r.deaths.map(d => d[0]).join(',')); if (r.bad.length) console.log('  BAD', r.bad.slice(0, 8).join('\n      ')); if (r.errors.length) console.log('  ERR', r.errors.slice(0, 4).join('\n')); }
}
