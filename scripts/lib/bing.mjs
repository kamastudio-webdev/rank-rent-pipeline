import { req, need, sleep } from './http.mjs';
import * as cf from './cloudflare.mjs';

// Bing Webmaster Tools JSON API. The key travels in the query string, so never log these URLs
// (http.mjs leaves the query out of its error messages).
const url = (method) => `https://ssl.bing.com/webmaster/api.svc/json/${method}?apikey=${encodeURIComponent(need('BING_WEBMASTER_API_KEY'))}`;
const post = async (method, body) => (await req(url(method), { method: 'POST', body }))?.d;
const get = async (method, params = {}) => (await req(`${url(method)}${Object.entries(params).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('')}`))?.d;

const siteUrl = (domain) => `https://${domain}/`;
const host = (u) => new URL(u).host.replace(/^www\./, '');

export const listSites = async () => (await get('GetUserSites')) || [];
export const addSite = (domain) => post('AddSite', { siteUrl: siteUrl(domain) });
export const submitSitemap = (domain) => post('SubmitFeed', { siteUrl: siteUrl(domain), feedUrl: `https://${domain}/sitemap-index.xml` });
export const listFeeds = (domain) => get('GetFeeds', { siteUrl: siteUrl(domain) });
export const findSite = (sites, domain) => sites.find((s) => host(s.Url) === domain);

// Bing proves ownership with a CNAME: <code>.<domain> -> verify.bing.com
export async function addVerificationRecord(domain, site) {
  const zone = await cf.findZone(domain);
  if (!zone) throw new Error('no Cloudflare zone');
  const code = site.DnsVerificationCode;
  if (!code) throw new Error('Bing gave no DNS verification code');
  const name = code.endsWith(`.${domain}`) ? code : `${code}.${domain}`;
  await cf.upsertRecord(zone.id, { type: 'CNAME', name, content: 'verify.bing.com' });
}

export async function verify(domain, tries = 5) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { if (await post('VerifySite', { siteUrl: siteUrl(domain) })) return 'verified'; } catch (e) { last = e; }
    if (i < tries - 1) await sleep(15000);
  }
  throw last || new Error('Bing could not see the verification record yet');
}
