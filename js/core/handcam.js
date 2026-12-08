// Desktop hand tracking with the webcam (MediaPipe HandLandmarker, loaded from a CDN on demand).
// Gestures: pinch = click / hold+move = look · open palm = walk & steer · fist (hold 1 s) = model ↔ walk.
const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

export class HandCam {
  constructor({ video, preview, onStatus }) {
    this.video = video; this.preview = preview; this.pctx = preview.getContext('2d'); this.onStatus = onStatus || (() => { });
    this.running = false; this.present = false; this.pinch = false; this.gesture = 'none'; this.raw = 'none'; this.cnt = 0;
    this.x = innerWidth / 2; this.y = innerHeight / 2; this.fistT = 0; this.lastVT = -1; this.lm = null;
    this.events = [];
  }
  async start() {
    this.onStatus('Starting camera…');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    this.video.srcObject = stream; this.stream = stream; await this.video.play();
    this.onStatus('Loading hand model…');
    const vision = await import(`${CDN}/vision_bundle.mjs`);
    const fs = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = (delegate) => vision.HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .5 });
    try { this.det = await make('GPU'); } catch (e) { this.det = await make('CPU'); }
    this.running = true; this.onStatus('Show one hand to the camera');
  }
  stop() { this.running = false; if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.present = false; if (this.pinch) { this.pinch = false; this.events.push('up'); } }

  tick(now) {
    if (!this.running || this.video.readyState < 2) return;
    if (this.video.currentTime === this.lastVT) return; this.lastVT = this.video.currentTime;
    let res; try { res = this.det.detectForVideo(this.video, now); } catch (e) { return; }
    const lm = res && res.landmarks && res.landmarks[0]; this.lm = lm || null;
    if (!lm) {
      if (this.present) { this.present = false; if (this.pinch) { this.pinch = false; this.events.push('up'); } this.gesture = 'none'; }
      this.draw(); return;
    }
    this.present = true;
    const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y, (lm[a].z - lm[b].z) * .5);
    const size = d(0, 9) + 1e-6, pd = d(4, 8) / size;
    if (!this.pinch && pd < .3) { this.pinch = true; this.events.push('down'); }
    else if (this.pinch && pd > .46) { this.pinch = false; this.events.push('up'); }
    const ext = (tip, pip) => d(tip, 0) > d(pip, 0) * 1.12;
    const e = [ext(8, 6), ext(12, 10), ext(16, 14), ext(20, 18)];
    let raw = 'point';
    if (this.pinch) raw = 'pinch';
    else if (e.every(Boolean) && d(4, 8) / size > .5) raw = 'palm';
    else if (!e.some(Boolean)) raw = 'fist';
    if (raw === this.raw) this.cnt++; else { this.raw = raw; this.cnt = 0; }
    if (this.cnt >= 3 || raw === 'pinch') this.gesture = raw;
    // cursor: between thumb and index tip, mirrored, central 70% of the frame → full screen
    const mx = (lm[4].x + lm[8].x) / 2, my = (lm[4].y + lm[8].y) / 2;
    const tx = Math.min(1, Math.max(0, (1 - mx - .15) / .7)) * innerWidth, ty = Math.min(1, Math.max(0, (my - .12) / .68)) * innerHeight;
    const sp = Math.hypot(tx - this.x, ty - this.y), a = Math.min(.85, .22 + sp / 220);
    this.x += (tx - this.x) * a; this.y += (ty - this.y) * a;
    this.palmX = 1 - lm[9].x; this.palmSize = size;
    this.draw();
  }
  draw() {
    const c = this.pctx, W = this.preview.width, H = this.preview.height;
    c.save(); c.translate(W, 0); c.scale(-1, 1); c.drawImage(this.video, 0, 0, W, H); c.restore();
    c.fillStyle = 'rgba(17,23,35,.35)'; c.fillRect(0, 0, W, H);
    const lm = this.lm; if (!lm) return;
    const P = i => [(1 - lm[i].x) * W, lm[i].y * H];
    c.strokeStyle = this.pinch ? '#FF5A36' : '#F2A541'; c.lineWidth = 2;
    for (const [a, b] of LINKS) { const p = P(a), q = P(b); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); }
    c.fillStyle = '#F3EEE4'; for (let i = 0; i < 21; i++) { const p = P(i); c.beginPath(); c.arc(p[0], p[1], i === 4 || i === 8 ? 4 : 2.5, 0, 7); c.fill(); }
  }
}
