// Visual presets. Each site picks one by name (site.theme), or gets one from a hash of its
// slug, so a new site never looks like a clone of the last one. Any field can be overridden
// per site with site.themeOverrides.
export const THEMES = {
  harbor: {
    fonts: { head: "'Oswald', sans-serif", body: "'Source Sans 3', sans-serif", files: [['Oswald', 'oswald', 600], ['Source Sans 3', 'source-sans-3', 400], ['Source Sans 3', 'source-sans-3', 600]] },
    c: { ink: '#14213d', muted: '#4a5568', accent: '#c4530c', accentInk: '#fff', bg: '#eef3f8', line: '#d5dde8', head: '#14213d', headInk: '#fff' },
    hero: 'overlay', radius: '4px', cards: 'shadow', upper: true,
    order: ['intro', 'services', 'photo', 'local', 'form'],
  },
  brick: {
    fonts: { head: "'Merriweather', serif", body: "'Lato', sans-serif", files: [['Merriweather', 'merriweather', 700], ['Lato', 'lato', 400], ['Lato', 'lato', 700]] },
    c: { ink: '#2b2622', muted: '#5f5750', accent: '#9b2c1f', accentInk: '#fff', bg: '#f5efe8', line: '#e2d6c9', head: '#fff', headInk: '#2b2622' },
    hero: 'split', radius: '0px', cards: 'border', upper: false,
    order: ['intro', 'local', 'photo', 'services', 'form'],
  },
  meadow: {
    fonts: { head: "'Nunito', sans-serif", body: "'Nunito Sans', sans-serif", files: [['Nunito', 'nunito', 800], ['Nunito Sans', 'nunito-sans', 400], ['Nunito Sans', 'nunito-sans', 700]] },
    c: { ink: '#16302b', muted: '#4b635d', accent: '#13795b', accentInk: '#fff', bg: '#e9f5f0', line: '#cfe5dc', head: '#fff', headInk: '#16302b' },
    hero: 'banner', radius: '18px', cards: 'flat', upper: false,
    order: ['services', 'intro', 'photo', 'local', 'form'],
  },
  steel: {
    fonts: { head: "'Bebas Neue', sans-serif", body: "'Roboto', sans-serif", files: [['Bebas Neue', 'bebas-neue', 400], ['Roboto', 'roboto', 400], ['Roboto', 'roboto', 700]] },
    c: { ink: '#1d1f21', muted: '#55595e', accent: '#f2b705', link: '#755700', accentInk: '#1d1f21', bg: '#f1f1ef', line: '#dcdcd7', head: '#1d1f21', headInk: '#fff' },
    hero: 'overlay', radius: '2px', cards: 'border', upper: true,
    order: ['form', 'intro', 'services', 'photo', 'local'],
  },
  coastal: {
    fonts: { head: "'Playfair Display', serif", body: "'Work Sans', sans-serif", files: [['Playfair Display', 'playfair-display', 700], ['Work Sans', 'work-sans', 400], ['Work Sans', 'work-sans', 600]] },
    c: { ink: '#0f2a3a', muted: '#4c6170', accent: '#0e7c86', accentInk: '#fff', bg: '#f3f7f6', line: '#d6e2e1', head: '#fff', headInk: '#0f2a3a' },
    hero: 'split', radius: '12px', cards: 'shadow', upper: false,
    order: ['intro', 'photo', 'services', 'local', 'form'],
  },
  prairie: {
    fonts: { head: "'Libre Franklin', sans-serif", body: "'Libre Franklin', sans-serif", files: [['Libre Franklin', 'libre-franklin', 400], ['Libre Franklin', 'libre-franklin', 800]] },
    c: { ink: '#2a2118', muted: '#62574b', accent: '#a05512', accentInk: '#fff', bg: '#faf6ee', line: '#e8dfcf', head: '#3b2f22', headInk: '#fff' },
    hero: 'banner', radius: '8px', cards: 'border', upper: false,
    order: ['local', 'intro', 'services', 'photo', 'form'],
  },
};

export function pickTheme(s) {
  const names = Object.keys(THEMES);
  let name = s.theme;
  if (!THEMES[name]) {
    let h = 0;
    for (const ch of s.slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    name = names[h % names.length];
  }
  const t = structuredClone(THEMES[name]);
  const o = s.themeOverrides || {};
  return { ...t, ...o, c: { ...t.c, ...(o.c || {}) }, fonts: { ...t.fonts, ...(o.fonts || {}) }, name };
}

// Unsplash hotlink at a given width (Unsplash's guidelines ask to hotlink their URLs).
export const img = (url, w, q = 60) => `${url.split('?')[0]}?auto=format&fit=crop&w=${w}&q=${q}`;
export const srcset = (url, widths = [480, 768, 1100, 1600]) => widths.map((w) => `${img(url, w)} ${w}w`).join(', ');
