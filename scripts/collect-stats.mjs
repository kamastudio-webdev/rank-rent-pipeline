// Builds the stats snapshot for the sites dashboard and sends it to the rr-stats Worker.
// Read-only: Search Console (service account) and Twilio call logs. Spends nothing, changes nothing.
// Runs from .github/workflows/stats.yml every 6 hours and whenever a site file changes on main.
// Traffic (Cloudflare Web Analytics) and form/voicemail leads (D1) are read live by the dashboard.
import { readdir, readFile } from 'node:fs/promises';
import { req } from './lib/http.mjs';
import * as google from './lib/google.mjs';

const INGEST = process.env.STATS_INGEST_URL || 'https://rr-stats.matthewwoodring129.workers.dev/ingest';
const DOMAIN_YEAR_USD = 11.81; // Porkbun .com renewal
const NUMBER_MONTH_USD = 1.15; // Twilio local number

const day = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5);

async function safe(fn) {
  try { return await fn(); } catch (e) { return { error: e.message.slice(0, 300) }; }
}

// --- Search Console ---------------------------------------------------------
const WM = 'https://www.googleapis.com/webmasters/v3';
const auth = async () => ({ Authorization: `Bearer ${await google.token()}` });

async function gscQuery(domain, body) {
  const site = encodeURIComponent(`sc-domain:${domain}`);
  const r = await req(`${WM}/sites/${site}/searchAnalytics/query`, { method: 'POST', headers: await auth(), body });
  return r.rows || [];
}

async function searchConsole(domain) {
  // Search Console data lags 2-3 days; use the last 28 days that have data.
  const start = day(daysAgo(30));
  const end = day(daysAgo(2));
  const prevStart = day(daysAgo(58));
  const prevEnd = day(daysAgo(31));
  const [daily, queries, pages, prev] = await Promise.all([
    gscQuery(domain, { startDate: start, endDate: end, dimensions: ['date'], rowLimit: 100 }),
    gscQuery(domain, { startDate: start, endDate: end, dimensions: ['query'], rowLimit: 15 }),
    gscQuery(domain, { startDate: start, endDate: end, dimensions: ['page'], rowLimit: 5 }),
    gscQuery(domain, { startDate: prevStart, endDate: prevEnd, rowLimit: 1 }),
  ]);
  const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const impressions = sum(daily, 'impressions');
  const clicks = sum(daily, 'clicks');
  const position = impressions ? daily.reduce((a, r) => a + r.position * r.impressions, 0) / impressions : null;
  const round = (n, p = 1) => (n == null ? null : Math.round(n * 10 ** p) / 10 ** p);
  return {
    range: { start, end },
    totals: { clicks, impressions, ctr: impressions ? round((clicks / impressions) * 100, 2) : 0, position: round(position) },
    previous: prev[0] ? { clicks: prev[0].clicks, impressions: prev[0].impressions, position: round(prev[0].position) } : { clicks: 0, impressions: 0, position: null },
    daily: daily.map((r) => ({ date: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: round(r.position) })),
    queries: queries.map((r) => ({ query: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: round(r.position) })),
    pages: pages.map((r) => ({ page: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: round(r.position) })),
  };
}

async function sitemaps(domain) {
  const site = encodeURIComponent(`sc-domain:${domain}`);
  const r = await req(`${WM}/sites/${site}/sitemaps`, { headers: await auth() });
  return (r.sitemap || []).map((s) => ({
    path: s.path, lastDownloaded: s.lastDownloaded || null, errors: Number(s.errors || 0), warnings: Number(s.warnings || 0),
    submitted: (s.contents || []).reduce((a, c) => a + Number(c.submitted || 0), 0),
  }));
}

async function homeIndex(domain) {
  const r = await req('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
    method: 'POST', headers: await auth(), body: { inspectionUrl: `https://${domain}/`, siteUrl: `sc-domain:${domain}` },
  });
  const i = r.inspectionResult?.indexStatusResult || {};
  return { verdict: i.verdict || null, coverage: i.coverageState || null, lastCrawl: i.lastCrawlTime || null };
}

// --- Twilio -----------------------------------------------------------------
const twAuth = () => 'Basic ' + Buffer.from(`${process.env.TWILIO_API_KEY_SID}:${process.env.TWILIO_API_KEY_SECRET}`).toString('base64');
async function twilioCalls(phone) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  if (!sid || !phone) return { error: 'no Twilio account or number' };
  const q = new URLSearchParams({ To: phone, 'StartTime>': day(daysAgo(91)), PageSize: '1000' });
  const r = await req(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json?${q}`, { headers: { Authorization: twAuth() } });
  const calls = (r.calls || []).filter((c) => c.direction === 'inbound');
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const pick = (since) => {
    const list = calls.filter((c) => new Date(c.start_time || c.date_created) >= since);
    return {
      count: list.length,
      completed: list.filter((c) => c.status === 'completed').length,
      missed: list.filter((c) => ['no-answer', 'busy', 'failed', 'canceled'].includes(c.status)).length,
      minutes: Math.round(list.reduce((a, c) => a + Number(c.duration || 0), 0) / 6) / 10,
      cost: Math.round(list.reduce((a, c) => a + Math.abs(Number(c.price || 0)), 0) * 100) / 100,
      uniqueCallers: new Set(list.map((c) => c.from)).size,
    };
  };
  const last = calls[0];
  return {
    last30: pick(daysAgo(30)),
    last90: pick(daysAgo(90)),
    thisMonth: pick(monthStart),
    lastCallAt: last ? new Date(last.start_time || last.date_created).toISOString() : null,
    daily: Object.entries(calls.filter((c) => new Date(c.start_time || c.date_created) >= daysAgo(30)).reduce((m, c) => {
      const d = day(new Date(c.start_time || c.date_created)); m[d] = (m[d] || 0) + 1; return m;
    }, {})).map(([date, count]) => ({ date, count })),
  };
}

// --- Main -------------------------------------------------------------------
const files = (await readdir('sites')).filter((f) => f.endsWith('.json') && !f.startsWith('_'));
const sites = [];
for (const f of files) {
  const s = JSON.parse(await readFile(`sites/${f}`, 'utf8'));
  if (!s.domain) continue;
  const [gsc, maps, index, calls] = await Promise.all([
    safe(() => searchConsole(s.domain)),
    safe(() => sitemaps(s.domain)),
    safe(() => homeIndex(s.domain)),
    safe(() => twilioCalls(s.phone)),
  ]);
  const callCost = calls.thisMonth?.cost || 0;
  sites.push({
    slug: s.slug, domain: s.domain, brand: s.brand, niche: s.niche, city: s.city, state: s.state,
    phone: s.phone || null, phoneDisplay: s.phoneDisplay || null, theme: s.theme || null,
    services: (s.services || []).map((x) => x.name).slice(0, 6),
    rent: s.rent || null, // optional {status, renter, monthlyUsd, since} in the site file
    gsc, sitemaps: maps, homeIndex: index, calls,
    costs: {
      domainMonthly: Math.round(((s.costs?.domainYearUsd ?? DOMAIN_YEAR_USD) / 12) * 100) / 100,
      numberMonthly: s.phone ? NUMBER_MONTH_USD : 0,
      callsThisMonth: callCost,
    },
  });
  console.log(`${s.domain}: gsc ${gsc.error ? 'ERR ' + gsc.error : gsc.totals.impressions + ' impressions'}, calls ${calls.error ? 'ERR ' + calls.error : calls.last30.count}`);
}

const snapshot = { generatedAt: new Date().toISOString(), commit: process.env.GITHUB_SHA || null, sites };

// Prove to rr-stats that this is the repo's own Action (GitHub OIDC), then send.
const { ACTIONS_ID_TOKEN_REQUEST_URL: tokUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: tokTok } = process.env;
if (!tokUrl) { console.log(JSON.stringify(snapshot, null, 2).slice(0, 4000)); throw new Error('No OIDC token (run inside GitHub Actions with id-token: write)'); }
const { value: oidc } = await req(`${tokUrl}&audience=rr-stats`, { headers: { Authorization: `bearer ${tokTok}` } });
const res = await fetch(INGEST, { method: 'POST', headers: { Authorization: `Bearer ${oidc}`, 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot) });
console.log(`ingest: HTTP ${res.status} ${await res.text()}`);
if (!res.ok) process.exit(1);
