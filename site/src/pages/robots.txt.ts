import { loadSite } from '../data.mjs';
export function GET() {
  const s = loadSite();
  return new Response(`User-agent: *\nAllow: /\nSitemap: https://${s.domain}/sitemap-index.xml\n`);
}
