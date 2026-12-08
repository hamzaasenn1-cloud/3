// Meta Quest 3 input: native WebXR hand tracking (pinch = select through the system target ray),
// tracked controllers as a fallback (trigger = select, sticks = move / snap-turn, A/B/X/Y = shortcuts),
// joint-by-joint hand rendering and a palm-up wrist menu on the left hand.
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';

const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'];
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [0, 10], [10, 11], [11, 12], [12, 13], [13, 14],
  [0, 15], [15, 16], [16, 17], [17, 18], [18, 19], [0, 20], [20, 21], [21, 22], [22, 23], [23, 24], [5, 10], [10, 15], [15, 20]];

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class XRSystem {
  constructor(o) {
    Object.assign(this, o); // renderer, scene, rig, camera, pointers[2], menu (Panel), onAction(name, down), collide(pos), raycaster
    this.ctrl = []; this.grips = []; this.hands = []; this.turnLatch = [false, false]; this.btnPrev = {};
    const fac = new XRControllerModelFactory();
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
    for (let i = 0; i < 2; i++) {
      const c = this.renderer.xr.getController(i); this.rig.add(c); c.userData = { i, src: null, hand: false, handed: 'none' };
      const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#F2A541', transparent: true, opacity: .8, toneMapped: false }));
      line.visible = false; c.add(line); c.userData.line = line;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.012, 10, 8), new THREE.MeshBasicMaterial({ color: '#F2A541', toneMapped: false, depthTest: false })); dot.renderOrder = 20; dot.visible = false; this.scene.add(dot); c.userData.dot = dot;
      c.addEventListener('connected', e => { c.userData.src = e.data; c.userData.hand = !!e.data.hand; c.userData.handed = e.data.handedness; line.visible = true; grip.visible = !e.data.hand; });
      c.addEventListener('disconnected', () => { c.userData.src = null; line.visible = false; dot.visible = false; this.pointers[i].cancel(); });
      c.addEventListener('selectstart', () => this.pointers[i].down());
      c.addEventListener('selectend', () => this.pointers[i].up());
      const grip = this.renderer.xr.getControllerGrip(i); grip.add(fac.createControllerModel(grip)); this.rig.add(grip); this.grips.push(grip);
      const h = this.renderer.xr.getHand(i); this.rig.add(h); this.hands.push(h);
      this.ctrl.push(c);
    }
    const jm = new THREE.MeshStandardMaterial({ color: '#F3EEE4', roughness: .6 }), tipM = new THREE.MeshBasicMaterial({ color: '#F2A541', toneMapped: false });
    this.jointMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), jm, 50);
    this.tipMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), tipM, 4);
    this.boneMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, .5, 0), jm, BONES.length * 2);
    for (const m of [this.jointMesh, this.tipMesh, this.boneMesh]) { m.frustumCulled = false; m.count = 0; this.scene.add(m); }
    this.menu.mesh.visible = false; this.scene.add(this.menu.mesh); this.menuShown = false;
  }

  handedIndex(side) { return this.ctrl.findIndex(c => c.userData.src && c.userData.handed === side); }

  update(dt, mode) {
    this.rig.updateMatrixWorld(true);
    const head = this.camera.getWorldPosition(new THREE.Vector3());
    // rays
    for (let i = 0; i < 2; i++) {
      const c = this.ctrl[i], u = c.userData, p = this.pointers[i];
      if (!u.src) continue;
      this.raycaster.setFromXRController(c);
      p.update(this.raycaster);
      const hit = p.hit, len = hit ? hit.dist / this.rig.scale.x : (u.hand ? .6 : 2.5);
      u.line.scale.z = Math.max(.05, len); u.line.material.color.set(hit && (hit.kind === 'panel' && hit.btn || hit.kind === 'building' || hit.kind === 'floor') ? '#F2A541' : '#E9EDF4');
      u.line.material.opacity = u.hand ? .45 : .8;
      u.dot.visible = !!hit; if (hit) u.dot.position.copy(hit.point);
    }
    this.drawHands();
    this.placeMenu(head);
    this.gamepads(dt, head, mode);
  }

  drawHands() {
    let nj = 0, nb = 0, nt = 0;
    for (const h of this.hands) {
      const J = h.joints; if (!J || !J['wrist'] || !J['wrist'].visible) continue;
      const P = JOINTS.map(n => J[n] ? J[n].getWorldPosition(new THREE.Vector3()) : null), R = JOINTS.map(n => J[n] ? (J[n].jointRadius || .008) : .008);
      P.forEach((p, k) => { if (!p) return; const tip = k === 4 || k === 9; _m.compose(p, _q.identity(), _s.setScalar(R[k] * (tip ? 1.25 : 1.05))); if (tip && nt < 4) this.tipMesh.setMatrixAt(nt++, _m); else this.jointMesh.setMatrixAt(nj++, _m); });
      for (const [a, b] of BONES) {
        const pa = P[a], pb = P[b]; if (!pa || !pb) continue; _v.subVectors(pb, pa); const L = _v.length(); if (L < 1e-4) continue;
        _q.setFromUnitVectors(UP, _v.normalize()); _m.compose(pa, _q, _s.set(Math.min(R[a], R[b]) * .7, L, Math.min(R[a], R[b]) * .7)); this.boneMesh.setMatrixAt(nb++, _m);
      }
    }
    this.jointMesh.count = nj; this.boneMesh.count = nb; this.tipMesh.count = nt;
    this.jointMesh.instanceMatrix.needsUpdate = this.boneMesh.instanceMatrix.needsUpdate = this.tipMesh.instanceMatrix.needsUpdate = true;
  }

  placeMenu(head) {
    const mesh = this.menu.mesh; let show = false;
    const li = this.handedIndex('left');
    if (li >= 0) {
      const h = this.hands[li], J = h.joints;
      if (this.ctrl[li].userData.hand && J && J['wrist'] && J['wrist'].visible && J['index-finger-metacarpal'] && J['pinky-finger-metacarpal']) {
        const w = J['wrist'].getWorldPosition(_a), im = J['index-finger-metacarpal'].getWorldPosition(_b), pm = J['pinky-finger-metacarpal'].getWorldPosition(_c);
        const n = new THREE.Vector3().crossVectors(pm.clone().sub(w), im.clone().sub(w)).normalize(); // left palm normal
        const toHead = head.clone().sub(w).normalize();
        const facing = n.dot(toHead);
        show = this.menuShown ? facing > .35 : facing > .6;
        if (show) { const mid = w.clone().lerp(im, .5).lerp(pm, .25); mesh.position.copy(mid).addScaledVector(n, .09).addScaledVector(UP, .05); }
      } else if (!this.ctrl[li].userData.hand) {
        const g = this.grips[li]; g.getWorldPosition(_a); show = true; mesh.position.copy(_a).add(new THREE.Vector3(0, .13, 0));
      }
    }
    if (show) { mesh.lookAt(head); if (!this.menuShown || this.menu.dirty || (performance.now() - this.menu.lastDraw > 200)) { this.menu.redraw(); this.menu.lastDraw = performance.now(); } }
    mesh.visible = show; this.menuShown = show;
  }

  gamepads(dt, head, mode) {
    const session = this.renderer.xr.getSession(); if (!session) return;
    for (const src of session.inputSources) {
      const gp = src.gamepad; if (!gp || src.hand) continue; const side = src.handedness, ax = gp.axes;
      const sx = ax.length >= 4 ? ax[2] : ax[0] || 0, sy = ax.length >= 4 ? ax[3] : ax[1] || 0;
      if (side === 'left' && Math.hypot(sx, sy) > .15) {
        const f = this.camera.getWorldDirection(new THREE.Vector3()); f.y = 0; f.normalize(); const r = new THREE.Vector3(-f.z, 0, f.x);
        const sp = (mode === 'walk' ? 2.2 : .8) * dt, mv = f.multiplyScalar(-sy * sp).addScaledVector(r, sx * sp);
        const next = this.rig.position.clone().add(mv); if (mode === 'walk' && this.collide) this.collide(next, head); this.rig.position.copy(next);
      }
      if (side === 'right') {
        const k = side === 'right' ? 1 : 0;
        if (!this.turnLatch[k] && Math.abs(sx) > .7) { this.turnLatch[k] = true; this.snapTurn(sx > 0 ? -Math.PI / 6 : Math.PI / 6, head); }
        if (Math.abs(sx) < .3) this.turnLatch[k] = false;
      }
      const btn = (idx, name) => { const b = gp.buttons[idx], key = side + idx, was = this.btnPrev[key] || false, now = !!(b && b.pressed); if (now !== was) this.onAction(name, now); this.btnPrev[key] = now; };
      if (side === 'right') { btn(4, 'voice'); btn(5, 'map'); } else { btn(4, 'xray'); btn(5, 'map'); }
    }
  }
  snapTurn(a, head) {
    const p = this.rig.position.clone().sub(head); p.applyAxisAngle(UP, a); this.rig.position.copy(head).add(p); this.rig.rotation.y += a;
  }
}
