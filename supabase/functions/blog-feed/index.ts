// blog-feed: Jack's Medium posts for the site's Blog page, as JSON.
// Medium's RSS feed can't be read from the browser (no CORS), so this reads it server-side, keeps the
// result for 30 minutes, and serves the last good copy if Medium is briefly unavailable. Public: no
// sign-in needed, and it returns only what's already public on Medium.
const FEED = 'https://medium.com/feed/@jacktaberer33';
const PROFILE = 'https://medium.com/@jacktaberer33';
const TTL = 30 * 60 * 1000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

type Post = { title: string; url: string; date: string | null; image: string | null; excerpt: string; tags: string[] };
let cache: { at: number; posts: Post[] } | null = null;

const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

const field = (xml: string, tag: string) => {
  const m = xml.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`));
  return m ? m[1].trim() : '';
};

function excerptOf(html: string): string {
  // Paragraph by paragraph, so a subtitle without a full stop doesn't run into the first sentence.
  const paras = html
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<h[1-4][^>]*>[\s\S]*?<\/h[1-4]>/gi, ' ')
    .replace(/<img[^>]*>/gi, ' ')
    .split(/<\/(?:p|li|blockquote|h5|h6)>/i)
    .map((part) => decode(part.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((t) => (/[.!?…:;"'’”)]$/.test(t) ? t : `${t}.`));
  const text = paras.join(' ');
  if (text.length <= 220) return text;
  const cut = text.slice(0, 220);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.\-–—]+$/, '')}…`;
}

function parse(xml: string): Post[] {
  return xml.split('<item>').slice(1).map((chunk) => {
    const item = chunk.split('</item>')[0];
    const content = field(item, 'content:encoded');
    const link = decode(field(item, 'link')).split('?')[0];
    const pub = field(item, 'pubDate');
    const img = content.match(/<img[^>]+src="([^"]+)"/i);
    const tags = [...item.matchAll(/<category>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/category>/g)].map((m) => decode(m[1].trim()));
    return {
      title: decode(field(item, 'title')),
      url: link,
      date: pub && !Number.isNaN(Date.parse(pub)) ? new Date(pub).toISOString() : null,
      // Medium's stats pixel is a 1×1 image; skip it.
      image: img && !img[1].includes('/_/stat') ? img[1] : null,
      excerpt: excerptOf(content),
      tags,
    };
  }).filter((p) => p.title && p.url.startsWith('https://'));
}

const reply = (body: unknown, status = 200, maxAge = 900) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'GET') return reply({ error: 'Use GET' }, 405, 0);
  if (cache && Date.now() - cache.at < TTL) return reply({ posts: cache.posts, profile: PROFILE });
  try {
    const res = await fetch(FEED, {
      headers: { 'User-Agent': 'JackOfAllTradesBlog/1.0 (+https://jackofalltrades.life)', Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.5' },
    });
    if (!res.ok) throw new Error(`Medium replied ${res.status}`);
    const posts = parse(await res.text());
    cache = { at: Date.now(), posts };
    return reply({ posts, profile: PROFILE });
  } catch (err) {
    console.error('Medium feed failed', err);
    if (cache) return reply({ posts: cache.posts, profile: PROFILE, stale: true }, 200, 300);
    return reply({ posts: [], profile: PROFILE, error: 'unavailable' }, 502, 60);
  }
});
