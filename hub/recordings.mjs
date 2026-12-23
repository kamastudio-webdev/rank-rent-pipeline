// Fetches voicemail audio from Twilio so it can be attached to the lead email.
// Twilio needs a sign-in to play recordings. Its key arrives once from the repo's own GitHub Action
// (proved by a GitHub OIDC token, main branch only) and is kept in D1 encrypted with the HUB_KEY secret.

const ISSUER = 'https://token.actions.githubusercontent.com';
const REPO = 'kamastudio-webdev/rank-rent-pipeline';
const MAX_BYTES = 15e6;

const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const aesKey = (env) => crypto.subtle.importKey('raw', fromB64(env.HUB_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function checkGithubToken(jwt) {
  const [h, p, sig] = jwt.split('.');
  if (!sig) throw new Error('malformed token');
  const [header, claims] = [h, p].map((x) => JSON.parse(new TextDecoder().decode(fromB64(x))));
  if (header.alg !== 'RS256') throw new Error('bad alg');
  const { keys } = await fetch(`${ISSUER}/.well-known/jwks`).then((r) => r.json());
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64(sig), new TextEncoder().encode(`${h}.${p}`)))) throw new Error('bad signature');
  const now = Date.now() / 1000;
  if (claims.iss !== ISSUER || claims.aud !== 'rr-hub') throw new Error('bad issuer or audience');
  if (!(claims.exp > now && claims.nbf <= now + 60)) throw new Error('expired');
  if (claims.repository !== REPO || claims.ref !== 'refs/heads/main') throw new Error('not this repo/main');
}

// POST /twilio-key  {account, key, secret}
export async function saveTwilioKey(request, env) {
  try {
    await checkGithubToken((request.headers.get('Authorization') || '').replace(/^Bearer /, ''));
  } catch (e) {
    return new Response(`unauthorized: ${e.message}`, { status: 401 });
  }
  const { account, key, secret } = await request.json();
  if (!/^AC[0-9a-f]{32}$/.test(account) || !/^SK[0-9a-f]{32}$/.test(key) || !secret) return new Response('bad key', { status: 400 });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), new TextEncoder().encode(JSON.stringify({ account, key, secret })));
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS hub_secrets (name TEXT PRIMARY KEY, iv TEXT, data TEXT)').run();
  await env.DB.prepare('INSERT OR REPLACE INTO hub_secrets (name, iv, data) VALUES (?,?,?)').bind('twilio', toB64(iv), toB64(new Uint8Array(data))).run();
  return new Response('stored');
}

export const recordingSid = (s) => (String(s || '').match(/\bRE[0-9a-f]{32}\b/) || [''])[0];

// Returns the MP3 as base64, or '' when it can't be fetched. The address is built here, never taken
// from the request, so the key only ever goes to Twilio.
export async function recordingMp3(env, sid) {
  if (!sid || !env.HUB_KEY) return '';
  try {
    const row = await env.DB.prepare("SELECT iv, data FROM hub_secrets WHERE name='twilio'").first();
    if (!row) return '';
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(row.iv) }, await aesKey(env), fromB64(row.data));
    const { account, key, secret } = JSON.parse(new TextDecoder().decode(plain));
    for (let i = 0; i < 4; i++) {
      if (i) await new Promise((r) => setTimeout(r, 2000)); // the file can lag the callback by a moment
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Recordings/${sid}.mp3`, {
        headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}` },
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (!res?.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length && bytes.length < MAX_BYTES) return toB64(bytes);
    }
  } catch (e) {
    console.error('recording fetch failed', e.message);
  }
  return '';
}
