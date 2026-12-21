import { req, need } from './http.mjs';

const BASE = 'https://api.cloudflare.com/client/v4';
const auth = () => ({ Authorization: `Bearer ${need('CLOUDFLARE_API_TOKEN')}` });
const acct = () => need('CLOUDFLARE_ACCOUNT_ID');

export const verifyToken = () => req(`${BASE}/user/tokens/verify`, { headers: auth() });

export async function findZone(domain) {
  const r = await req(`${BASE}/zones?name=${domain}&account.id=${acct()}`, { headers: auth() });
  return r.result[0] || null;
}

// Create the zone (or return the existing one). Result includes name_servers to set at Porkbun.
export async function ensureZone(domain) {
  const found = await findZone(domain);
  if (found) return found;
  const r = await req(`${BASE}/zones`, { method: 'POST', headers: auth(), body: { name: domain, account: { id: acct() }, type: 'full' } });
  return r.result;
}

export async function upsertRecord(zoneId, { type, name, content, proxied = false, ttl = 1 }) {
  const list = await req(`${BASE}/zones/${zoneId}/dns_records?type=${type}&name=${name}`, { headers: auth() });
  const existing = list.result.find((x) => type !== 'TXT' || x.content === content);
  const body = { type, name, content, proxied, ttl };
  if (existing) return (await req(`${BASE}/zones/${zoneId}/dns_records/${existing.id}`, { method: 'PUT', headers: auth(), body })).result;
  return (await req(`${BASE}/zones/${zoneId}/dns_records`, { method: 'POST', headers: auth(), body })).result;
}

// Point apex + www at Netlify (Netlify's documented load balancer IP for apex A records).
export async function pointToNetlify(zoneId, domain, netlifySubdomain) {
  await upsertRecord(zoneId, { type: 'A', name: domain, content: '75.2.60.5' });
  await upsertRecord(zoneId, { type: 'CNAME', name: `www.${domain}`, content: `${netlifySubdomain}.netlify.app` });
}

// Web Analytics (RUM) site. Returns { site_tag, snippet }.
export async function ensureAnalytics(domain) {
  const list = await req(`${BASE}/accounts/${acct()}/rum/site_info/list?per_page=100`, { headers: auth() });
  const hit = (list.result || []).find((s) => s.host === domain);
  if (hit) return hit;
  const r = await req(`${BASE}/accounts/${acct()}/rum/site_info`, { method: 'POST', headers: auth(), body: { host: domain, auto_install: false } });
  return r.result;
}
