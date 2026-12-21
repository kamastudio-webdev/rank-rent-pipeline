import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// SITE=<slug> picks ../sites/<slug>.json (builds run from the site/ folder).
export function loadSite() {
  const slug = process.env.SITE;
  if (!slug) throw new Error('Set SITE=<slug> to build a site');
  const dir = process.env.SITES_DIR || join(process.cwd(), '..', 'sites');
  return JSON.parse(readFileSync(join(dir, `${slug}.json`), 'utf8'));
}
