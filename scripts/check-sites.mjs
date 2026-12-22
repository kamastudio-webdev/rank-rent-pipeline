// Checks local content and built pages before a deploy.
//   node scripts/check-sites.mjs [slug ...]
// Looks at content/<slug>.md always, and at build/<slug>/ when that site has been built.
// Fails on missing or thin local pages, text copied between sites, broken internal links,
// bad structured data and pages without exactly one h1.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readContent, blockText } from '../site/src/content.mjs';

const MIN = { towns: 3, guides: 2, faqs: 4, townWords: 90, guideWords: 180, costWords: 90 };
const MAX_SHARED = 0.12; // share of a page's 6-word runs that may also appear on another site

const allSlugs = () => readdirSync('sites').filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => f.slice(0, -5));
const words = (t) => t.toLowerCase().replace(/[^a-z0-9$ ]+/g, ' ').split(/\s+/).filter(Boolean);
const shingles = (t, n = 6) => { const w = words(t); return new Set(w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(' '))); };

function pagesOf(slug) {
  const c = readContent(`content/${slug}.md`);
  return [
    ...(c.cost ? [{ slug, id: 'cost', min: MIN.costWords, text: blockText(c.cost) }] : []),
    ...c.guides.map((g) => ({ slug, id: `guide ${g.slug}`, min: MIN.guideWords, text: blockText(g), description: g.description })),
    ...c.towns.map((t) => ({ slug, id: `town ${t.slug}`, min: MIN.townWords, text: blockText(t), description: t.description })),
  ];
}

export function checkContent(slugs) {
  const errors = [];
  const everything = allSlugs().flatMap(pagesOf).map((p) => ({ ...p, set: shingles(p.text) }));
  for (const slug of slugs) {
    const c = readContent(`content/${slug}.md`);
    if (!c.cost) errors.push(`${slug}: no "# cost" block in content/${slug}.md`);
    for (const k of ['towns', 'guides', 'faqs']) if (c[k].length < MIN[k]) errors.push(`${slug}: ${c[k].length} ${k}, needs ${MIN[k]}`);
    const site = JSON.parse(readFileSync(`sites/${slug}.json`, 'utf8'));
    for (const b of c.services) if (!site.services.some((x) => x.slug === b.slug)) errors.push(`${slug}: no service called ${b.slug}`);
    const seen = new Set();
    for (const q of [...site.faqs, ...c.faqs].map((f) => words(f.q).join(' '))) { if (seen.has(q)) errors.push(`${slug}: FAQ asked twice: ${q}`); seen.add(q); }
    for (const p of everything.filter((x) => x.slug === slug)) {
      const n = words(p.text).length;
      if (n < p.min) errors.push(`${slug}: ${p.id} is thin (${n} words, needs ${p.min})`);
      if (p.description && (p.description.length < 70 || p.description.length > 175)) errors.push(`${slug}: ${p.id} description is ${p.description.length} characters`);
      for (const o of everything) {
        if (o === p) continue;
        const shared = [...p.set].filter((x) => o.set.has(x)).length / (p.set.size || 1);
        if (shared > MAX_SHARED) errors.push(`${slug}: ${p.id} shares ${Math.round(shared * 100)}% of its text with ${o.slug} ${o.id}`);
      }
    }
  }
  return errors;
}

export function checkBuild(slug, dir = `build/${slug}`) {
  const errors = [];
  const files = [];
  const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.html') && files.push(join(d, e.name))));
  walk(dir);
  const titles = new Map();
  for (const f of files) {
    const html = readFileSync(f, 'utf8');
    const page = f.slice(dir.length);
    const fail = (m) => errors.push(`${slug}${page}: ${m}`);
    if ((html.match(/<h1[\s>]/g) || []).length !== 1) fail('needs exactly one h1');
    const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
    if (titles.has(title)) fail(`same title as ${titles.get(title)}`);
    titles.set(title, page);
    if (!/rel="canonical"/.test(html)) fail('no canonical');
    for (const [, href] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
      if (href.startsWith('//')) continue;
      if (!existsSync(join(dir, href.endsWith('/') ? `${href}index.html` : href))) fail(`broken link ${href}`);
    }
    for (const [, json] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
      try {
        const g = JSON.parse(json)['@graph'];
        const text = JSON.stringify(g);
        if (/"(address|aggregateRating|review)"/.test(text)) fail('structured data has an address, rating or review');
        for (const q of g.find((n) => n['@type'] === 'FAQPage')?.mainEntity || []) if (!q.name || !q.acceptedAnswer?.text) fail('empty FAQ entry');
      } catch (e) { fail(`structured data does not parse: ${e.message}`); }
    }
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const slugs = process.argv.slice(2).length ? process.argv.slice(2) : allSlugs();
  const errors = [...checkContent(slugs), ...slugs.filter((s) => existsSync(`build/${s}`)).flatMap((s) => checkBuild(s))];
  errors.forEach((e) => console.log(e));
  console.log(`${slugs.length} sites checked, ${errors.length} problems`);
  process.exit(errors.length ? 1 : 0);
}
