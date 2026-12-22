// Turns a Medium post's HTML into the small, safe set of tags the site renders. Used by the weekly import
// and for the first load of the archive.
const KEEP: Record<string, string> = {
  p: 'p', h1: 'h2', h2: 'h2', h3: 'h2', h4: 'h3', h5: 'h3', ul: 'ul', ol: 'ol', li: 'li', blockquote: 'blockquote',
  strong: 'strong', b: 'strong', em: 'em', i: 'em', a: 'a', br: 'br', hr: 'hr', img: 'img', figure: 'figure',
  figcaption: 'figcaption', pre: 'pre', code: 'code',
};

export const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

const textOf = (html: string) => decode(html.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const same = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function cleanBody(html: string, title: string): string {
  let out = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(\/?)([a-z0-9]+)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi, (_, close, name, attrs) => {
      const tag = KEEP[name.toLowerCase()];
      if (!tag) return '';
      if (close) return `</${tag}>`;
      const attr = (n: string) => (attrs.match(new RegExp(`\\s${n}="(https://[^"<>]*)"`, 'i')) ?? [])[1];
      if (tag === 'a') {
        const href = attr('href');
        return href ? `<a href="${href}" target="_blank" rel="noopener noreferrer">` : '<a>';
      }
      if (tag === 'img') {
        const src = attr('src');
        return src && !src.includes('/_/stat') ? `<img src="${src}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
      }
      return `<${tag}>`;
    })
    .replace(/<(p|h2|h3|li)>(?:\s|<br>)*<\/\1>/g, '')
    .trim();
  out = out.replace(/^(?:<hr>\s*)+/, '');
  // Medium repeats the title as the first heading.
  const first = out.match(/^<(h2|h3|p)>([\s\S]*?)<\/\1>/);
  if (first && same(textOf(first[2])) === same(title)) out = out.slice(first[0].length);
  return out.replace(/^(?:\s*<hr>\s*)+|(?:\s*<hr>\s*)+$/g, '');
}

function upTo(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.\-\u2013\u2014\s]+$/, '')}\u2026`;
}

export type NewPost = {
  medium_id: string; slug: string; title: string; body_html: string; excerpt: string; intro: string; words: number;
  medium_url: string; written_at: string;
};

export function toPost(p: { title: string; url: string; html: string; date: string }): NewPost {
  const title = p.title.split(/\n/)[0].replace(/\s+/g, ' ').trim();
  const url = p.url.split('?')[0];
  const medium_id = (url.match(/([0-9a-f]{10,14})$/) ?? [])[1];
  if (!medium_id) throw new Error(`No Medium id in ${url}`);
  const body_html = cleanBody(p.html, title);
  const paras = [...body_html.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => textOf(m[1])).filter((t) => t.length > 1)
    .map((t) => (/[.!?\u2026:;,"'\u2019\u201d)\u2014-]$/.test(t) ? t : `${t}.`));
  const slug = title.toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70).replace(/-$/, '');
  return {
    medium_id, slug, title, body_html,
    excerpt: upTo(paras.join(' '), 220),
    intro: upTo(paras.join(' '), 480),
    words: textOf(body_html.replace(/<\/(p|h2|h3|li)>/g, ' ')).split(' ').length,
    medium_url: url,
    written_at: new Date(p.date).toISOString(),
  };
}
