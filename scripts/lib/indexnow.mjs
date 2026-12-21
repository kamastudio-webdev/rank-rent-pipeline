import { req, sleep } from './http.mjs';
import { INDEXNOW_KEY } from '../../site/src/indexnow.mjs';

// Tells Bing and the other IndexNow engines which pages changed. The key is public by design:
// the engines check it against https://<domain>/<key>.txt, which the template publishes.
export async function submit(domain) {
  const keyLocation = `https://${domain}/${INDEXNOW_KEY}.txt`;
  let live = false;
  for (let i = 0; i < 6 && !live; i++) {
    if (i) await sleep(10000);
    live = await fetch(keyLocation).then(async (r) => r.ok && (await r.text()).trim() === INDEXNOW_KEY, () => false);
  }
  if (!live) throw new Error('key file is not live yet');
  const xml = await (await fetch(`https://${domain}/sitemap-0.xml`)).text();
  const urlList = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  if (!urlList.length) throw new Error('sitemap has no pages');
  await req('https://api.indexnow.org/indexnow', { method: 'POST', body: { host: domain, key: INDEXNOW_KEY, keyLocation, urlList } });
  return `${urlList.length} pages sent`;
}
