// Drives the built page like a player and checks the combat contract, hand-over and input rules.
import { open } from './browser.mjs';
const results = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info }); };

// Clears the floor, puts one known enemy next to the hero and lets the fight start through the normal rules.
async function fight(page, type, intents, hp = 200) {
  await page.waitForFunction(() => window.__game?.debug?.game.accept);
  await page.evaluate(([type, intents, hp]) => {
    const { game: g, v } = window.__game.debug, DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0]; g.takeover(); g.idle = -1e9; for (const m of g.monsters) { m.alive = false; v.scene.remove(m.body.group); }
    const h = g.hero, d = [0, 1, 2, 3].find(d => g.walk(h.x + DX[d], h.z + DZ[d])), m = g.spawn(type, h.x + DX[d], h.z + DZ[d], 99, 4000); g.monsters.push(m); m.hp = m.max = hp; h.hp = h.max = 200; const queue = intents.slice(), ci = g.chooseIntent.bind(g);
    g.chooseIntent = q => { ci(q); if (!q.skip && queue.length) { q.intent = q.last = queue.shift(); v.hud.setIntent(q.intent); } }; g.submit('turnRight');
  }, [type, intents, hp]);
  await page.waitForFunction(() => window.__game.state().phase === 'choose', null, { timeout: 9000 });
}
const turn = async (t, a) => { const b = await t.state(), ok = await t.act(a); await t.page.waitForFunction(r => { const s = window.__game.state(); return s.phase !== 'resolve' && s.round !== r; }, b.round, { timeout: 9000 }); const s = await t.state(); return { ok, before: b, after: s, dealt: b.enemy.health - (s.enemy?.health ?? 0), took: b.hero.health - s.hero.health }; };

const suites = {
  async skeleton() {
    const t = await open({ w: 800, h: 450, query: '?seed=5' }); await fight(t.page, 'skeleton', ['STRIKE', 'STRIKE', 'HEAVY', 'STRIKE', 'HEAVY', 'GUARD', 'OPEN', 'STRIKE']); const dmg = 8; let r;
    check('moving is refused during a fight', !(await t.act('forward')) && !(await t.act('turnLeft')));
    r = await turn(t, 'block'); const s1 = r; check('block reduces STRIKE to zero', r.took === 0 && r.dealt === 0);
    r = await turn(t, 'block'); check('second block in a row stops only half', r.took === 2, `took ${r.took}`);
    r = await turn(t, 'attack'); check('unblocked HEAVY is double damage, attack is one hit', r.took === 8 && r.dealt === dmg, `took ${r.took} dealt ${r.dealt}`);
    r = await turn(t, 'attack'); check('unblocked STRIKE is normal damage', r.took === 4 && r.dealt === dmg, `took ${r.took}`);
    r = await turn(t, 'block'); check('blocking HEAVY costs nothing and staggers', r.took === 0 && r.after.enemy.staggered && r.after.enemy.intent === 'OPEN', JSON.stringify(r.after.enemy));
    r = await turn(t, 'attack'); check('staggered enemy loses its turn and takes double', r.took === 0 && r.dealt === dmg * 2, `dealt ${r.dealt}`);
    check('GUARD is shown next', r.after.enemy.intent === 'GUARD'); r = await turn(t, 'attack'); check('GUARD takes a quarter and does not attack', r.dealt === dmg / 4 && r.took === 0, `dealt ${r.dealt}`);
    r = await turn(t, 'attack'); check('OPEN does nothing', r.took === 0 && r.dealt === dmg); check('round counter advances by one per choice', r.after.round === s1.before.round + 8, `${s1.before.round}->${r.after.round}`);
    return t;
  },
  async beasts() {
    const t = await open({ w: 800, h: 450, query: '?seed=5' }); await fight(t.page, 'rat', ['STRIKE', 'STRIKE', 'STRIKE']); let r = await turn(t, 'block'); check('torch burns a blocked rat: it loses its next turn', r.took === 0 && r.after.enemy.staggered);
    r = await turn(t, 'attack'); check('burn does not grant double damage', r.dealt === 8 && r.took === 0, `dealt ${r.dealt}`); await t.browser.close();
    const u = await open({ w: 800, h: 450, query: '?seed=5' }); await fight(u.page, 'slime', ['OPEN'], 20); await u.act('attack'); await u.page.waitForFunction(() => { const s = window.__game.state(); return s.phase === 'choose' && s.round === 2; }, null, { timeout: 8000 }); const n = await u.page.evaluate(() => window.__game.debug.game.monsters.filter(m => m.alive && m.type === 'slimelet').length), s = await u.state(); check('a surviving large slime splits in two, one fights', n === 2 && s.enemy.type === 'slimelet', `${n} ${s.enemy?.type}`); return u;
  },
  async handover() {
    const t = await open({ w: 1000, h: 600, query: '?seed=5' }); const { page, state } = t; await page.waitForFunction(() => window.__game.state().phase === 'choose', null, { timeout: 15000 });
    let a = await state(); await page.click('#snd'); let b = await state(); check('sound hint does not take control', b.mode === 'attract' && (await page.evaluate(() => window.__game.debug.v.sound.on)));
    await page.waitForFunction(() => window.__game.state().phase === 'choose'); a = await state(); await page.keyboard.press('Space'); await page.waitForTimeout(900); b = await state(); check('first key only hands over', a.mode === 'attract' && b.mode === 'player' && b.round === a.round && b.enemy.health === a.enemy.health && b.phase === 'choose');
    await page.waitForTimeout(2500); check('the game waits for the player', (await state()).round === b.round);
    // hold Space with auto-repeat, and mash during the animation: still exactly one attack
    await page.keyboard.down('Space'); for (let i = 0; i < 12; i++) { await page.keyboard.down('Space'); await page.waitForTimeout(40); } await page.keyboard.up('Space'); await page.waitForTimeout(100); for (let i = 0; i < 3; i++) await page.keyboard.press('Space'); await page.waitForFunction(r => window.__game.state().round !== r, b.round); await page.waitForTimeout(1200); let c = await state(); check('one press, one attack; input during animation is dropped', c.round === b.round + 1, `${b.round}->${c.round}`);
    await page.click('#bBlock'); await page.waitForFunction(r => window.__game.state().round !== r, c.round, { timeout: 6000 }); check('on-screen BLOCK works', true);
    const t0 = Date.now(); await page.waitForFunction(() => window.__game.state().mode === 'attract', null, { timeout: 20000 }); const el = (Date.now() - t0) / 1000; check('control returns after 15 s', el > 11 && el < 16.5, el.toFixed(1)); return t;
  },
  async sound() {
    const t = await open({ w: 640, h: 360, query: '?seed=3' }); await t.page.waitForFunction(() => window.__game?.debug?.game.world); await t.page.click('#snd'); const r = await t.page.evaluate(async () => { const s = window.__game.debug.v.sound, a = s.ctx.createAnalyser(), b = new Float32Array(a.fftSize), peak = {}; s.out.connect(a); window.__game.act('pause', { on: true }); for (const n of ['step', 'swing', 'hitBone', 'hitFlesh', 'hitGuard', 'clang', 'half', 'hurt', 'burn', 'stagger', 'bones', 'splat', 'squeal', 'rattle', 'gurgle', 'roar', 'coin', 'chest', 'door', 'unlock', 'key', 'shrine', 'potion', 'spikes', 'blade', 'stairs', 'gate', 'death']) { s.play(n, -0.5); let m = 0; const t0 = performance.now(); while (performance.now() - t0 < 260) { await new Promise(r => setTimeout(r, 15)); a.getFloatTimeDomainData(b); for (const v of b) m = Math.max(m, Math.abs(v)); } peak[n] = +m.toFixed(2); } return { state: s.ctx.state, peak }; });
    const v = Object.values(r.peak); check('every sound is audible', r.state === 'running' && Math.min(...v) > 0.03 && Math.max(...v) < 4, JSON.stringify(r.peak)); return t;
  },
  async gamepad() {
    const t = await open({ w: 640, h: 360, query: '?seed=5' }); await t.page.evaluate(() => { const b = Array.from({ length: 16 }, () => ({ pressed: false })); window.PAD = b; navigator.getGamepads = () => [{ connected: true, buttons: b, axes: [0, 0] }]; }); const tap = async i => { await t.page.evaluate(i => { window.PAD[i].pressed = true; }, i); await t.page.waitForTimeout(80); await t.page.evaluate(i => { window.PAD[i].pressed = false; }, i); await t.page.waitForTimeout(60); };
    await t.page.waitForFunction(() => window.__game?.state().phase === 'choose', null, { timeout: 15000 }); const a = await t.state(); await tap(0); const b = await t.state(); check('gamepad: first button only hands over', b.mode === 'player' && b.round === a.round && b.phase === 'choose'); await tap(0); await t.page.waitForFunction(r => window.__game.state().round !== r || !window.__game.state().enemy, b.round, { timeout: 6000 }); check('gamepad: A attacks', true); return t;
  },
  async explore() {
    const t = await open({ w: 800, h: 450, query: '?seed=9' }); const { page, state } = t; await page.waitForFunction(() => window.__game?.debug?.game.accept); await page.evaluate(() => { const g = window.__game.debug.game; g.takeover(); g.idle = -1e9; for (const m of g.monsters) { m.alive = false; g.v.scene.remove(m.body.group); } }); await page.waitForTimeout(700); const ready = () => page.waitForFunction(() => window.__game.debug.game.accept && window.__game.state().phase === 'explore'); await ready();
    let a = await state(); await page.keyboard.press('KeyD'); await page.waitForTimeout(80); await page.keyboard.press('KeyD'); await page.waitForTimeout(700); let b = await state(); const F = ['north', 'east', 'south', 'west']; check('a turn is 90 degrees, extra presses are dropped', (F.indexOf(b.hero.facing) - F.indexOf(a.hero.facing) + 4) % 4 === 1, `${a.hero.facing}->${b.hero.facing}`);
    await ready(); await page.keyboard.press('KeyA'); await page.waitForTimeout(500); await ready(); a = await state(); const samples = page.evaluate(() => new Promise(r => { const g = window.__game.debug.game, o = [], t0 = performance.now(); const f = () => { o.push([g.cam.x, g.cam.z]); performance.now() - t0 < 520 ? requestAnimationFrame(f) : r(o); }; f(); })); await page.keyboard.press('KeyW'); const pts = await samples; b = await state(); const d = Math.abs(a.hero.x - b.hero.x) + Math.abs(a.hero.y - b.hero.y); let jump = 0; for (let i = 1; i < pts.length; i++) jump = Math.max(jump, Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); check('one step moves one tile, smoothly', d === 1 && jump < 0.45 && pts.length > 20, `d ${d} max frame jump ${jump.toFixed(2)} m`);
    await ready(); check('attack and block are refused outside a fight', !(await t.act('attack')) && !(await t.act('block'))); return t;
  },
};
export async function rules() { await Promise.all(Object.entries(suites).map(async ([n, f]) => { try { const t = await f(); check(n + ': clean console', t.errors.length === 0, t.errors.slice(0, 2).join(' | ')); await t.browser.close(); } catch (e) { check(n + ' ran to the end', false, e.message.split('\n')[0]); } })); return results; }
if (process.argv[1].endsWith('rules.mjs')) { const r = await rules(); for (const q of r) console.log(q.ok ? ' ok ' : 'FAIL', q.name, q.ok ? '' : q.info); process.exit(r.every(q => q.ok) ? 0 : 1); }
