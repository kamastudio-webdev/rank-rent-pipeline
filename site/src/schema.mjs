import { plain } from './content.mjs';

// JSON-LD builders. The sites are referral services with no premises, so they are marked up as
// an Organization that provides a Service. LocalBusiness needs a real address, so it waits until
// a renter's own business details replace these.
const root = (s) => `https://${s.domain}`;
const org = (s) => ({
  '@type': 'Organization',
  '@id': `${root(s)}/#organization`,
  name: s.brand,
  url: `${root(s)}/`,
  description: s.disclosure,
  ...(s.phone ? { contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', telephone: s.phone, areaServed: 'US', availableLanguage: 'English' } } : {}),
});
const place = (name) => ({ '@type': 'Place', name });

export const graph = (...nodes) => ({ '@context': 'https://schema.org', '@graph': nodes.filter(Boolean) });

export const homeNodes = (s) => [
  org(s),
  { '@type': 'WebSite', '@id': `${root(s)}/#website`, url: `${root(s)}/`, name: s.brand, inLanguage: 'en-US', publisher: { '@id': `${root(s)}/#organization` } },
  {
    '@type': 'Service',
    '@id': `${root(s)}/#service`,
    name: `${s.niche} in ${s.city}, ${s.state}`,
    serviceType: s.niche,
    description: s.seo.homeDescription,
    provider: { '@id': `${root(s)}/#organization` },
    areaServed: [{ '@type': 'City', name: `${s.city}, ${s.state}` }, ...s.serviceArea.places.filter((p) => p !== s.city).map(place)],
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: `${s.niche} services`,
      itemListElement: s.services.map((x) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: x.name, description: x.summary, url: `${root(s)}/services/${x.slug}/` } })),
    },
  },
];

export const serviceNode = (s, { name, description, path, area }) => ({
  '@type': 'Service',
  name,
  serviceType: s.niche,
  description,
  url: root(s) + path,
  provider: org(s),
  areaServed: place(area || `${s.city}, ${s.state}`),
});

export const faqNode = (faqs) => ({
  '@type': 'FAQPage',
  mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: plain(f.a) } })),
});

export const articleNode = (s, { title, description, path, sources = [] }) => ({
  '@type': 'Article',
  headline: title,
  description,
  mainEntityOfPage: root(s) + path,
  ...(s.images?.hero ? { image: `${s.images.hero.url}?auto=format&fit=crop&w=1200&q=70` } : {}),
  author: org(s),
  publisher: { '@id': `${root(s)}/#organization` },
  ...(sources.length ? { citation: sources.map((x) => x.url) } : {}),
});

export const crumbNode = (s, crumbs) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [['Home', '/'], ...crumbs].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: root(s) + path })),
});
