import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Fonts are served from the site itself (Latin subset only), so pages don't wait on Google Fonts.
export const fontFiles = (theme) =>
  theme.fonts.files.map(([family, pkg, weight]) => ({
    family,
    weight,
    name: `${pkg}-${weight}.woff2`,
    path: join(process.cwd(), 'node_modules', '@fontsource', pkg, 'files', `${pkg}-latin-${weight}-normal.woff2`),
  }));

export const readFont = (f) => readFileSync(f.path);

export const fontCss = (theme) =>
  fontFiles(theme)
    .map((f) => `@font-face{font-family:'${f.family}';font-weight:${f.weight};font-style:normal;font-display:swap;src:url(/fonts/${f.name}) format('woff2')}`)
    .join('');
