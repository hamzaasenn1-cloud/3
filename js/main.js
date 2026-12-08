// MORPH COMMONS — a plaza that reshapes itself (Parametric Proto-Twin · utopian walkthrough).
// 800 hexagonal pins sense who is there (load cells), remember where people gathered, decide with
// thresholds and an energy budget, and respond: seats, tables, terraces, columns and a shade roof rise
// out of the ground. Sense → Remember → Decide → Respond → Explain, at the scale of a city square.
import * as THREE from 'three';
import { createEngine, box, canvasTex, enterTarget, label3d, Panel, panelBG, rowButtons, COL, SANS, MONO, roundRect, clamp } from './core/engine.js?v=1';

const ACC = '#3FD0B6';
const E = createEngine({
  title: 'MORPH COMMONS', short: 'MORPH', titleSize: 104, accent: ACC, site: { W: 80, D: 80 }, spawn: { x: 0, z: 21, yaw: 0 },
  kicker: 'EXPERIMENTAL WORKSHOP · PARAMETRIC PROTO-TWIN · UTOPIAN WALKTHROUGH',
  titleLines: ['a plaza that reshapes itself — model 1:70', '800 pins: seats, tables, terraces and shade rise where people gather', 'point at the plaza and pinch (click) to step in at 1:1'],
  sky: ['#6C9BD8', '#E3E9EE', '#EDE6DA'], fog: ['#E3E9EE', 70, 300],
  places: [{ label: 'Plaza\nedge', name: 'Plaza edge', x: 0, z: 21, yaw: 0 }, { label: 'Centre', name: 'The centre of the commons', x: 0, z: 2, yaw: 0 }, { label: 'Control\ntwin', name: 'The control twin — parameters and scenarios', x: -6, z: 18, yaw: .9 }],
  welcome: 'Welcome to Morph Commons, a plaza that reshapes itself. Click the plaza to step in, then place people and watch the ground respond.',
  vrWelcome: 'Welcome to Morph Commons. Choose few, medium or many in your palm menu, then pinch the plaza to place people.',
  wrist: [
    { label: '✚ Few\n2 people', on: () => ST.tool === 'few', click: () => setTool('few') },
    { label: '✚ Medium\n5 people', on: () => ST.tool === 'medium', click: () => setTool('medium') },
    { label: '✚ Many\n10 people', on: () => ST.tool === 'many', warn: true, click: () => setTool('many') },
    { label: 'Clear\npeople', click: () => clearPeople() },
    { label: () => 'Sun\n' + hh(ST.hour), click: () => setHour(ST.hour >= 18 ? 8 : ST.hour + 2) },
    { label: () => 'Scenario\n' + (ST.scn || 'none'), click: () => scenario(ST.scn === 'balanced' ? 'extreme' : ST.scn === 'extreme' ? 'failure' : 'balanced') }
  ]
});
const { THREE: T, world, sound } = E;
const hh = h => `${String(Math.floor(h)).padStart(2, '0')}:00`;

/* ================================================================ parameters, variables, thresholds, constraints */
const P = { density: .55, response: .6, memory: .35 };     // designer parameters (slide 04)
const ST = { tool: null, hour: 13, energy: 72, groups: [], state: 'IDLE', scn: null, jam: new Set(), ghostZone: null, still: 0, moved: 0, gain: 0, lastSentence: '' };
const PLAZA_R = 15.5, HR = .55, HW = Math.sqrt(3) * HR;

/* ================================================================ site: plaza, framing buildings, trees */
const M = {
  ground: new T.MeshStandardMaterial({ color: '#D9D4CA', roughness: 1 }), grass: new T.MeshStandardMaterial({ color: '#AEB892', roughness: 1 }),
  bldg: new T.MeshStandardMaterial({ color: '#F1EEE8', roughness: .9 }), glass: new T.MeshStandardMaterial({ color: '#8EA9B8', roughness: .15, metalness: .3 }),
  pin: new T.MeshStandardMaterial({ color: '#ffffff', roughness: .65 }), cap: new T.MeshStandardMaterial({ color: '#ffffff', roughness: .4, transparent: true, opacity: .88, side: T.DoubleSide }),
  person: new T.MeshStandardMaterial({ color: '#ffffff', roughness: .8 }), tree: new T.MeshStandardMaterial({ color: '#EEEBE4', roughness: 1, flatShading: true })
};
{
  const g = box(80, .6, 80, M.grass, 0, -.3, 0, world, false); g.userData.floor = true; E.floors.push(g);
  const plaza = new T.Mesh(new T.CylinderGeometry(PLAZA_R + 4, PLAZA_R + 4, .05, 72), M.ground); plaza.position.y = .025; plaza.receiveShadow = true; world.add(plaza); plaza.userData.floor = true; E.floors.push(plaza);
  // a ring of buildings framing the commons (with a gap towards the entrance)
  const win = canvasTex(256, 256, (c) => { c.fillStyle = '#F1EEE8'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#9FB3BF'; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) c.fillRect(14 + x * 62, 18 + y * 60, 36, 40); });
  win.wrapS = win.wrapT = T.RepeatWrapping;
  for (let k = 0; k < 9; k++) {
    const a = Math.PI / 2 + .55 + k / 9 * (Math.PI * 2 - 1.1), R = 30, h = 8 + (k * 5 % 4) * 3, w = 11;
    const mat = new T.MeshStandardMaterial({ map: win.clone(), roughness: .9 }); mat.map.repeat.set(w / 4, h / 4); mat.map.needsUpdate = true;
    const b = box(w, h, 7, mat, Math.cos(a) * R, h / 2, Math.sin(a) * R, world); b.rotation.y = -a + Math.PI / 2; E.blockers.push(b);
  }
  const pts = []; for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2, r = 22.5; if (Math.sin(a) > .85) continue; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const crowns = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), M.tree, pts.length), m4 = new T.Matrix4();
  pts.forEach(([x, z], i) => { m4.compose(new T.Vector3(x, 3, z), new T.Quaternion(), new T.Vector3(1.6, 2, 1.6)); crowns.setMatrixAt(i, m4); }); crowns.castShadow = true; world.add(crowns);
}

/* ================================================================ the pin field */
const pins = [];
for (let r = -40; r <= 40; r++) for (let q = -40; q <= 40; q++) {
  const x = (q + (r & 1) * .5) * HW, z = r * 1.5 * HR; if (Math.hypot(x, z) > PLAZA_R) continue;
  pins.push({ x, z, h: .05, tgt: .05, mem: .05, role: 'base', _h: -1, _r: '', cap: false, capA: 0, jam: false, i: pins.length });
}
const NPIN = pins.length;
const pinIM = new T.InstancedMesh(new T.CylinderGeometry(HR * .96, HR * .96, 1, 6).translate(0, .5, 0), M.pin, NPIN);
const capIM = new T.InstancedMesh(new T.CylinderGeometry(HR * 1.02, HR * 1.02, .06, 6), M.cap, NPIN);
for (const m of [pinIM, capIM]) { m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.setColorAt(0, new T.Color()); world.add(m); }
pinIM.userData.floor = true; E.floors.push(pinIM);
{ const z = new T.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < NPIN; i++) capIM.setMatrixAt(i, z); capIM.instanceMatrix.needsUpdate = true; }
const ROLE_COL = { base: new T.Color('#E4DFD5'), seat: new T.Color('#C9925A'), table: new T.Color('#F7F4EE'), step: new T.Color('#B9A58A'), column: new T.Color('#9BA3AD'), jam: new T.Color('#E0533D'), you: new T.Color(ACC) };
const findPin = (x, z) => { let best = null, bd = 1e9; for (const p of pins) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p; } } return best; };

/* ================================================================ people: placed in groups, seated by the plaza */
const MAXF = 140, figB = new T.InstancedMesh(new T.CapsuleGeometry(.17, .5, 3, 10), M.person, MAXF), figH = new T.InstancedMesh(new T.SphereGeometry(.11, 12, 10), M.person, MAXF);
for (const m of [figB, figH]) { m.frustumCulled = false; m.castShadow = true; m.setColorAt(0, new T.Color()); world.add(m); }
const GROUPS = { few: { n: 2, col: '#4FA3E0' }, medium: { n: 5, col: '#4FA3E0' }, many: { n: 10, col: '#E07A4F' } };
function setTool(t) { ST.tool = ST.tool === t ? null : t; E.toast(ST.tool ? `Placing ${({ few: 'a FEW people (2)', medium: 'a MEDIUM group (5)', many: 'MANY people (10)' })[ST.tool]}: click / pinch the plaza. Click a group to remove it.` : 'People tool off: clicking the plaza teleports.'); E.dirty(); }
function addGroup(x, z, mode) {
  const G = GROUPS[mode]; if (occupancy() + G.n > 50) { E.toast('Capacity constraint: the commons is designed for 50 people.'); return false; }
  const g = { x, z, n: G.n, mode, col: new T.Color(G.col), age: 0, seen: true };
  ST.groups.push(g); sound.blip(1.2); return true;
}
function clearPeople() { ST.groups = []; E.toast('People removed — watch what the plaza remembers.'); E.dirty(); }
const occupancy = () => ST.groups.reduce((a, g) => a + g.n, 0) + (ST.still > 3 ? 1 : 0);
E.onFloorClick = (pt) => {
  if (!ST.tool || Math.hypot(pt.x, pt.z) > PLAZA_R - .5) return false;
  const near = ST.groups.findIndex(g => Math.hypot(g.x - pt.x, g.z - pt.z) < radii(g).seat + .6);
  if (near >= 0) { ST.groups.splice(near, 1); sound.blip(.6); E.dirty(); return true; }
  addGroup(pt.x, pt.z, ST.tool); E.dirty(); return true;
};
function radii(g) { const s = .75 + .7 * P.density, table = (g.n >= 3 ? .45 + .12 * Math.sqrt(g.n) : .25) * s; return { table, seat: table + .95 * s, step: table + (g.n >= 8 ? 2.4 : 1.6) * s, shade: table + 2.2 * s }; }

/* ================================================================ sun, energy */
function sunDir() { const t = (ST.hour - 6) / 12, az = Math.PI * t, el = Math.sin(Math.PI * t) * 1.2; return { v: new T.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), -Math.sin(az) * Math.cos(el) * .6).normalize(), el: Math.max(0, Math.sin(Math.PI * t)) }; }
function setHour(h) { ST.hour = clamp(h, 6, 20); const s = sunDir(); E.cfg.sunPos = [s.v.x * 80, Math.max(6, s.v.y * 80), s.v.z * 80]; if (E.S.mode === 'walk') E.sun.position.set(...E.cfg.sunPos); E.sun.intensity = .6 + 1.7 * s.el; E.sun.color.set(s.el < .35 ? '#FFC58A' : '#FFF3E0'); E.dirty(); }

/* ================================================================ scenarios (slide 08) */
function scenario(k) {
  ST.scn = k; ST.groups = []; ST.jam.clear(); pins.forEach(p => { p.jam = false; p.mem = .05; }); ST.ghostZone = null;
  if (k === 'balanced') { setHour(12); ST.energy = 70; [[-5, 2, 'medium'], [5, -3, 'few'], [2, 7, 'medium']].forEach(([x, z, m]) => addGroup(x, z, m)); E.say('Balanced: twelve people at noon, energy stable. Is the response legible? Can people connect their presence to what rises?'); }
  if (k === 'extreme') { setHour(14); ST.energy = 80; [[-7, -2, 'many'], [6, -4, 'many'], [0, 6, 'many'], [-8, 7, 'medium'], [8, 6, 'medium'], [0, -9, 'few']].forEach(([x, z, m]) => addGroup(x, z, m)); E.say('Extreme: forty-four people in strong sun. Watch the energy drain and the plaza prioritise seats over shade. Where does performance break?'); }
  if (k === 'failure') { setHour(18); ST.energy = 18; [[-4, 0, 'medium'], [5, 3, 'many']].forEach(([x, z, m]) => addGroup(x, z, m)); pins.forEach(p => { if (Math.random() < .07) { p.jam = true; ST.jam.add(p.i); p.jamH = Math.random() < .5 ? .05 : .6 + Math.random() * .6; } }); ST.ghostZone = { x: 5, z: 3, r: 3.5 }; E.say('Failure: low energy at dusk, seven percent of the pins are jammed and one area has lost its sensors. The commons goes into recovery: it keeps seats, drops the shade and fills the blind spot from memory.'); }
  E.dirty();
}

/* ================================================================ decide + respond (10 Hz) */
let tick = 0;
function decide(dt) {
  const occ = occupancy(), sun = sunDir(), rec = ST.energy < 25;
  ST.state = rec ? 'RECOVERY' : occ < 10 ? 'IDLE' : occ < 30 ? 'ACTIVE' : 'INTENSIVE';
  const differentiate = P.response, tau = 2 + P.memory * 58;
  // instantaneous targets from every group (+ the visitor standing still)
  const targ = new Float32Array(NPIN).fill(.05), role = new Array(NPIN).fill('base'), cap = new Uint8Array(NPIN);
  const groups = ST.groups.filter(g => !(ST.ghostZone && Math.hypot(g.x - ST.ghostZone.x, g.z - ST.ghostZone.z) < ST.ghostZone.r));   // a blind spot: the sensors there are down
  if (ST.still > 3 && Math.hypot(E.headV.x, E.headV.z) < PLAZA_R) groups.push({ x: E.headV.x + .9, z: E.headV.z, n: 1, you: true });
  for (const g of groups) {
    const R = radii(g), shadeOn = !rec && sun.el > .25 && g.n >= 2 && differentiate > .25;
    const off = shadeOn ? new T.Vector2(sun.v.x, sun.v.z).normalize().multiplyScalar(3 / Math.max(.4, Math.tan(Math.asin(sun.v.y)))) : null;
    for (const p of pins) {
      const d = Math.hypot(p.x - g.x, p.z - g.z); let h = .05, rl = 'base';
      if (g.you) { if (d < .55) { h = .45; rl = 'you'; } }
      else if (d < R.table && g.n >= 3 && differentiate > .35) { h = .75; rl = 'table'; }
      else if (d < R.seat) { h = d < R.table ? .05 : .45; rl = d < R.table ? 'base' : 'seat'; }
      else if (d < R.step && g.n >= 5 && !rec && differentiate > .55) { h = .45 + .45 * Math.ceil((d - R.seat) / .9); rl = 'step'; }
      if (h > targ[p.i]) { targ[p.i] = h; role[p.i] = rl; }
      if (shadeOn) {
        const ds = Math.hypot(p.x - (g.x + off.x), p.z - (g.z + off.y));
        if (ds < R.shade) { cap[p.i] = 1; if (ds > R.shade - .9 && (p.i % 3 === 0) && targ[p.i] < .1) { targ[p.i] = 3.1; role[p.i] = 'column'; } }
      }
    }
  }
  // remember: the plaza keeps a decaying trace of where people gathered
  ST.moved = 0;
  for (const p of pins) {
    const t = targ[p.i]; p.mem = t >= p.mem ? t : Math.max(.05, p.mem - (p.mem - .05) * Math.min(1, dt / tau));
    if (p.jam) { p.tgt = p.jamH; p.role = 'jam'; continue; }
    const useMem = role[p.i] === 'base' && p.mem > .2 && p.mem < 1.2;  // traces become benches; columns are not remembered
    p.tgt = useMem ? Math.round(p.mem * 4) / 4 : t; p.role = useMem ? (p.tgt >= .7 ? 'table' : p.tgt > .2 ? 'seat' : 'base') : role[p.i];
    if (rec && p.role === 'column') { p.tgt = .05; p.role = 'base'; }
    p.cap = !!cap[p.i] && !rec;
  }
  // a blind spot is filled from memory and neighbours: nothing collapses under people
  ST.blind = !!ST.ghostZone;
}
function respond(dt) {
  const rec = ST.energy < 25, speed = (.3 + 1.2 * P.response) * (rec ? .25 : 1); let moved = 0, nd = false, cd = false;
  const _m = new T.Matrix4(), _q = new T.Quaternion(), _p = new T.Vector3(), _s = new T.Vector3(), _c = new T.Color();
  for (const p of pins) {
    const d = p.tgt - p.h, st = Math.sign(d) * Math.min(Math.abs(d), speed * dt); p.h += st; moved += Math.abs(st);
    p.capA += ((p.cap ? 1 : 0) - p.capA) * Math.min(1, dt * 1.5);
    if (Math.abs(p.h - p._h) > .002 || p.role !== p._r) {
      _m.compose(_p.set(p.x, 0, p.z), _q, _s.set(1, Math.max(.02, p.h), 1)); pinIM.setMatrixAt(p.i, _m);
      pinIM.setColorAt(p.i, ROLE_COL[p.role] || ROLE_COL.base); p._h = p.h; p._r = p.role; nd = true;
    }
    if (Math.abs(p.capA - (p._c || 0)) > .01) { const s = p.capA; _m.compose(_p.set(p.x, 3.15 + (1 - s) * .4, p.z), _q, _s.set(s || 1e-4, 1, s || 1e-4)); capIM.setMatrixAt(p.i, _m); p._c = p.capA; cd = true; }
  }
  if (nd) { pinIM.instanceMatrix.needsUpdate = true; pinIM.instanceColor.needsUpdate = true; pinIM.computeBoundingSphere(); }
  if (cd) capIM.instanceMatrix.needsUpdate = true;
  // energy: PV in every flat top and every shade cap, motors cost per metre moved
  const sun = sunDir(), caps = pins.reduce((a, p) => a + p.capA, 0);
  ST.gain = sun.el * (1.4 + caps * .004); ST.moved = dt > 0 ? moved / dt : 0; // pin-metres per second
  ST.energy = clamp(ST.energy + ST.gain * dt - moved * .06, 0, 100);       // motors: 0.06 % per pin-metre
}

/* ================================================================ figures */
function drawPeople(time) {
  let f = 0; const _m = new T.Matrix4(), _q = new T.Quaternion(), _p = new T.Vector3(), _s = new T.Vector3();
  for (const g of ST.groups) {
    const R = radii(g), ring = (R.table + R.seat) / 2;
    for (let k = 0; k < g.n && f < MAXF; k++) {
      const a = k / g.n * Math.PI * 2 + g.x, x = g.x + Math.cos(a) * ring, z = g.z + Math.sin(a) * ring, pin = findPinFast(x, z), seat = pin ? pin.h : 0, sitting = seat > .3 && seat < .6;
      const base = sitting ? seat : seat > .6 ? seat : 0;
      _m.compose(_p.set(x, base + (sitting ? .32 : .55), z), _q, _s.set(1, sitting ? .7 : 1.1, 1)); figB.setMatrixAt(f, _m);
      _m.compose(_p.set(x, base + (sitting ? .78 : 1.2) + .01 * Math.sin(time * 6 + k), z), _q, _s.set(1, 1, 1)); figH.setMatrixAt(f, _m);
      figB.setColorAt(f, g.col); figH.setColorAt(f, g.col); f++;
    }
  }
  figB.count = figH.count = f; figB.instanceMatrix.needsUpdate = figH.instanceMatrix.needsUpdate = true; if (f) figB.instanceColor.needsUpdate = figH.instanceColor.needsUpdate = true;
}
const PIN_GRID = new Map(); pins.forEach(p => { const k = Math.round(p.x / HW * 2) + ',' + Math.round(p.z / (1.5 * HR)); PIN_GRID.set(k, p); });
function findPinFast(x, z) { const r = Math.round(z / (1.5 * HR)); let best = null, bd = 9; for (let dr = -1; dr <= 1; dr++) for (let dq = -2; dq <= 2; dq++) { const p = PIN_GRID.get((Math.round(x / HW * 2) + dq) + ',' + (r + dr)); if (p) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p; } } } return best; }

/* ================================================================ the control twin: state, parameters, scenarios */
const STATE_COL = { IDLE: '#8C98AA', ACTIVE: ACC, INTENSIVE: '#F2A541', RECOVERY: '#E0533D' };
const STATE_TXT = { IDLE: 'observing input · minimum output · waiting for the threshold (10 people)', ACTIVE: 'adaptive response · seats and tables rise around groups', INTENSIVE: 'capacity response · terraces and shade, limits monitored', RECOVERY: 'energy protection · shade retracts, seats kept, motors slowed' };
const adj = (k, d) => () => { P[k] = clamp(Math.round((P[k] + d) * 20) / 20, 0, 1); E.dirty(); };
const cbtn = [
  { label: '−', click: adj('density', -.1) }, { label: '+', click: adj('density', .1) },
  { label: '−', click: adj('response', -.1) }, { label: '+', click: adj('response', .1) },
  { label: '−', click: adj('memory', -.1) }, { label: '+', click: adj('memory', .1) },
  { label: 'Randomize', click: () => { P.density = Math.random(); P.response = Math.random(); P.memory = Math.random(); E.dirty(); } },
  { label: 'Balanced', on: () => ST.scn === 'balanced', click: () => scenario('balanced') }, { label: 'Extreme', on: () => ST.scn === 'extreme', click: () => scenario('extreme') }, { label: 'Failure', on: () => ST.scn === 'failure', warn: true, click: () => scenario('failure') },
  { label: '08:00', on: () => ST.hour === 8, click: () => setHour(8) }, { label: '13:00', on: () => ST.hour === 13, click: () => setHour(13) }, { label: '18:00', on: () => ST.hour === 18, click: () => setHour(18) },
  { label: '✚ Few', on: () => ST.tool === 'few', click: () => setTool('few') }, { label: '✚ Medium', on: () => ST.tool === 'medium', click: () => setTool('medium') }, { label: '✚ Many', on: () => ST.tool === 'many', warn: true, click: () => setTool('many') }, { label: 'Clear', click: () => clearPeople() }
];
[0, 1, 2].forEach(r => { Object.assign(cbtn[r * 2], { x: 560, y: 150 + r * 80, w: 70, h: 58, fs: 34 }); Object.assign(cbtn[r * 2 + 1], { x: 640, y: 150 + r * 80, w: 70, h: 58, fs: 34 }); });
Object.assign(cbtn[6], { x: 730, y: 230, w: 260, h: 58, fs: 24 });
[7, 8, 9].forEach((k, i) => Object.assign(cbtn[k], { x: 30 + i * 220, y: 420, w: 210, h: 62, fs: 26 }));
[10, 11, 12].forEach((k, i) => Object.assign(cbtn[k], { x: 700 + (i % 3) * 0, y: 420, w: 0, h: 0 }));
[10, 11, 12].forEach((k, i) => Object.assign(cbtn[k], { x: 690 + i * 102, y: 420, w: 96, h: 62, fs: 22 }));
[13, 14, 15, 16].forEach((k, i) => Object.assign(cbtn[k], { x: 30 + i * 242, y: 520, w: 232, h: 62, fs: 26 }));
const ctrl = new Panel({
  w: 2.2, h: 2.2 * 860 / 1024, px: 1024, py: 860, name: 'ctrl', buttons: cbtn, draw: (c) => {
    panelBG(c, 1024, 860, 22, 'rgba(10,24,24,.93)');
    c.fillStyle = ACC; c.font = `700 22px ${MONO}`; c.fillText('PROTO-TWIN · CONTROL · SENSE → REMEMBER → DECIDE → RESPOND → EXPLAIN', 30, 50);
    // state disc
    const col = STATE_COL[ST.state]; c.beginPath(); c.arc(140, 230, 100, 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 18; c.strokeStyle = col + '33'; c.stroke();
    c.fillStyle = '#0A1818'; c.font = `800 ${ST.state.length > 8 ? 30 : 38}px ${SANS}`; c.textAlign = 'center'; c.fillText(ST.state, 140, 240); c.textAlign = 'left';
    c.fillStyle = '#C8CFDB'; c.font = `400 19px ${SANS}`; c.fillText(STATE_TXT[ST.state], 30, 370);
    // parameters
    c.fillStyle = '#8D97AA'; c.font = `700 18px ${MONO}`; c.fillText('PARAMETERS · we tune', 290, 120);
    [['DENSITY', 'density', 'size of each formation'], ['RESPONSE', 'response', 'speed + differentiation'], ['MEMORY', 'memory', `trace ${(2 + P.memory * 58).toFixed(0)} s`]].forEach(([n, k, t], i) => {
      const y = 150 + i * 80; c.fillStyle = '#F3EEE4'; c.font = `800 24px ${SANS}`; c.fillText(n, 290, y + 26); c.fillStyle = '#8D97AA'; c.font = `500 15px ${MONO}`; c.fillText(t, 290, y + 50);
      roundRect(c, 440, y + 16, 100, 14, 7); c.fillStyle = '#1F3333'; c.fill(); c.fillStyle = ACC; c.fillRect(440, y + 16, 100 * P[k], 14);
    });
    // variables + constraints
    c.fillStyle = '#8D97AA'; c.font = `700 18px ${MONO}`; c.fillText('VARIABLES · CONSTRAINTS', 730, 120);
    c.fillStyle = '#F3EEE4'; c.font = `600 21px ${MONO}`;
    [`occupancy  ${occupancy()} / 50`, `sun        ${hh(ST.hour)}  ${(sunDir().el * 100).toFixed(0)}%`, `energy     ${ST.energy.toFixed(0)} %`].forEach((t, i) => c.fillText(t, 730, 156 + i * 30));
    roundRect(c, 730, 300, 260, 16, 8); c.fillStyle = '#1F3333'; c.fill(); c.fillStyle = ST.energy < 25 ? '#E0533D' : ACC; c.fillRect(730, 300, 2.6 * ST.energy, 16); c.fillStyle = '#E0533D'; c.fillRect(730 + 65, 296, 3, 24);
    c.fillStyle = '#8D97AA'; c.font = `500 15px ${MONO}`; c.fillText(`+${ST.gain.toFixed(1)} PV  −${(ST.moved * .06).toFixed(1)} motors  %/s`, 730, 344);
    c.fillStyle = '#8D97AA'; c.font = `700 18px ${MONO}`; c.fillText('SCENARIOS', 30, 410); c.fillText('SUN', 690, 410); c.fillText('PLACE PEOPLE · click / pinch the plaza', 30, 510);
    c.fillStyle = '#C8CFDB'; c.font = `400 19px ${SANS}`;
    ['Thresholds: 0–9 idle · 10–29 active · 30–50 intensive · energy < 25 % forces recovery.', 'Rule: when people gather, pins rise into seats (0.45 m) and tables (0.75 m); groups ≥ 5 get terraces;', 'in sun, columns lift a shade roof towards the sun, unless energy is low. Memory turns traces into benches.', ST.blind ? 'Failure: the red pins are jammed; the dashed blind spot is filled from memory and neighbours.' : 'Future hardware: linear actuator + load cell per pin, PV caps, battery, mesh controller.']
      .forEach((t, i) => c.fillText(t, 30, 640 + i * 32));
  }
});
ctrl.live = 400; ctrl.mesh.position.set(-6.4, 1.6, 18.4); ctrl.mesh.rotation.y = .8; E.addPanel(ctrl, world);
box(.08, .9, .08, new T.MeshStandardMaterial({ color: '#2A2F38' }), -6.4, .45, 18.4, world);
// a blind-spot marker for the failure scenario
const blindRing = new T.Mesh(new T.RingGeometry(3.4, 3.55, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#E0533D', transparent: true, opacity: .8, toneMapped: false })); blindRing.visible = false; world.add(blindRing);
// shadow footprint markers: where the shade falls on the ground
E.actions.few = () => setTool('few'); E.actions.medium = () => setTool('medium'); E.actions.many = () => setTool('many'); E.actions.clear = clearPeople;
E.actions.balanced = () => scenario('balanced'); E.actions.extreme = () => scenario('extreme'); E.actions.failure = () => scenario('failure'); E.actions.sun = () => setHour(ST.hour >= 18 ? 8 : ST.hour + 2);
E.isOn.few = () => ST.tool === 'few'; E.isOn.medium = () => ST.tool === 'medium'; E.isOn.many = () => ST.tool === 'many';
E.isOn.balanced = () => ST.scn === 'balanced'; E.isOn.extreme = () => ST.scn === 'extreme'; E.isOn.failure = () => ST.scn === 'failure';
E.keys.t = E.actions.few; E.keys.y = E.actions.medium; E.keys.u = E.actions.many; E.keys.c = clearPeople; E.keys['1'] = E.actions.balanced; E.keys['2'] = E.actions.extreme; E.keys['3'] = E.actions.failure; E.keys.k = E.actions.sun;
E.keys.j = adj('memory', .1); E.keys.n = adj('density', .1); E.keys.b = adj('response', .1);
const motor = sound.bed('brown', 'lowpass', 220, 0), city = sound.bed('pink', 'lowpass', 900, 0);

/* ================================================================ per frame */
enterTarget(E, { name: 'MORPH COMMONS', sub: '800 pins · one rule', x: 0, z: 0, w: 34, d: 34, h: 5, spawn: [0, 21], yaw: 0 });
let lastHead = new T.Vector3();
E.onUpdate((dt, time, sdt) => {
  // the visitor standing still is noticed (a seat rises beside you)
  if (E.S.mode === 'walk') { const mv = E.headV.distanceTo(lastHead); ST.still = mv < .02 ? ST.still + dt : 0; lastHead.copy(E.headV); } else ST.still = 0;
  tick += sdt; if (tick >= .1) { decide(tick); tick = 0; }
  respond(sdt); drawPeople(time);
  E.reticleColor = ST.tool ? (ST.tool === 'many' ? '#E07A4F' : '#4FA3E0') : null; E.reticleScale = ST.tool ? (ST.tool === 'many' ? 3 : ST.tool === 'medium' ? 2.2 : 1.4) : 1;
  blindRing.visible = !!ST.ghostZone; if (ST.ghostZone) { blindRing.position.set(ST.ghostZone.x, .12, ST.ghostZone.z); blindRing.material.opacity = .5 + .4 * Math.sin(time * 4); }
  if (sound.ctx.state === 'running') { const w = E.S.mode === 'walk'; motor.gain.setTargetAtTime(w ? Math.min(.08, ST.moved * .002) : 0, sound.t, .15); city.gain.setTargetAtTime(w ? .015 : 0, sound.t, .8); }
});
E.whereText = () => Math.hypot(E.headV.x, E.headV.z) < PLAZA_R ? (ST.still > 3 ? 'On the commons — you stood still: a seat rose beside you' : 'On the commons — stand still for 3 s and the plaza notices you') : 'Edge of the commons';
E.liveUpdate = () => {
  E.setLive(`<div class="lh"><span style="background:${STATE_COL[ST.state]}"></span><b>${ST.state}</b><i>${hh(ST.hour)}</i></div>
  <div class="lg"><div>People<b>${occupancy()}<small> / 50</small></b></div><div>Energy<b>${ST.energy.toFixed(0)}<small>%</small></b></div><div>Pins moving<b>${ST.moved.toFixed(0)}<small> m/s</small></b></div>
  <div>Density<b>${(P.density * 100).toFixed(0)}</b></div><div>Response<b>${(P.response * 100).toFixed(0)}</b></div><div>Memory<b>${(2 + P.memory * 58).toFixed(0)}<small> s</small></b></div></div>
  <p>${STATE_TXT[ST.state]}</p>`);
};
setHour(13);
E.boot();
