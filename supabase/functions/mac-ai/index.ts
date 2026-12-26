// MineAvatarCraft の AI 中継。Gemini のキーは Vault から取り出し、ブラウザには渡さない
import { SYSTEM, userText } from '../../../js/prompt.js';
import { readDesign } from '../../../js/json.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SRV = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ALLOW = [/^https:\/\/kaikomziu\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const PER_PERSON = 15;   // 1人（IP）あたりの1日の回数
const PER_SITE = 300;    // サイト全体の1日の回数。共用のキーを使い切らないため
const MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const DEADLINE = 135_000; // Edge Function の制限時間より手前でやめる
const SILENCE = 30_000;   // この間なにも届かなければ、次のモデルへ

async function rpc(fn: string, body: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(body),
    headers: { apikey: SRV, Authorization: `Bearer ${SRV}`, 'Content-Type': 'application/json' } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return t ? JSON.parse(t) : null;
}
// IP はそのまま残さず、秘密の値を混ぜたハッシュにする
async function hash(s: string) {
  const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(SRV), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, e.encode('mac:' + s)))].map(x => x.toString(16).padStart(2, '0')).join('');
}

// 少しずつ受け取る。無反応を早く見つけて、次のモデルに移るため
async function ask(model: string, key: string, body: string, end: number) {
  const t0 = Date.now(), ac = new AbortController(), r = { status: 0, text: '', first: 0, ms: 0, finish: '', usage: null as any };
  let timer = 0; const wait = () => { clearTimeout(timer); timer = setTimeout(() => ac.abort(), Math.max(0, Math.min(SILENCE, end - Date.now()))); };
  try {
    wait();
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
      { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body });
    if (!res.ok) { r.status = res.status; r.finish = (await res.text()).slice(0, 200); return r; }
    let buf = '';
    for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
      wait(); r.first ||= Date.now() - t0; buf += chunk;
      const lines = buf.split('\n'); buf = lines.pop()!;
      for (const l of lines) if (l.startsWith('data:')) {
        const j = JSON.parse(l.slice(5)), c = j.candidates?.[0];
        for (const p of c?.content?.parts || []) if (!p.thought) r.text += p.text || '';
        r.finish = c?.finishReason || r.finish; r.usage = j.usageMetadata?.totalTokenCount;
      }
    }
    r.status = 200;
  } catch (e) { r.finish = String(e).slice(0, 120); } finally { clearTimeout(timer); r.ms = Date.now() - t0; }
  return r;
}

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '', ok = ALLOW.some(r => r.test(origin));
  const h = { 'Access-Control-Allow-Origin': ok ? origin : 'https://kaikomziu.github.io', 'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json', Vary: 'Origin' };
  const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { headers: h });
  if (!ok || req.method !== 'POST') return out(403, { error: 'このサイトからは使えません' });

  let b: any;
  try { const t = await req.text(); if (t.length > 1_500_000) return out(413, { error: '送るデータが大きすぎます' }); b = JSON.parse(t); }
  catch { return out(400, { error: '不正なリクエスト' }); }
  const prompt = typeof b?.prompt === 'string' ? b.prompt.slice(0, 1500).trim() : '';
  if (!prompt) return out(400, { error: 'どんなアバターにするか書いてください' });
  const current = b.current && typeof b.current === 'object' ? b.current : null;
  if (current && JSON.stringify(current).length > 150_000) return out(413, { error: 'いまのアバターが大きすぎて送れません' });
  const image = b.image || null;
  if (image && !(typeof image === 'string' && /^\/9j\/[A-Za-z0-9+/=]+$/.test(image))) return out(400, { error: '参考画像を読めませんでした' });

  let use: any = null;
  const refund = () => use?.id && rpc('mac_srv_refund', { p_id: use.id }).catch(e => console.error(String(e)));
  try {
    const ip = req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    use = await rpc('mac_srv_use', { p_ip: await hash(ip), p_limit: PER_PERSON, p_total: PER_SITE });
    if (!use.ok) return out(429, { error: use.why === 'you' ? `AI は1人1日 ${PER_PERSON} 回までです。日本時間の0時に戻ります` : '今日はサイト全体の AI の回数を使い切りました。日本時間の0時に戻ります', left: 0 });

    const keys: string[] = (await rpc('mac_srv_keys', {})).sort(() => Math.random() - .5);
    const parts: any[] = [{ text: userText({ prompt, mode: b.mode === 'skin' ? 'skin' : '4d', current, hasImage: !!image, hasBase: !!b.hasBase }) }];
    if (image) parts.push({ inlineData: { mimeType: 'image/jpeg', data: image } });
    const payload = JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature: .8, maxOutputTokens: 32768, thinkingConfig: { thinkingBudget: 1024 } } });

    const end = Date.now() + DEADLINE; let blocked = false; const silent = new Set<string>();
    // 混雑(503)は数秒でおさまることが多いので、全滅しても間をあけて 4 周まで試す
    rounds: for (let round = 0; round < 4 && !blocked; round++) {
     if (round) await new Promise(r => setTimeout(r, 3000 * round));
     for (const model of MODELS) for (const key of keys) {
      if (silent.has(model)) break; // 無反応だったモデルは、この依頼ではもう待たない
      if (end - Date.now() < 15_000) break rounds;
      const g = await ask(model, key, payload, end);
      console.log('gemini', model, JSON.stringify({ ...g, text: g.text.length }));
      if (!g.status) silent.add(model);
      if (g.status !== 200) { if ([400, 404, 503, 0].includes(g.status)) break; continue; } // 0 = 反応なし。キーを変えても同じなので次のモデルへ
      if (!g.text) { blocked = true; break rounds; }
      const j = g.finish === 'STOP' ? readDesign(g.text) : null;
      if (j) return out(200, { text: JSON.stringify(j), left: use.left });
      console.error('bad json', model, g.finish, g.text.length); break;
     }
    }
    await refund();
    return out(502, { error: blocked ? 'AI がこの希望には答えられませんでした。言い方を変えてみてください' : 'AI が混み合っています。少し待ってからもう一度どうぞ', left: use.left + 1 });
  } catch (e) {
    console.error('mac-ai', String(e)); await refund();
    const late = (e as Error)?.name === 'TimeoutError';
    return out(late ? 504 : 500, { error: late ? '時間がかかりすぎたので止めました。希望を短くするか、もう一度ためしてください' : 'サーバーで問題が起きました。少し待ってからもう一度どうぞ' });
  }
});
