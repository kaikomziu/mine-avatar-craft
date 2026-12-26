// 設計図(JSON) → 骨・箱・テクスチャを組み立てる中核。DOM も three.js も使わない（node でテストできる）
// 座標は統合版の geometry と同じ: x- がキャラの右、y+ が上、z- が前。1 = 1ドット

export const FACES = ['right', 'front', 'left', 'back', 'top', 'bottom'];
export const BONES = ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'];
export const MOTIONS = ['none', 'wag', 'flap', 'nod', 'bob', 'spin'];
const SWAP = { rightArm: 'leftArm', leftArm: 'rightArm', rightLeg: 'leftLeg', leftLeg: 'rightLeg', head: 'head', body: 'body' };
const FLIP = { left: 'right', right: 'left' };
export const LIMITS = { extras: 40, instances: 60, ops: 400, size: 24 };

// ---- 体の箱 ----
export function bodyParts(slim) {
  const aw = slim ? 3 : 4;
  return {
    head: { at: [-4, 24, -4], size: [8, 8, 8], uv: [[0, 0], [32, 0]], pivot: [0, 24, 0], parent: 'body', outer: 'hat', inflate: .5 },
    body: { at: [-4, 12, -2], size: [8, 12, 4], uv: [[16, 16], [16, 32]], pivot: [0, 24, 0], parent: 'waist', outer: 'jacket', inflate: .25 },
    rightArm: { at: [-4 - aw, 12, -2], size: [aw, 12, 4], uv: [[40, 16], [40, 32]], pivot: [-5, 22, 0], parent: 'body', outer: 'rightSleeve', inflate: .25 },
    leftArm: { at: [4, 12, -2], size: [aw, 12, 4], uv: [[32, 48], [48, 48]], pivot: [5, 22, 0], parent: 'body', outer: 'leftSleeve', inflate: .25 },
    rightLeg: { at: [-3.9, 0, -2], size: [4, 12, 4], uv: [[0, 16], [0, 32]], pivot: [-1.9, 12, 0], parent: 'root', outer: 'rightPants', inflate: .25 },
    leftLeg: { at: [-.1, 0, -2], size: [4, 12, 4], uv: [[16, 48], [0, 48]], pivot: [1.9, 12, 0], parent: 'root', outer: 'leftPants', inflate: .25 },
  };
}

// 箱UVの各面の位置
export function faceRect([u, v], [w, h, d], f) {
  switch (f) {
    case 'right': return [u, v + d, d, h];
    case 'front': return [u + d, v + d, w, h];
    case 'left': return [u + d + w, v + d, d, h];
    case 'back': return [u + 2 * d + w, v + d, w, h];
    case 'top': return [u + d, v, w, d];
    case 'bottom': return [u + d + w, v, w, d];
    case 'wrap': return [u, v + d, 2 * (w + d), h];
  }
}
const expandFace = f => f === 'all' ? FACES : f === 'sides' ? ['right', 'front', 'left', 'back'] : FACES.includes(f) || f === 'wrap' ? [f] : [];

// ---- 値の掃除（AI の出力も読み込んだファイルも、必ずここを通す） ----
const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const vec = (v, d, lo, hi, int) => [0, 1, 2].map(i => { const n = num(v?.[i], d[i], lo, hi); return int ? Math.round(n) : Math.round(n * 100) / 100; });
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const color = v => HEX.test(v) ? v : typeof v === 'string' && v.length === 1 ? v : null;

function cleanOp(o, needPart) {
  if (!o || typeof o !== 'object') return null;
  const r = {};
  if (needPart) {
    if (![...BONES, 'arms', 'legs'].includes(o.p)) return null;
    r.p = o.p; r.l = o.l ? 1 : 0;
  }
  r.f = str(o.f || 'all', 8);
  if (!expandFace(r.f).length) return null;
  if (Array.isArray(o.rows)) {
    r.rows = o.rows.slice(0, 32).map(s => String(s).slice(0, 64));
    if (o.at) r.at = [num(o.at[0], 0, -64, 64) | 0, num(o.at[1], 0, -64, 64) | 0];
  } else if (o.rect || o.erase) {
    const k = o.rect ? 'rect' : 'erase';
    if (!Array.isArray(o[k])) return null;
    r[k] = [0, 1, 2, 3].map(i => num(o[k][i], i < 2 ? 0 : 1, 0, 64) | 0);
    if (k === 'rect' && !(r.c = color(o.c))) return null;
  } else if (o.fill !== undefined) { if (!(r.fill = color(o.fill))) return null; }
  else if (o.noise !== undefined) r.noise = num(o.noise, 0, 0, 40);
  else if (o.shade !== undefined) r.shade = num(o.shade, 0, -60, 60);
  else return null;
  return r;
}

export function clean(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('設計図の形が正しくありません');
  const out = { v: 1, name: str(d.name, 40) || '名前のないアバター', model: d.model === 'slim' ? 'slim' : 'classic', palette: {}, paint: [], extras: [] };
  for (const [k, v] of Object.entries(d.palette || {}).slice(0, 80)) if ([...k].length === 1 && k.length === 1 && !'._ '.includes(k) && HEX.test(v)) out.palette[k] = v;
  out.paint = (Array.isArray(d.paint) ? d.paint : []).slice(0, LIMITS.ops).map(o => cleanOp(o, true)).filter(Boolean);
  const names = new Set();
  for (const e of (Array.isArray(d.extras) ? d.extras : []).slice(0, LIMITS.extras)) {
    if (!e || typeof e !== 'object') continue;
    let name = str(e.name, 24) || 'パーツ', base = name, n = 2;
    while (names.has(name)) name = `${base}${n++}`;
    const size = vec(e.size, [2, 2, 2], 1, LIMITS.size, true), at = vec(e.at, [-1, 32, -1], -48, 64);
    const x = { name, bone: BONES.includes(e.bone) ? e.bone : 'head', at, size, rot: vec(e.rot, [0, 0, 0], -180, 180),
      pivot: vec(e.pivot, at.map((a, i) => a + size[i] / 2), -64, 80), color: color(e.color) || '#b0b0b0',
      paint: (Array.isArray(e.paint) ? e.paint : []).slice(0, 40).map(o => cleanOp(o, false)).filter(Boolean) };
    if (e.mirror) x.mirror = true;
    if (e.parent && names.has(str(e.parent, 24))) x.parent = str(e.parent, 24); // 親は先に出たものだけ（循環しない）
    if (MOTIONS.includes(e.motion) && e.motion !== 'none') { x.motion = e.motion; x.amp = num(e.amp, 15, 0, 90); x.hz = num(e.hz, .5, .05, 5); x.phase = num(e.phase, 0, -360, 360); }
    names.add(name); out.extras.push(x);
  }
  if (typeof d.base === 'string' && /^[A-Za-z0-9+/=]{21000,23000}$/.test(d.base)) out.base = d.base;
  if (d.edits && typeof d.edits === 'object') {
    out.edits = {};
    for (const [k, v] of Object.entries(d.edits).slice(0, 20000)) if (/^(s|e\d+m?),\d+,\d+$/.test(k) && (v === '' || HEX.test(v))) out.edits[k] = v;
  }
  return out;
}

// ---- パーツを実体にする（mirror は左右2つになる） ----
export function instances(d) {
  const list = [], byName = {};
  d.extras.forEach((e, i) => {
    const mk = m => {
      const s = m ? -1 : 1;
      const it = { key: `e${i}${m ? 'm' : ''}`, bone: `mac_${i}${m ? 'm' : ''}`, index: i, mirrored: m, src: e, size: e.size,
        at: m ? [-e.at[0] - e.size[0], e.at[1], e.at[2]] : e.at, pivot: [e.pivot[0] * s, e.pivot[1], e.pivot[2]],
        rot: [e.rot[0], e.rot[1] * s, e.rot[2] * s] };
      const p = e.parent && byName[e.parent];
      it.parent = p ? (m && p[1] ? p[1] : p[0]).bone : m ? SWAP[e.bone] : e.bone;
      return it;
    };
    byName[e.name] = e.mirror ? [mk(false), mk(true)] : [mk(false)];
    list.push(...byName[e.name]);
  });
  return list.slice(0, LIMITS.instances);
}

// 動き: 骨ごとの [回転xyz, 位置y]（度・ドット）。プレビューと Molang で同じ式を使う
export function motionOf(it) {
  const e = it.src; if (!e.motion) return null;
  const s = it.mirrored ? -1 : 1;
  return { wag: { ch: 'rotation', axis: 1, k: s }, flap: { ch: 'rotation', axis: 2, k: s }, nod: { ch: 'rotation', axis: 0, k: 1 },
    bob: { ch: 'position', axis: 1, k: 1 }, spin: { ch: 'rotation', axis: 1, k: s, spin: true } }[e.motion];
}
export function motionValue(it, m, t) {
  const e = it.src;
  return m.spin ? m.k * ((360 * e.hz * t) % 360) : m.k * (e.motion === 'bob' ? e.amp / 10 : e.amp) * Math.sin((360 * e.hz * t + e.phase) * Math.PI / 180);
}

// ---- テクスチャの置き場所 ----
function pack(items) {
  for (const S of [128, 256, 512]) {
    const zones = [{ x: 65, y: 0, w: S - 65, h: 64 }, { x: 0, y: 65, w: S, h: S - 65 }].map(z => ({ ...z, cx: z.x, cy: z.y, rh: 0 }));
    const pos = {};
    const ok = [...items].sort((a, b) => (b.size[1] + b.size[2]) - (a.size[1] + a.size[2])).every(it => {
      const w = 2 * (it.size[0] + it.size[2]) + 1, h = it.size[1] + it.size[2] + 1; // 1ドットあけて色のにじみを防ぐ
      return zones.some(z => {
        if (z.cx + w > z.x + z.w) { if (w > z.w) return false; z.cy += z.rh; z.cx = z.x; z.rh = 0; }
        if (z.cx + w > z.x + z.w || z.cy + h > z.y + z.h) return false;
        pos[it.key] = [z.cx, z.cy]; z.cx += w; z.rh = Math.max(z.rh, h); return true;
      });
    });
    if (ok) return { S, pos };
  }
  throw new Error('追加パーツが大きすぎて、テクスチャに入りきりません');
}

// ---- 塗り ----
export const hexToRgb = h => { h = h.slice(1); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const hash = (x, y) => { let n = (x * 374761393 + y * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

class Paper {
  constructor(S) { this.S = S; this.px = new Uint8ClampedArray(S * S * 4); }
  set(x, y, c) { const i = (y * this.S + x) * 4; if (c) { this.px[i] = c[0]; this.px[i + 1] = c[1]; this.px[i + 2] = c[2]; this.px[i + 3] = 255; } else this.px.fill(0, i, i + 4); }
  tint(x, y, v) { const i = (y * this.S + x) * 4; if (this.px[i + 3]) for (let k = 0; k < 3; k++) this.px[i + k] += v; }
}

function applyOp(paper, op, uv, size, pal, mirror) {
  const get = k => { const h = k?.[0] === '#' && k.length > 1 ? k : pal[k]; return h ? hexToRgb(h) : null; };
  for (const f0 of expandFace(op.f)) {
    const [fx, fy, fw, fh] = faceRect(uv, size, mirror ? FLIP[f0] || f0 : f0);
    // wrap を裏返すときは right|front|left|back の並びを保ったまま左右を入れ替える
    const wx = !mirror ? x => x : f0 !== 'wrap' ? x => fw - 1 - x : x => (2 * size[2] + size[0] - 1 - x + fw) % fw;
    const put = (x, y, fn) => { if (x >= 0 && y >= 0 && x < fw && y < fh) fn(fx + wx(x), fy + y, x, y); };
    const area = (x0, y0, w, h, fn) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, fn); };
    if (op.fill) { const c = get(op.fill); if (c) area(0, 0, fw, fh, (X, Y) => paper.set(X, Y, c)); }
    else if (op.rect) { const c = get(op.c); if (c) area(...op.rect, (X, Y) => paper.set(X, Y, c)); }
    else if (op.erase) area(...op.erase, (X, Y) => paper.set(X, Y, null));
    else if (op.rows) op.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      const X = x + (op.at?.[0] || 0), Y = y + (op.at?.[1] || 0);
      if (ch === '_') put(X, Y, (a, b) => paper.set(a, b, null)); else { const c = get(ch); if (c) put(X, Y, (a, b) => paper.set(a, b, c)); }
    }));
    else if (op.noise) area(0, 0, fw, fh, (X, Y) => paper.tint(X, Y, Math.round((hash(X, Y) * 2 - 1) * op.noise)));
    else if (op.shade) area(0, 0, fw, fh, (X, Y, x, y) => paper.tint(X, Y, Math.round(op.shade * (.5 - y / Math.max(1, fh - 1)))));
  }
}

export function build(d) {
  const slim = d.model === 'slim', parts = bodyParts(slim), inst = instances(d), { S, pos } = pack(inst), paper = new Paper(S);
  if (d.base) { const b = atob(d.base); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) for (let k = 0; k < 4; k++) paper.px[(y * S + x) * 4 + k] = b.charCodeAt((y * 64 + x) * 4 + k); }

  for (const op of d.paint) {
    const targets = op.p === 'arms' ? [['rightArm', 0], ['leftArm', 1]] : op.p === 'legs' ? [['rightLeg', 0], ['leftLeg', 1]] : [[op.p, 0]];
    for (const [p, m] of targets) applyOp(paper, op, parts[p].uv[op.l], parts[p].size, d.palette, m);
  }
  // 下の層に穴があると Java 版で黒くなるので、その部位の平均色で埋める
  for (const p of Object.values(parts)) {
    const cells = [], sum = [0, 0, 0]; let n = 0;
    for (const f of FACES) { const [x, y, w, h] = faceRect(p.uv[0], p.size, f); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const q = (j * S + i) * 4; if (paper.px[q + 3] > 127) { n++; for (let k = 0; k < 3; k++) sum[k] += paper.px[q + k]; paper.px[q + 3] = 255; } else cells.push([i, j]); } }
    const avg = n ? sum.map(v => v / n) : [198, 154, 122];
    for (const [i, j] of cells) paper.set(i, j, avg);
  }
  for (const it of inst) {
    const uv = pos[it.key], ops = [{ f: 'all', fill: it.src.color }, ...it.src.paint];
    if (!it.src.paint.some(o => o.noise !== undefined || o.shade !== undefined)) ops.push({ f: 'sides', shade: 18 }, { f: 'top', noise: 0 }, { f: 'all', noise: 5 });
    for (const op of ops) applyOp(paper, op, uv, it.size, d.palette, it.mirrored);
  }
  for (const [k, v] of Object.entries(d.edits || {})) {
    const [o, x, y] = k.split(','), at = o === 's' ? [0, 0] : pos[o];
    if (at) { const X = at[0] + +x, Y = at[1] + +y; if (X < S && Y < S) paper.set(X, Y, v ? hexToRgb(v) : null); }
  }

  const bones = [{ name: 'root', pivot: [0, 0, 0] }, { name: 'waist', parent: 'root', pivot: [0, 12, 0] }], boxes = [];
  for (const name of ['body', 'head', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg']) {
    const p = parts[name];
    bones.push({ name, parent: p.parent, pivot: p.pivot }, { name: p.outer, parent: name, pivot: p.pivot });
    boxes.push({ key: 's', bone: name, part: name, layer: 0, at: p.at, size: p.size, uv: p.uv[0], inflate: 0 },
      { key: 's', bone: p.outer, part: name, layer: 1, at: p.at, size: p.size, uv: p.uv[1], inflate: p.inflate });
  }
  for (const it of inst) {
    bones.push({ name: it.bone, parent: it.parent, pivot: it.pivot, rot: it.rot, it });
    boxes.push({ key: it.key, bone: it.bone, layer: 2, at: it.at, size: it.size, uv: pos[it.key], inflate: 0, index: it.index });
  }
  return { S, px: paper.px, bones, boxes, pos, inst, slim };
}

// どの箱のドットかを調べて編集キーにする
export const editKey = (box, pos, x, y) => box.key === 's' ? `s,${x},${y}` : `${box.key},${x - pos[box.key][0]},${y - pos[box.key][1]}`;

// 64x64（または旧 64x32）の画素 → base 文字列
export function importSkin(px, w, h) {
  if (w !== 64 || (h !== 64 && h !== 32)) throw new Error('スキン画像は 64×64（または旧形式の 64×32）だけ読み込めます');
  const out = new Uint8ClampedArray(64 * 64 * 4); out.set(px.subarray(0, w * h * 4));
  if (h === 32) for (const [src, dst] of [[[0, 16], [16, 48]], [[40, 16], [32, 48]]]) for (const f of FACES) {
    const [sx, sy, fw, fh] = faceRect(src, [4, 12, 4], f), [dx, dy] = faceRect(dst, [4, 12, 4], FLIP[f] || f);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) for (let k = 0; k < 4; k++) out[((dy + y) * 64 + dx + fw - 1 - x) * 4 + k] = px[((sy + y) * 64 + sx + x) * 4 + k];
  }
  // 腕の4列目が透明なら細腕
  const slim = h === 64 && [20, 24, 28].every(y => out[(y * 64 + 54) * 4 + 3] === 0);
  let s = ''; for (const b of out) s += String.fromCharCode(b);
  return { base: btoa(s), model: slim ? 'slim' : 'classic' };
}
export function skin64(b) { const o = new Uint8ClampedArray(64 * 64 * 4); for (let y = 0; y < 64; y++) o.set(b.px.subarray(y * b.S * 4, y * b.S * 4 + 256), y * 256); return o; }
