// AI とのやりとり。返事は必ず model.clean() を通してから使う
import { SYSTEM, userText } from './prompt.js';
import { CONFIG } from './config.js';
import { clean, build } from './model.js';

export function parse(text) {
  const a = text.indexOf('{'), z = text.lastIndexOf('}');
  if (a < 0 || z < a) throw new Error('AI の返事に設計図がありませんでした');
  let j; try { j = JSON.parse(text.slice(a, z + 1)); } catch { throw new Error('設計図が途中で切れているか、形がくずれています。もう一度ためしてください'); }
  const design = clean(j.design || j);
  if (!design.paint.length && !design.extras.length) throw new Error('設計図が空でした。希望をもう少しくわしく書いてください');
  build(design); // 組み立てられることを先に確かめる
  return { reply: String(j.reply || '作りました').slice(0, 400), design };
}
export const fullPrompt = req => `${SYSTEM}\n\n---\n${userText(req)}`;

export async function generate(req, key, signal) {
  if (!key && CONFIG.endpoint) {
    const r = await fetch(CONFIG.endpoint, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || `サーバーのエラー (${r.status})`);
    return { ...parse(j.text), left: j.left };
  }
  if (!key) throw Object.assign(new Error('AI で作るには Gemini の API キーが必要です'), { needKey: true });
  const parts = [{ text: userText({ ...req, hasImage: !!req.image }) }];
  if (req.image) parts.push({ inlineData: { mimeType: 'image/jpeg', data: req.image } });
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: .8, maxOutputTokens: 32768, thinkingConfig: { thinkingBudget: 1024 } } });
  let last;
  for (const model of CONFIG.models) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body });
    if (r.ok) {
      const c = (await r.json()).candidates?.[0], text = (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      if (!text) throw new Error('AI がこの希望には答えられませんでした。言い方を変えてみてください');
      return parse(text);
    }
    if ([400, 401, 403].includes(r.status)) throw Object.assign(new Error('API キーが正しくないか、使えない設定になっています'), { needKey: true });
    last = r.status === 429 ? 'このキーの無料枠を使い切ったか、混み合っています。少し待ってください' : `AI のエラー (${r.status})。少し待ってからためしてください`;
  }
  throw new Error(last);
}
