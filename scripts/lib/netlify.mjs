import { req, need } from './http.mjs';

const BASE = 'https://api.netlify.com/api/v1';
const auth = () => ({ Authorization: `Bearer ${need('NETLIFY_AUTH_TOKEN')}` });

export const me = () => req(`${BASE}/user`, { headers: auth() });
export const accounts = () => req(`${BASE}/accounts`, { headers: auth() });

export async function findSite(name) {
  const r = await req(`${BASE}/sites?name=${encodeURIComponent(name)}&filter=all`, { headers: auth() });
  return r.find((s) => s.name === name) || null;
}

// Create (or reuse) a site with the custom domain attached.
export async function ensureSite(name, domain, accountSlug) {
  const found = await findSite(name);
  if (found) return found;
  const path = accountSlug ? `${BASE}/${accountSlug}/sites` : `${BASE}/sites`;
  return req(path, { method: 'POST', headers: auth(), body: { name, custom_domain: domain, domain_aliases: [`www.${domain}`] } });
}

// Deploy a zip of the built site.
export async function deployZip(siteId, zipBuffer) {
  return req(`${BASE}/sites/${siteId}/deploys`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/zip' },
    raw: zipBuffer,
  });
}

export const provisionSsl = (siteId) => req(`${BASE}/sites/${siteId}/ssl`, { method: 'POST', headers: auth() });

// New sites inherit the team's "Team login for all projects" visitor access. Rank-and-rent
// sites must be public, so keep the login only on deploy previews.
export const makePublic = (siteId) =>
  req(`${BASE}/sites/${siteId}`, { method: 'PATCH', headers: auth(), body: { sso_login: true, sso_login_context: 'non_production' } });
