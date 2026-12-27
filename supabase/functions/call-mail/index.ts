// call-mail: emails about 1:1 calls. Called by the database only (a trigger on public.bookings, and pg_cron).
//
//   { "job": "event", "event": "booked" | "moved" | "cancelled", ... }  the moment a booking changes. Tells Jack
//        (unless he made the change), and, when "confirm" is true, sends the member their confirmation.
//   { "job": "reminder" }  every morning. If there are calls tomorrow, reminds Jack to send the links.
//
// What a member wants to talk about never goes in an email: it can be very personal, so Jack reads it on the
// site. If Resend refuses a notice for Jack, it's saved to public.jack_alerts and the hourly member-mail job
// tries again. Uses the same RESEND_API_KEY, cron secret and optional ALERT_EMAIL as member-mail.
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';

const SITE = 'https://jackofalltrades.life';
const JACK = Deno.env.get('ALERT_EMAIL') ?? 'jackofalltrades.life@gmail.com';
const PLAN: Record<string, string> = { open: 'Open Hand', deck: 'Full Deck', ace: 'Ace', royal: 'Royal Flush' };

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Event = {
  event: 'booked' | 'moved' | 'cancelled'; member_id: string; name: string | null; tier: string | null;
  date: string; time: string; old_date?: string | null; old_time?: string | null; has_topic: boolean;
  by_admin: boolean; confirm: boolean; at: string;
};

async function send(mail: { from: string; to: string; subject: string; html: string; reply_to?: string }, key: string) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ ...mail, to: [mail.to] }),
    });
    if (res.ok) return;
    if (res.status === 429 && attempt < 3) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** "07:00" -> "7am", "18:45" -> "6:45pm" */
function clock(t: string): string {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
const when = (d: string, t: string) => `${day(d)} at ${clock(t)}`;
const ukDate = (offset = 0) => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  return new Date(Date.parse(`${today}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
};

const button = (label: string) =>
  `<p style="margin:22px 0"><a href="${SITE}/#/ace" style="background:#c81e37;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:99px;font-weight:700;display:inline-block">${label}</a></p>`;
const page = (body: string, foot: string) => `<!doctype html><html><body style="margin:0;background:#fafaf7;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#121211;line-height:1.55;font-size:16px">
  <div style="max-width:560px;margin:0 auto;padding:28px 18px">
    <p style="font-family:Menlo,monospace;font-size:13px;letter-spacing:.08em;margin:0 0 20px">J &spades; JACK OF ALL TRADES</p>
    ${body}
    <p style="color:#6b6b66;font-size:12px;margin-top:28px">${foot}</p>
  </div></body></html>`;

async function emailOf(id: string): Promise<string | null> {
  const { data } = await admin.auth.admin.getUserById(id);
  return data?.user?.email ?? null;
}

/** Tells Jack; if the email can't go, leaves it for the hourly alerts instead. */
async function tellJack(subject: string, body: string, key: string, plain: string, replyTo: string | null) {
  try {
    await send({
      from: 'Jack of All Trades <hello@jackofalltrades.life>', to: JACK, subject,
      html: page(body, 'Sent to you as the admin. Members never see this email.'), ...(replyTo ? { reply_to: replyTo } : {}),
    }, key);
    return true;
  } catch (err) {
    console.error('Call notice to Jack failed; saving it as an alert', err);
    await admin.from('jack_alerts').upsert({ kind: 'call', message: plain, dedupe: key }, { onConflict: 'dedupe', ignoreDuplicates: true });
    return false;
  }
}

function memberEmail(e: Event): { subject: string; html: string } {
  const hi = `<p style="margin:0 0 16px">Hi ${esc(e.name || 'there')},</p>`;
  const slot = `<p style="font-size:20px;font-weight:700;margin:0 0 4px">${when(e.date, e.time)}</p><p style="color:#6b6b66;margin:0 0 16px">UK time &middot; 45 minutes &middot; video call</p>`;
  const next = `<p>I'll send you the video link the day before. If you need to change the time or cancel, you can do it on the site up to the end of the day before.</p>`;
  const foot = `You're getting this because you have a 1:1 call with me through ${SITE.replace('https://', '')}. Reply to this email and it comes straight to me.`;
  const sign = '<p style="margin:28px 0 0">Jack</p>';
  if (e.event === 'cancelled') {
    const why = e.by_admin
      ? `<p>I'm sorry, I've had to cancel our call on ${when(e.date, e.time)}. You can pick another time that suits you on the site.</p>`
      : `<p>Our call on ${when(e.date, e.time)} is cancelled, as you asked. Whenever you're ready, you can pick another time on the site.</p>`;
    return { subject: `Your 1:1 on ${day(e.date)} is cancelled`, html: page(hi + why + button('Pick another time') + sign, foot) };
  }
  const lead = e.event === 'moved' ? '<p>Our call has moved. Here’s the new time:</p>' : '<p>Our call is booked. I’m looking forward to it.</p>';
  const topic = e.has_topic ? '' : '<p>If there’s something you’d like to talk about, add it to your booking so I can think about it beforehand.</p>';
  return { subject: `Your 1:1 is ${e.event === 'moved' ? 'moved to' : 'booked for'} ${when(e.date, e.time)}`, html: page(hi + lead + slot + next + topic + button('See your booking') + sign, foot) };
}

async function onEvent(e: Event) {
  const email = await emailOf(e.member_id);
  const who = e.name ?? 'Someone who has closed their account';
  const key = `call-${e.event}-${e.member_id}-${e.at}`.replace(/[^a-zA-Z0-9-]/g, '');
  const out = { jack: false, member: false };
  if (!e.by_admin) {
    const verb = { booked: 'booked a 1:1', moved: 'moved their 1:1', cancelled: 'cancelled their 1:1' }[e.event];
    const soon = e.event !== 'cancelled' && e.date <= ukDate(1);
    const plain = `${who} ${verb}: ${when(e.date, e.time)}.${soon ? ' Send the video link today.' : ''}`;
    const body = `<h1 style="font-size:24px;line-height:1.25;margin:0 0 14px">${esc(who)} ${verb}</h1>
      <p style="font-size:20px;font-weight:700;margin:0 0 4px">${e.event === 'cancelled' ? `<s>${when(e.date, e.time)}</s>` : when(e.date, e.time)}</p>
      ${e.event === 'moved' && e.old_date && e.old_time ? `<p style="color:#6b6b66;margin:0 0 4px">Was ${when(e.old_date, e.old_time)}</p>` : ''}
      <p style="color:#6b6b66;margin:0 0 16px">${[PLAN[e.tier ?? ''], email].filter(Boolean).map((x) => esc(x as string)).join(' &middot; ')}</p>
      ${e.event === 'cancelled' ? '' : `<p>${e.has_topic ? 'They’ve said what they’d like to talk about. It’s private, so it’s on the site, not in this email.' : 'They haven’t said what they’d like to talk about.'}</p>
      <p>${soon ? '<strong>This call is tomorrow, so send the video link today.</strong>' : 'You’ll get a reminder to send the video link the morning before.'}${email ? ' Replying to this email goes straight to them.' : ''}</p>`}
      ${button('See your calls')}`;
    out.jack = await tellJack(`${who} ${verb}: ${when(e.date, e.time)}`, body, key, plain, email);
  }
  if (e.confirm && email) {
    try {
      await send({ from: 'Jack <hello@jackofalltrades.life>', to: email, reply_to: 'jackofalltrades.life@gmail.com', ...memberEmail(e) }, `${key}-member`);
      out.member = true;
    } catch (err) {
      console.error('Call confirmation to the member failed', err);
      await admin.from('jack_alerts').upsert({ kind: 'call', message: `${who}'s email about their 1:1 (${e.event}: ${when(e.date, e.time)}) didn't send. Worth telling them yourself.`, dedupe: `${key}-member` }, { onConflict: 'dedupe', ignoreDuplicates: true });
    }
  }
  return out;
}

async function reminder() {
  const date = ukDate(1);
  const { data: calls, error } = await admin.from('bookings').select('member_id, slot_time, topic').eq('slot_date', date).order('slot_time');
  if (error) throw error;
  if (!calls?.length) return { calls: 0 };
  const { data: people } = await admin.from('profiles').select('id, name, tier').in('id', calls.map((c) => c.member_id));
  const rows = await Promise.all(calls.map(async (c) => {
    const p = people?.find((x) => x.id === c.member_id);
    return { name: p?.name ?? 'Member', plan: PLAN[p?.tier ?? ''] ?? '', email: await emailOf(c.member_id), time: clock(c.slot_time), topic: !!c.topic?.trim() };
  }));
  const one = rows.length === 1;
  const subject = one ? `Send ${rows[0].name} the video link: call tomorrow at ${rows[0].time}` : `Send ${rows.length} video links: calls tomorrow`;
  const body = `<h1 style="font-size:24px;line-height:1.25;margin:0 0 14px">${one ? 'You have a call tomorrow' : `You have ${rows.length} calls tomorrow`}</h1>
    <p style="margin:0 0 14px">${day(date)}. Send ${one ? 'the video link' : 'each video link'} today.</p>
    ${rows.map((r) => `<div style="border:1px solid #e4e2dc;border-radius:12px;padding:14px;margin:0 0 10px"><strong>${r.time} &middot; ${esc(r.name)}</strong><br><span style="color:#6b6b66">${[r.plan, r.email].filter(Boolean).map((x) => esc(x as string)).join(' &middot; ')}</span>${r.topic ? '<br>They’ve added a topic. Read it on the site first.' : ''}</div>`).join('')}
    ${one && rows[0].email ? '<p>Replying to this email goes straight to them.</p>' : ''}${button('See your calls')}`;
  const sent = await tellJack(subject, body, `call-reminder-${date}`, `Send the video links for tomorrow's 1:1 calls: ${rows.map((r) => `${r.name} at ${r.time}`).join(', ')}.`, one ? rows[0].email : null);
  return { calls: rows.length, sent };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const given = req.headers.get('x-cron-secret') ?? '';
  const { data: ok } = given.length >= 32 ? await admin.rpc('cron_secret_matches', { p_secret: given }) : { data: false };
  if (ok !== true) return json({ error: 'Not allowed' }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.job === 'event') return json(await onEvent(body as Event));
    if (body.job === 'reminder') return json(await reminder());
    return json({ error: 'Unknown job' }, 400);
  } catch (err) {
    console.error('call-mail failed', body.job, err);
    return json({ error: 'Failed' }, 500);
  }
});
