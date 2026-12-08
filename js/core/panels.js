// In-world UI: canvas-textured panels with buttons. The same panel is clicked by the mouse,
// by the webcam pinch cursor and by a Quest hand / controller ray.
import * as THREE from 'three';
import { roundRect, SANS, MONO, COL } from './util.js?v=1';

export class Panel {
  constructor({ w, h, px = 1024, py, draw, buttons = [], name = '' }) {
    this.px = px; this.py = py || Math.round(px * h / w); this.name = name;
    this.canvas = document.createElement('canvas'); this.canvas.width = this.px; this.canvas.height = this.py;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false }));
    this.mesh.userData.panel = this; this.draw = draw; this.buttons = buttons; this.hover = null; this.pressed = null; this.dirty = true; this.lastDraw = -1e9;
  }
  hit(uv) {
    if (!uv) return null; const x = uv.x * this.px, y = (1 - uv.y) * this.py;
    for (const b of this.buttons) if (!b.hidden && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    return null;
  }
  setHover(b) { if (b !== this.hover) { this.hover = b; this.dirty = true; } }
  redraw() {
    const c = this.ctx; c.clearRect(0, 0, this.px, this.py);
    if (this.draw) this.draw(c, this);
    for (const b of this.buttons) if (!b.hidden) drawButton(c, b, b === this.hover, b === this.pressed);
    this.tex.needsUpdate = true; this.dirty = false;
  }
}

export function drawButton(c, b, hover, pressed) {
  const on = b.on ? b.on() : false, warn = b.warn;
  roundRect(c, b.x, b.y, b.w, b.h, Math.min(14, b.h * .25));
  c.fillStyle = pressed ? COL.sig : on ? (warn ? COL.sig : COL.amb) : 'rgba(233,237,244,.06)'; c.fill();
  c.lineWidth = hover ? 5 : 2; c.strokeStyle = hover ? COL.amb : 'rgba(233,237,244,.32)'; c.stroke();
  const label = typeof b.label === 'function' ? b.label() : b.label;
  const lines = String(label).split('\n');
  c.fillStyle = on || pressed ? '#111723' : '#E9EDF4'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const fs = b.fs || Math.min(30, b.h * .34);
  lines.forEach((l, i) => {
    c.font = (i === 0 ? '700 ' : '500 ') + (i === 0 ? fs : fs * .72) + 'px ' + (i === 0 ? SANS : MONO);
    c.fillText(l, b.x + b.w / 2, b.y + b.h / 2 + (i - (lines.length - 1) / 2) * fs * 1.05);
  });
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
}

export function panelBG(c, w, h, r = 22, col = 'rgba(17,23,35,.94)') {
  roundRect(c, 4, 4, w - 8, h - 8, r); c.fillStyle = col; c.fill();
  c.lineWidth = 3; c.strokeStyle = 'rgba(242,165,65,.55)'; c.stroke();
}

// Lays out a row of buttons across the panel width.
export function rowButtons(list, x0, y, w, h, gap = 12) {
  const n = list.length, bw = (w - gap * (n - 1)) / n;
  list.forEach((b, i) => Object.assign(b, { x: x0 + i * (bw + gap), y, w: bw, h }));
  return list;
}

export function textSprite(lines, opts = {}) {
  const cw = opts.w || 512, ch = opts.h || 160, cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const sp = new THREE.Sprite(mat);
  sp.userData.redraw = (hl) => {
    const c = cv.getContext('2d'); c.clearRect(0, 0, cw, ch);
    roundRect(c, 4, 4, cw - 8, ch - 8, 18); c.fillStyle = hl ? 'rgba(242,165,65,.96)' : 'rgba(17,23,35,.88)'; c.fill();
    c.fillStyle = hl ? '#111723' : '#F3EEE4'; c.font = `800 ${ch * .34}px ${SANS}`; c.fillText(lines[0], 26, ch * .46);
    c.fillStyle = hl ? '#111723' : '#F2A541'; c.font = `600 ${ch * .19}px ${MONO}`; c.fillText(lines[1] || '', 28, ch * .78);
    tex.needsUpdate = true;
  };
  sp.userData.redraw(false);
  return sp;
}
