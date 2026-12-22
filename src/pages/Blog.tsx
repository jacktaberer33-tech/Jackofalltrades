import { useEffect, useState } from 'react';
import { PublicHeader } from '../components/PublicHeader';
import { SiteFooter } from '../components/SiteFooter';
import { SUPABASE_URL } from '../supabase';

type Post = { title: string; url: string; date: string | null; image: string | null; excerpt: string; tags: string[] };
const MEDIUM = 'https://medium.com/@jacktaberer33';

const day = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function Blog() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [failed, setFailed] = useState(false);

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

        <section className="band band--surface" aria-label="Posts" aria-busy={posts === null}>
          <div className="wrap">
            {posts === null ? (
              <ul className="post-grid">
                {[0, 1, 2].map((i) => <li key={i} className="post-card post-card--loading" aria-hidden="true"><span /><span /><span /></li>)}
              </ul>
            ) : posts.length === 0 ? (
              <div className="card blog-empty">
                <p>
                  {failed ? "The posts didn't load just now." : 'No posts here yet.'}{' '}
                  <a href={MEDIUM} target="_blank" rel="noopener noreferrer">Read them on Medium</a>.
                </p>
              </div>
            ) : (
              <ul className="post-grid">
                {posts.map((p) => (
                  <li key={p.url} className="post-card">
                    <a className="post-card__link" href={p.url} target="_blank" rel="noopener noreferrer">
                      {p.image ? <img className="post-card__img" src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="post-card__img post-card__img--blank" aria-hidden="true">J</span>}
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
