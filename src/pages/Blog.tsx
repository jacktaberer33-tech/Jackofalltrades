import { useEffect, useState } from 'react';
import { PublicHeader } from '../components/PublicHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Link } from '../router';
import { useStore } from '../store';
import { supabase, SUPABASE_URL } from '../supabase';
import { fetchAdminPost, type AdminPost } from './BlogPost';

type Post = { title: string; url: string; date: string | null; image: string | null; excerpt: string; tags: string[] };
type SitePost = { medium_id: string; slug: string; title: string; excerpt: string; written_at: string; live_at: string };
const MEDIUM = 'https://medium.com/@jacktaberer33';

const day = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function Blog() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [site, setSite] = useState<SitePost[]>([]);
  const isAdmin = !!useStore().state.member?.isAdmin;
  const [next, setNext] = useState<AdminPost | null>(null);

  // Posts that have gone out in the weekly email, to read here in full.
  useEffect(() => {
    let live = true;
    void supabase.from('blog_posts').select('medium_id, slug, title, excerpt, written_at, live_at')
      .lte('live_at', new Date().toISOString()).order('live_at', { ascending: false })
      .then(({ data }) => { if (live && data) setSite(data as SitePost[]); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!isAdmin) { setNext(null); return; }
    let live = true;
    void fetchAdminPost().then((p) => { if (live) setNext(p); });
    return () => { live = false; };
  }, [isAdmin]);

  const onSite = new Set(site.map((p) => p.medium_id));
  const latest = posts?.filter((p) => !onSite.has(p.url.split('-').pop() ?? '')) ?? null;

  useEffect(() => {
    const before = document.title;
    document.title = 'Blog · Jack of All Trades';
    return () => { document.title = before; };
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`${SUPABASE_URL}/functions/v1/blog-feed`)
      .then((r) => r.json())
      .then((body: { posts?: Post[]; error?: string }) => {
        if (!live) return;
        const list = Array.isArray(body.posts) ? body.posts : [];
        setPosts(list);
        setFailed(list.length === 0 && !!body.error);
      })
      .catch(() => { if (live) { setPosts([]); setFailed(true); } });
    return () => { live = false; };
  }, []);

  return (
    <div className="landing blog-page">
      <PublicHeader here="blog" />

      <main>
        <section className="band band--paper">
          <div className="wrap stack-24 services-hero">
            <p className="eyebrow">Blog</p>
            <h1 className="display-l">What I'm thinking about</h1>
            <p className="lede">I write about whatever I'm learning at the time, and there's usually something hidden in each post for you to find.</p>
            <p><a className="btn btn--outline" href={MEDIUM} target="_blank" rel="noopener noreferrer">Follow me on Medium<span className="sr-only"> (opens in a new tab)</span></a></p>
          </div>
        </section>

        {next && (
          <section className="band band--paper blog-next" aria-label="Next blog email">
            <div className="wrap card stack-16">
              <p className="eyebrow">Only you can see this</p>
              <h2 className="display-s">Next up: {next.title}</h2>
              <p>
                {next.status === 'approved'
                  ? 'Approved. It goes live and out to members on Sunday morning.'
                  : 'Waiting for you. Nothing goes out on Sunday unless you approve it.'}{' '}
                {next.left} {next.left === 1 ? 'post' : 'posts'} in the queue.
              </p>
              <p><Link to={`/blog/${next.slug}`} className="btn btn--accent">Read and decide</Link></p>
            </div>
          </section>
        )}

        {site.length > 0 && (
          <section className="band band--surface" aria-labelledby="weekly-title">
            <div className="wrap stack-24">
              <h2 id="weekly-title" className="display-m">From the archive</h2>
              <ul className="post-grid">
                {site.map((p) => (
                  <li key={p.medium_id} className="post-card">
                    <Link className="post-card__link" to={`/blog/${p.slug}`}>
                      <span className="post-card__body">
                        <span className="post-card__date">First written {day(p.written_at)}</span>
                        <span className="post-card__title">{p.title}</span>
                        <span className="post-card__excerpt">{p.excerpt}</span>
                        <span className="post-card__more">Read it here →</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <section className="band band--surface" aria-label="Posts" aria-busy={posts === null}>
          <div className="wrap stack-24">
            {site.length > 0 && <h2 className="display-m">Latest on Medium</h2>}
            {latest === null ? (
              <ul className="post-grid">
                {[0, 1, 2].map((i) => <li key={i} className="post-card post-card--loading" aria-hidden="true"><span /><span /><span /><span /></li>)}
              </ul>
            ) : latest.length === 0 ? (
              <div className="card blog-empty">
                <p>
                  {failed ? "The posts didn't load just now." : 'No posts here yet.'}{' '}
                  <a href={MEDIUM} target="_blank" rel="noopener noreferrer">Read them on Medium</a>.
                </p>
              </div>
            ) : (
              <ul className="post-grid">
                {latest.map((p) => (
                  <li key={p.url} className="post-card">
                    <a className="post-card__link" href={p.url} target="_blank" rel="noopener noreferrer">
                      {p.image && <img className="post-card__img" src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                      <span className="post-card__body">
                        {p.date && <span className="post-card__date">{day(p.date)}</span>}
                        <span className="post-card__title">{p.title}</span>
                        {p.excerpt && <span className="post-card__excerpt">{p.excerpt}</span>}
                        <span className="post-card__more">Read on Medium<span className="sr-only"> (opens in a new tab)</span> →</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
