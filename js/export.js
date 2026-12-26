// 書き出し: PNG / スキンパック / 4Dリソースパック / geo.json。pngBytes(px,w,h) は呼び出し側が渡す
import { motionOf, skin64 } from './model.js';
import { VERSION } from './version.js';

// ---- 無圧縮 ZIP ----
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(files) {
  const enc = new TextEncoder(), out = [], dir = []; let off = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = enc.encode(name), b = typeof data === 'string' ? enc.encode(data) : data, c = crc32(b);
    const common = v => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(8, 0x21, true); v.setUint32(10, c, true); v.setUint32(14, b.length, true); v.setUint32(18, b.length, true); v.setUint16(22, n.length, true); };
    const h = new Uint8Array(30 + n.length), hv = new DataView(h.buffer); hv.setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4)); h.set(n, 30);
    const e = new Uint8Array(46 + n.length), ev = new DataView(e.buffer); ev.setUint32(0, 0x02014b50, true); ev.setUint16(4, 20, true); common(new DataView(e.buffer, 6)); ev.setUint32(42, off, true); e.set(n, 46);
    out.push(h, b); dir.push(e); off += h.length + b.length;
  }
  const ds = dir.reduce((a, e) => a + e.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, dir.length, true); v.setUint16(10, dir.length, true); v.setUint32(12, ds, true); v.setUint32(16, off, true);
  const all = [...out, ...dir, end], r = new Uint8Array(all.reduce((a, x) => a + x.length, 0)); let p = 0;
  for (const x of all) { r.set(x, p); p += x.length; }
  return r;
}

// ---- 形 ----
const EMPTY = [['cape', 'body', [0, 24, 3]], ['rightItem', 'rightArm', [-6, 15, 1]], ['leftItem', 'leftArm', [6, 15, 1]], ['helmet', 'head', [0, 24, 0]],
  ['bodyArmor', 'body', [0, 24, 0]], ['belt', 'body', [0, 24, 0]], ['rightArmArmor', 'rightArm', [-5, 22, 0]], ['leftArmArmor', 'leftArm', [5, 22, 0]],
  ...['Legging', 'Boot', 'Sock'].flatMap(n => [[`right${n}`, 'rightLeg', [-1.9, 12, 0]], [`left${n}`, 'leftLeg', [1.9, 12, 0]]])];
function boneList(b) {
  const bones = b.bones.map(o => {
    const r = { name: o.name }; if (o.parent) r.parent = o.parent; r.pivot = o.pivot;
    if (o.rot?.some(Boolean)) r.rotation = o.rot;
    const cubes = b.boxes.filter(x => x.bone === o.name).map(x => ({ origin: x.at, size: x.size, uv: x.uv, ...(x.inflate ? { inflate: x.inflate } : {}) }));
    if (cubes.length) r.cubes = cubes; return r;
  });
  for (const [name, parent, pivot] of EMPTY) bones.push({ name, parent, pivot, ...(name === 'rightItem' ? { locators: { lead_hold: [-6, 15, 1] } } : {}) });
  return bones;
}
export const geoNew = (b, id) => ({ format_version: '1.12.0', 'minecraft:geometry': [{ description: { identifier: id, texture_width: b.S, texture_height: b.S, visible_bounds_width: 5, visible_bounds_height: 5, visible_bounds_offset: [0, 1.5, 0] }, bones: boneList(b) }] });
export const geoOld = (b, id) => ({ format_version: '1.8.0', [id]: { texturewidth: b.S, textureheight: b.S, visible_bounds_width: 5, visible_bounds_height: 5, visible_bounds_offset: [0, 1.5, 0], bones: boneList(b) } });

export function motionAnim(b) {
  const bones = {};
  for (const it of b.inst) {
    const m = motionOf(it); if (!m) continue;
    const e = it.src, v = [0, 0, 0], a = e.motion === 'bob' ? e.amp / 10 : e.amp, f = n => +n.toFixed(3);
    v[m.axis] = m.spin ? `math.mod(query.life_time * ${f(360 * e.hz * m.k)}, 360)` : `math.sin(query.life_time * ${f(360 * e.hz)} + ${f(e.phase)}) * ${f(a * m.k)}`;
    bones[it.bone] = { [m.ch]: v };
  }
  return { format_version: '1.8.0', animations: { 'animation.mac.motion': { loop: true, bones } } };
}

const J = o => JSON.stringify(o, null, 2);
const line = s => s.replace(/[\r\n=§]/g, ' ');
const manifest = (name, desc, type) => J({ format_version: 2, header: { name: line(name), description: desc, uuid: crypto.randomUUID(), version: [1, 0, 0], min_engine_version: [1, 21, 0] },
  modules: [{ type, uuid: crypto.randomUUID(), version: [1, 0, 0] }], metadata: { authors: ['MineAvatarCraft'], generated_with: { mine_avatar_craft: [VERSION] } } });
const CREDIT = `MineAvatarCraft v${VERSION} で作成（制作: かるわか / AI で作成）。非公式ツールです。Mojang・Microsoft とは関係ありません。`;

// スキンパック（four=true なら自作の形つき）
export async function skinPack(d, b, png, four) {
  const id = 'mac' + crypto.randomUUID().slice(0, 8), geo = `geometry.humanoid.${id}`;
  const f = { 'manifest.json': manifest(d.name, CREDIT, 'skin_pack'),
    'skins.json': J({ skins: [{ localization_name: 'avatar', geometry: four ? geo : b.slim ? 'geometry.humanoid.customSlim' : 'geometry.humanoid.custom', texture: 'skin.png', type: 'free' }], serialize_name: id, localization_name: id }),
    'skin.png': four ? await png(b.px, b.S, b.S) : await png(skin64(b), 64, 64) };
  if (four) f['geometry.json'] = J(geoOld(b, geo));
  const lang = `skinpack.${id}=${line(d.name)}\nskin.${id}.avatar=${line(d.name)}\n`;
  f['texts/en_US.lang'] = lang; f['texts/ja_JP.lang'] = lang; f['texts/languages.json'] = J(['en_US', 'ja_JP']);
  return zip(f);
}

// 4Dリソースパック: プレイヤーの描画定義に自分用の形を足す。everyone=false なら自分だけ
export async function resourcePack(d, b, png, entity, icon, everyone) {
  const e = structuredClone(entity), c = e['minecraft:client_entity'].description;
  c.geometry.mac = 'geometry.mac.avatar'; c.textures.mac = 'textures/entity/mac_avatar';
  c.animations.mac_motion = 'animation.mac.motion'; c.scripts.animate.push('mac_motion');
  const me = everyone ? '1.0' : 'query.is_local_player';
  c.render_controllers = c.render_controllers.flatMap(o => {
    const [[k, v]] = Object.entries(o), mine = { [k.replace('.player.', '.mac.')]: everyone ? v : `${me} && ${v}` };
    return everyone ? [mine] : [{ [k]: `!${me} && ${v}` }, mine];
  });
  const rc = (vis, extra) => ({ geometry: 'Geometry.mac', materials: [{ '*': 'Material.default' }], textures: ['Texture.mac'], part_visibility: vis, ...extra });
  const R = "query.get_equipped_item_name(0, 1) == '' || v.mainhand_map_or_photo", L = 'v.two_handed_map || (!query.item_is_charged && (v.offhand_map_or_photo || (variable.item_use_normalized > 0 && variable.item_use_normalized < 1.0)))';
  const face = [{ '*': false }, { head: true }, { hat: true }];
  // 頭の追加パーツは地図の顔アイコンにも出す
  const controllers = { format_version: '1.8.0', render_controllers: {
    'controller.render.mac.first_person': rc([{ '*': false }, { rightArm: R }, { rightSleeve: R }, { leftArm: L }, { leftSleeve: L }]),
    'controller.render.mac.third_person': rc([{ '*': true }]),
    'controller.render.mac.first_person_spectator': rc([{ '*': false }]),
    'controller.render.mac.third_person_spectator': rc(face, { materials: [{ '*': 'Material.spectator' }], color: { r: 1, g: 1, b: 1, a: .3 } }),
    'controller.render.mac.map': rc(face) } };
  return zip({ 'manifest.json': manifest(`${d.name}（4D）`, CREDIT, 'resources'), 'pack_icon.png': icon, 'entity/player.entity.json': J(e),
    'models/entity/mac_avatar.geo.json': J(geoNew(b, 'geometry.mac.avatar')), 'textures/entity/mac_avatar.png': await png(b.px, b.S, b.S),
    'render_controllers/mac.render_controllers.json': J(controllers), 'animations/mac.animation.json': J(motionAnim(b)) });
}
export async function blockbench(d, b, png) {
  return zip({ 'avatar.geo.json': J(geoNew(b, 'geometry.mac.avatar')), 'avatar.png': await png(b.px, b.S, b.S), 'avatar.animation.json': J(motionAnim(b)),
    'README.txt': `Blockbench で avatar.geo.json を開き、テクスチャに avatar.png を読み込んでください。\n${CREDIT}\n` });
}
