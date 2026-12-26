// 3D 表示。統合版の座標は x と、x・y の回転が three.js と逆向きなので conv で直す
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FACES, faceRect, motionOf, motionValue } from './model.js';
const R = Math.PI / 180, conv = p => new THREE.Vector3(-p[0], p[1], p[2]);

// 輪郭のアンチエイリアスで面の外の色を読んで線が出るのを防ぐ
function centroid(sh) {
  for (const [k, n] of [['vertexShader', 'uv_pars_vertex'], ['fragmentShader', 'uv_pars_fragment']])
    sh[k] = sh[k].replace(`#include <${n}>`, THREE.ShaderChunk[n].replace('varying vec2 vMapUv', 'centroid varying vec2 vMapUv'));
}

function boxGeo(b, S, pivot) {
  const g = b.inflate, [x0, y0, z0] = b.at.map(v => v - g), [x1, y1, z1] = b.at.map((v, i) => v + b.size[i] + g);
  // 各面の [左上, 右上, 右下, 左下]（外から見た絵の向き）
  const Q = { right: [[x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [x0, y0, z1]], front: [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]],
    left: [[x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [x1, y0, z0]], back: [[x1, y1, z1], [x0, y1, z1], [x0, y0, z1], [x1, y0, z1]],
    top: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], bottom: [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]] };
  const N = { right: [1, 0, 0], left: [-1, 0, 0], front: [0, 0, -1], back: [0, 0, 1], top: [0, 1, 0], bottom: [0, -1, 0] };
  const pos = [], nor = [], uv = [], idx = [];
  FACES.forEach((f, n) => {
    const [u, v, w, h] = faceRect(b.uv, b.size, f), i = n * 4;
    for (const p of Q[f]) { pos.push(-(p[0] - pivot[0]), p[1] - pivot[1], p[2] - pivot[2]); nor.push(...N[f]); }
    const e = .02; // ほんの少し内側を読んで、となりのドットが線になって出るのを防ぐ
    uv.push((u + e) / S, (v + e) / S, (u + w - e) / S, (v + e) / S, (u + w - e) / S, (v + h - e) / S, (u + e) / S, (v + h - e) / S);
    // top は見下ろした絵の下端が前なので、外から見ると反時計回りの順が逆になる
    idx.push(...(f === 'bottom' ? [i, i + 1, i + 2, i, i + 2, i + 3] : [i, i + 3, i + 2, i, i + 2, i + 1]));
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); return geo;
}

function blockTex(colors, top) {
  const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d');
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { x.fillStyle = (top && j < 3 + (rnd() > .5) ? top : colors)[Math.floor(rnd() * 3)]; x.fillRect(i, j, 1, 1); }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshLambertMaterial({ map: t });
}

export class View {
  constructor(el) {
    this.el = el; this.pose = 'idle'; this.moving = true; this.outer = true;
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; el.append(r.domElement);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(32, 1, 1, 600); this.cam.position.set(34, 34, -72);
    this.ctl = new OrbitControls(this.cam, r.domElement); Object.assign(this.ctl, { enableDamping: true, minDistance: 25, maxDistance: 170, maxPolarAngle: 1.9 }); this.ctl.target.set(0, 16.5, 0);
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.1); sun.position.set(30, 60, -45); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.002; sun.shadow.normalBias = .1;
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 160 });
    this.scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xb8c0a8, 2.1));
    this.world = new THREE.Group(); this.scene.add(this.world); this.island();
    this.root = new THREE.Group(); this.scene.add(this.root); this.ray = new THREE.Raycaster(); this.clock = new THREE.Clock();
    new ResizeObserver(() => this.size()).observe(el); this.size();
    r.setAnimationLoop(() => { this.animate(); this.ctl.update(); r.render(this.scene, this.cam); });
  }
  island() {
    const grass = ['#6fb04a', '#64a441', '#7bbb55'], dirt = ['#8d6343', '#7d5638', '#99704e'], top = blockTex(grass), side = blockTex(dirt, grass), soil = blockTex(dirt), stone = blockTex(['#8f959a', '#82888d', '#9ba1a5']);
    const g = new THREE.BoxGeometry(16, 16, 16), add = (x, y, z, m) => { const b = new THREE.Mesh(g, m); b.position.set(x * 16, y * 16 - 8, z * 16); b.receiveShadow = b.castShadow = true; this.world.add(b); };
    const turf = [side, side, top, soil, side, side];
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) add(x, 0, z, turf);
    add(2, 0, 0, turf); add(-2, 0, 1, turf); add(0, 0, 2, turf); add(1, 1, 2, turf); add(1, 0, 2, soil);
    for (const [x, z] of [[0, 0], [1, 0], [0, 1], [-1, 0], [1, 1]]) add(x, -1, z, soil); add(0, -2, 0, stone); add(1, -2, 0, stone);
  }
  size() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.r.setSize(w, h); this.cam.aspect = w / h; this.cam.fov = w < h ? 40 : 32; this.cam.updateProjectionMatrix(); }
  show(b) {
    this.root.traverse(o => o.geometry?.dispose()); this.root.clear(); this.tex?.dispose(); this.mats?.forEach(m => m.dispose());
    this.b = b; const t = this.tex = new THREE.DataTexture(new Uint8Array(b.px.buffer), b.S, b.S); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    this.mats = [THREE.FrontSide, THREE.DoubleSide].map(side => Object.assign(new THREE.MeshLambertMaterial({ map: t, alphaTest: .5, side }), { onBeforeCompile: centroid }));
    this.bones = {};
    for (const o of b.bones) {
      const g = new THREE.Group(), p = o.parent && this.bones[o.parent]; g.rotation.order = 'ZYX';
      g.position.copy(conv(o.pivot)); if (p) g.position.sub(conv(p.userData.pivot));
      g.userData = { pivot: o.pivot, rot: o.rot || [0, 0, 0], home: g.position.clone(), it: o.it, m: o.it && motionOf(o.it) };
      (p || this.root).add(g); this.bones[o.name] = g;
    }
    this.meshes = b.boxes.map(x => { const g = this.bones[x.bone], m = new THREE.Mesh(boxGeo(x, b.S, g.userData.pivot), this.mats[x.layer === 1 ? 1 : 0]); m.castShadow = true; m.receiveShadow = x.layer !== 1; m.userData = x; g.add(m); return m; });
    this.setOuter(this.outer); this.animate();
  }
  setOuter(on) { this.outer = on; for (const m of this.meshes || []) if (m.userData.layer === 1) m.visible = on; }
  touch() { this.tex.needsUpdate = true; }
  animate() {
    if (!this.bones) return; const t = this.clock.getElapsedTime(), s = Math.sin, W = this.pose === 'walk';
    const a = W ? s(t * 7) * 38 : 0, breathe = this.pose === 'still' ? 0 : s(t * 1.6) * 2.5;
    const P = { rightArm: [a, 0, 2 + breathe], leftArm: [-a, 0, -2 - breathe], rightLeg: [-a, 0, 0], leftLeg: [a, 0, 0] };
    if (this.pose === 'wave') P.rightArm = [0, 0, 150 + s(t * 9) * 16];
    if (this.pose === 'still') for (const k in P) P[k] = [0, 0, 0];
    for (const [n, g] of Object.entries(this.bones)) {
      const u = g.userData, r = [...(P[n] || u.rot)]; g.position.copy(u.home);
      if (u.m && this.moving && this.pose !== 'still') { const v = motionValue(u.it, u.m, t); if (u.m.ch === 'position') g.position.y += v; else r[u.m.axis] += v; }
      g.rotation.set(-r[0] * R, -r[1] * R, r[2] * R);
    }
  }
  pick(ev, layers) {
    const q = this.r.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((ev.clientX - q.left) / q.width * 2 - 1, 1 - (ev.clientY - q.top) / q.height * 2), this.cam);
    const h = this.ray.intersectObjects(this.meshes.filter(m => m.visible && layers.includes(m.userData.layer)), false)[0];
    return h && { box: h.object.userData, x: Math.min(this.b.S - 1, Math.floor(h.uv.x * this.b.S)), y: Math.min(this.b.S - 1, Math.floor(h.uv.y * this.b.S)) };
  }
  // 絵だけを撮る（島なし、背景は透明）
  shot(w = 200, h = 240) {
    const c = new THREE.PerspectiveCamera(30, w / h, 1, 400), keep = this.r.getPixelRatio(); c.position.set(34, 32, -76); c.lookAt(0, 19, 0);
    this.world.visible = false; this.r.setPixelRatio(1); this.r.setSize(w, h, false); this.r.render(this.scene, c);
    const o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(this.r.domElement, 0, 0);
    this.world.visible = true; this.r.setPixelRatio(keep); this.size(); this.r.render(this.scene, this.cam); return o;
  }
}
