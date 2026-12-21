import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readContent } from './content.mjs';

// SITE=<slug> picks ../sites/<slug>.json (builds run from the site/ folder), plus its
// local pages from ../content/<slug>.md.
let cached;
export function loadSite() {
  const slug = process.env.SITE;
  if (!slug) throw new Error('Set SITE=<slug> to build a site');
  if (cached?.slug === slug) return cached;
  const dir = process.env.SITES_DIR || join(process.cwd(), '..', 'sites');
  const contentDir = process.env.CONTENT_DIR || join(process.cwd(), '..', 'content');
  const site = JSON.parse(readFileSync(join(dir, `${slug}.json`), 'utf8'));
  site.local = readContent(join(contentDir, `${slug}.md`));
  site.faqs = [...site.faqs, ...site.local.faqs];
  cached = { ...site, slug };
  return cached;
}

// Lower-case a service name for the middle of a sentence.
export const lower = (s) => s.toLowerCase();
