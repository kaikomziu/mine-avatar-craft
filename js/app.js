import { build, clean, editKey, faceRect, FACES, hexToRgb, importSkin, rgbToHex, skin64, BONES } from './model.js';
import { SAMPLES } from './samples.js';
import { View } from './view.js';
import { generate, parse, fullPrompt } from './ai.js';
import * as ex from './export.js';
import { VERSION, CHANGES } from './version.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('mac_' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('mac_' + k, JSON.stringify(v)); return true; } catch { return false; } } };
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); };
const press = (sel, on) => $$(sel).forEach(b => b.setAttribute('aria-pressed', on(b)));
const attempt = async fn => { try { await fn(); } catch (e) { toast(e.message || 'うまくいきませんでした'); } };

// ---- 状態と、元に戻す ----
let view; try { view = new View($('#view')); } catch { toast('この端末では 3D を表示できません（WebGL が必要です）'); throw new Error('WebGL なし'); }
let d, b, sel = -1, past = [], future = [], mode = '4d', tool = 'look', layer = 0, image = null, abort = null;
const snap = () => { past.push(JSON.stringify(d)); if (past.length > 60) past.shift(); future = []; };
function render() { b = build(d); view.show(b); refresh(); }
function refresh() {
  $('#name').value = d.name; $('#undo').disabled = !past.length; $('#redo').disabled = !future.length;
  $('#flat').getContext('2d').putImageData(new ImageData(skin64(b), 64, 64), 0, 0);
  const cs = new Set(Object.values(d.palette)); for (const e of d.extras) if (e.color.length > 1) cs.add(e.color);
  $('#swatches').replaceChildren(...[...cs].slice(0, 40).map(c => el('button', { title: c, ariaLabel: `色 ${c}`, style: `background:${c}`, onclick: () => { $('#color').value = full(c); } })));
  parts(); store.set('now', d);
}
const full = c => rgbToHex(...hexToRgb(c));
function load(x, { fresh = true } = {}) { const n = clean(x); build(n); if (d) snap(); d = n; if (fresh) sel = -1; render(); }
function change(fn) { const n = structuredClone(d); fn(n); const c = clean(n); build(c); snap(); d = c; render(); }
const step = (from, to) => { if (!from.length) return; to.push(JSON.stringify(d)); d = JSON.parse(from.pop()); sel = Math.min(sel, d.extras.length - 1); render(); };
$('#undo').onclick = () => step(past, future); $('#redo').onclick = () => step(future, past);
addEventListener('keydown', e => { if (!(e.ctrlKey || e.metaKey) || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const k = e.key.toLowerCase(); if (k === 'z' || k === 'y') { e.preventDefault(); k === 'y' || e.shiftKey ? $('#redo').click() : $('#undo').click(); } });
$('#name').onchange = e => { snap(); d.name = e.target.value.trim().slice(0, 40) || '名前のないアバター'; refresh(); };

// ---- タブとポーズ ----
const go = t => { document.body.dataset.tab = t; $$('#tabs button').forEach(x => x.setAttribute('aria-current', x.dataset.go === t)); if (t !== 'paint') setTool('look'); };
$$('#tabs button').forEach(x => x.onclick = () => go(x.dataset.go));
$$('[data-pose]').forEach(x => x.onclick = () => { view.pose = x.dataset.pose; press('[data-pose]', y => y === x); });

// ---- ぬる ----
function setTool(t) {
  tool = t; press('[data-tool]', x => x.dataset.tool === t); view.setOuter(t === 'look' || layer === 1); $('#view').style.cursor = t === 'look' ? 'grab' : 'crosshair';
  if (t !== 'look' && view.pose !== 'still') $('[data-pose=still]').click(); else if (t === 'look' && view.pose === 'still') $('[data-pose=idle]').click();
}
$$('[data-tool]').forEach(x => x.onclick = () => setTool(x.dataset.tool));
$$('[data-layer]').forEach(x => x.onclick = () => { layer = +x.dataset.layer; press('[data-layer]', y => y === x); view.setOuter(tool === 'look' || layer === 1); });
function dot(h, x, y, c) { const i = (y * b.S + x) * 4; b.px.set(c ? [...hexToRgb(c), 255] : [0, 0, 0, 0], i); (d.edits ||= {})[editKey(h.box, b.pos, x, y)] = c || ''; }
function stroke(ev) {
  const h = view.pick(ev, [layer, 2]); if (!h) return false;
  const i = (h.y * b.S + h.x) * 4, c = $('#color').value;
  if (tool === 'pickc') { if (b.px[i + 3]) $('#color').value = rgbToHex(...b.px.slice(i, i + 3)); }
  else if (tool === 'erase') { if (h.box.layer === 1) dot(h, h.x, h.y, null); }
  else if (tool === 'pen') dot(h, h.x, h.y, c);
  else for (const f of FACES) { const [u, v, w, H] = faceRect(h.box.uv, h.box.size, f); if (h.x >= u && h.x < u + w && h.y >= v && h.y < v + H) for (let y = v; y < v + H; y++) for (let x = u; x < u + w; x++) dot(h, x, y, c); }
  view.touch(); return true;
}
let drawing = false, lastP; const cv = $('#view');
cv.addEventListener('pointerdown', e => { if (tool === 'look' || e.button || !e.isPrimary || !view.pick(e, [layer, 2])) return; e.stopPropagation(); e.preventDefault(); drawing = true; if (tool !== 'pickc') snap(); cv.setPointerCapture(e.pointerId); lastP = e; stroke(e); }, true);
cv.addEventListener('pointermove', e => { if (drawing) { e.stopPropagation(); if (tool !== 'fill') { // 速く動かしても点が飛ばないよう、間を 3px ごとに補う
    const dx = e.clientX - lastP.clientX, dy = e.clientY - lastP.clientY, n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(dx, dy) / 3)));
    for (let i = 1; i <= n; i++) stroke({ clientX: lastP.clientX + dx * i / n, clientY: lastP.clientY + dy * i / n }); lastP = e; } } }, true);
for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { if (drawing) { drawing = false; refresh(); } }, true);

const bitmap = async f => { try { return await createImageBitmap(f); } catch { throw new Error('画像として読めませんでした'); } };
$('#skinFile').onchange = e => attempt(async () => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const m = await bitmap(f);
  if (m.width !== 64 || ![32, 64].includes(m.height)) throw new Error('スキン画像は 64×64（または旧形式の 64×32）だけ読み込めます');
  const c = el('canvas', { width: m.width, height: m.height }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0);
  load({ name: f.name.replace(/\.\w+$/, ''), ...importSkin(x.getImageData(0, 0, m.width, m.height).data, m.width, m.height) }); toast('スキンを読み込みました');
});
$('#slim').onclick = () => attempt(() => { change(n => { n.model = n.model === 'slim' ? 'classic' : 'slim'; }); toast(d.model === 'slim' ? '細い腕にしました' : '普通の腕にしました'); });

// ---- パーツ ----
const MOT = { none: '動かない', wag: '左右にふる', flap: 'はばたく', nod: '前後にゆれる', bob: 'うかぶ', spin: '回る' }, BN = { head: '頭', body: '胴', rightArm: '右腕', leftArm: '左腕', rightLeg: '右脚', leftLeg: '左脚' };
const hexOf = c => full(c.length > 1 ? c : d.palette[c] || '#b0b0b0');
function parts() {
  $('#partList').replaceChildren(...d.extras.map((e, i) => { const x = el('button', { onclick: () => { sel = sel === i ? -1 : i; parts(); } }, el('i', { style: `background:${hexOf(e.color)}` }), e.name + (e.mirror ? '（左右）' : '')); x.setAttribute('aria-pressed', i === sel); return x; }));
  if (!d.extras.length) $('#partList').append(el('p', { className: 'hint', textContent: 'まだありません。箱を足すか、AI に「大きな羽をつけて」のように頼んでください。' }));
  const box = $('#partEdit'), e = d.extras[sel]; box.replaceChildren(); if (!e) return;
  const edit = fn => attempt(() => change(n => fn(n.extras[sel], n)));
  const field = (label, input) => box.append(el('label', {}, label, input));
  const pick = (map, v, fn) => el('select', { onchange: q => fn(q.target.value) }, ...Object.entries(map).map(([k, t]) => el('option', { value: k, textContent: t, selected: k === v })));
  const xyz = (label, key, min, max, stp, names) => { const g = el('div', { className: 'xyz' }, ...e[key].map((v, i) => el('input', { type: 'number', value: v, min, max, step: stp, ariaLabel: `${label} ${names[i]}`, title: names[i],
    onchange: q => edit(p => { const a = Number(q.target.value) || 0; if (key === 'at') p.pivot[i] += a - p.at[i]; p[key][i] = a; }) }))); box.append(el('label', {}, `${label}（${names.join('・')}）`), g); };
  field('名前', el('input', { value: e.name, maxLength: 24, onchange: q => edit((p, n) => { const v = q.target.value.trim(); if (!v || n.extras.some(o => o !== p && o.name === v)) return; for (const o of n.extras) if (o.parent === p.name) o.parent = v; p.name = v; }) }));
  field('色', el('input', { type: 'color', value: hexOf(e.color), onchange: q => edit(p => { p.color = q.target.value; }) }));
  field('つける所', pick(BN, e.bone, v => edit(p => { p.bone = v; delete p.parent; })));
  xyz('位置', 'at', -48, 64, .5, ['左右', '高さ', '前後']); xyz('大きさ', 'size', 1, 24, 1, ['幅', '高さ', '奥行き']); xyz('向き', 'rot', -180, 180, 5, ['縦', '横', '傾き']);
  field('動き', pick(MOT, e.motion || 'none', v => edit(p => { p.motion = v; })));
  if (e.motion) { if (e.motion !== 'spin') field('動きの大きさ', el('input', { type: 'number', min: 0, max: 90, value: e.amp, onchange: q => edit(p => { p.amp = q.target.value; }) })); field('速さ（1秒に何回）', el('input', { type: 'number', min: .05, max: 5, step: .05, value: e.hz, onchange: q => edit(p => { p.hz = q.target.value; }) })); }
  const mir = el('input', { type: 'checkbox', checked: !!e.mirror, onchange: q => edit(p => { p.mirror = q.target.checked; }) }), ml = el('label', { className: 'check' }, mir, '反対側にも同じ物をつける'); box.append(ml);
  box.append(el('button', { textContent: 'このパーツを消す', onclick: () => attempt(() => { const k = sel; sel = -1; change(n => { const gone = n.extras.splice(k, 1)[0]; for (const o of n.extras) if (o.parent === gone.name) { o.parent = gone.parent; if (!o.parent) delete o.parent; } n.edits = moveEdits(n.edits, i => i === k ? -1 : i > k ? i - 1 : i); }); }) }));
}
const moveEdits = (ed, to) => Object.fromEntries(Object.entries(ed || {}).flatMap(([k, v]) => { const m = /^e(\d+)(.*)$/.exec(k); if (!m) return [[k, v]]; const i = to(+m[1]); return i < 0 ? [] : [[`e${i}${m[2]}`, v]]; }));
$('#addPart').onclick = () => attempt(() => { if (d.extras.length >= 40) throw new Error('パーツは 40 個までです'); change(n => n.extras.push({ name: '新しい箱', bone: 'head', at: [-2, 32, -2], size: [4, 4, 4], color: $('#color').value })); sel = d.extras.length - 1; parts(); $('#partEdit').scrollIntoView({ block: 'nearest' }); });

// ---- AI ----
const IDEAS = ['苔むした遺跡のゴーレム', '星空のマントの天文学者', '小さな羽のドラゴン', 'レトロな潜水服', 'キノコの森の薬屋', '氷の角の騎士'];
$('#ideas').append(...IDEAS.map(t => el('button', { type: 'button', textContent: t, onclick: () => { $('#prompt').value = t; $('#prompt').focus(); } })));
$$('[data-mode]').forEach(x => x.onclick = () => { mode = x.dataset.mode; press('[data-mode]', y => y === x); });
const msg = (t, err) => { $('#aiMsg').textContent = t; $('#aiMsg').classList.toggle('err', !!err); };
const lean = () => { const { base, edits, v, ...r } = d; return r; };
const request = fix => { const prompt = $('#prompt').value.trim(); if (!prompt) { $('#prompt').focus(); throw new Error('どんなアバターにするか書いてください'); } return { prompt, mode: fix && d.extras.length ? '4d' : mode, current: fix ? lean() : null, hasBase: fix && !!d.base, image }; };
function accept(res, fix) {
  const n = res.design;
  if (fix) { // 手でぬった所と、読み込んだ画像は残す
    const names = n.extras.map(e => e.name); if (d.base) n.base = d.base;
    n.edits = moveEdits(d.edits, i => names.indexOf(d.extras[i]?.name));
  }
  load(n); msg(res.reply + (Number.isInteger(res.left) ? `\n（今日はあと ${res.left} 回）` : ''));
}
async function run(fix) {
  if (abort) { abort.abort(); return; }
  let req; try { req = request(fix); } catch (e) { return msg(e.message, true); }
  const key = $('#key').value.trim(), btn = fix ? $('#fix') : $('#make'), label = btn.textContent, t0 = Date.now(), other = fix ? $('#make') : $('#fix');
  abort = new AbortController(); btn.textContent = 'やめる'; other.disabled = true;
  const tick = setInterval(() => msg(`AI が設計図を描いています… ${Math.round((Date.now() - t0) / 1000)} 秒`), 500);
  const before = JSON.stringify(d);
  try { const res = await generate(req, key, abort.signal); clearInterval(tick); if (fix && JSON.stringify(d) !== before) toast('作っている間の変更の上に反映しました'); accept(res, fix); }
  catch (e) { clearInterval(tick); if (e.name === 'AbortError') msg('やめました'); else { msg(e instanceof TypeError ? '通信に失敗しました。ネットにつながっているか確認してください' : e.message, true); if (e.needKey) { $('#keyBox').open = true; $('#key').focus(); } } }
  finally { abort = null; btn.textContent = label; other.disabled = false; }
}
$('#aiForm').onsubmit = e => { e.preventDefault(); run(false); }; $('#fix').onclick = () => run(true);
$('#key').value = store.get('key', ''); $('#key').onchange = e => store.set('key', e.target.value.trim());
$('#refImg').onchange = e => attempt(async () => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; const m = await bitmap(f), k = Math.min(1, 768 / Math.max(m.width, m.height)), c = el('canvas', { width: Math.max(1, m.width * k), height: Math.max(1, m.height * k) }), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(m, 0, 0, c.width, c.height); image = c.toDataURL('image/jpeg', .85).split(',')[1]; $('#refName').textContent = f.name.slice(0, 24); $('#refDel').hidden = false; });
$('#refDel').onclick = () => { image = null; $('#refName').textContent = ''; $('#refDel').hidden = true; };
$('#copyPrompt').onclick = () => attempt(async () => { await navigator.clipboard.writeText(fullPrompt({ ...request(false), hasImage: !!image })); toast('コピーしました。自分の AI に貼ってください'); });
$('#applyPaste').onclick = () => { try { accept(parse($('#paste').value), false); $('#paste').value = ''; } catch (e) { msg(e.message, true); toast(e.message); } };

// ---- 書き出し ----
const png = (px, w, h) => new Promise((ok, ng) => { const c = el('canvas', { width: w, height: h }); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0); c.toBlob(async x => x ? ok(new Uint8Array(await x.arrayBuffer())) : ng(new Error('PNG を作れませんでした'))); });
const bytes = c => new Promise(ok => c.toBlob(async x => ok(new Uint8Array(await x.arrayBuffer()))));
function icon() { const c = el('canvas', { width: 256, height: 256 }), x = c.getContext('2d'); x.fillStyle = '#8fd0ee'; x.fillRect(0, 0, 256, 256); x.drawImage(view.shot(256, 256), 0, 0); return bytes(c); }
const dl = (data, ext, type = 'application/octet-stream') => { const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: d.name.replace(/[\\/:*?"<>|]/g, '_') + ext }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); toast('書き出しました'); };
const OUT = {
  png: async () => dl(await png(skin64(b), 64, 64), '.png', 'image/png'),
  rp: async () => { const r = await fetch('data/player.entity.json'); if (!r.ok) throw new Error('必要なデータを読めませんでした'); dl(await ex.resourcePack(d, b, png, await r.json(), await icon(), $('#everyone').checked), '_4D.mcpack'); },
  sp: async () => dl(await ex.skinPack(d, b, png, false), '_skin.mcpack'), sp4: async () => dl(await ex.skinPack(d, b, png, true), '_4Dskin.mcpack'),
  bb: async () => dl(await ex.blockbench(d, b, png), '_blockbench.zip'), json: async () => dl(JSON.stringify(d), '.mac.json', 'application/json'),
};
$$('[data-out]').forEach(x => x.onclick = () => attempt(OUT[x.dataset.out]));
$('#jsonFile').onchange = e => attempt(async () => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; let j; try { j = JSON.parse(await f.text()); } catch { throw new Error('設計図のファイルではないようです'); } load(j); toast('設計図を開きました'); });

// ---- 棚 ----
const card = (name, img, open, del) => { const c = el('div', { className: 'card' }, el('button', { onclick: open }, el('img', { src: img, alt: '' }), el('span', { textContent: name }))); if (del) c.append(el('button', { className: 'del', textContent: '消す', onclick: del })); return c; };
let saved = store.get('saved', []); if (!Array.isArray(saved)) saved = [];
function shelf() { $('#saved').replaceChildren(...saved.map((s, i) => card(s.design.name, s.img, () => attempt(() => { load(s.design); toast(`「${s.design.name}」を開きました`); }), () => { if (!confirm(`「${s.design.name}」を棚から消しますか？`)) return; saved.splice(i, 1); store.set('saved', saved); shelf(); }))); }
$('#save').onclick = () => { const next = [{ design: structuredClone(d), img: view.shot().toDataURL('image/webp', .8) }, ...saved]; if (store.set('saved', next)) { saved = next; shelf(); toast('棚に保存しました'); } else toast('保存できる量をこえました。棚のアバターを消すか、設計図をファイルに保存してください'); };

$('#ver').textContent = `v${VERSION}`; $('#about').onclick = () => $('#aboutBox').showModal();
$('#log').append(...CHANGES.map(([v, day, l]) => el('div', {}, el('strong', { textContent: `v${v}（${day}）` }), el('ul', {}, ...l.map(t => el('li', { textContent: t }))))));

const imgs = SAMPLES.map(s => { view.show(build(clean(s))); return view.shot().toDataURL('image/webp', .85); });
$('#samples').append(...SAMPLES.map((s, i) => card(s.name, imgs[i], () => attempt(() => load(s)))));
try { load(store.get('now', SAMPLES[0])); } catch { load(SAMPLES[0]); }
shelf(); go(matchMedia('(max-width:1040px)').matches ? 'ai' : 'lib');
if (location.hostname === 'localhost') window.MAC = { view, get d() { return d; }, get b() { return b; }, load };
