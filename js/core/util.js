// Small shared helpers — no dependencies.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const D2R = Math.PI / 180;
export const LOG = (x) => 10 * Math.log10(x);

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export const COL = {
  ink: '#17202D', paper: '#ECE8DF', mute: '#8D97AA', sig: '#FF5A36', amb: '#F2A541',
  sage: '#4E9A82', mint: '#8EE0C2', coral: '#FF8A6A', sky: '#5B8DEF', navy: '#111723', navy2: '#1A2232'
};

// display state colours (same as the 2D proto-twin)
export const SC = {
  REST: [140, 152, 170], ABSORB: [78, 190, 150], HUSH: [242, 165, 65], LIGHT: [91, 141, 239],
  QUEUED: [200, 120, 220], FALLBACK: [255, 80, 70], SAFE: [240, 240, 240]
};
export const SNAME = { REST: 'Rest', ABSORB: 'Absorb', HUSH: 'Hush', LIGHT: 'Light-limited', QUEUED: 'Queued', FALLBACK: 'Fallback', SAFE: 'Safe' };
export const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

const HST = [[38, [18, 30, 58]], [50, [30, 92, 120]], [58, [60, 150, 128]], [64, [214, 190, 92]], [70, [255, 128, 70]], [80, [214, 40, 64]]];
export function heatRGB(v) {
  if (!(v > HST[0][0])) return HST[0][1];
  for (let i = 1; i < HST.length; i++) if (v <= HST[i][0]) {
    const a = HST[i - 1], b = HST[i], t = (v - a[0]) / (b[0] - a[0]);
    return [lerp(a[1][0], b[1][0], t), lerp(a[1][1], b[1][1], t), lerp(a[1][2], b[1][2], t)];
  }
  return HST[HST.length - 1][1];
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function wrapText(ctx, text, x, y, maxW, lh, maxLines = 9) {
  const words = String(text).split(' '); let line = '', n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y + n * lh); n++; line = words[i];
      if (n >= maxLines) return n;
    } else line = test;
  }
  if (line) { ctx.fillText(line, x, y + n * lh); n++; }
  return n;
}

export const SANS = '"Helvetica Neue",Helvetica,Arial,system-ui,sans-serif';
export const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace';
