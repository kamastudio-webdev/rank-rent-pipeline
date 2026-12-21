import { createSign } from 'node:crypto';
import { req, need } from './http.mjs';

const SCOPES = 'https://www.googleapis.com/auth/siteverification https://www.googleapis.com/auth/webmasters';
let cached;

// Service-account access token via signed JWT (no extra libraries).
export async function token() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.value;
  const sa = JSON.parse(need('GOOGLE_SERVICE_ACCOUNT_JSON'));
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: SCOPES, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await req('https://oauth2.googleapis.com/token', {
    method: 'POST',
    form: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` },
  });
  cached = { value: r.access_token, exp: Date.now() + r.expires_in * 1000 };
  return cached.value;
}

export const serviceEmail = () => JSON.parse(need('GOOGLE_SERVICE_ACCOUNT_JSON')).client_email;
const auth = async () => ({ Authorization: `Bearer ${await token()}` });
const SV = 'https://www.googleapis.com/siteVerification/v1';

export const listVerified = async () => req(`${SV}/webResource`, { headers: await auth() });

// Step 1: TXT token to put in DNS.
export async function dnsToken(domain) {
  const r = await req(`${SV}/token`, {
    method: 'POST',
    headers: await auth(),
    body: { site: { type: 'INET_DOMAIN', identifier: domain }, verificationMethod: 'DNS_TXT' },
  });
  return r.token;
}

// Step 2: verify as the service account, then add the owner's Google account as a co-owner.
export async function verify(domain, ownerEmail) {
  const site = { type: 'INET_DOMAIN', identifier: domain };
  const r = await req(`${SV}/webResource?verificationMethod=DNS_TXT`, { method: 'POST', headers: await auth(), body: { site } });
  if (ownerEmail && !(r.owners || []).includes(ownerEmail)) {
    await req(`${SV}/webResource/${encodeURIComponent(r.id)}`, {
      method: 'PUT', headers: await auth(), body: { site, owners: [...(r.owners || []), ownerEmail] },
    });
  }
  return 'verified';
}

const WM = 'https://www.googleapis.com/webmasters/v3';
export async function addProperty(domain) {
  const site = encodeURIComponent(`sc-domain:${domain}`);
  return req(`${WM}/sites/${site}`, { method: 'PUT', headers: await auth() });
}
export async function submitSitemap(domain) {
  const site = encodeURIComponent(`sc-domain:${domain}`);
  const feed = encodeURIComponent(`https://${domain}/sitemap-index.xml`);
  return req(`${WM}/sites/${site}/sitemaps/${feed}`, { method: 'PUT', headers: await auth() });
}
export async function listSites() {
  return (await req(`${WM}/sites`, { headers: await auth() })).siteEntry || [];
}
export async function listSitemaps(domain) {
  const site = encodeURIComponent(`sc-domain:${domain}`);
  return (await req(`${WM}/sites/${site}/sitemaps`, { headers: await auth() })).sitemap || [];
}
