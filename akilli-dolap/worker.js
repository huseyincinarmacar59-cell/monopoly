// Akıllı Dolap yapay zekâ sunucusu (Cloudflare Worker)
// Kullanıcılar anahtar girmez: Groq anahtarı burada gizli durur.
// Sadece Firebase'e giriş yapmış Akıllı Dolap kullanıcıları çağırabilir.
//
// Ayarlar (Worker > Settings > Variables and Secrets):
//   GROQ_KEY          (Secret)  Groq API anahtarı
//   FIREBASE_PROJECT  (Text)    akilli-dolap-a4877
//   ALLOWED_ORIGIN    (Text)    https://huseyincinarmacar59-cell.github.io

const MODELS = ['qwen/qwen3.6-27b', 'meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-128e-instruct'];
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache = { keys: null, until: 0 };

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Expose-Headers': 'retry-after',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return json({ error: { message: 'Sadece POST' } }, 405, cors);

    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const uid = await verifyFirebase(token, env.FIREBASE_PROJECT).catch(() => null);
    if (!uid) return json({ error: { message: 'Giriş gerekli' } }, 401, cors);

    let body;
    try { body = await req.json(); } catch { return json({ error: { message: 'Bozuk istek' } }, 400, cors); }
    if (!Array.isArray(body.messages)) return json({ error: { message: 'messages yok' } }, 400, cors);
    if (JSON.stringify(body.messages).length > 6_000_000) return json({ error: { message: 'İstek çok büyük' } }, 413, cors);

    let last = null;
    for (const model of MODELS) {
      for (const fmt of [true, false]) {
        const payload = { model, messages: body.messages, temperature: 0.2 };
        if (fmt) { payload.response_format = { type: 'json_object' }; payload.reasoning_format = 'hidden'; }
        const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.GROQ_KEY },
          body: JSON.stringify(payload),
        });
        if (r.ok) return new Response(r.body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
        last = r;
        if (r.status === 400 && fmt) continue;   // bu model JSON modunu desteklemiyor, sade dene
        if (r.status === 429) {                   // kota: bekleme süresini istemciye ilet
          const h = { ...cors, 'Content-Type': 'application/json' };
          const ra = r.headers.get('retry-after'); if (ra) h['retry-after'] = ra;
          return new Response(await r.text(), { status: 429, headers: h });
        }
        break;                                    // başka hata: sıradaki modele geç
      }
    }
    return new Response(last ? await last.text() : '{"error":{"message":"Model yok"}}', { status: last ? last.status : 502, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};

function json(o, status, headers) {
  return new Response(JSON.stringify(o), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function verifyFirebase(token, project) {
  const [h, p, sig] = token.split('.');
  if (!h || !p || !sig) return null;
  const head = JSON.parse(new TextDecoder().decode(b64u(h)));
  const claims = JSON.parse(new TextDecoder().decode(b64u(p)));
  const now = Math.floor(Date.now() / 1000);
  if (head.alg !== 'RS256') return null;
  if (claims.aud !== project || claims.iss !== 'https://securetoken.google.com/' + project) return null;
  if (!claims.sub || claims.exp < now || claims.iat > now + 300) return null;
  if (!jwksCache.keys || jwksCache.until < Date.now()) {
    const r = await fetch(JWKS_URL);
    jwksCache = { keys: (await r.json()).keys, until: Date.now() + 3600_000 };
  }
  const jwk = jwksCache.keys.find(k => k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(sig), new TextEncoder().encode(h + '.' + p));
  return ok ? claims.sub : null;
}
