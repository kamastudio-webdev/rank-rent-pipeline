import { randomUUID } from 'node:crypto';
import { req, need } from './http.mjs';

const BASE = 'https://api.porkbun.com/api/json/v3';
const auth = () => ({ 'X-API-Key': need('PORKBUN_API_KEY'), 'X-Secret-API-Key': need('PORKBUN_SECRET_KEY') });

export const ping = () => req(`${BASE}/ping`, { method: 'POST', headers: auth(), body: {} });

// Availability and price for one domain. Returns { available, priceCents, renewCents, raw }.
export async function check(domain) {
  const r = await req(`${BASE}/domain/checkDomain/${domain}`, { method: 'POST', headers: auth(), body: {} });
  const x = r.response || {};
  const toCents = (v) => (v === undefined || v === null ? null : Math.round(Number(v) * 100));
  return {
    domain,
    available: x.avail === 'yes' || x.avail === true,
    premium: x.premium === 'yes' || x.premium === true,
    priceCents: toCents(x.price),
    renewCents: toCents(x.additional?.renewal?.price),
    raw: x,
  };
}

// Register. dryRun=true validates and previews without charging.
export async function register(domain, costCents, { dryRun = false } = {}) {
  return req(`${BASE}/domain/create/${domain}`, {
    method: 'POST',
    headers: { ...auth(), 'Idempotency-Key': randomUUID() },
    body: { cost: costCents, agreeToTerms: 'yes', whoisPrivacy: true, dryRun },
  });
}

export const updateNs = (domain, ns) =>
  req(`${BASE}/domain/updateNs/${domain}`, { method: 'POST', headers: auth(), body: { ns } });
