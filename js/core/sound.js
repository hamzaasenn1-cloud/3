// Small procedural sound kit shared by the three projects: master bus, reverb, noise beds,
// a plucked/struck tone, UI blips and a level-only microphone (nothing is recorded).
import { clamp } from './util.js?v=1';

export function noiseBuffer(ctx, secs = 4, kind = 'pink') {
  const n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'brown') { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; }
    else if (kind === 'white') d[i] = w * .5;
    else { b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * .1848) * .18; }
  }
  return b;
}
function impulse(ctx, rt) {
  const len = Math.floor(ctx.sampleRate * Math.min(4, rt * 1.3)), b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; d[i] = (Math.random() * 2 - 1) * Math.exp(-6.91 * t / rt) * (i < 50 ? i / 50 : 1); } }
  return b;
}

export class Sound {
  constructor(listener) {
    this.listener = listener; const c = this.ctx = listener.context;
    this.master = c.createGain(); this.master.gain.value = .9; this.master.connect(listener.getInput());
    this.rev = c.createConvolver(); this.rev.buffer = impulse(c, 2.2); this.revIn = c.createGain(); this.revIn.gain.value = .35;
    this.revIn.connect(this.rev).connect(this.master);
    this.pink = noiseBuffer(c, 4, 'pink'); this.brownB = noiseBuffer(c, 6, 'brown'); this.whiteB = noiseBuffer(c, 2, 'white');
    this.mic = null; this.micDb = 0; let mo = 94; try { mo = +(localStorage.getItem('xw.micOffset') || 94); } catch (e) { } this.micOffset = mo;
  }
  resume() { if (this.ctx.state !== 'running') this.ctx.resume(); }
  get t() { return this.ctx.currentTime; }
  // a looping filtered noise bed (wind, sea, room tone); returns its gain node
  bed(kind = 'brown', type = 'lowpass', freq = 500, gain = 0, q = .7) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = kind === 'brown' ? this.brownB : kind === 'white' ? this.whiteB : this.pink; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = gain;
    s.connect(f).connect(g).connect(this.master); s.start(0, Math.random() * 2); g.filter = f; return g;
  }
  // spatial source helper: returns a PannerNode connected to master (and a send to reverb)
  panner(pos, ref = 3, roll = 1) {
    const p = this.ctx.createPanner(); Object.assign(p, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: ref, rolloffFactor: roll, maxDistance: 200 });
    if (pos) this.place(p, pos); p.connect(this.master); return p;
  }
  place(p, pos) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
  // struck string: a few detuned partials with a fast attack and a long exponential decay
  strike(freq, { vel = .8, decay = 2.6, dest = null, bright = 1, wet = .4 } = {}) {
    const c = this.ctx; if (c.state !== 'running') return; const t = c.currentTime, out = c.createGain();
    out.gain.setValueAtTime(.0001, t); out.gain.exponentialRampToValueAtTime(.32 * vel, t + .008); out.gain.exponentialRampToValueAtTime(.0001, t + decay);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1800 + 5200 * vel * bright, t); lp.frequency.exponentialRampToValueAtTime(600 + 400 * bright, t + decay * .8);
    [[1, 1], [2, .45], [3, .22], [4, .12], [5.02, .07]].forEach(([h, a]) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = freq * h * (1 + (Math.random() - .5) * .002);
      g.gain.value = a; o.connect(g).connect(lp); o.start(t); o.stop(t + decay + .1);
    });
    lp.connect(out); out.connect(dest || this.master); const w = c.createGain(); w.gain.value = wet; out.connect(w).connect(this.revIn);
  }
  blip(hi = 1) {
    const c = this.ctx; if (c.state !== 'running') return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(660 * hi, t); o.frequency.exponentialRampToValueAtTime(990 * hi, t + .06);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.07, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + .14);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + .16);
  }
  whoosh() {
    const c = this.ctx; if (c.state !== 'running') return; const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.pink; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2400, t + .45);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.16, t + .15); g.gain.exponentialRampToValueAtTime(.0001, t + .6);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + .7);
  }
  chirp(pan = 0, f0 = 3000) {
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(); p.pan.value = pan; g.gain.value = 0;
    const n = 2 + (Math.random() * 3 | 0); for (let i = 0; i < n; i++) { const tt = t + i * .13; o.frequency.setValueAtTime(f0, tt); o.frequency.exponentialRampToValueAtTime(f0 * 1.35, tt + .08); g.gain.setTargetAtTime(.02, tt, .005); g.gain.setTargetAtTime(0, tt + .07, .02); }
    o.connect(g).connect(p).connect(this.master); o.start(t); o.stop(t + n * .13 + .3);
  }
  // microphone: level only
  async enableMic() {
    if (this.mic) return true;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const src = this.ctx.createMediaStreamSource(stream), an = this.ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
    this.mic = { stream, src, an, buf: new Float32Array(an.fftSize) }; this.micDb = 40; return true;
  }
  disableMic() { if (!this.mic) return; this.mic.stream.getTracks().forEach(t => t.stop()); try { this.mic.src.disconnect(); } catch (e) { } this.mic = null; this.micDb = 0; }
  micLevel() {
    const m = this.mic; if (!m) return 0; m.an.getFloatTimeDomainData(m.buf); let q = 0; for (let i = 0; i < m.buf.length; i++) q += m.buf[i] * m.buf[i];
    const raw = 20 * Math.log10(Math.sqrt(q / m.buf.length) + 1e-9); m.rawDb = raw; const spl = raw + this.micOffset;
    this.micDb = clamp(spl > this.micDb ? this.micDb + (spl - this.micDb) * .5 : this.micDb + (spl - this.micDb) * .08, 30, 100); return this.micDb;
  }
  calibrate(ms = 1100) {
    return new Promise(res => {
      if (!this.mic) return res(false); const vals = [], t0 = performance.now();
      const tick = () => { this.micLevel(); vals.push(this.mic.rawDb); if (performance.now() - t0 < ms) setTimeout(tick, 30); else { vals.sort((a, b) => a - b); this.micOffset = clamp(40 - vals[vals.length >> 1], 60, 130); try { localStorage.setItem('xw.micOffset', this.micOffset); } catch (e) { } res(true); } };
      tick();
    });
  }
}
