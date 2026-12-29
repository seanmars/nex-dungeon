import { clamp } from './util.js';

export const PAL = { o: '#0c0a09', r: '#d8412f', R: '#ff8f77', d: '#8e211d', e: '#2c1c1a', g: '#f0b43a', G: '#ffe59a', b: '#9a6a1e', w: '#e6edf5', W: '#9fb0c3', s: '#5d6c80', h: '#7a4d28', H: '#4a2d17', p: '#c8304a', P: '#ff7d8e', c: '#8a6a44', n: '#e9dcc0', N: '#b3a17f', k: '#15100d', y: '#ffd85a', a: '#ff9b3d', A: '#ff5a2a', t: '#8fd16a', T: '#4d8f3f', x: '#6f7f93' };
export const ART = {
  up: ['.....n.....', '....nnn....', '...nnnnn...', '..nnnnnnn..', '.nnnnnnnnn.', '....nnn....', '....nnn....', '....nnn....', '....nnn....'],
  side: ['....n......', '...nn......', '..nnn......', '.nnnnnnnnn.', 'nnnnnnnnnn.', '.nnnnnnnnn.', '..nnn......', '...nn......', '....n......'],
  turn: ['...n.......', '..nn.......', '.nnnnnnn...', 'nnnnnnnnn..', '.nnnnnnnnn.', '..nn...nnn.', '...n....nn.', '........nn.', '.......nnn.', '......nnn..'],
  torch: ['....a....', '...aA....', '...aaA...', '..aGaaA..', '..aGGaA..', '.aaGGGaA.', '.aGGnGaA.', '..aGGaa..', '...ggg...', '..hhhhh..', '...hHh...', '...hHh...', '...hHh...', '....H....'],
  heart: ['..ooo.ooo..', '.orrrorrro.', 'orRRrrrrrdo', 'orRrrrrrrdo', 'orrrrrrrrdo', '.orrrrrrdo.', '..orrrrdo..', '...orrdo...', '....odo....', '.....o.....'],
  potion: ['..oooo..', '..occo..', '..onno..', '.oWwwWo.', 'oPppppdo', 'oPpppppo', 'opppppdo', '.opppdo.', '..oooo..'],
  coin: ['..oooo..', '.oGGggo.', 'oGgbbggo', 'oGgbggbo', 'oGgbggbo', 'oggbbgbo', '.oggbbo.', '..oooo..'],
  skull: ['.ooooooo.', 'onnnnnnNo', 'onnnnnnNo', 'onkknkkNo', 'onkknkkNo', 'onnnknnNo', '.onnnnNo.', '.onkNkNo.', '..ooooo..'],
  stairs: ['ooooooooo', 'onnooooko', 'onnNokkko', 'onnnnookk', 'oNNnnNook', 'oooNnnnno', 'okkoNNnno', 'okkkooNNo', 'ooooooooo'],
  strike: ['............ww', '...........wWw', '..........wWw.', '.........wWw..', '........wWw...', '.......wWw....', '......wWw.....', '.g...wWw......', '.gg.wWw.......', '..ggWw........', '...ggg........', '..hHggg.......', '.hH...g.......', 'gg............'],
  heavy: ['..ssssssssss..', '.sWwwwwwwwwWs.', '.sWwwwwwwwwWs.', '.sWWWWWWWWWWs.', '.sWsssssssWWs.', '..ssssssssss..', '......hH......', 'A.....hH.....A', '.A....hH....A.', '......hH......', 'AA....hH....AA', '......hH......', '.A....gb....A.', 'A.....gb.....A'],
  guard: ['..ssssssssss..', '.sWWWWggWWWWs.', '.sWwwwggwwwWs.', '.sWwwwggwwwWs.', '.sWwwwggwwwWs.', '.sggggggggggs.', '.sggggggggggs.', '.sWwwwggwwwWs.', '.sWwwwggwwwWs.', '..sWwwggwwWs..', '..sWwwggwwWs..', '...sWwggwWs...', '....sWggWs....', '.....ssss.....'],
  open: ['....tttttt....', '..tt......tt..', '.t..........t.', '.t...tttt...t.', 't...t....t...t', 't..t......t..t', 't..t..yy..t..t', 't..t..yy..t..t', 't..t......t..t', 't...t....t...t', '.t...tttt...t.', '.t..........t.', '..tt......tt..', '....tttttt....'],
  stagger: ['......y.......', '......y.......', '....yyyyy.....', '.....yyy......', '.....y.y......', '..............', '..y........y..', '..y........y..', 'yyyyy....yyyyy', '.yyy......yyy.', '.y.y......y.y.', '..............', '...aaaaaaaa...', '..a........a..'],
  sword: ['.......ww', '......wWw', '.....wWw.', '....wWw..', 'g..wWw...', '.gwWw....', '..gw.....', '.h.g.....', 'h........'],
  shield: ['sssssssss', 'sWwwgwwWs', 'sWwwgwwWs', 'sgggggggs', 'sWwwgwwWs', 'sWwwgwwWs', '.sWwgwWs.', '..sWgWs..', '...sss...'],
  note: ['...oooo', '..owwwo', '..owoWo', '..owowo', 'ooowowo', 'owwowwo', 'owoowoo', 'ooooooo'],
};
const COLOR = { STRIKE: '#ffab45', HEAVY: '#ff4a2e', GUARD: '#7f9fc4', OPEN: '#86cc62', STAGGER: '#ffd85a' };

function draw(name, map = c => c) {
  const a = ART[name], c = document.createElement('canvas'); c.width = a[0].length; c.height = a.length; const g = c.getContext('2d');
  a.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '.') return; g.fillStyle = PAL[map(ch, x)] || '#f0f'; g.fillRect(x, y, 1, 1); }));
  const s = c.style; s.width = `calc(var(--px)*${c.width})`; s.height = `calc(var(--px)*${c.height})`; return c;
}
const $ = id => document.getElementById(id);
/** Movement pad for touch screens: action -> [icon, css flip]. */
const MOVES = { turnLeft: ['turn', ''], forward: ['up', ''], turnRight: ['turn', 'scaleX(-1)'], strafeLeft: ['side', ''], back: ['up', 'scaleY(-1)'], strafeRight: ['side', 'scaleX(-1)'] };

export class Hud {
  constructor() {
    this.hearts = $('hearts'); this.potions = $('potions'); this.foe = $('foe'); this.intent = $('intent'); this.barI = $('bar').querySelector('i'); this.barU = $('bar').querySelector('u'); this.msg = $('msg'); this.btns = $('btns'); this.bA = $('bAttack'); this.bB = $('bBlock'); this.cache = {};
    this.val = {}; for (const [k, art] of [['depth', null], ['gold', 'coin'], ['slain', 'skull']]) { const c = art ? draw(art) : Object.assign(document.createElement('span'), { textContent: 'DEPTH' }), b = document.createElement('b'); b.setAttribute('aria-label', k); $('stats').append(...(art ? [b, c] : [c, b])); this.val[k] = b; }
    this.pad = $('pad'); for (const b of this.pad.children) { const [art, flip] = MOVES[b.dataset.a], c = draw(art); c.style.transform = flip; b.append(c); }
    this.bA.prepend(draw('sword')); this.bB.prepend(draw('shield')); $('snd').prepend(draw('note')); this.icons = { STRIKE: draw('strike'), HEAVY: draw('heavy'), GUARD: draw('guard'), OPEN: draw('open'), STAGGER: draw('stagger') };
  }
  resize(W, H) { const px = clamp(Math.round(Math.min(H / 270, W / 230)), 2, 9); document.documentElement.style.setProperty('--px', px + 'px'); this.px = px; }
  set(k, v) { if (this.cache[k] === v) return; const el = this.val[k]; if (this.cache[k] !== undefined && v > this.cache[k]) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } this.cache[k] = v; el.textContent = v; }
  setHearts(hp, max) {
    const key = hp + '/' + max; if (this.cache.h === key) return; this.cache.h = key; this.hearts.replaceChildren();
    for (let i = 0; i < max / 4; i++) { const q = clamp(hp - i * 4, 0, 4), cut = [0, 4, 5.5, 8, 11][Math.round(q)]; this.hearts.append(draw('heart', (c, x) => (c !== 'o' && x >= cut ? 'e' : c))); }
    this.hearts.setAttribute('aria-label', `health ${hp} of ${max}`);
  }
  setPotions(n) { if (this.cache.p === n) return; this.cache.p = n; this.potions.replaceChildren(...Array.from({ length: Math.min(n, 8) }, () => draw('potion'))); }
  showFoe(boss) { $('title').classList.remove('on'); this.foe.classList.add('on'); this.foe.classList.toggle('boss', !!boss); }
  hideFoe() { this.foe.classList.remove('on'); this.intent.className = ''; }
  setFoeHp(k) { const w = clamp(k) * 100 + '%'; this.barI.style.width = w; this.barU.style.width = w; }
  placeFoe(x, y) { this.foe.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`; }
  setIntent(i) { this.intent.className = ''; if (!i) return; this.intent.style.setProperty('--c', COLOR[i]); this.intent.replaceChildren(this.icons[i]); void this.intent.offsetWidth; this.intent.className = i === 'HEAVY' ? 'on heavy' : 'on'; }
  /** Touch layout: movement pad while exploring, big combat buttons in a fight. */
  touch(on) { document.documentElement.classList.toggle('touch', on); }
  player(on) { if (this.cache.player !== on) { this.cache.player = on; document.documentElement.classList.toggle('player', on); } }
  press(b, on) { b.classList.toggle('down', on); }
  buttons(on, ready) { this.pad.classList.toggle('off', on); this.btns.classList.toggle('on', on); this.btns.classList.toggle('wait', !ready); }
  choose(a) { const b = a === 'attack' ? this.bA : this.bB; b.classList.add('lit'); clearTimeout(this.lt); this.lt = setTimeout(() => { this.bA.classList.remove('lit'); this.bB.classList.remove('lit'); }, 620); }
  unchoose() { this.bA.classList.remove('lit'); this.bB.classList.remove('lit'); }
  say(t, ms = 1500) { this.msg.textContent = t; this.msg.classList.add('on'); clearTimeout(this.mt); this.mt = setTimeout(() => this.msg.classList.remove('on'), ms); }
  title(ms = 2000) { setTimeout(() => $('title').classList.remove('on'), ms); }
  death(d, s) { this.pad.classList.add('off'); $('dDepth').textContent = d; $('dSlain').textContent = s; $('dead').classList.add('on'); }
  hideDeath() { this.pad.classList.remove('off'); $('dead').classList.remove('on'); }
}
