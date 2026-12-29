import * as THREE from 'three';
import { TexBaker } from './tex.js';
import { Materials, PALETTE } from './world.js';
import { MonsterFactory } from './monsters.js';
import { Hands } from './hands.js';
import { Lights } from './lights.js';
import { Fx } from './fx.js';
import { Post, Puddles } from './post.js';
import { Sound } from './audio.js';
import { Hud } from './hud.js';
import { Game } from './game.js';
import { Input } from './input.js';
import { TIME, lit } from './materials.js';
import { FACING, TILE, clamp, lerp, smooth, damp } from './util.js';

// available from the first moment; replaced by the live hooks as soon as the dungeon exists
window.__game = { state: () => ({ hero: null, depth: 1, gold: 0, slain: 0, goal: 'loading', mode: 'attract', phase: 'resolve', round: 0, enemy: null }), act: () => false };

const canvas = document.getElementById('view');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' }); } catch (e) { document.getElementById('nogl').style.display = 'grid'; }
// let the title paint before the heavy lifting starts
if (renderer) requestAnimationFrame(() => setTimeout(boot));

async function boot() {
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020203); const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60); camera.rotation.order = 'YXZ'; camera.layers.enable(1); scene.add(camera);
  const q = new URLSearchParams(location.search), baker = new TexBaker(renderer), mats = new Materials(baker), hands = new Hands(camera, mats), lights = new Lights(scene), fx = new Fx(scene, mats), post = new Post(renderer), puddles = new Puddles(TIME), sound = new Sound(), hud = new Hud();
  const v = { renderer, scene, camera, mats, hands, lights, fx, post, puddles, sound, hud, factory: new MonsterFactory(mats) }, flame = new THREE.Vector3(), tmp = new THREE.Vector3();
  /** Where an enemy weapon meets the raised sword, in world space. */
  v.guardPoint = () => camera.localToWorld(new THREE.Vector3(0.0, -0.10, -0.78));
  /** A looted flask arcs up out of the wreck and into the hero's hands. */
  const flaskGeo = hands.flask.children[0].geometry;
  v.flyFlask = (g, x, y, z) => { const m = new THREE.Mesh(flaskGeo, v.flaskMat); m.position.set(x, y, z); m.scale.setScalar(1.7); scene.add(m); g.anim(1.0, k => { const e = clamp((k - 0.45) / 0.55), c = camera.position, s = smooth(e); m.position.set(lerp(x, c.x, s), lerp(y + Math.sin(Math.min(1, k / 0.45) * Math.PI / 2) * 0.55, c.y - 0.6, s), lerp(z, c.z, s)); m.rotation.y = k * 9; m.scale.setScalar(1.7 * (1 - e * 0.5)); }, () => { scene.remove(m); sound.play('coin'); }); };
  v.flaskMat = lit({ ...mats.grainTex, roughness: 0.6, emissive: new THREE.Color(0.16, 0.008, 0.006) });

  canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => location.reload());
  const seed = q.has('seed') ? +q.get('seed') : (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  let W = 0, H = 0, slow = 0, extra = 0, frames = 0, acc = 0; const perf = { fps: 60, calls: 0 };
  const resize = () => { const dpr = Math.min(window.devicePixelRatio || 1, 3); W = Math.max(1, innerWidth); H = Math.max(1, innerHeight); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); post.resize(Math.floor(W * dpr), Math.floor(H * dpr), extra); camera.aspect = W / H; camera.fov = 70 + 14 * clamp((1.1 - camera.aspect) / 0.6); camera.updateProjectionMatrix(); fx.mat.uniforms.uH.value = post.h; hud.resize(W, H); };
  resize(); addEventListener('resize', resize);
  const game = new Game(v, seed); game.tick(0); const input = new Input(game, sound);
  // compile every shader variant up front and in parallel: one of each monster, plus the floor itself
  const warm = new THREE.Group(); ['skeleton', 'rat', 'slime', 'slimelet', 'boss'].forEach((k, i) => { const b = v.factory.make(k, PALETTE.halls); b.group.position.set(i * 1.5 - 3, 0, 0); warm.add(b.group); }); warm.add(new THREE.Mesh(flaskGeo, v.flaskMat)); scene.add(warm);
  await Promise.all([baker.prepare(), renderer.compileAsync(scene, camera), renderer.compileAsync(post.scene, post.cam)]);
  hud.title();

  function placeFoe() {
    const m = game.foe; if (!m || !m.alive) return; const heavy = m.intent === 'HEAVY' && !m.staggered; tmp.set(m.vx, m.spec.h + (m.type === 'boss' ? 0.12 : 0.24), m.vz); const c = game.cam, sx = heavy ? 0.5 * (m.type === 'boss' ? 1.7 : 1) : 0; tmp.x += Math.cos(c.yaw) * sx; tmp.z -= Math.sin(c.yaw) * sx; tmp.project(camera);
    const px = hud.px, half = (m.type === 'boss' ? 50 : 24) * px; hud.placeFoe(clamp((tmp.x * 0.5 + 0.5) * W, half, W - half), clamp((-tmp.y * 0.5 + 0.5) * H, 36 * px, H * 0.6));
  }
  function frame(dt) {
    TIME.value += dt; const t = TIME.value, c = game.cam, W3 = game.world; if (!W3) return;
    // camera: eyes, plus a very small bob, shake and flinch
    const bob = c.walk ? Math.abs(Math.sin(c.stepPhase)) * 0.022 : 0, s = c.shake * c.shake * 0.020, n = f => Math.sin(t * f) + Math.sin(t * f * 1.37 + 2); v.bob = damp(v.bob || 0, bob, 18, dt);
    camera.position.set(c.x + Math.sin(c.yaw) * c.back, c.h - v.bob + Math.sin(t * 1.7) * 0.006, c.z + Math.cos(c.yaw) * c.back); camera.rotation.set(c.pitch + c.kick * 0.55 + n(61) * s, c.yaw + n(53) * s, c.roll + (c.rollK || 0) * 0.35 + n(47) * s * 0.7); camera.updateMatrixWorld();
    hands.update(dt, t, { walk: c.walk, stepPhase: c.stepPhase, yawVel: c.yawVel, aspect: camera.aspect }); flame.copy(hands.flamePos); flame.y += 0.10; flame.applyMatrix4(camera.matrixWorld);
    for (const A of W3.areas) A.g.visible = game.vis.has(A.a.id);
    for (const m of game.monsters) if (m.alive) { const on = game.vis.has(game.D.a(m.x, m.z)); m.body.group.visible = on; if (on) m.body.update(dt, t); }
    W3.update(dt, t); lights.update(dt, t, { flame, hero: camera.position, area: game.D.a(game.hero.x, game.hero.z), yaw: c.yaw, world: W3, vis: game.vis, torchK: game.torchK });
    fx.dustU.uTorch.value.copy(flame); if (Math.random() < dt * 9) { fx.ember(flame.x, flame.y + 0.08, flame.z, 0.5); }
    fx.update(dt, { open: (x, z) => game.D.open(Math.round(x / TILE), Math.round(z / TILE)), hero: camera.position, flames: W3.flames, cam: camera.position, onCoin: () => game.onCoin() });
    // soften only what lies beyond the room the hero stands in
    const a = game.D.areas[game.D.a(game.hero.x, game.hero.z)] || game.D.start; let far = 0; const corners = a.kind === 'corr' ? [a.tiles[0], a.tiles[a.L - 1]] : [[a.x0, a.z0], [a.x1, a.z0], [a.x0, a.z1], [a.x1, a.z1]]; for (const [x, z] of corners) far = Math.max(far, Math.hypot(x * TILE - camera.position.x, z * TILE - camera.position.z)); const U = post.u; U.uBlur.value = damp(U.uBlur.value, Math.max(6, far + 2.2), 5, dt); U.uTime.value = t; U.uHurt.value = game.hurt; U.uFade.value = game.fade;
    placeFoe(); hud.player(game.mode === 'player');
  }
  function draw() {
    renderer.info.reset(); renderer.shadowMap.needsUpdate = true; const near = game.world && game.world.puddleList.some(p => game.vis.has(p.area) && Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 13);
    fx.dust.visible = fx.pts.visible = false; puddles.render(renderer, scene, camera, post.refl, near); fx.dust.visible = fx.pts.visible = true;
    renderer.setRenderTarget(post.rt); renderer.render(scene, camera); post.render(); perf.calls = renderer.info.render.calls;
  }
  // steady 60: if the GPU cannot keep up, drop multisampling first, then resolution
  function adapt(raw) { frames++; acc += raw; if (acc < 2) return; perf.fps = frames / acc; if (document.visibilityState === 'visible' && !document.hidden && perf.fps < 46 && TIME.value > 5 && game.speed === undefined) { slow++; if (slow === 2 && post.samples > 0) { post.samples = 0; resize(); slow = 0; } else if (slow >= 2 && extra < 2) { extra++; resize(); slow = 0; } } else slow = 0; frames = 0; acc = 0; }
  let last = performance.now(), paused = false;
  function loop(now) { requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; if (paused) return; const dt = clamp(raw, 0, 0.05); input.poll(); const n = game.speed || 1; if (n > 1) { for (let i = 0; i < n; i++) game.tick(1 / 60); } else game.tick(dt); frame(dt); draw(); adapt(raw); }
  // one hidden frame with everything in view warms up shadow and instancing variants as well
  { const c = game.cam; warm.position.set(c.x - Math.sin(c.yaw) * 3, 0, c.z - Math.cos(c.yaw) * 3); for (const k in fx.kinds) fx.toss(k, c.x - Math.sin(c.yaw) * 2, 1, c.z - Math.cos(c.yaw) * 2); frame(0.001); game.fade = post.u.uFade.value = 1; draw(); scene.remove(warm); fx.reset(); }
  last = performance.now(); requestAnimationFrame(loop);

  // --- test hooks ----------------------------------------------------------------------
  window.__game = {
    state() { const g = game, h = g.hero, m = g.foe; return { hero: { x: h.x, y: h.z, facing: FACING[h.f], health: Math.max(0, h.hp), maxHealth: h.max }, depth: h.depth, gold: h.gold, slain: h.slain, potions: h.potions, key: h.key, sword: h.sword, torch: h.torch, goal: g.ai.label, mode: g.mode, phase: g.phase, round: g.inCombat ? g.round : 0, enemy: m && m.alive ? { type: m.type, health: m.hp, maxHealth: m.max, intent: m.intent, staggered: !!m.staggered } : null, seed: g.runSeed, time: g.time, fps: Math.round(perf.fps) }; },
    /**
     * act("attack") / act("block") / act("forward"|"back"|"turnLeft"|"turnRight"|"strafeLeft"|"strafeRight"): same turn rules as real input,
     * returns whether the action was accepted. act("takeover"), act("release"): switch modes. Test helpers: act("speed",{n}), act("restart",{seed,depth}).
     */
    act(name, args = {}) {
      const alias = { left: 'turnLeft', right: 'turnRight', step: 'forward' }; name = alias[name] || name;
      if (name === 'takeover') return game.takeover(); if (name === 'release') { game.mode = 'attract'; game.held = null; game.ai.reset(); return true; }
      if (name === 'speed') { game.speed = args.n > 1 ? args.n : undefined; return true; } if (name === 'pause') { paused = !!args.on; return true; }
      if (name === 'restart') { if (args.seed !== undefined) { game.seed = args.seed >>> 0; game.runs = 0; } game.startDepth = args.depth || 1; game.anims.length = 0; hud.hideDeath(); hud.hideFoe(); hud.buttons(false, false); game.inCombat = false; game.foe = null; game.stop = 0; game.over = 0; game.flow = game.main(); game.flow.next(); return true; }
      game.takeover(); return game.submit(name);
    },
    debug: { game, v, frame, draw, perf },
  };
}
