import { loadSite } from '../../data.mjs';
import { pickTheme } from '../../themes.mjs';
import { fontFiles, readFont } from '../../fonts.mjs';

export function getStaticPaths() {
  return fontFiles(pickTheme(loadSite())).map((f) => ({ params: { file: f.name }, props: { f } }));
}
export function GET({ props }) {
  return new Response(readFont(props.f), { headers: { 'Content-Type': 'font/woff2' } });
}
