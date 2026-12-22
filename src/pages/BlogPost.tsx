import { useEffect, useState } from 'react';
import { PublicHeader } from '../components/PublicHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Link } from '../router';
import { useStore } from '../store';
import { supabase } from '../supabase';

type Post = { medium_id: string; title: string; body_html: string; words: number; written_at: string; live_at: string | null };
export type AdminPost = Post & {
  slug: string; intro: string; note: string | null; is_next: boolean; left: number;
  status: 'draft' | 'queued' | 'approved' | 'sending' | 'sent' | 'skipped';
};

/** Jack only: the next post in the weekly queue, or a given one. Anyone else gets null. */
export async function fetchAdminPost(slug?: string): Promise<AdminPost | null> {
  const { data } = await supabase.rpc('blog_admin_next', { p_slug: slug ?? null });
  return (data as AdminPost | null) ?? null;
}

export type QueueItem = { slug: string; title: string; status: 'draft' | 'queued' | 'approved' | 'skipped'; flagged: boolean };
export async function fetchQueue(): Promise<QueueItem[]> {
  const { data } = await supabase.rpc('blog_admin_list');
  return (data as QueueItem[] | null) ?? [];
}

export function BlogPost({ slug }: { slug: string }) {
  const { state } = useStore();
  const isAdmin = !!state.member?.isAdmin;
  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const [admin, setAdmin] = useState<AdminPost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === 'loading') return;
    let live = true;
    void (async () => {
      if (isAdmin) {
        const a = await fetchAdminPost(slug);
        if (!live) return;
        if (a) { setAdmin(a); setPost(a); return; }
      }
      const { data } = await supabase.from('blog_posts')
        .select('medium_id, title, body_html, words, written_at, live_at').eq('slug', slug).maybeSingle();
      if (live) setPost(data as Post | null);
    })();
    return () => { live = false; };
  }, [slug, isAdmin, state.status]);

  useEffect(() => {
    if (!post) return;
    const before = document.title;
    document.title = `${post.title} · Jack of All Trades`;
    return () => { document.title = before; };
  }, [post]);

  const decide = async (decision: 'approved' | 'skipped' | 'queued') => {
    if (!admin) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc('blog_admin_decide', { p_medium_id: admin.medium_id, p_decision: decision });
    if (err) setError("That didn't save. Please try again.");
    else setAdmin(await fetchAdminPost(slug));
    setBusy(false);
  };

  return (
    <div className="landing blog-page">
      <PublicHeader here="blog" />
      <main className="band band--surface">
        <article className="wrap blog-post stack-24">
          <p><Link to="/blog">← All posts</Link></p>
          {post === undefined && <p className="muted" role="status">Loading…</p>}
          {post === null && <p>That post isn't here. It may not be out yet.</p>}
          {admin && ['draft', 'sent'].includes(admin.status) && (
            <p><Link to={`/blog/write/${admin.slug}`} className="btn btn--outline">Edit this post</Link></p>
          )}
          {admin && ['queued', 'approved', 'skipped'].includes(admin.status) && (
            <div className="card stack-16 blog-decide">
              <p className="eyebrow">Only you can see this</p>
              {admin.note && <p className="form-error"><strong>Check this one:</strong> {admin.note}</p>}
              <p role="status">
                {admin.status === 'approved'
                  ? (admin.is_next ? 'Approved. It goes live and out to members on Sunday morning.' : 'Approved. It goes out on a Sunday once the posts before it are done.')
                  : admin.status === 'skipped' ? "Skipped. Members won't get this one."
                    : 'Not approved yet. Members only get it if you approve it.'}
              </p>
              <p className="small"><strong>What the email says:</strong> {admin.intro}</p>
              <div className="blog-decide__row">
                {admin.status === 'queued' ? (
                  <>
                    <button type="button" className="btn btn--accent" disabled={busy} onClick={() => decide('approved')}>Approve</button>
                    <button type="button" className="btn btn--outline" disabled={busy} onClick={() => decide('skipped')}>Skip this post</button>
                  </>
                ) : (
                  <button type="button" className="btn btn--outline" disabled={busy} onClick={() => decide('queued')}>Undo</button>
                )}
                {admin.status !== 'skipped' && <Link to={`/blog/write/${admin.slug}`} className="btn btn--outline">Edit</Link>}
                {admin.status === 'skipped' && <Link to="/blog" className="btn btn--accent">See the next one</Link>}
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
            </div>
          )}
          {post && (
            <>
              <header className="stack-16">
                <h1 className="display-l">{post.title}</h1>
                <p className="muted">
                  First written {new Date(post.written_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} · {Math.max(1, Math.round(post.words / 220))} min read
                </p>
              </header>
              {/* Reduced to a short list of safe tags on import: supabase/functions/blog-weekly/clean.ts */}
              <div className="blog-post__body" dangerouslySetInnerHTML={{ __html: post.body_html }} />
            </>
          )}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
