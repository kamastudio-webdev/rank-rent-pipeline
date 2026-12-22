import { loadSite } from '../data.mjs';
import { pickTheme } from '../themes.mjs';
export function GET() {
  const s = loadSite();
  const t = pickTheme(s);
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="${t.c.accent}"/><text x="32" y="45" font-family="Arial,sans-serif" font-size="38" font-weight="700" text-anchor="middle" fill="${t.c.accentInk}">${s.niche[0]}</text></svg>`);
}
