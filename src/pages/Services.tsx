import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PublicHeader, setLandingIntent } from '../components/PublicHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Link, useRouter } from '../router';
import { supabase } from '../supabase';
import { OTHER_SERVICE, SERVICES } from '../services';

export function Services() {
  const { navigate } = useRouter();
  const [service, setService] = useState<string>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [company, setCompany] = useState(''); // left empty by people; bots fill it in
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const formRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const before = document.title;
    document.title = 'Advice & services · Jack of All Trades';
    return () => { document.title = before; };
  }, []);

  const ask = (id: string) => {
    setService(id);
    setSent(null);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 500);
  };

  const toMembership = () => {
    setLandingIntent('tiers');
    navigate('/');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const chosen = SERVICES.find((s) => s.id === service)?.name ?? (service === 'other' ? OTHER_SERVICE : '');
    if (!chosen) { setError("Choose which service you're asking about."); return; }
    if (message.trim().length < 10) { setError('Tell me a little more about what you need.'); return; }
    setBusy(true);
    const { data, error: err } = await supabase.functions.invoke('enquiry', {
      body: { name: name.trim(), email: email.trim(), phone: phone.trim(), service: chosen, message: message.trim(), company },
    });
    setBusy(false);
    if (err || !data?.ok) {
      let text = "That didn't send. Please try again, or email me at jackofalltrades.life@gmail.com.";
      try {
        const body = await (err as { context?: Response } | null)?.context?.json?.();
        if (body?.error) text = body.error;
      } catch { /* keep the general message */ }
      setError(text);
      return;
    }
    setSent(name.trim());
    setMessage('');
  };

  return (
    <div className="landing services-page">
      <PublicHeader here="services" />

      <main>
        <section className="band band--paper">
          <div className="wrap stack-24 services-hero">
            <p className="eyebrow">Advice &amp; services</p>
            <h1 className="display-l">A jack of all trades. Literally.</h1>
            <p className="lede">
              Alongside the membership, I take on work in person. Pick what you need, tell me a bit about it, and I'll come back to you with a price.
            </p>
          </div>
        </section>

        <section className="band band--block" aria-labelledby="advice-title">
          <div className="wrap advice">
            <div className="stack-16">
              <p className="eyebrow eyebrow--on-block">Advice</p>
              <h2 id="advice-title" className="display-m">Honest advice on where you're heading</h2>
              <p className="lede lede--on-block">
                That's what the membership is for: lessons from my own life, a question at the end of each one, and the Table to talk it through. On Royal Flush, you get a 1:1 call with me every week.
              </p>
            </div>
            <a href="#tiers" className="btn btn--light btn--lg" onClick={(e) => { e.preventDefault(); toMembership(); }}>See the membership</a>
          </div>
        </section>

        <section className="band band--surface" aria-labelledby="services-title">
          <div className="wrap stack-48">
            <div className="section-head">
              <p className="eyebrow">Services</p>
              <h2 id="services-title" className="display-l">What I can do for you</h2>
            </div>
            <ul className="service-grid">
              {SERVICES.map((s) => (
                <li key={s.id} className="service">
                  <span className={`service__pip ${s.suit === '♥' || s.suit === '♦' ? 'is-red' : ''}`} aria-hidden="true">{s.suit}</span>
                  <h3>{s.name}</h3>
                  <p>{s.blurb}</p>
                  <button type="button" className="btn btn--outline btn--sm service__ask" onClick={() => ask(s.id)}>
                    Ask for a price<span className="sr-only"> for {s.name.toLowerCase()}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="enquire" ref={formRef} className="band band--paper" aria-labelledby="enquire-title">
          <div className="wrap enquire">
            <div className="stack-16 enquire__intro">
              <p className="eyebrow">Ask for a price</p>
              <h2 id="enquire-title" className="display-l">Tell me what you need</h2>
              <p className="lede">Where you are, when suits you, and anything else that helps. I'll reply by email.</p>
            </div>

            {sent !== null ? (
              <div className="card enquire__done" role="status">
                <h3 className="display-s">Thanks, {sent}.</h3>
                <p>Your message is with me. I'll get back to you by email.</p>
                <button type="button" className="link-btn" onClick={() => setSent(null)}>Ask about something else</button>
              </div>
            ) : (
              <form className="card enquire__form stack-16" onSubmit={submit}>
                <div className="field">
                  <label className="label" htmlFor="enq-service">Service</label>
                  <select id="enq-service" className="input" required value={service} onChange={(e) => setService(e.target.value)}>
                    <option value="" disabled>Choose one</option>
                    {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    <option value="other">{OTHER_SERVICE}</option>
                  </select>
                </div>
                <div className="enquire__row">
                  <div className="field">
                    <label className="label" htmlFor="enq-name">Your name</label>
                    <input ref={nameRef} id="enq-name" className="input" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="enq-email">Email</label>
                    <input id="enq-email" className="input" type="email" autoComplete="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="enq-phone">Phone <span className="muted">(optional)</span></label>
                  <input id="enq-phone" className="input" type="tel" autoComplete="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="enq-message">What do you need?</label>
                  <textarea id="enq-message" className="input textarea" rows={5} required minLength={10} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
                </div>
                <div className="enquire__trap" aria-hidden="true">
                  <label htmlFor="enq-company">Company</label>
                  <input id="enq-company" tabIndex={-1} autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} />
                </div>
                {error && <p className="form-error" role="alert">{error}</p>}
                <button type="submit" className="btn btn--accent btn--lg" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
                <p className="small muted">
                  I'll only use your details to reply and arrange the work. If it's for a child, a parent or guardian should get in touch. See the <Link to="/privacy">privacy policy</Link>.
                </p>
              </form>
            )}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
