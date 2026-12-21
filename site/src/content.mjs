import { existsSync, readFileSync } from 'node:fs';

// Parses content/<slug>.md: the hand-written local pages for one site.
//
//   # cost                               extra sections for the cost guide page
//   # guide: slug | Title | Description  one page under /guides/
//   # town: slug | Town | Description    one page under /areas/
//   # service: slug                      extra local section on that service's page
//   # faq                                "## Question" followed by the answer
//
// Inside a block: "## Heading", "- list item", plain paragraphs, [text](url) links and
// "source: Name | URL" lines, which are listed at the foot of the page.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const inline = (s) =>
  esc(s).replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|tel:)[^)\s]+)\)/g, '<a href="$2">$1</a>');

export const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

const newBlock = (type, slug, title, description) => ({ type, slug, title, description, intro: [], sections: [], sources: [] });

export function parseContent(text) {
  const out = { cost: null, guides: [], towns: [], services: [], faqs: [] };
  let block = null;
  let section = null;
  const add = (node) => (section ? section.nodes : block.intro).push(node);

  text.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const fail = (msg) => { throw new Error(`content line ${i + 1}: ${msg}`); };
    if (!line) return;

    if (line.startsWith('# ')) {
      section = null;
      const [head, title, description] = line.slice(2).split('|').map((x) => x.trim());
      const [type, slug] = head.split(':').map((x) => x.trim());
      if (type === 'cost' || type === 'faq') block = newBlock(type);
      else if (type === 'guide' || type === 'town') {
        if (!slug || !title || !description) fail(`"${type}" needs slug | title | description`);
        block = newBlock(type, slug, title, description);
      } else if (type === 'service') {
        if (!slug) fail('"service" needs a slug');
        block = newBlock(type, slug);
      } else fail(`unknown block "${type}"`);
      if (type === 'cost') out.cost = block;
      if (type === 'faq') out.faqs = block.sections;
      if (type === 'guide') out.guides.push(block);
      if (type === 'service') out.services.push(block);
      if (type === 'town') out.towns.push(block);
      return;
    }
    if (!block) fail('text before the first "# " block');
    if (line.startsWith('## ')) {
      section = { heading: line.slice(3), nodes: [] };
      block.sections.push(section);
    } else if (line.startsWith('source: ')) {
      const [name, url] = line.slice(8).split('|').map((x) => x.trim());
      if (!/^https:\/\//.test(url || '')) fail('source needs "Name | https://..."');
      block.sources.push({ name, url });
    } else if (line.startsWith('- ')) {
      const nodes = section ? section.nodes : block.intro;
      const last = nodes[nodes.length - 1];
      if (last?.list) last.list.push(line.slice(2));
      else add({ list: [line.slice(2)] });
    } else add({ p: line });
  });

  out.faqs = out.faqs.map((f) => ({ q: f.heading, a: f.nodes.map((n) => n.p || n.list.join('; ')).join(' ') }));
  return out;
}

export function readContent(path) {
  return parseContent(existsSync(path) ? readFileSync(path, 'utf8') : '');
}

export const blockText = (b) => {
  const text = (n) => plain(n.p || n.list.join(' '));
  return [...b.intro.map(text), ...b.sections.flatMap((s) => [s.heading, ...s.nodes.map(text)])].join(' ');
};
