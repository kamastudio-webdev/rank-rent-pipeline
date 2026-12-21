// rr-stats: receives the stats snapshot that the "Collect dashboard stats" GitHub Action
// builds (Search Console + Twilio) and stores it in D1 for the sites dashboard.
// No shared secret: the Action proves who it is with a GitHub OIDC token, and only a run
// of kamastudio-webdev/rank-rent-pipeline on main is accepted.
// Route: POST /ingest  (Authorization: Bearer <GitHub OIDC JWT, audience rr-stats>)
// Bindings: DB (D1 rr-leads)

const ISSUER = 'https://token.actions.githubusercontent.com';
const AUDIENCE = 'rr-stats';
const REPO = 'kamastudio-webdev/rank-rent-pipeline';
const KEEP = 120; // snapshots kept (about a month at 4 a day)

const b64urlBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function verifyGithubToken(jwt) {
  const [h, p, sig] = (jwt || '').split('.');
  if (!sig) throw new Error('malformed token');
  const header = b64urlJson(h);
  const claims = b64urlJson(p);
  if (header.alg !== 'RS256') throw new Error('bad alg');
  const jwks = await fetch(`${ISSUER}/.well-known/jwks`, { cf: { cacheTtl: 3600 } }).then((r) => r.json());
  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('bad signature');
  const now = Date.now() / 1000;
  if (claims.iss !== ISSUER) throw new Error('bad issuer');
  if (claims.aud !== AUDIENCE) throw new Error('bad audience');
  if (!(claims.exp > now && claims.nbf <= now + 60)) throw new Error('expired');
  if (claims.repository !== REPO || claims.ref !== 'refs/heads/main') throw new Error('not this repo/main');
  return claims;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ingest' && request.method === 'POST') {
      try {
        await verifyGithubToken((request.headers.get('Authorization') || '').replace(/^Bearer /, ''));
      } catch (e) {
        return new Response(`unauthorized: ${e.message}`, { status: 401 });
      }
      const body = await request.text();
      if (body.length > 900_000) return new Response('too large', { status: 413 });
      JSON.parse(body); // reject anything that is not JSON
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS stats_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT DEFAULT (datetime(\'now\')), body TEXT)').run();
      await env.DB.prepare('INSERT INTO stats_snapshots (body) VALUES (?)').bind(body).run();
      await env.DB.prepare('DELETE FROM stats_snapshots WHERE id NOT IN (SELECT id FROM stats_snapshots ORDER BY id DESC LIMIT ?)').bind(KEEP).run();
      return new Response('stored');
    }
    return new Response('rr-stats', { status: 404 });
  },
};
