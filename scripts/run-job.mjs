// Runs one job file from jobs/ and writes results/<same name>.json.
// Jobs are committed to the repo; GitHub Actions runs them with the repo secrets.
// Spending jobs refuse to run unless the job carries "approved": true and a max spend.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { execSync } from 'node:child_process';
import { req, need } from './lib/http.mjs';
import * as porkbun from './lib/porkbun.mjs';
import * as cf from './lib/cloudflare.mjs';
import * as netlify from './lib/netlify.mjs';
import * as twilio from './lib/twilio.mjs';
import * as google from './lib/google.mjs';
import * as bing from './lib/bing.mjs';
import * as indexnow from './lib/indexnow.mjs';
import { checkContent, checkBuild } from './check-sites.mjs';

const file = process.argv[2];
if (!file) throw new Error('usage: node scripts/run-job.mjs jobs/<name>.json');
const job = JSON.parse(await readFile(file, 'utf8'));

async function step(name, fn) {
  try {
    return { name, ok: true, result: await fn() };
  } catch (e) {
    return { name, ok: false, error: e.message };
  }
}

const handlers = {
  // Builds and publishes sites: Netlify site + custom domain, Cloudflare DNS, analytics,
  // Search Console verification and sitemap. Spends nothing.
  // Refuses sites whose local content or built pages fail scripts/check-sites.mjs.
  // "resubmitSitemaps": true tells Google again; "indexNow": true tells Bing which pages changed.
  async 'deploy-sites'(job) {
    const steps = [];
    const accountSlug = job.netlifyAccount;
    for (const slug of job.sites) {
      const path = `sites/${slug}.json`;
      const s = JSON.parse(await readFile(path, 'utf8'));
      const d = s.domain;
      const content = await step(`${d}: content check`, async () => {
        const problems = checkContent([slug]);
        if (problems.length) throw new Error(problems.join('; '));
        return 'ok';
      });
      steps.push(content);
      if (!content.ok) continue;
      const zone = await cf.findZone(d);
      if (!zone) { steps.push({ name: `${d}: zone`, ok: false, error: 'no Cloudflare zone' }); continue; }

      steps.push(await step(`${d}: analytics`, async () => {
        if (s.analyticsToken) return true;
        if (job.analytics === false) return 'skipped: Web Analytics allows 10 sites per account';
        const a = await cf.ensureAnalytics(d);
        if (a.site_token && s.analyticsToken !== a.site_token) {
          s.analyticsToken = a.site_token;
          await writeFile(path, JSON.stringify(s, null, 2) + '\n');
        }
        return Boolean(s.analyticsToken);
      }));

      const built = await step(`${d}: build`, async () => {
        execSync(`npx astro build --outDir ../build/${slug}`, { cwd: 'site', env: { ...process.env, SITE: slug }, stdio: 'inherit' });
        const problems = checkBuild(slug);
        if (problems.length) throw new Error(problems.slice(0, 10).join('; '));
        execSync(`rm -f ../${slug}.zip && zip -qr ../${slug}.zip .`, { cwd: `build/${slug}` });
        return 'ok';
      });
      steps.push(built);
      if (!built.ok) continue;

      let site;
      const made = await step(`${d}: netlify site`, async () => {
        site = await netlify.ensureSite(`rr-${slug}`, d, accountSlug);
        return site.name;
      });
      steps.push(made);
      if (!made.ok) continue;

      steps.push(await step(`${d}: public access`, async () => {
        const r = await netlify.makePublic(site.id);
        return r.sso_login_context || 'ok';
      }));
      steps.push(await step(`${d}: dns to netlify`, async () => { await cf.pointToNetlify(zone.id, d, site.name); return 'ok'; }));
      steps.push(await step(`${d}: deploy`, async () => {
        const r = await netlify.deployZip(site.id, await readFile(`build/${slug}.zip`));
        return { state: r.state, url: site.ssl_url || site.url };
      }));
      steps.push(await step(`${d}: ssl`, async () => {
        try { await netlify.provisionSsl(site.id); return 'requested'; }
        catch (e) { if (/certificate parameter/.test(e.message)) return 'already has a certificate'; throw e; }
      }));

      if (job.searchConsole !== false) {
        steps.push(await step(`${d}: search console`, async () => {
          const token = await google.dnsToken(d);
          await cf.upsertRecord(zone.id, { type: 'TXT', name: d, content: token });
          let last;
          for (let i = 0; i < 6; i++) {
            await new Promise((r) => setTimeout(r, 10000));
            try { await google.verify(d, process.env.GOOGLE_OWNER_EMAIL); last = null; break; } catch (e) { last = e; }
          }
          if (last) throw last;
          await google.addProperty(d);
          await google.submitSitemap(d);
          return 'verified, property added, sitemap submitted';
        }));
      } else if (job.resubmitSitemaps) {
        steps.push(await step(`${d}: sitemap to Google`, async () => { await google.submitSitemap(d); return 'submitted'; }));
      }
      if (job.indexNow) steps.push(await step(`${d}: IndexNow`, () => indexnow.submit(d)));
    }
    return steps;
  },

  // Read-only: proves every key works and previews prices/numbers. Spends nothing.
  async dryrun(job) {
    const steps = [];
    steps.push(await step('porkbun: keys work', async () => (await porkbun.ping()).status));
    for (const d of job.domains || []) {
      steps.push(await step(`porkbun: price ${d}`, async () => {
        const c = await porkbun.check(d);
        return { available: c.available, premium: c.premium, price: c.priceCents / 100, renewal: c.renewCents / 100 };
      }));
    }
    steps.push(await step('cloudflare: token valid', async () => (await cf.verifyToken()).result.status));
    steps.push(await step('netlify: token valid', async () => {
      const a = await netlify.accounts();
      return a.map((x) => ({ slug: x.slug, name: x.name, type: x.type_name }));
    }));
    steps.push(await step('twilio: balance', async () => {
      const b = await twilio.balance();
      return `${b.balance} ${b.currency}`;
    }));
    for (const ac of job.areaCodes || []) {
      steps.push(await step(`twilio: numbers in ${ac}`, async () => twilio.search(ac, { limit: 3 })));
    }
    steps.push(await step('google: service account signs in', async () => {
      await google.token();
      return google.serviceEmail();
    }));
    steps.push(await step('google: site verification API', async () => ((await google.listVerified()).items || []).length + ' verified sites'));
    steps.push(await step('google: owner email set', async () => (process.env.GOOGLE_OWNER_EMAIL ? 'yes' : 'missing')));
    steps.push(await step('lead email set', async () => (process.env.LEAD_EMAIL ? 'yes' : 'missing')));
    return steps;
  },
};

// Domain availability and price only.
handlers['check-domains'] = async (job) => {
  const steps = [];
  for (const d of job.domains || []) {
    steps.push(await step(`porkbun: price ${d}`, async () => {
      const c = await porkbun.check(d);
      return { available: c.available, premium: c.premium, price: c.priceCents / 100, renewal: c.renewCents / 100 };
    }));
    if ((job.domains || []).length > 5) await new Promise((r) => setTimeout(r, 11000)); // Porkbun rate-limits availability checks
  }
  for (const ac of job.areaCodes || []) {
    steps.push(await step(`twilio: numbers in ${ac}`, async () => (await twilio.search(ac, { limit: 3 })).length));
  }
  return steps;
};

// Buy domains, then create the Cloudflare zone and point the domain's nameservers at it.
// Refuses unless the job is approved and every price fits the caps.
handlers['buy-domains'] = async (job) => {
  if (job.approved !== true) throw new Error('Job not approved');
  const maxEach = Math.round(job.maxEachUsd * 100);
  const maxTotal = Math.round(job.maxTotalUsd * 100);
  if (!maxEach || !maxTotal) throw new Error('maxEachUsd and maxTotalUsd are required');
  const steps = [];
  let spent = 0;
  // "groups": buy only the first available name from each list of alternatives.
  const queue = job.groups ? job.groups : job.domains.map((d) => [d]);
  for (const group of queue) {
  for (const d of group) {
    const c = await porkbun.check(d);
    if (group.length > 1) await new Promise((r) => setTimeout(r, 11000));
    if (!c.available || c.premium) { steps.push({ name: `skip ${d}`, ok: false, error: 'not available or premium' }); continue; }
    if (c.priceCents > maxEach || spent + c.priceCents > maxTotal) { steps.push({ name: `skip ${d}`, ok: false, error: `price $${c.priceCents / 100} is over the cap` }); continue; }
    const bought = await step(`buy ${d}`, async () => {
      await new Promise((r) => setTimeout(r, 2000)); // Porkbun allows one create per second
      const r = await porkbun.register(d, c.priceCents);
      return { status: r.status, cost: r.cost / 100, orderId: r.orderId, balanceLeft: r.balance !== undefined ? r.balance / 100 : undefined };
    });
    steps.push(bought);
    if (!bought.ok) continue;
    spent += c.priceCents;
    const zone = await step(`cloudflare zone ${d}`, async () => {
      const z = await cf.ensureZone(d);
      return { id: z.id, name_servers: z.name_servers };
    });
    steps.push(zone);
    if (zone.ok) steps.push(await step(`nameservers ${d} -> cloudflare`, async () => (await porkbun.updateNs(d, zone.result.name_servers)).status));
    break;
  }
  }
  steps.push({ name: 'total spent', ok: true, result: `$${(spent / 100).toFixed(2)}` });
  return steps;
};

// Buy one local number per site and point it at the voicemail hub.
// Request HTTPS certificates for already-deployed sites, without rebuilding them.
handlers['ssl-sites'] = async (job) => {
  const steps = [];
  for (const slug of job.sites) {
    const s = JSON.parse(await readFile(`sites/${slug}.json`, 'utf8'));
    steps.push(await step(`${s.domain}: ssl`, async () => {
      const site = await netlify.findSite(`rr-${slug}`);
      if (!site) throw new Error('no Netlify site');
      try { await netlify.provisionSsl(site.id); return 'requested'; }
      catch (e) { if (/certificate parameter/.test(e.message)) return 'already has a certificate'; throw e; }
    }));
  }
  return steps;
};

// Confirm each site is a Search Console property, (re)submit its sitemap, and report what Google has.
handlers['check-search-console'] = async (job) => {
  const steps = [];
  const props = await google.listSites();
  const slugs = job.sites || (await readdir('sites')).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => f.slice(0, -5));
  for (const slug of slugs) {
    const s = JSON.parse(await readFile(`sites/${slug}.json`, 'utf8'));
    steps.push(await step(`${s.domain}: search console`, async () => {
      const p = props.find((x) => x.siteUrl === `sc-domain:${s.domain}`);
      if (!p) throw new Error('not a Search Console property for the service account');
      await google.submitSitemap(s.domain);
      const maps = await google.listSitemaps(s.domain);
      const m = maps[0] || {};
      return { permission: p.permissionLevel, sitemap: m.path, lastSubmitted: m.lastSubmitted, lastDownloaded: m.lastDownloaded, pending: m.isPending, errors: m.errors, warnings: m.warnings };
    }));
  }
  return steps;
};

// Add each site to Bing Webmaster Tools, prove ownership through DNS and submit its sitemap.
handlers['setup-bing'] = async (job) => {
  const steps = [];
  const domains = [];
  for (const slug of job.sites) domains.push(JSON.parse(await readFile(`sites/${slug}.json`, 'utf8')).domain);

  let known = await bing.listSites();
  for (const d of domains) {
    if (!bing.findSite(known, d)) steps.push(await step(`${d}: add to Bing`, async () => { await bing.addSite(d); return 'added'; }));
  }
  known = await bing.listSites();
  const pending = domains.filter((d) => !bing.findSite(known, d)?.IsVerified);
  for (const d of pending) {
    steps.push(await step(`${d}: Bing DNS record`, async () => {
      const site = bing.findSite(known, d);
      if (!site) throw new Error('not in the Bing account');
      await bing.addVerificationRecord(d, site);
      return 'ok';
    }));
  }
  if (pending.length) await new Promise((r) => setTimeout(r, 30000));
  for (const d of domains) {
    if (pending.includes(d)) {
      const v = await step(`${d}: Bing verification`, () => bing.verify(d));
      steps.push(v);
      if (!v.ok) continue;
    }
    steps.push(await step(`${d}: sitemap to Bing`, async () => { await bing.submitSitemap(d); return 'submitted'; }));
  }
  return steps;
};

handlers['buy-numbers'] = async (job) => {
  if (job.approved !== true) throw new Error('Job not approved');
  if (!job.hubUrl) throw new Error('hubUrl is required');
  const owned = await twilio.listOwned();
  const steps = [];
  for (const n of job.numbers) {
    const have = owned.find((o) => o.friendly_name === n.site);
    if (have) { steps.push({ name: `${n.site}: already has a number`, ok: true, result: have.phone_number }); continue; }
    steps.push(await step(`${n.site}: buy ${n.areaCode} number`, async () => {
      let found = await twilio.search(n.areaCode, { inRegion: n.state, inLocality: n.city, limit: 3 }).catch(() => []);
      if (!found.length) found = await twilio.search(n.areaCode, { inRegion: n.state, limit: 3 });
      if (!found.length) throw new Error('no numbers available');
      const voiceUrl = `${job.hubUrl}/voice?site=${encodeURIComponent(n.site)}`;
      const r = await twilio.buy(found[0].number, { friendlyName: n.site, voiceUrl });
      return { number: r.phone_number, locality: found[0].locality };
    }));
  }
  return steps;
};

// Give the voicemail hub the Twilio key it needs to attach recordings to lead emails, then
// re-send the newest voicemail on "resendSite" to prove it works. Places no calls.
handlers['connect-voicemail'] = async (job) => {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: tokUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: tokTok } = process.env;
  const steps = [];
  const post = async (path, opts) => {
    const res = await fetch(`${job.hubUrl}${path}`, { method: 'POST', ...opts });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
    return text;
  };
  const saved = await step('hub: store Twilio key', async () => {
    const { value: oidc } = await req(`${tokUrl}&audience=rr-hub`, { headers: { Authorization: `bearer ${tokTok}` } });
    return post('/twilio-key', {
      headers: { Authorization: `Bearer ${oidc}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: need('TWILIO_ACCOUNT_SID'), key: need('TWILIO_API_KEY_SID'), secret: need('TWILIO_API_KEY_SECRET') }),
    });
  });
  steps.push(saved);
  if (saved.ok && job.resendSite) steps.push(await step(`${job.resendSite}: resend newest voicemail`, async () => {
    const to = (await twilio.listOwned()).find((o) => o.friendly_name === job.resendSite)?.phone_number;
    const rec = to && (await twilio.latestRecording(to));
    if (!rec) throw new Error('no recording found');
    return post(`/recording?site=${encodeURIComponent(job.resendSite)}`, {
      body: new URLSearchParams({ RecordingSid: rec.sid, RecordingUrl: `https://api.twilio.com${rec.uri.replace(/\.json$/, '')}`, RecordingDuration: rec.duration }),
    });
  }));
  return steps;
};

// Leave a spoken test message on one site's voicemail, calling from another of our own numbers.
// Costs a few cents of call time, so it needs "approved": true.
handlers['test-voicemail'] = async (job) => {
  if (job.approved !== true) throw new Error('Job not approved');
  const owned = await twilio.listOwned();
  const find = (site) => owned.find((o) => o.friendly_name === site)?.phone_number;
  const to = find(job.site), from = find(job.callFromSite);
  if (!to || !from || to === from) throw new Error('site and callFromSite must be two different sites with numbers');
  const started = Date.now();
  // The pause covers the greeting, so the message starts after the tone.
  const twiml = `<Response><Pause length="${job.greetingSeconds || 16}"/><Say>This is a test message from the site owner. Please ignore it.</Say><Pause length="2"/><Hangup/></Response>`;
  const steps = [];
  let placed;
  steps.push(await step(`${job.site}: place test call`, async () => { placed = await twilio.call({ from, to, twiml }); return placed.status; }));
  if (!placed) return steps;
  steps.push(await step(`${job.site}: call finishes`, async () => {
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const c = await twilio.getCall(placed.sid);
      if (['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(c.status)) {
        if (c.status !== 'completed') throw new Error(c.status);
        return `${c.duration}s`;
      }
    }
    throw new Error('still running after 2 minutes');
  }));
  steps.push(await step(`${job.site}: message recorded`, async () => {
    for (let i = 0; i < 12; i++) {
      const inbound = await twilio.latestInbound(to, started);
      const rec = inbound && (await twilio.callRecordings(inbound.sid)).find((x) => x.status === 'completed');
      if (rec) {
        return { seconds: Number(rec.duration) };
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
    throw new Error('no recording found');
  }));
  return steps;
};

// Strip anything that looks like an ID, key or email before results are committed.
function scrub(text) {
  return text
    .replace(/\b(AC|SK|PN|RE|CA)[0-9a-f]{32}\b/g, '$1…')
    .replace(/\b(pk1|sk1)_[A-Za-z0-9_]+/g, '$1_…')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>');
}

const handler = handlers[job.action];
if (!handler) throw new Error(`Unknown action ${job.action}`);
const steps = await handler(job);
const out = {
  job: basename(file),
  action: job.action,
  ranAt: new Date().toISOString(),
  ok: steps.every((s) => s.ok),
  steps,
};
await mkdir('results', { recursive: true });
const text = scrub(JSON.stringify(out, null, 2)) + '\n';
await writeFile(`results/${basename(file)}`, text);
console.log(text);
