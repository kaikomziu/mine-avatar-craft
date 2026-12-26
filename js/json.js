// AI の返事から設計図を取り出す。数字の抜け・余分なカンマ・括弧の閉じ忘れなど、小さな崩れは直して読む
// 直せないときは null。中継（mac-ai）からも読み込む
export function readDesign(text) {
  const a = text.indexOf('{'), z = text.lastIndexOf('}');
  if (a < 0 || z < a) return null;
  const s = text.slice(a, z + 1);
  try { return JSON.parse(s); } catch { /* 下でゆるく読む */ }
  let j; try { j = loose(s); } catch { return null; }
  // 大きく崩れて中身がほとんど失われたものは使わない
  const d = j?.design || j;
  return Array.isArray(d?.paint) && d.paint.length >= 8 ? j : null;
}
function loose(s) {
  let i = 0;
  const ws = () => { while (/\s/.test(s[i] || '')) i++; };
  const string = () => {
    const b = i++;
    while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1;
    i++;
    try { return JSON.parse(s.slice(b, i)); } catch { return s.slice(b + 1, i - 1).replace(/[\u0000-\u001f\\]/g, ''); }
  };
  const value = depth => {
    if (depth > 40) throw new Error('深すぎる');
    ws(); const c = s[i];
    if (c === '"') return string();
    if (c === '{') {
      const o = {}; i++;
      for (;;) {
        ws(); if (i >= s.length || s[i] === ']') return o; // 閉じ忘れ
        if (s[i] === '}') { i++; return o; }
        if (s[i] !== '"') { i++; continue; }
        const k = string(); ws(); if (s[i] !== ':') continue;
        i++; ws(); if (s[i] === ',' || s[i] === '}') continue; // 値の抜け
        if (k !== '__proto__') o[k] = value(depth + 1); else value(depth + 1);
      }
    }
    if (c === '[') {
      const l = []; let hole = true; i++;
      for (;;) {
        ws(); if (i >= s.length || s[i] === '}') break; // 閉じ忘れ
        if (s[i] === ']') { i++; break; }
        if (s[i] === ',') { if (hole) l.push(null); hole = true; i++; continue; }
        l.push(value(depth + 1)); hole = false;
      }
      return l.some(v => v !== null && typeof v !== 'number') ? l.filter(v => v !== null) : l; // 数字の並びだけ、抜けた場所を残す
    }
    const m = /^[^\s,:{}[\]"]+/.exec(s.slice(i, i + 64)); if (!m) { i++; return null; }
    i += m[0].length; try { return JSON.parse(m[0]); } catch { return m[0]; }
  };
  return value(0);
}
