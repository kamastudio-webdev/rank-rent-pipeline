// Runs one job file from jobs/ and writes results/<same name>.json.
// Jobs are committed to the repo; GitHub Actions runs them with the repo secrets.
// Spending jobs refuse to run unless the job carries "approved": true and a max spend.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename } from 'node:path';
import * as porkbun from './lib/porkbun.mjs';
import * as cf from './lib/cloudflare.mjs';
import * as netlify from './lib/netlify.mjs';
import * as twilio from './lib/twilio.mjs';
import * as google from './lib/google.mjs';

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
    steps.push(await step('twilio: account', async () => {
      const a = await twilio.account();
      return { status: a.status, type: a.type };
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
await writeFile(`results/${basename(file)}`, JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
