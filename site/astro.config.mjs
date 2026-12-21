import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { loadSite } from './src/data.mjs';

const site = loadSite();
export default defineConfig({
  site: `https://${site.domain}`,
  integrations: [sitemap({ filter: (page) => !page.endsWith('/thanks/') })],
  build: { format: 'directory' },
});
