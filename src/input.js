/** Keyboard, on-screen buttons, touch and gamepad. Everything funnels into game.press(). */
const KEYS = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'turnLeft', ArrowLeft: 'turnLeft', KeyD: 'turnRight', ArrowRight: 'turnRight', KeyQ: 'strafeLeft', KeyE: 'strafeRight', Space: 'attack', ShiftLeft: 'block', ShiftRight: 'block' };
const PAD = { 0: 'attack', 1: 'block', 2: 'block', 4: 'strafeLeft', 5: 'strafeRight', 12: 'forward', 13: 'back', 14: 'turnLeft', 15: 'turnRight' };

export class Input {
  constructor(game, sound) {
    this.g = game; this.down = new Set(); this.pad = new Set(); const $ = i => document.getElementById(i), snd = $('snd');
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; if (document.activeElement === snd && (e.code === 'Space' || e.code === 'Enter')) return;
      const a = KEYS[e.code]; if (a) e.preventDefault(); if (e.repeat) { game.idle = 0; return; } this.start(a, e.code);
    });
    addEventListener('keyup', e => this.stop(e.code)); addEventListener('blur', () => { this.down.clear(); game.held = null; });
    // the sound hint only toggles audio and never touches the game
    snd.addEventListener('pointerdown', e => e.stopPropagation()); snd.addEventListener('click', e => { e.stopPropagation(); sound.enable(); snd.classList.add('icon'); snd.setAttribute('aria-label', sound.on ? 'mute sound' : 'unmute sound'); snd.style.opacity = sound.on ? '' : '.25'; snd.blur(); });
    addEventListener('pointerdown', e => { const b = e.target.closest?.('#btns button'); if (b) { e.preventDefault(); game.press(b.id === 'bAttack' ? 'attack' : 'block'); this.tapped = true; return; } this.swipe = { x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' }; this.wasAttract = game.takeover(); });
    // touch: swipe up/down to walk, left/right to turn
    addEventListener('pointerup', e => { const s = this.swipe; this.swipe = null; if (!s || !s.touch || this.wasAttract) return; const dx = e.clientX - s.x, dy = e.clientY - s.y; if (Math.hypot(dx, dy) < 34) { if (game.phase === 'explore') game.press('forward'); return; } game.press(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'turnRight' : 'turnLeft') : dy < 0 ? 'forward' : 'back'); });
    for (const b of [$('bAttack'), $('bBlock')]) b.addEventListener('click', e => { if (e.detail === 0) game.press(b.id === 'bAttack' ? 'attack' : 'block'); b.blur(); });
    addEventListener('contextmenu', e => e.preventDefault());
  }
  start(a, code) {
    const g = this.g; if (g.takeover()) return; g.idle = 0; if (!a) return; this.down.add(code); g.submit(a);
    // holding a movement key keeps walking; attacks need a fresh press every time
    if (a !== 'attack' && a !== 'block') g.held = { a, code, t: g.time, wait: a.startsWith('turn') ? 0.55 : 0.05 };
  }
  stop(code) { this.down.delete(code); const g = this.g; if (g.held && g.held.code === code) { g.held = null; for (const c of this.down) if (KEYS[c] && KEYS[c] !== 'attack' && KEYS[c] !== 'block') g.held = { a: KEYS[c], code: c, t: g.time, wait: 0 }; } }
  poll() {
    const g = this.g; if (this.down.size) g.idle = 0; const p = navigator.getGamepads ? [...navigator.getGamepads()].find(q => q && q.connected) : null; if (!p) return; const now = new Set();
    p.buttons.forEach((b, i) => { if (b.pressed) now.add(i); }); const [x, y] = p.axes; if (Math.abs(y) > 0.6 && Math.abs(y) > Math.abs(x)) now.add(y < 0 ? 12 : 13); else if (Math.abs(x) > 0.6) now.add(x < 0 ? 14 : 15);
    for (const i of now) if (!this.pad.has(i)) this.start(PAD[i], 'pad' + i); for (const i of this.pad) if (!now.has(i)) { this.down.delete('pad' + i); if (g.held?.code === 'pad' + i) g.held = null; } this.pad = now;
  }
}
