import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, clean, importSkin, skin64, faceRect, FACES } from '../js/model.js';
import { SAMPLES } from '../js/samples.js';
import { readDesign } from '../js/json.js';
import * as ex from '../js/export.js';
const png = async () => new Uint8Array([1, 2, 3]);
const at = (b, x, y) => [...b.px.slice((y * b.S + x) * 4, (y * b.S + x) * 4 + 4)];

test('お手本: 重ならない・はみ出さない・下の層に穴がない', () => {
  for (const s of SAMPLES) {
    const d = clean(s), b = build(d), used = new Set();
    assert.equal(d.extras.length, s.extras.length); assert.equal(d.paint.length, s.paint.length);
    for (const x of b.boxes) for (const f of FACES) { const [u, v, w, h] = faceRect(x.uv, x.size, f);
      for (let j = v; j < v + h; j++) for (let i = u; i < u + w; i++) { assert.ok(i < b.S && j < b.S); const k = `${i},${j}`; assert.ok(!used.has(k), `${s.name} ${x.bone} ${k}`); used.add(k); if (x.layer !== 1) assert.equal(at(b, i, j)[3], 255); } }
    for (const o of b.bones) if (o.parent) assert.ok(b.bones.some(p => p.name === o.parent), o.parent);
  }
});
test('左右の部位は鏡うつし（腕の外側と wrap）', () => {
  const b = build(clean({ palette: { a: '#ff0000', b: '#0000ff' }, paint: [{ p: 'arms', f: 'all', fill: '#00ff00' }, { p: 'arms', f: 'right', fill: 'a' }, { p: 'arms', f: 'front', rows: ['b'] }] }));
  assert.deepEqual(at(b, 40, 20), [255, 0, 0, 255]);            // 右腕の外側
  assert.deepEqual(at(b, 32 + 8, 52), [255, 0, 0, 255]);        // 左腕の外側 = left 面
  assert.deepEqual(at(b, 44, 20), [0, 0, 255, 255]); assert.deepEqual(at(b, 32 + 4 + 3, 52), [0, 0, 255, 255]);
  const w = build(clean({ palette: { a: '#ff0000' }, paint: [{ p: 'arms', f: 'all', fill: '#00ff00' }, { p: 'arms', f: 'wrap', rows: ['a...'.repeat(1)] }] }));
  assert.deepEqual(at(w, 40, 20), [255, 0, 0, 255]); assert.deepEqual(at(w, 32 + 11, 52), [255, 0, 0, 255]); // 後ろ寄りの外側どうし
});
test('壊れた入力でも落ちない', () => {
  assert.throws(() => clean(null)); assert.throws(() => clean([]));
  const d = clean({ name: {}, palette: { ab: '#fff', x: 'red' }, paint: [null, 1, { p: 'x' }, { p: 'head', f: 'front', rect: 'a' }, { p: 'head', f: 'front', rows: [1, null] }], extras: [null, { size: [999, 'a', -1], at: null, parent: 'なし', bone: '__proto__', motion: 'constructor' }], edits: { 'e9,1,1': '#fff', bad: '#fff' } });
  build(d); assert.deepEqual(d.extras[0].size, [24, 2, 1]); assert.ok(!d.extras[0].motion);
});
test('スキンの読み込み → 書き出しで同じ画素', () => {
  const b = build(clean(SAMPLES[0])), s = skin64(b), i = importSkin(s, 64, 64), c = build(clean({ ...i }));
  assert.deepEqual(skin64(c), s); assert.equal(importSkin(new Uint8ClampedArray(64 * 32 * 4), 64, 32).model, 'classic');
  assert.throws(() => importSkin(new Uint8ClampedArray(4), 1, 1));
});
test('パック: 展開でき、参照がつながる', async () => {
  const d = clean(SAMPLES[0]), b = build(d), ent = JSON.parse(readFileSync(new URL('../data/player.entity.json', import.meta.url)));
  const dir = mkdtempSync(join(tmpdir(), 'mac-'));
  for (const [n, z] of [['rp', await ex.resourcePack(d, b, png, ent, new Uint8Array(1), false)], ['all', await ex.resourcePack(d, b, png, ent, new Uint8Array(1), true)], ['sp', await ex.skinPack(d, b, png, false)], ['sp4', await ex.skinPack(d, b, png, true)], ['bb', await ex.blockbench(d, b, png)]]) {
    const p = join(dir, n + '.zip'); writeFileSync(p, z);
    const out = JSON.parse(execFileSync('python', ['-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None\nprint(json.dumps({n:(json.loads(z.read(n)) if n.endswith(".json") else 1) for n in z.namelist()}))', p]));
    if (n === 'rp' || n === 'all') {
      const c = out['entity/player.entity.json']['minecraft:client_entity'].description, rc = out['render_controllers/mac.render_controllers.json'].render_controllers;
      const keys = c.render_controllers.flatMap(Object.keys); assert.equal(keys.length, n === 'rp' ? 10 : 5);
      for (const k of keys.filter(k => k.includes('.mac.'))) assert.ok(rc[k], k);
      const bones = out['models/entity/mac_avatar.geo.json']['minecraft:geometry'][0].bones.map(x => x.name); assert.equal(new Set(bones).size, bones.length);
      for (const k of Object.keys(out['animations/mac.animation.json'].animations['animation.mac.motion'].bones)) assert.ok(bones.includes(k));
    }
    if (n === 'sp4') assert.ok(out['geometry.json'][out['skins.json'].skins[0].geometry]);
  }
});

test('AI の返事の小さな崩れを直して読む', () => {
  const ops = Array.from({ length: 9 }, () => ({ p: 'body', l: 0, f: 'all', fill: '#ff0000' })), good = JSON.stringify({ reply: 'ok', design: { palette: { a: '#ff0000' }, paint: ops, extras: [{ name: '角', bone: 'head' }] } });
  assert.deepEqual(readDesign('```json\n' + good + '\n```'), JSON.parse(good));
  const broken = good.replace('"paint":[', '"paint":[{"p":"arms","f":"sides","rect":[ ,10,4,2],"c":"a"},,{"p":"head","f":"front","rows":["aa",,"bb"]},{"p":"legs","f":"all","fill":"a",},');
  assert.throws(() => JSON.parse(broken));
  const d = readDesign(broken).design;
  assert.equal(d.paint.length, 12); assert.deepEqual(d.paint[0].rect, [null, 10, 4, 2]); assert.deepEqual(d.paint[1].rows, ['aa', 'bb']); assert.equal(d.extras.length, 1);
  assert.equal(clean(d).paint.length, 12);
  assert.equal(readDesign(good.replace('}]}}', '}]')).design.extras.length, 1); // 括弧の閉じ忘れ
  for (const s of ['', '{', '{"a":', '{"design":{"paint":[{"p":"body"', '{'.repeat(500) + '}']) assert.equal(readDesign(s), null);
});
