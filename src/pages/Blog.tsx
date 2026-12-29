import { useEffect, useState } from 'react';
import { PublicHeader, setLandingIntent } from '../components/PublicHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Link, useRouter } from '../router';
import { useStore } from '../store';
import { supabase } from '../supabase';
import { fetchAdminPost, fetchQueue, type AdminPost, type QueueItem } from './BlogPost';

type SitePost = { medium_id: string; slug: string; title: string; excerpt: string; written_at: string; live_at: string };

const day = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function Blog() {
  const [posts, setPosts] = useState<SitePost[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { state } = useStore();
  const { navigate } = useRouter();
  const isAdmin = !!state.member?.isAdmin;
  const [next, setNext] = useState<AdminPost | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);

  // Only posts that have gone out in the weekly email. The rest of the archive stays hidden until its Sunday.
  useEffect(() => {
    let live = true;
    void supabase.from('blog_posts').select('medium_id, slug, title, excerpt, written_at, live_at')
      .lte('live_at', new Date().toISOString()).order('live_at', { ascending: false })
      .then(({ data, error }) => { if (live) { setPosts((data as SitePost[] | null) ?? []); setFailed(!!error); } });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!isAdmin) { setNext(null); setQueue([]); return; }
    let live = true;
    void fetchAdminPost().then((p) => { if (live) setNext(p); });
    void fetchQueue().then((q) => { if (live) setQueue(q); });
    return () => { live = false; };
  }, [isAdmin]);

  useEffect(() => {
    const before = document.title;
    document.title = 'Blog · Jack of All Trades';
    return () => { document.title = before; };
  }, []);

  const lists: [string, QueueItem[]][] = [
    ['Drafts', queue.filter((q) => q.status === 'draft')],
    ['The queue', queue.filter((q) => q.status === 'queued' || q.status === 'approved')],
    ['Skipped', queue.filter((q) => q.status === 'skipped')],
  ];

  return (
    <div className="landing blog-page">
      <PublicHeader here="blog" />

      <main>
        <section className="band band--paper">
          <div className="wrap stack-24 services-hero">
            <p className="eyebrow">Blog</p>
            <h1 className="display-l">What I'm thinking about</h1>
            <p className="lede">I write about whatever I'm learning at the time, and there's usually something hidden in each post for you to find.</p>
            {state.status !== 'loading' && !state.member && (
              <div className="blog-join">
                <p><strong>Join the Open Hand and get my blog in your inbox every Sunday.</strong> It's free, and you can unsubscribe whenever you like.</p>
                <button type="button" className="btn btn--accent" onClick={() => { setLandingIntent('joinfree'); navigate('/'); }}>Join free</button>
              </div>
            )}
          </div>
        </section>

        {isAdmin && (
          <section className="band band--paper blog-next" aria-label="Next blog email">
            <div className="wrap card stack-16">
              <p className="eyebrow">Only you can see this</p>
              {next ? (<>
              <h2 className="display-s">Next up: {next.title}</h2>
              <p>
                {next.status === 'approved'
                  ? 'Approved. It goes live and out to members on Sunday morning.'
                  : 'Waiting for you. Nothing goes out on Sunday unless you approve it.'}{' '}
                {next.left} {next.left === 1 ? 'post' : 'posts'} in the queue.
              </p>
              </>) : <h2 className="display-s">Nothing in the queue</h2>}
              <div className="blog-decide__row">
                {next && <Link to={`/blog/${next.slug}`} className="btn btn--accent">{next.status === 'approved' ? 'See the post' : 'Read and decide'}</Link>}
                <Link to="/blog/write" className="btn btn--outline">Write a post</Link>
              </div>
              {lists.map(([label, items]) => items.length > 0 && (
                <details key={label} className="queue">
                  <summary>{label} ({items.length})</summary>
                  <ol>
                    {items.map((q) => (
                      <li key={q.slug}>
                        <Link to={q.status === 'draft' ? `/blog/write/${q.slug}` : `/blog/${q.slug}`}>{q.title}</Link>
                        {q.status === 'approved' && ' (approved)'}{q.flagged && q.status !== 'skipped' && ' (check this one)'}
                      </li>
                    ))}
                  </ol>
                </details>
              ))}
            </div>
          </section>
        )}

        <section className="band band--surface" aria-label="Posts" aria-busy={posts === null}>
          <div className="wrap">
            {posts === null ? (
              <ul className="post-grid">
                {[0, 1, 2].map((i) => <li key={i} className="post-card post-card--loading" aria-hidden="true"><span /><span /><span /><span /></li>)}
              </ul>
            ) : posts.length === 0 ? (
              <div className="card blog-empty">
                <p>{failed ? "The posts didn't load just now. Please refresh the page." : 'A new post lands here every Sunday morning. The first one is on its way.'}</p>
              </div>
            ) : (
              <ul className="post-grid">
                {posts.map((p) => (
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
            )}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
