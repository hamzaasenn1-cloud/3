// Shared WebXR walkthrough engine (static, no build): one world shown as a 1:70 model on a plinth
// or walked at 1:1. Desktop: mouse/keyboard + MediaPipe webcam hands. Quest 3: WebXR hands/controllers.
// A project gives it a world (meshes tagged with userData.floor / pick / enter / touch / zone).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { XRSystem } from './xr.js?v=1';
import { HandCam } from './handcam.js?v=1';
import { Panel, panelBG, rowButtons } from './panels.js?v=1';
import { Sound } from './sound.js?v=1';
import { clamp, COL, SANS, MONO, roundRect } from './util.js?v=1';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];

export function createEngine(cfg) {
  const SCALE = cfg.scale || 70, EYE = 1.62, SITE = cfg.site;
  const MODEL_POS = new THREE.Vector3(0, .8005, -1.3), MODEL_TARGET = new THREE.Vector3(0, .86, -1.3);
  /* ---------------------------------------------------------------- renderer + scene */
  const canvas = $('#c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const isHMD = /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);
  renderer.setPixelRatio(Math.min(isHMD ? 1 : 2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = cfg.exposure || 1; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
  renderer.shadowMap.enabled = !isHMD; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, .02, 1500);
  const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
  const listener = new THREE.AudioListener(); camera.add(listener);
  const sound = new Sound(listener);
  const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = cfg.envIntensity ?? .55;
  const hemi = new THREE.HemisphereLight(cfg.hemi?.[0] || '#E6EEF8', cfg.hemi?.[1] || '#BBAE95', cfg.hemi?.[2] ?? 1.05); scene.add(hemi);
  const sun = new THREE.DirectionalLight(cfg.sunColor || '#FFF3E0', cfg.sunIntensity ?? 2.1); scene.add(sun, sun.target);
  sun.castShadow = renderer.shadowMap.enabled; sun.shadow.mapSize.set(2048, 2048);
  const FOG = new THREE.Fog(cfg.fog?.[0] || '#DCE6EF', cfg.fog?.[1] ?? 70, cfg.fog?.[2] ?? 320), STUDIO_BG = new THREE.Color(cfg.studioBg || '#0E131D');
  const sky = makeSky(cfg.sky || ['#7FA6D6', '#DCE6EF', '#EFE7D8']); scene.add(sky);
  const world = new THREE.Group(); world.name = 'world'; scene.add(world);
  const studio = makeStudio(cfg, SITE, SCALE); scene.add(studio.group);

  /* ---------------------------------------------------------------- state */
  const S = { mode: 'model', started: false, input: 'mouse', voiceHold: false, vEnv: 0, fade: 0, fadeTarget: 0, lastWalk: new THREE.Vector3(cfg.spawn.x, 0, cfg.spawn.z), narration: true, spoken: {} };
  const desk = { yaw: cfg.spawn.yaw || 0, pitch: 0, oy: .45, op: .72, dist: cfg.modelDist || 1.9 };
  const E = {
    THREE, renderer, scene, camera, rig, world, studio, sky, sun, hemi, sound, listener, S, cfg, SCALE,
    floors: [], blockers: [], picks: [], hitboxes: [], touchables: [], zones: [], segments: [], labels: [], roofs: [], panels: [], walkPanels: [], modelPicks: [],
    updates: [], actions: {}, keys: {}, headV: new THREE.Vector3(), time: 0,
    onUpdate(fn) { this.updates.push(fn); },
    addPanel(p, parent, walkOnly = true) { this.panels.push(p); (walkOnly ? this.walkPanels : this.modelPicks).push(p.mesh); if (parent) parent.add(p.mesh); return p; },
    toast, say, goModel, goWalk, teleport, fadeTo,
    voiceDb() { return S.voiceHold ? 66 : sound.mic ? sound.micDb : 0; },
    dirty() { this.panels.forEach(p => p.dirty = true); syncButtons(); },
    setLive(html) { const el = $('#live'); if (el) el.innerHTML = html; }
  };

  /* ---------------------------------------------------------------- toast + narration */
  let toastT = 0;
  function toast(t) { const el = $('#toast'); if (!el) return; el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 5200); }
  let voiceEN = null; const pickVoice = () => { if (!window.speechSynthesis) return; const v = speechSynthesis.getVoices(); voiceEN = v.find(x => /^en-GB/i.test(x.lang)) || v.find(x => /^en/i.test(x.lang)) || null; };
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function say(t, speakIt = true) { toast(t); if (!speakIt || !S.narration || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); if (voiceEN) u.voice = voiceEN; u.lang = 'en-GB'; u.rate = 1.02; speechSynthesis.speak(u); } catch (e) { } }

  /* ---------------------------------------------------------------- picking */
  const raycaster = new THREE.Raycaster();
  const shown = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  function pick(rc) {
    rc.far = S.mode === 'model' ? 14 : 240;
    const list = S.mode === 'model' ? [wrist.mesh, ...E.modelPicks, ...E.hitboxes, ...E.floors] : [wrist.mesh, ...E.walkPanels, ...E.picks, ...E.floors, ...E.blockers];
    const hits = rc.intersectObjects(list, false);
    for (const h of hits) {
      const o = h.object; if (!shown(o) || o.userData.noPick) continue;
      if (o.userData.panel) return { kind: 'panel', panel: o.userData.panel, btn: o.userData.panel.hit(h.uv), point: h.point, dist: h.distance, obj: o };
      if (S.mode === 'model' && o.userData.enter) return { kind: 'enter', target: o.userData.enter, obj: o, point: h.point, dist: h.distance };
      if (S.mode === 'walk' && o.userData.pick) return { kind: 'pick', pick: o.userData.pick, obj: o, point: h.point, dist: h.distance, instanceId: h.instanceId, face: h.face };
      if (o.userData.floor) return { kind: 'floor', point: h.point, dist: h.distance, obj: o };
      return { kind: 'block', point: h.point, dist: h.distance, obj: o };
    }
    return null;
  }
  const retGeo = new THREE.RingGeometry(.22, .3, 40).rotateX(-Math.PI / 2);
  class Pointer {
    constructor(name) { this.name = name; this.hit = null; this.downHit = null; this.btn = null; this.panel = null; this.hov = null; this.ret = new THREE.Mesh(retGeo, new THREE.MeshBasicMaterial({ color: COL.amb, transparent: true, opacity: .9, depthWrite: false, toneMapped: false })); this.ret.visible = false; this.ret.renderOrder = 8; scene.add(this.ret); }
    update(rc) {
      this.hit = pick(rc); const h = this.hit, pn = h && h.kind === 'panel' ? h.panel : null;
      if (this.panel && this.panel !== pn) this.panel.setHover(null); if (pn) pn.setHover(h.btn); this.panel = pn;
      const hp = h && h.kind === 'pick' ? h.pick : h && h.kind === 'enter' ? h.target : null;
      if (hp !== this.hov) { if (this.hov && this.hov.hover) this.hov.hover(false, this); if (hp && hp.hover) hp.hover(true, this, h); this.hov = hp; }
      if (hp && hp.move) hp.move(h, this);
      const fl = h && h.kind === 'floor'; this.ret.visible = !!fl;
      if (fl) { this.ret.position.copy(h.point).y += .012; this.ret.scale.setScalar(S.mode === 'model' ? .04 : (E.reticleScale || 1)); this.ret.material.color.set(E.reticleColor || COL.amb); }
    }
    clear() { this.hit = null; this.ret.visible = false; if (this.panel) { this.panel.setHover(null); this.panel = null; } if (this.hov && this.hov.hover) this.hov.hover(false, this); this.hov = null; }
    down() {
      sound.resume(); const h = this.hit; this.downHit = h;
      if (h && h.kind === 'panel' && h.btn) { this.btn = h.btn; h.panel.pressed = h.btn; h.panel.dirty = true; if (h.btn.down) h.btn.down(); sound.blip(); }
      else if (h && h.kind === 'pick' && h.pick.down) h.pick.down(h, this);
    }
    up() {
      const h = this.hit, d = this.downHit; this.downHit = null;
      if (this.btn) { const b = this.btn; this.btn = null; if (b.up) b.up(); if (h && h.btn === b && b.click) b.click(); E.panels.forEach(p => { if (p.pressed === b) p.pressed = null; }); E.dirty(); return; }
      if (d && d.kind === 'pick') { if (d.pick.up) d.pick.up(h, this); return; }
      if (!d || !h) return;
      if (h.kind === 'enter' && d.kind === 'enter' && h.target === d.target) goWalk(h.target.pos, h.target.yaw, h.target.name);
      else if (h.kind === 'floor' && d.kind === 'floor') { if (S.mode === 'model') walkToModelPoint(h.point); else if (!(E.onFloorClick && E.onFloorClick(h.point))) teleport(h.point); }
    }
    cancel() { if (this.btn) { const b = this.btn; this.btn = null; if (b.up) b.up(); E.panels.forEach(p => { if (p.pressed === b) p.pressed = null; }); E.dirty(); } if (this.downHit && this.downHit.kind === 'pick' && this.downHit.pick.up) this.downHit.pick.up(null, this); this.downHit = null; }
  }
  const mouseP = new Pointer('mouse'), handP = new Pointer('hand'), xrP = [new Pointer('xr0'), new Pointer('xr1')];
  E.pointers = [mouseP, handP, ...xrP];

  /* ---------------------------------------------------------------- modes, travel, fade */
  const fadeMesh = new THREE.Mesh(new THREE.SphereGeometry(.25, 16, 12), new THREE.MeshBasicMaterial({ color: '#0B0F17', side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
  fadeMesh.renderOrder = 10000; fadeMesh.visible = false; camera.add(fadeMesh);
  let fadeRes = null, busy = false;
  function fadeTo(t) { return new Promise(r => { S.fadeTarget = t; if (fadeRes) fadeRes(); fadeRes = r; }); }
  async function travel(fn) { if (busy) return; busy = true; sound.whoosh(); await fadeTo(1); fn(); await fadeTo(0); busy = false; }
  function applyMode(mode) {
    if (S.mode === 'walk' && mode === 'model') S.lastWalk.copy(camera.getWorldPosition(new THREE.Vector3())).setY(0);
    S.mode = mode; const model = mode === 'model';
    world.scale.setScalar(model ? 1 / SCALE : 1); world.position.copy(model ? MODEL_POS : new THREE.Vector3()); world.updateMatrixWorld(true);
    studio.group.visible = model; sky.visible = !model; scene.fog = model ? null : FOG; scene.background = model ? STUDIO_BG : null;
    E.labels.forEach(l => l.visible = model); E.roofs.forEach(r => r.visible = !model); studio.you.visible = model; studio.you.position.copy(S.lastWalk);
    camera.near = model ? .01 : .05; camera.updateProjectionMatrix();
    if (model) { sun.position.set(MODEL_POS.x + 1.2, MODEL_POS.y + 2.4, MODEL_POS.z + .9); sun.target.position.copy(MODEL_POS); setShadow(1.6, .0006, -.00002); }
    else { const sp = cfg.sunPos || [40, 70, 30]; sun.position.set(...sp); sun.target.position.set(0, 0, 0); setShadow(cfg.shadowExtent || 70, .03, -.0004); }
    document.body.dataset.mode = mode; if (cfg.onMode) cfg.onMode(mode, E); E.dirty(); hud(true);
  }
  function setShadow(e, nb, bias) { const c = sun.shadow.camera; c.left = c.bottom = -e; c.right = c.top = e; c.near = e < 5 ? .05 : .5; c.far = e < 5 ? 8 : 300; sun.shadow.normalBias = nb; sun.shadow.bias = bias; c.updateProjectionMatrix(); }
  function placeRig(p, yaw) {
    if (renderer.xr.isPresenting) {
      if (yaw !== undefined) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); rig.rotation.y = yaw - Math.atan2(-f.x, -f.z); }
      rig.position.set(p.x, 0, p.z); rig.updateMatrixWorld(true); const cw = camera.getWorldPosition(new THREE.Vector3()); rig.position.x += p.x - cw.x; rig.position.z += p.z - cw.z;
    } else { rig.position.set(p.x, 0, p.z); if (yaw !== undefined) { desk.yaw = yaw; desk.pitch = 0; } }
  }
  function goWalk(p, yaw, name) { travel(() => { applyMode('walk'); placeRig(p || new THREE.Vector3(cfg.spawn.x, 0, cfg.spawn.z), yaw ?? cfg.spawn.yaw); }); if (name) setTimeout(() => toast(name), 700); }
  function goModel() { travel(() => { applyMode('model'); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); desk.oy = .45; desk.op = .72; desk.dist = cfg.modelDist || 1.9; }); }
  function walkToModelPoint(pt) {
    const l = world.worldToLocal(pt.clone()); const p = new THREE.Vector3(clamp(l.x, -SITE.W / 2 + 1, SITE.W / 2 - 1), 0, clamp(l.z, -SITE.D / 2 + 1, SITE.D / 2 - 1));
    travel(() => { applyMode('walk'); placeRig(p, Math.atan2(p.x, p.z)); });
  }
  function teleport(pt) {
    if (Math.abs(pt.x) > SITE.W / 2 - .3 || Math.abs(pt.z) > SITE.D / 2 - .3) return;
    S.fadeTarget = .85; sound.blip(.75); setTimeout(() => { placeRig(pt); S.fadeTarget = 0; }, 110);
  }
  function collide2D(p, r = .3) {
    for (let it = 0; it < 2; it++) for (const s of E.segments) {
      const [ax, az, bx, bz] = s, dx = bx - ax, dz = bz - az, t = clamp(((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const cx = ax + dx * t, cz = az + dz * t, ex = p.x - cx, ez = p.z - cz, d = Math.hypot(ex, ez);
      if (d < r && d > 1e-6) { p.x = cx + ex / d * r; p.z = cz + ez / d * r; }
    }
    p.x = clamp(p.x, -SITE.W / 2 + .5, SITE.W / 2 - .5); p.z = clamp(p.z, -SITE.D / 2 + .5, SITE.D / 2 - .5);
  }
  E.collide2D = collide2D;

  /* ---------------------------------------------------------------- wrist menu (VR) */
  const wspec = [
    { label: () => S.mode === 'model' ? 'Walk\n1:1' : 'Model\n1:70', click: () => S.mode === 'model' ? goWalk() : goModel() },
    { label: () => sound.mic ? 'Mic\nON' : 'Mic\noff', on: () => !!sound.mic, click: () => E.actions.mic() },
    { label: () => S.voiceHold ? 'Voice…' : 'Hold:\nvoice', on: () => S.voiceHold, down: () => { S.voiceHold = true; E.dirty(); }, up: () => { S.voiceHold = false; E.dirty(); } },
    ...(cfg.wrist || [])
  ];
  const rows = Math.ceil(wspec.length / 3), wpy = 112 + rows * 118 + 8;
  wspec.forEach((x, i) => Object.assign(x, { x: 22 + (i % 3) * 326, y: 112 + Math.floor(i / 3) * 118, w: 312, h: 104, fs: 30 }));
  const wrist = new Panel({
    w: .22, h: .22 * wpy / 1024, px: 1024, py: wpy, name: 'wrist', buttons: wspec, draw: (c) => {
      panelBG(c, 1024, wpy, 26); c.fillStyle = cfg.accent || COL.amb; c.font = `800 38px ${SANS}`; c.fillText(cfg.short || cfg.title, 26, 66);
      const db = E.voiceDb(); c.fillStyle = '#8D97AA'; c.font = `600 24px ${MONO}`; c.fillText(S.mode === 'model' ? 'MODEL 1:70' : 'WALK 1:1', 400, 64);
      roundRect(c, 680, 34, 320, 40, 8); c.fillStyle = '#1A2232'; c.fill(); c.fillStyle = cfg.accent || COL.amb; c.fillRect(684, 38, 312 * clamp((db - 35) / 55, 0, 1), 32);
      c.fillStyle = '#F3EEE4'; c.font = `700 24px ${MONO}`; c.fillText(db ? db.toFixed(0) + ' dB' : 'voice —', 696, 64);
    }
  });
  E.panels.push(wrist); E.wrist = wrist;

  /* ---------------------------------------------------------------- desktop input */
  const keys = new Set(), ndc = new THREE.Vector2(); let mouseIn = false, drag = null;
  addEventListener('keydown', e => {
    if (!S.started || e.target.tagName === 'INPUT') return; const k = e.key.toLowerCase(); keys.add(k); if (e.repeat) return;
    if (k === 'm') S.mode === 'model' ? goWalk() : goModel();
    else if (k === 'v') { S.voiceHold = true; E.dirty(); }
    else if (k === 'h' || k === '?') $('#help')?.classList.toggle('on');
    else if (k === 'escape') $('#help')?.classList.remove('on');
    else if (k === 'f') { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (x) { } }
    else if (E.keys[k]) E.keys[k]();
  });
  addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'v') { S.voiceHold = false; E.dirty(); } });
  addEventListener('blur', () => { keys.clear(); S.voiceHold = false; });
  canvas.addEventListener('pointerenter', () => mouseIn = true); canvas.addEventListener('pointerleave', () => { mouseIn = false; mouseP.clear(); });
  canvas.addEventListener('pointermove', e => {
    mouseIn = true; ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) > 6 && !drag.holdPick) { drag.moved = true; mouseP.cancel(); } if (drag.moved) look(e.clientX - drag.lx, e.clientY - drag.ly); drag.lx = e.clientX; drag.ly = e.clientY; }
  });
  canvas.addEventListener('pointerdown', e => {
    if (!S.started) return; canvas.setPointerCapture(e.pointerId); ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera); mouseP.update(raycaster); mouseP.down();
    drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, holdPick: !!(mouseP.downHit && mouseP.downHit.kind === 'pick' && mouseP.downHit.pick.hold) };
  });
  canvas.addEventListener('pointerup', () => { if (drag && !drag.moved) mouseP.up(); drag = null; });
  canvas.addEventListener('wheel', e => { if (S.mode === 'model') desk.dist = clamp(desk.dist * (1 + e.deltaY * .001), .45, 5); else { const f = new THREE.Vector3(-Math.sin(desk.yaw), 0, -Math.cos(desk.yaw)); const n = rig.position.clone().addScaledVector(f, -e.deltaY * .004); collide2D(n); rig.position.copy(n); } }, { passive: true });
  function look(dx, dy) { if (S.mode === 'model') { desk.oy -= dx * .006; desk.op = clamp(desk.op + dy * .005, .08, 1.45); } else { desk.yaw += dx * .0042; desk.pitch = clamp(desk.pitch + dy * .0038, -1.25, 1.25); } }
  function desktopUpdate(dt) {
    if (S.mode === 'walk') {
      const sp = (keys.has('shift') ? 4.5 : 2.2) * dt, f = new THREE.Vector3(-Math.sin(desk.yaw), 0, -Math.cos(desk.yaw)), r = new THREE.Vector3(-f.z, 0, f.x), mv = new THREE.Vector3();
      if (keys.has('w') || keys.has('arrowup')) mv.add(f); if (keys.has('s') || keys.has('arrowdown')) mv.sub(f); if (keys.has('d')) mv.add(r); if (keys.has('a')) mv.sub(r);
      if (keys.has('arrowleft') || keys.has('q')) desk.yaw += 1.6 * dt; if (keys.has('arrowright') || keys.has('e')) desk.yaw -= 1.6 * dt;
      if (hc && hc.present && hc.gesture === 'palm') { mv.add(f); desk.yaw -= (hc.palmX - .5) * 2.4 * dt; }
      if (mv.lengthSq()) { const n = rig.position.clone().addScaledVector(mv.normalize(), sp); collide2D(n); rig.position.copy(n); }
      rig.rotation.set(0, desk.yaw, 0); camera.position.set(0, EYE, 0); camera.rotation.set(desk.pitch, 0, 0);
    } else {
      if (keys.has('arrowleft') || keys.has('a')) desk.oy -= 1.2 * dt; if (keys.has('arrowright') || keys.has('d')) desk.oy += 1.2 * dt;
      if (keys.has('arrowup') || keys.has('w')) desk.dist = Math.max(.45, desk.dist - 1.2 * dt); if (keys.has('arrowdown') || keys.has('s')) desk.dist = Math.min(5, desk.dist + 1.2 * dt);
      if (hc && hc.present && hc.gesture === 'palm') desk.oy -= (hc.palmX - .5) * 2 * dt;
      rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); const t = MODEL_TARGET;
      camera.position.set(t.x + desk.dist * Math.cos(desk.op) * Math.sin(desk.oy), t.y + desk.dist * Math.sin(desk.op), t.z + desk.dist * Math.cos(desk.op) * Math.cos(desk.oy)); camera.lookAt(t);
    }
  }

  /* ---------------------------------------------------------------- webcam hands */
  let hc = null, hdrag = null, fistT = 0;
  async function startHands() {
    if (hc && hc.running) return; $('#camwrap')?.classList.add('on');
    hc = hc || new HandCam({ video: $('#vid'), preview: $('#prev'), onStatus: t => { const g = $('#gest'); if (g) g.textContent = t; } });
    try { await hc.start(); S.input = 'hands'; toast('Hand tracking on. Pinch = click · pinch & move = look · open palm = walk · fist (hold) = model ↔ walk.'); }
    catch (e) { toast('Webcam hand tracking could not start (' + (e.name || 'error') + '). Allow the camera, or use mouse & keyboard.'); }
    syncButtons();
  }
  function stopHands() { if (hc) hc.stop(); $('#camwrap')?.classList.remove('on'); $('#cursor')?.classList.remove('on'); handP.clear(); syncButtons(); }
  function handsUpdate(now, dt) {
    if (!hc || !hc.running) return; hc.tick(now); const cur = $('#cursor');
    if (!hc.present) { cur.classList.remove('on'); handP.clear(); if (hdrag) { handP.cancel(); hdrag = null; } fistT = 0; return; }
    cur.classList.add('on'); cur.style.transform = `translate(${hc.x}px,${hc.y}px)`; cur.dataset.g = hc.gesture;
    const g = $('#gest'); if (g) g.textContent = { pinch: 'PINCH · click / drag to look', palm: S.mode === 'walk' ? 'OPEN PALM · walking' : 'OPEN PALM · orbiting', fist: 'FIST · hold to switch scale', point: 'POINT · aim', none: '' }[hc.gesture] || '';
    raycaster.setFromCamera(new THREE.Vector2(hc.x / innerWidth * 2 - 1, -(hc.y / innerHeight) * 2 + 1), camera); handP.update(raycaster);
    while (hc.events.length) { const ev = hc.events.shift(); if (ev === 'down') { hdrag = { x: hc.x, y: hc.y, lx: hc.x, ly: hc.y, moved: false }; handP.down(); } else if (ev === 'up') { if (hdrag && !hdrag.moved) handP.up(); else handP.cancel(); hdrag = null; } }
    if (hdrag && hc.pinch) { const hold = handP.downHit && handP.downHit.kind === 'pick' && handP.downHit.pick.hold; if (!hdrag.moved && !hold && Math.hypot(hc.x - hdrag.x, hc.y - hdrag.y) > 45) { hdrag.moved = true; handP.cancel(); } if (hdrag.moved) look((hc.x - hdrag.lx) * 1.6, (hc.y - hdrag.ly) * 1.6); hdrag.lx = hc.x; hdrag.ly = hc.y; }
    if (hc.gesture === 'fist') { fistT += dt; if (fistT > 1.1) { fistT = -1.5; S.mode === 'model' ? goWalk() : goModel(); } } else if (fistT > 0) fistT = 0; else fistT = Math.min(0, fistT + dt);
    cur.style.setProperty('--p', Math.max(0, fistT / 1.1));
  }

  /* ---------------------------------------------------------------- VR */
  const xr = new XRSystem({
    renderer, scene, rig, camera, pointers: xrP, menu: wrist, raycaster: new THREE.Raycaster(),
    collide: (n, head) => { const ox = head.x - rig.position.x, oz = head.z - rig.position.z, t = new THREE.Vector3(n.x + ox, 0, n.z + oz); collide2D(t); n.x = t.x - ox; n.z = t.z - oz; },
    onAction(name, down) { if (name === 'voice') { S.voiceHold = down; E.dirty(); } else if (down && name === 'map') S.mode === 'model' ? goWalk() : goModel(); else if (down && name === 'xray' && E.actions.x) E.actions.x(); }
  });
  E.xr = xr;
  renderer.xr.addEventListener('sessionstart', () => { S.input = 'vr'; document.body.classList.add('in-vr'); mouseP.clear(); handP.clear(); if (S.mode === 'model') { rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); } setTimeout(() => say(cfg.vrWelcome || 'Point and pinch. Turn your left palm up for the menu.'), 900); });
  renderer.xr.addEventListener('sessionend', () => { document.body.classList.remove('in-vr'); S.input = hc && hc.running ? 'hands' : 'mouse'; xrP.forEach(p => p.clear()); rig.rotation.set(0, 0, 0); });
  let xrOK = false;
  (async () => {
    if (navigator.xr) { try { xrOK = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { } }
    $$('.vr-only').forEach(el => el.hidden = !xrOK);
    const st = $('#vr-status'); if (st) st.textContent = !navigator.xr ? (window.isSecureContext ? 'WebXR not available in this browser — desktop mode.' : 'WebXR needs HTTPS (GitHub Pages) — desktop mode.') : xrOK ? 'VR headset detected — press Enter VR (enable the microphone first if you want to use your voice).' : 'No VR headset detected — desktop mode (webcam hands or mouse).';
  })();
  async function enterVR() {
    if (!xrOK) return; if (!S.started) start('vr');
    try { const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] }); await renderer.xr.setSession(s); }
    catch (e) { toast('Could not start VR: ' + (e.message || e.name)); }
  }
  // poke: index finger tips (VR) touching objects tagged userData.touch
  const tipStates = [new Set(), new Set()], _b = new THREE.Box3(), _tip = new THREE.Vector3();
  function pokeUpdate() {
    for (let i = 0; i < 2; i++) {
      const h = xr.hands[i], J = h && h.joints && h.joints['index-finger-tip'], now = new Set();
      if (J && J.visible && S.mode === 'walk') {
        J.getWorldPosition(_tip);
        for (const o of E.touchables) { if (!shown(o)) continue; _b.setFromObject(o).expandByScalar(.012); if (_b.containsPoint(_tip)) now.add(o); }
      }
      for (const o of now) if (!tipStates[i].has(o)) o.userData.touch.enter && o.userData.touch.enter(i);
      for (const o of tipStates[i]) if (!now.has(o)) o.userData.touch.exit && o.userData.touch.exit(i);
      tipStates[i] = now;
    }
  }
  // zones: the visitor's body standing on/in something (userData.zone {enter, exit})
  let zoneNow = new Set();
  function zoneUpdate() {
    const now = new Set();
    if (S.mode === 'walk') for (const o of E.zones) { if (!shown(o)) continue; _b.setFromObject(o); if (E.headV.x >= _b.min.x && E.headV.x <= _b.max.x && E.headV.z >= _b.min.z && E.headV.z <= _b.max.z) now.add(o); }
    for (const o of now) if (!zoneNow.has(o)) o.userData.zone.enter && o.userData.zone.enter();
    for (const o of zoneNow) if (!now.has(o)) o.userData.zone.exit && o.userData.zone.exit();
    zoneNow = now;
  }

  /* ---------------------------------------------------------------- HUD + buttons */
  E.actions.mic = async () => {
    if (sound.mic) { sound.disableMic(); toast('Microphone off.'); }
    else try { await sound.enableMic(); syncButtons(); toast('Microphone on — calibrating, stay quiet for one second…'); await sound.calibrate(1100); toast('Ready. The microphone gives a level only (dB) — nothing is recorded.'); }
    catch (e) { toast('Microphone not available (' + (e.name || 'error') + '). Use “Hold: voice” (V) instead.'); }
    E.dirty();
  };
  E.actions.map = () => S.mode === 'model' ? goWalk() : goModel();
  E.actions.hands = () => hc && hc.running ? stopHands() : startHands();
  E.actions.help = () => $('#help')?.classList.toggle('on');
  E.actions.vr = enterVR;
  E.actions.guide = () => { S.narration = !S.narration; if (!S.narration && window.speechSynthesis) speechSynthesis.cancel(); toast(S.narration ? 'Guide voice on.' : 'Guide voice off.'); E.dirty(); };
  E.isOn = {};
  function syncButtons() {
    const on = (a, v) => { const el = $(`[data-act="${a}"]`); if (el) el.classList.toggle('on', !!v); };
    on('mic', sound.mic); on('hands', hc && hc.running); on('guide', S.narration); on('voice', S.voiceHold);
    for (const k in E.isOn) on(k, E.isOn[k]());
    const m = $('[data-act="map"]'); if (m) m.innerHTML = S.mode === 'model' ? '<b>Walk 1:1</b><small>M</small>' : '<b>Model 1:70</b><small>M</small>';
    const im = $('#b-mic0'); if (im) { im.classList.toggle('on', !!sound.mic); im.textContent = sound.mic ? '🎙 Microphone on' : '🎙 Enable microphone (optional)'; }
  }
  E.syncButtons = syncButtons;
  function bindButtons() {
    $$('[data-act]').forEach(el => {
      const a = el.dataset.act;
      if (a === 'voice') { el.addEventListener('pointerdown', () => { S.voiceHold = true; E.dirty(); }); const up = () => { if (S.voiceHold) { S.voiceHold = false; E.dirty(); } }; el.addEventListener('pointerup', up); el.addEventListener('pointerleave', up); return; }
      el.addEventListener('click', () => { sound.resume(); if (E.actions[a]) E.actions[a](); syncButtons(); });
    });
    $('#help')?.addEventListener('click', e => { if (e.target.id === 'help' || e.target.dataset.close !== undefined) $('#help').classList.remove('on'); });
  }
  function hud(force) {
    const m = $('#mode'); if (m) m.textContent = S.mode === 'model' ? 'MODEL · 1:70' : 'WALK · 1:1';
    const w = $('#where'); if (w) w.textContent = S.mode === 'model' ? (cfg.modelHint || 'Point at a place · click / pinch to step in') : (E.whereText ? E.whereText() : cfg.title);
    const db = E.voiceDb(), mb = $('#micbar'); if (mb) { mb.style.width = clamp((db - 35) / 55, 0, 1) * 100 + '%'; mb.style.background = db > 55 ? (cfg.accent || COL.amb) : '#5D6472'; }
    const md = $('#micdb'); if (md) md.textContent = db ? db.toFixed(0) + ' dB' : '—';
  }
  E.hud = hud;

  /* ---------------------------------------------------------------- start + loop */
  function start(input) {
    if (S.started) return; S.started = true; S.input = input; sound.resume();
    $('#intro')?.classList.add('off'); document.body.classList.add('started'); applyMode('model'); syncButtons();
    if (input !== 'vr' && cfg.welcome) setTimeout(() => say(cfg.welcome), 500);
    if (input === 'hands') startHands();
    if (cfg.onStart) cfg.onStart(E);
  }
  E.start = start;
  E.boot = () => {
    bindButtons();
    $('#b-start-mouse') && ($('#b-start-mouse').onclick = () => start('mouse'));
    $('#b-start-hands') && ($('#b-start-hands').onclick = () => start('hands'));
    $('#b-vr') && ($('#b-vr').onclick = () => enterVR());
    $('#b-mic0') && ($('#b-mic0').onclick = async () => { sound.resume(); await E.actions.mic(); });
    addEventListener('resize', () => { if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
    studio.build(E);
    applyMode('model'); syncButtons();
    const clock = new THREE.Clock(); let hudT = 0;
    renderer.setAnimationLoop(() => {
      const raw = clock.getDelta(), dt = Math.min(.05, raw), sdt = Math.min(.3, raw), time = clock.elapsedTime, vr = renderer.xr.isPresenting; E.time = time;
      if (vr) { xr.update(dt, S.mode); pokeUpdate(); }
      else { desktopUpdate(dt); if (S.started && mouseIn && !(drag && drag.moved)) { raycaster.setFromCamera(ndc, camera); mouseP.update(raycaster); } handsUpdate(performance.now(), dt); }
      camera.getWorldPosition(E.headV); zoneUpdate();
      const db = E.voiceDb(); S.vEnv = db > S.vEnv ? db : Math.max(db, S.vEnv - 4 * dt); if (sound.mic) sound.micLevel();
      for (const f of E.updates) f(dt, time, sdt);
      const tnow = performance.now();
      for (const p of E.panels) if (p !== wrist && (p.dirty || (p.live && tnow - p.lastDraw > (p.live === true ? 400 : p.live)))) { p.redraw(); p.lastDraw = tnow; }
      if (S.fade !== S.fadeTarget) { const d = S.fadeTarget - S.fade, st = dt * 4.5; S.fade = Math.abs(d) < st ? S.fadeTarget : S.fade + Math.sign(d) * st; if (S.fade === S.fadeTarget && fadeRes) { const r = fadeRes; fadeRes = null; r(); } }
      else if (fadeRes) { const r = fadeRes; fadeRes = null; r(); }
      fadeMesh.material.opacity = S.fade; fadeMesh.visible = S.fade > .002;
      studio.you.children[2].material.opacity = .45 + .3 * Math.sin(time * 4);
      if (!vr) { hudT -= dt; if (hudT <= 0) { hudT = .25; hud(); if (E.liveUpdate) E.liveUpdate(); } }
      renderer.render(scene, camera);
    });
    window.XW = E;
  };
  return E;
}

/* ================================================================== studio (the 1:70 model on a plinth) */
function makeStudio(cfg, SITE, SCALE) {
  const g = new THREE.Group(); g.name = 'studio';
  const floor = new THREE.Mesh(new THREE.CircleGeometry(7, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1A2130', roughness: .8 })); floor.receiveShadow = true; g.add(floor);
  const grid = new THREE.GridHelper(14, 28, 0x2c3648, 0x222a3a); grid.position.y = .002; g.add(grid);
  const pw = SITE.W / SCALE + .2, pd = SITE.D / SCALE + .2, ph = .8;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), new THREE.MeshStandardMaterial({ color: '#E9E4DA', roughness: .7 })); plinth.position.set(0, ph / 2, -1.3); plinth.castShadow = plinth.receiveShadow = true; g.add(plinth);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(pw + .02, .03, pd + .02), new THREE.MeshStandardMaterial({ color: cfg.accent || '#F2A541', roughness: .5 })); trim.position.set(0, .015, -1.3); g.add(trim);
  const ring = new THREE.Mesh(new THREE.RingGeometry(.25, .3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: cfg.accent || '#F2A541', toneMapped: false })); ring.position.y = .004; g.add(ring);
  const acc = new THREE.MeshBasicMaterial({ color: cfg.accent || '#F2A541', toneMapped: false });
  const you = new THREE.Group();
  const yb = new THREE.Mesh(new THREE.CapsuleGeometry(.28, .9, 4, 10), acc); yb.position.y = .75; you.add(yb);
  const yh = new THREE.Mesh(new THREE.SphereGeometry(.2, 12, 8), acc); yh.position.y = 1.55; you.add(yh);
  const yr = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: cfg.accent || '#F2A541', transparent: true, opacity: .7, toneMapped: false })); yr.position.y = .08; you.add(yr);
  return {
    group: g, you, pd,
    build(E) {
      E.world.add(you);
      // title wall
      const lines = cfg.titleLines || [cfg.title];
      const title = new Panel({
        w: 2.6, h: 2.6 * 400 / 1024, px: 1024, py: 400, name: 'title', draw: (c) => {
          c.clearRect(0, 0, 1024, 400); c.fillStyle = cfg.accent || COL.amb; c.font = `700 22px ${MONO}`; c.fillText(cfg.kicker || '', 10, 40);
          c.fillStyle = '#F3EEE4'; c.font = `800 ${cfg.titleSize || 130}px ${SANS}`; c.fillText(cfg.title, 4, 180);
          c.fillStyle = '#D9DEE8'; c.font = `400 32px ${SANS}`; c.fillText(lines[0] || '', 10, 245);
          c.fillStyle = '#8D97AA'; c.font = `500 22px ${MONO}`; (lines.slice(1)).forEach((l, i) => c.fillText(l, 10, 300 + i * 34));
        }
      });
      title.mesh.position.set(0, 1.62, -1.3 - pd / 2 - 1.1); g.add(title.mesh); title.redraw();
      // plaque with scale bar + places
      const places = cfg.places || [];
      const btns = places.map(p => ({ label: p.label, click: () => E.goWalk(new THREE.Vector3(p.x, 0, p.z), p.yaw, p.name) }));
      const pq = new Panel({
        w: .8, h: .8 * 300 / 1024, px: 1024, py: 300, name: 'plaque', buttons: rowButtons(btns, 24, 190, 976, 90, 10), draw: (c) => {
          panelBG(c, 1024, 300, 16);
          c.fillStyle = '#F3EEE4'; c.font = `800 38px ${SANS}`; c.fillText(cfg.short || cfg.title, 26, 62); c.fillStyle = cfg.accent || COL.amb; c.font = `700 24px ${MONO}`; c.fillText('SCALE 1:' + SCALE, 30, 98);
          const px10 = 10 / SCALE / .8 * 1024, x0 = 540, y0 = 70;
          for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? '#F3EEE4' : '#17202D'; c.fillRect(x0 + i * px10 / 2, y0, px10 / 2, 14); }
          c.strokeStyle = '#F3EEE4'; c.lineWidth = 2; c.strokeRect(x0, y0, px10 * 2, 14);
          c.fillStyle = '#C8CFDB'; c.font = `600 20px ${MONO}`; ['0', '5', '10', '15', '20 m'].forEach((t, i) => c.fillText(t, x0 + i * px10 / 2 - 6, y0 + 42));
          c.fillStyle = '#8D97AA'; c.font = `500 18px ${MONO}`; c.fillText(`a 1.75 m person = ${(1750 / SCALE).toFixed(0)} mm · the coloured figure is you`, 30, 150);
        }
      });
      pq.mesh.position.set(0, .7, -1.3 + pd / 2 + .07); pq.mesh.rotation.x = -.6; g.add(pq.mesh); E.panels.push(pq); E.modelPicks.push(pq.mesh);
    }
  };
}
function makeSky(cols) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(cols[0]) }, mid: { value: new THREE.Color(cols[1]) }, bot: { value: new THREE.Color(cols[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h=vP.y; vec3 c = h>0.0 ? mix(mid, top, pow(clamp(h*1.6,0.,1.),.7)) : mix(mid, bot, clamp(-h*4.,0.,1.)); gl_FragColor=vec4(c,1.0);\n#include <colorspace_fragment>\n}'
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), mat); m.renderOrder = -10; m.frustumCulled = false; m.userData.noPick = true; return m;
}

/* ================================================================== small shared builders */
export function canvasTex(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
export function box(w, h, d, mat, x, y, z, parent, shadow = true) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; if (parent) parent.add(m); return m; }
export function label3d(lines, opts = {}) {
  const cw = opts.w || 640, ch = opts.h || 170, cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  sp.userData.redraw = (hl) => {
    const c = cv.getContext('2d'); c.clearRect(0, 0, cw, ch); roundRect(c, 4, 4, cw - 8, ch - 8, 18); c.fillStyle = hl ? (opts.accent || 'rgba(242,165,65,.96)') : 'rgba(17,23,35,.88)'; c.fill();
    c.fillStyle = hl ? '#111723' : '#F3EEE4'; c.font = `800 ${ch * .34}px ${SANS}`; c.fillText(lines[0], 26, ch * .46);
    c.fillStyle = hl ? '#111723' : (opts.accent || '#F2A541'); c.font = `600 ${ch * .19}px ${MONO}`; c.fillText(lines[1] || '', 28, ch * .78); tex.needsUpdate = true;
  };
  sp.userData.redraw(false); sp.userData.noPick = true; return sp;
}
// a model-mode "step in here" target: an invisible box plus a label; highlights on hover
export function enterTarget(E, { name, sub, x, z, w, d, h = 6, spawn, yaw = 0 }) {
  const hb = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: E.cfg.accent || '#F2A541', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  hb.position.set(x, h / 2, z); E.world.add(hb); E.hitboxes.push(hb);
  const lab = label3d([name, sub], { accent: E.cfg.accent }); lab.scale.set(15, 4, 1); lab.position.set(x, h + 7, z); lab.visible = false; lab.renderOrder = 10; E.world.add(lab); E.labels.push(lab);
  const target = { name: `${name} — ${sub}`, pos: new THREE.Vector3(spawn ? spawn[0] : x, 0, spawn ? spawn[1] : z + d / 2 + 2), yaw, hover(on) { hb.material.opacity = on ? .16 : 0; lab.userData.redraw(on); lab.scale.set(on ? 18 : 15, on ? 4.8 : 4, 1); } };
  hb.userData.enter = target; return target;
}
export { Panel, panelBG, rowButtons, COL, SANS, MONO, roundRect, clamp };
