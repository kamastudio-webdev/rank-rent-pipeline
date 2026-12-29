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

// Returns the audio bytes, or null when they can't be fetched. The address is built here, never taken
// from the request, so the key only ever goes to Twilio.
async function fetchRecording(env, sid, ext, tries = 4) {
  if (!sid || !env.HUB_KEY) return null;
  try {
    const row = await env.DB.prepare("SELECT iv, data FROM hub_secrets WHERE name='twilio'").first();
    if (!row) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(row.iv) }, await aesKey(env), fromB64(row.data));
    const { account, key, secret } = JSON.parse(new TextDecoder().decode(plain));
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise((r) => setTimeout(r, 2000)); // the file can lag the callback by a moment
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Recordings/${sid}.${ext}`, {
        headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}` },
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (!res?.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length && bytes.length < MAX_BYTES) return bytes;
    }
  } catch (e) {
    console.error('recording fetch failed', e.message);
  }
  return null;
}

// The MP3 as base64, or ''.
export async function recordingMp3(env, sid) {
  const bytes = await fetchRecording(env, sid, 'mp3');
  return bytes ? toB64(bytes) : '';
}

// Robocallers leave a few seconds of pure silence (loudest sample around -60 dB). Speech, even quiet
// speech, peaks far above -50 dB. Anything that isn't a readable 16-bit WAV counts as not silent.
const SILENT_PEAK = 32768 * 10 ** (-50 / 20);
export function isSilentWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return false;
  let pcm16 = false;
  for (let o = 12; o + 8 <= bytes.length;) {
    const size = v.getUint32(o + 4, true);
    if (tag(o) === 'fmt ') pcm16 = v.getUint16(o + 8, true) === 1 && v.getUint16(o + 22, true) === 16;
    if (tag(o) === 'data') {
      const end = Math.min(o + 8 + size, bytes.length);
      if (!pcm16 || end - o < 8 + 8000) return false;
      for (let i = o + 8; i + 1 < end; i += 2) if (Math.abs(v.getInt16(i, true)) > SILENT_PEAK) return false;
      return true;
    }
    o += 8 + size + (size % 2);
  }
  return false;
}

// Call this once the MP3 has arrived, so the file is known to be ready and one try is enough.
// Only short recordings are checked. If the check can't run, the voicemail is emailed as usual.
export async function isSilentRecording(env, sid, duration) {
  if (duration > 10) return false;
  const bytes = await fetchRecording(env, sid, 'wav', 1);
  return !!bytes && isSilentWav(bytes);
}
