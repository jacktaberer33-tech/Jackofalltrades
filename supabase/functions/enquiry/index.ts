// enquiry: the "Ask for a price" form on the Advice & services page.
// Checks the details, keeps a copy in public.enquiries, and emails Jack straight away with Reply-To set to
// the person asking, so he can answer from his inbox. If that email fails, the enquiry is queued as an alert
// and the hourly member-mail run sends it instead. Nothing is emailed to the person asking.
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';

const SERVICES = ['Personal training', 'Swim teaching', 'Tutoring', 'Gardening', 'Drone piloting', 'Photography', 'Video editing', 'Something else'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+$/g, '').trim().slice(0, max) : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Something went wrong. Please try again.' }, 400); }

  // A hidden field that people never see. If it's filled in, it's a bot: say thanks and drop it.
  if (clean(body.company, 200)) return json({ ok: true });

  const name = clean(body.name, 80);
  const email = clean(body.email, 200).toLowerCase();
  const phone = clean(body.phone, 30);
  const service = clean(body.service, 40);
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : '';
  if (!name) return json({ error: 'Add your name.' }, 400);
  if (!EMAIL.test(email)) return json({ error: "That email address doesn't look right." }, 400);
  if (!SERVICES.includes(service)) return json({ error: "Choose which service you're asking about." }, 400);
  if (message.length < 10) return json({ error: 'Tell me a little more about what you need.' }, 400);
  if (phone && !/^[+()\d\s-]{6,30}$/.test(phone)) return json({ error: "That phone number doesn't look right." }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // Limits: a few per address an hour, and a ceiling for the whole site, so the form can't flood the inbox.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const [mine, recent] = await Promise.all([
    admin.from('enquiries').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', hourAgo),
    admin.from('enquiries').select('id', { count: 'exact', head: true }).gte('created_at', tenMinAgo),
  ]);
  if ((mine.count ?? 0) >= 3) return json({ error: "I've got your messages. I'll be in touch soon." }, 429);
  if ((recent.count ?? 0) >= 20) return json({ error: "Lots of messages at once. Please try again in a few minutes." }, 429);

  const { data: row, error: insertError } = await admin
    .from('enquiries')
    .insert({ name, email, phone: phone || null, service, message })
    .select('id, created_at')
    .single();
  if (insertError || !row) {
    console.error('Could not save enquiry', insertError);
    return json({ error: "That didn't send. Please try again, or email me at jackofalltrades.life@gmail.com." }, 500);
  }

  const when = new Date(row.created_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' });
  const lines = [
    ['Service', service],
    ['Name', name],
    ['Email', email],
    ...(phone ? [['Phone', phone]] : []),
    ['Sent', when],
  ];
  const html = `<!doctype html><html><body style="margin:0;background:#fafaf7;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#121211;line-height:1.5">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    <p style="font-family:Menlo,monospace;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#6b6b66;margin:0 0 12px">Jack of All Trades · new enquiry</p>
    <table style="border-collapse:collapse;margin:0 0 16px">${lines.map(([k, v]) => `<tr><td style="padding:2px 16px 2px 0;color:#6b6b66">${k}</td><td style="padding:2px 0"><strong>${esc(v)}</strong></td></tr>`).join('')}</table>
    <div style="background:#fff;border:1px solid #e4e2dc;border-radius:12px;padding:14px 16px;white-space:pre-wrap">${esc(message)}</div>
    <p style="color:#6b6b66;font-size:12px">Reply to this email to answer ${esc(name)} directly. Sent from the Advice &amp; services page.</p>
  </div></body></html>`;
  const text = `New enquiry: ${service}\n\n${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${message}\n\nReply to this email to answer ${name} directly.`;

  try {
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) throw new Error('RESEND_API_KEY is not set');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `enquiry-${row.id}` },
      body: JSON.stringify({
        from: Deno.env.get('MAIL_FROM') ?? 'Jack of All Trades <hello@jackofalltrades.life>',
        to: [Deno.env.get('ALERT_EMAIL') ?? 'jackofalltrades.life@gmail.com'],
        reply_to: email,
        subject: `New enquiry: ${service} · ${name}`,
        html,
        text,
      }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await admin.from('enquiries').update({ emailed_at: new Date().toISOString() }).eq('id', row.id);
  } catch (err) {
    console.error('Enquiry email failed; queued as an alert', row.id, err);
    await admin.from('jack_alerts').upsert(
      { kind: 'enquiry', message: `New enquiry (${service}) from ${name}, ${email}${phone ? `, ${phone}` : ''}: ${message.slice(0, 300)}`, dedupe: `enquiry-${row.id}` },
      { onConflict: 'dedupe', ignoreDuplicates: true },
    );
  }
  return json({ ok: true });
});
