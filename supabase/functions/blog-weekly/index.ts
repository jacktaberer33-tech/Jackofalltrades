// blog-weekly: one of Jack's Medium posts a week, on the site and by email to every member. Run by pg_cron.
//
//   { "job": "preview" }  Thursday 09:00 UTC. Adds any new Medium posts to the queue, then emails Jack the next
//                         post: the email members would get, and a link to read and approve or skip it.
//   { "job": "send" }     Sunday 09:00 UTC. If Jack has approved the next post, puts it live and emails the
//                         Members segment as a Resend broadcast (which honours unsubscribes). If he hasn't,
//                         nothing goes out. A post is claimed before sending and never retried by itself, so
//                         members can't get it twice; if something fails, Jack gets an alert.
//
// Uses the same RESEND_API_KEY, cron secret and optional ALERT_EMAIL as member-mail.
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { decode, toPost } from './clean.ts';

const SITE = 'https://jackofalltrades.life';
const FEED = 'https://medium.com/feed/@jacktaberer33';
const SEGMENT_NAME = 'Members';
const JACK = Deno.env.get('ALERT_EMAIL') ?? 'jackofalltrades.life@gmail.com';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type Post = { medium_id: string; slug: string; title: string; intro: string; words: number; written_at: string; status: string; note: string | null };

async function resend(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.resend.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Resend ${path.split('/')[1]}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

async function nextPost(): Promise<Post | null> {
  const { data, error } = await admin.from('blog_posts')
    .select('medium_id, slug, title, intro, words, written_at, status, note')
    .in('status', ['queued', 'approved']).order('queue_at').limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

/** The email members get. */
function memberEmail(p: Post) {
  const link = `${SITE}/#/blog/${p.slug}`;
  const written = new Date(p.written_at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  const mins = Math.max(1, Math.round(p.words / 220));
  const html = `<div style="max-width:560px;margin:0 auto;padding:28px 18px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#121211;line-height:1.55;font-size:16px">
    <p style="font-family:Menlo,monospace;font-size:13px;letter-spacing:.08em;margin:0 0 20px">J &spades; JACK OF ALL TRADES</p>
    <p style="color:#6b6b66;font-size:14px;margin:0 0 6px">This week on the blog</p>
    <h1 style="font-size:26px;line-height:1.2;margin:0 0 6px">${esc(p.title)}</h1>
    <p style="color:#6b6b66;font-size:14px;margin:0 0 18px">First written in ${written} &middot; ${mins} min read</p>
    <p>${esc(p.intro)}</p>
    <p style="margin:22px 0"><a href="${link}" style="background:#c81e37;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:99px;font-weight:700;display:inline-block">Read the rest</a></p>
    <p style="margin:28px 0 0">Jack</p>
    <p style="color:#6b6b66;font-size:12px;margin-top:28px">You're getting this because you're a member of Jack of All Trades.<br>Jack of All Trades, 49 Station Road, Polegate, East Sussex, BN26 6EA<br><a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#6b6b66">Unsubscribe</a></p>
  </div>`;
  const text = `This week on the blog\n\n${p.title}\nFirst written in ${written}. ${mins} min read.\n\n${p.intro}\n\nRead the rest: ${link}\n\nJack\n\n--\nYou're getting this because you're a member of Jack of All Trades.\nJack of All Trades, 49 Station Road, Polegate, East Sussex, BN26 6EA\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}`;
  return { subject: p.title, html, text, link };
}

/** Copies any picture still on Medium's servers into our own storage, so posts don't depend on Medium. */
async function hostPictures() {
  const { data, error } = await admin.from('blog_posts').select('medium_id, body_html').like('body_html', '%medium.com/%').limit(20);
  if (error) throw error;
  for (const p of data ?? []) {
    let html: string = p.body_html;
    for (const [, src] of html.matchAll(/<img src="(https:\/\/[a-z0-9.-]*medium\.com\/[^"]+)"/g)) {
      const res = await fetch(src);
      const type = res.headers.get('content-type')?.split(';')[0] ?? '';
      if (!res.ok || !type.startsWith('image/')) { console.error('Picture not copied', src, res.status); continue; }
      const path = `medium/${p.medium_id}-${src.split('/').pop()!.replace(/[^a-zA-Z0-9.]/g, '')}`;
      const { error: upErr } = await admin.storage.from('blog').upload(path, await res.arrayBuffer(), { contentType: type, upsert: true });
      if (upErr) { console.error('Picture not saved', src, upErr); continue; }
      html = html.replaceAll(src, admin.storage.from('blog').getPublicUrl(path).data.publicUrl);
    }
    if (html !== p.body_html) await admin.from('blog_posts').update({ body_html: html }).eq('medium_id', p.medium_id);
  }
}

/** Adds Medium posts published since the last look, so the queue keeps up with what Jack writes. */
async function importNew(): Promise<number> {
  const res = await fetch(FEED, { headers: { 'User-Agent': 'JackOfAllTradesBlog/1.0 (+https://jackofalltrades.life)' } });
  if (!res.ok) throw new Error(`Medium replied ${res.status}`);
  const xml = await res.text();
  const get = (item: string, tag: string) => (item.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`)) ?? [])[1]?.trim() ?? '';
  const posts = xml.split('<item>').slice(1).map((item) => toPost({
    title: decode(get(item, 'title')), url: decode(get(item, 'link')), html: get(item, 'content:encoded'), date: get(item, 'pubDate'),
  })).filter((p) => p.words >= 150); // comment replies also turn up as posts
  const { data, error } = await admin.from('blog_posts').upsert(posts, { onConflict: 'medium_id', ignoreDuplicates: true }).select('medium_id');
  if (error) throw error;
  return data?.length ?? 0;
}

async function preview() {
  let added = 0;
  try { added = await importNew(); } catch (err) { console.error('Medium import failed; carrying on with the queue', err); }
  try { await hostPictures(); } catch (err) { console.error('Copying pictures failed', err); }
  const p = await nextPost();
  if (!p) return { added, preview: 'queue empty' };
  if (p.status === 'approved') return { added, preview: 'already approved' };
  const mail = memberEmail(p);
  await resend('/emails', {
    from: 'Jack of All Trades <hello@jackofalltrades.life>',
    to: [JACK],
    subject: `Approve this week's blog: ${p.title}`,
    html: `<div style="max-width:560px;margin:0 auto;padding:20px 18px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#121211;line-height:1.55;font-size:16px;background:#f1efe9">
      <p style="margin:0 0 10px"><strong>Next up for members on Sunday morning.</strong> Nothing goes out unless you approve it.</p>
      ${p.note ? `<p style="margin:0 0 10px;padding:10px 12px;border:2px solid #c81e37;border-radius:8px;background:#fff"><strong>Check this one:</strong> ${esc(p.note)}</p>` : ''}
      <p style="margin:0 0 10px"><a href="${mail.link}" style="font-weight:700;color:#121211">Read it in full, then approve or skip it</a>. Sign in with your admin account first.</p>
      <p style="margin:0;color:#6b6b66;font-size:14px">Below is the email members will get.</p>
    </div>${mail.html.replaceAll('{{{RESEND_UNSUBSCRIBE_URL}}}', '#')}`,
  });
  return { added, preview: p.slug };
}

async function send() {
  const p = await nextPost();
  if (!p || p.status !== 'approved') return { sent: false, reason: p ? 'not approved' : 'queue empty' };
  // Claim it first: if two runs overlap, only one gets the row.
  const { data: claimed, error } = await admin.from('blog_posts')
    .update({ status: 'sending', live_at: new Date().toISOString() })
    .eq('medium_id', p.medium_id).eq('status', 'approved').select('medium_id');
  if (error) throw error;
  if (!claimed?.length) return { sent: false, reason: 'already claimed' };
  try {
    const segments = (await resend('/segments?limit=100')).data as { id: string; name: string }[];
    const segment = segments.find((s) => s.name === SEGMENT_NAME);
    if (!segment) throw new Error('No Members segment');
    const mail = memberEmail(p);
    const made = await resend('/broadcasts', {
      name: `Blog: ${p.title}`.slice(0, 100), segment_id: segment.id, from: 'Jack <hello@jackofalltrades.life>', reply_to: 'jackofalltrades.life@gmail.com',
      subject: mail.subject, html: mail.html, text: mail.text,
    });
    await admin.from('blog_posts').update({ broadcast_id: made.id }).eq('medium_id', p.medium_id);
    await resend(`/broadcasts/${made.id}/send`, {});
    await admin.from('blog_posts').update({ status: 'sent' }).eq('medium_id', p.medium_id);
    return { sent: true, slug: p.slug };
  } catch (err) {
    console.error('Blog email failed', p.slug, err);
    await admin.from('jack_alerts').upsert(
      { kind: 'blog', message: `"${p.title}" is live on the blog, but its email to members may not have gone out. Check Broadcasts in Resend before sending it again.`, dedupe: `blog-${p.medium_id}` },
      { onConflict: 'dedupe', ignoreDuplicates: true },
    );
    return { sent: false, reason: 'email failed' };
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const given = req.headers.get('x-cron-secret') ?? '';
  const { data: ok } = given.length >= 32 ? await admin.rpc('cron_secret_matches', { p_secret: given }) : { data: false };
  if (ok !== true) return json({ error: 'Not allowed' }, 401);
  const { job } = (await req.json().catch(() => ({}))) as { job?: string };
  try {
    if (job === 'preview') return json(await preview());
    if (job === 'send') return json(await send());
    return json({ error: 'Unknown job' }, 400);
  } catch (err) {
    console.error('blog-weekly failed', job, err);
    return json({ error: 'Failed' }, 500);
  }
});
