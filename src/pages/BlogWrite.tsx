import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { PublicHeader } from '../components/PublicHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Link, useRouter } from '../router';
import { useStore } from '../store';
import { supabase } from '../supabase';
import { fetchAdminPost, type AdminPost } from './BlogPost';
import { shrinkPicture, summarise, tidy, tidyHtml, tidyText } from './blogEditor';

type Place = 'draft' | 'next' | 'end' | null;

/** Jack only: write a post, or edit one. #/blog/write and #/blog/write/<slug>. */
export function BlogWrite({ slug }: { slug?: string }) {
  const { state } = useStore();
  const { navigate } = useRouter();
  const isAdmin = !!state.member?.isAdmin;
  const [post, setPost] = useState<AdminPost | null>(null);
  const [ready, setReady] = useState(false);
  const [missing, setMissing] = useState(false);
  const [title, setTitle] = useState('');
  const [words, setWords] = useState(0);
  const [panel, setPanel] = useState<'link' | 'picture' | null>(null);
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sureDelete, setSureDelete] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const start = useRef<{ title: string; html: string }>({ title: '', html: '' });
  const dirty = useRef(false);
  const key = `joat-blog-${slug ?? 'new'}`;

  useEffect(() => {
    const before = document.title;
    document.title = `${slug ? 'Edit' : 'Write'} a post · Jack of All Trades`;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* older browsers */ }
    return () => { document.title = before; };
  }, [slug]);

  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    void (async () => {
      const p = slug ? await fetchAdminPost(slug) : null;
      if (!live) return;
      if (slug && !p) { setMissing(true); return; }
      let from = { title: p?.title ?? '', html: p?.body_html ?? '' };
      try {
        const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as { title: string; html: string } | null;
        if (kept && (kept.title || kept.html) && (kept.title !== from.title || kept.html !== from.html)) {
          from = { title: kept.title, html: tidyHtml(kept.html) };
          dirty.current = true;
          setMessage("We've brought back what you hadn't saved last time.");
        }
      } catch { /* storage is off; nothing to bring back */ }
      setPost(p);
      setTitle(from.title);
      start.current = from;
      setReady(true);
    })();
    return () => { live = false; };
  }, [isAdmin, slug, key]);

  useEffect(() => {
    if (!ready || !box.current) return;
    box.current.innerHTML = start.current.html || '<p><br></p>';
    setWords(summarise(tidy(box.current)).words);
  }, [ready]);

  // Kept on this device as you type, in case the page closes.
  const keep = useCallback((t: string) => {
    dirty.current = true;
    if (!box.current) return;
    const html = tidy(box.current);
    setWords(summarise(html).words);
    try { localStorage.setItem(key, JSON.stringify({ title: t, html })); } catch { /* storage is off */ }
  }, [key]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const run = (cmd: string, value?: string) => {
    box.current?.focus();
    document.execCommand(cmd, false, value);
    keep(title);
  };
  const block = (tag: 'H2' | 'BLOCKQUOTE') => {
    box.current?.focus();
    const at = window.getSelection()?.anchorNode;
    const el = at instanceof Element ? at : at?.parentElement;
    run('formatBlock', el?.closest(tag) ? 'P' : tag);
  };
  const open = (which: 'link' | 'picture') => {
    const sel = window.getSelection();
    range.current = sel?.rangeCount && box.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setError(null);
    setPanel(panel === which ? null : which);
  };
  const back = () => {
    box.current?.focus();
    const sel = window.getSelection();
    if (range.current) { sel?.removeAllRanges(); sel?.addRange(range.current); }
    else if (box.current) { sel?.selectAllChildren(box.current); sel?.collapseToEnd(); }
  };
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

  const addLink = () => {
    const href = /^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    if (!url.trim()) return;
    back();
    if (range.current && !range.current.collapsed) run('createLink', href);
    else run('insertHTML', `<a href="${esc(href)}">${esc(url.trim())}</a>&nbsp;`);
    setUrl('');
    setPanel(null);
  };

  const addPicture = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const path = `posts/${crypto.randomUUID()}.jpg`;
      const { error: err } = await supabase.storage.from('blog').upload(path, await shrinkPicture(file), { contentType: 'image/jpeg' });
      if (err) throw err;
      const src = supabase.storage.from('blog').getPublicUrl(path).data.publicUrl;
      back();
      run('insertHTML', `<figure><img src="${esc(src)}" alt="${esc(alt.trim())}"></figure><p><br></p>`);
      setFile(null);
      setAlt('');
      setPanel(null);
    } catch {
      setError("That picture didn't upload. Try a JPG or PNG.");
    }
    setBusy(false);
  };

  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    // A few words go in as plain text, so they don't break the line you're on.
    if (!text.includes('\n') && !/<(p|h[1-6]|li|img|figure)[\s>]/i.test(html)) document.execCommand('insertText', false, text);
    else document.execCommand('insertHTML', false, (html ? tidyHtml(html) : '') || tidyText(text));
    keep(title);
  };

  const save = async (place: Place) => {
    if (!box.current) return;
    const html = tidy(box.current);
    setError(null);
    setMessage(null);
    if (!title.trim()) { setError('Give it a title first.'); return; }
    if (place !== 'draft' && !html) { setError('Write something first.'); return; }
    setBusy(true);
    const s = summarise(html);
    const { data, error: err } = await supabase.rpc('blog_admin_save', {
      p_medium_id: post?.medium_id ?? null, p_title: title.trim(), p_body_html: html,
      p_excerpt: s.excerpt, p_intro: s.intro, p_words: s.words, p_place: place,
    });
    setBusy(false);
    if (err || typeof data !== 'string') { setError("That didn't save. Your writing is still here, so please try again."); return; }
    dirty.current = false;
    try { localStorage.removeItem(key); } catch { /* storage is off */ }
    if (place !== 'draft') { navigate(`/blog/${data}`); return; }
    if (data !== slug) navigate(`/blog/write/${data}`);
    setMessage('Draft saved.');
  };

  const remove = async () => {
    if (!post) return;
    setBusy(true);
    const { error: err } = await supabase.rpc('blog_admin_delete_draft', { p_medium_id: post.medium_id });
    setBusy(false);
    if (err) { setError("That didn't delete. Please try again."); return; }
    dirty.current = false;
    try { localStorage.removeItem(key); } catch { /* storage is off */ }
    navigate('/blog');
  };

  const fresh = !post || post.status === 'draft' || post.status === 'skipped';
  const tool = (label: string, onClick: () => void, pressed?: boolean) => (
    <button type="button" className="write-tool" disabled={busy} aria-expanded={pressed} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
  );

  return (
    <div className="landing blog-page">
      <PublicHeader here="blog" />
      <main className="band band--surface">
        <div className="wrap blog-post stack-24">
          <p><Link to="/blog">← Blog</Link></p>
          {state.status === 'loading' || (isAdmin && !ready && !missing) ? <p className="muted" role="status">Loading…</p>
            : !isAdmin ? <p>This page is only for Jack. Sign in with your admin account to write.</p>
              : missing ? <p>That post isn't here.</p> : (
                <>
                  <h1 className="display-l">{slug ? 'Edit post' : 'Write a post'}</h1>
                  <div className="field">
                    <label className="label" htmlFor="write-title">Title</label>
                    <input id="write-title" className="input write-title" maxLength={200} value={title} onChange={(e) => { setTitle(e.target.value); keep(e.target.value); }} />
                  </div>
                  <div className="field">
                    <span className="label" id="write-label">Your post</span>
                    <p className="small muted" id="write-hint">Type here, or paste from anywhere. Headings, bold, lists and links come across.</p>
                    <div className="write-bar" role="group" aria-label="Formatting">
                      {tool('Heading', () => block('H2'))}
                      {tool('Bold', () => run('bold'))}
                      {tool('Italic', () => run('italic'))}
                      {tool('List', () => run('insertUnorderedList'))}
                      {tool('Quote', () => block('BLOCKQUOTE'))}
                      {tool('Link', () => open('link'), panel === 'link')}
                      {tool('Picture', () => open('picture'), panel === 'picture')}
                      {tool('Undo', () => run('undo'))}
                    </div>
                    {panel === 'link' && (
                      <form className="write-panel" onSubmit={(e) => { e.preventDefault(); addLink(); }}>
                        <label className="label" htmlFor="write-url">Web address</label>
                        <input id="write-url" className="input" inputMode="url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} />
                        <button type="submit" className="btn btn--accent">Add link</button>
                      </form>
                    )}
                    {panel === 'picture' && (
                      <form className="write-panel" onSubmit={(e) => { e.preventDefault(); void addPicture(); }}>
                        <label className="label" htmlFor="write-file">Picture</label>
                        <input id="write-file" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                        <label className="label" htmlFor="write-alt">What's in it? <span className="muted">(read out to people who can't see it)</span></label>
                        <input id="write-alt" className="input" maxLength={200} value={alt} onChange={(e) => setAlt(e.target.value)} />
                        <button type="submit" className="btn btn--accent" disabled={!file || busy}>{busy ? 'Adding…' : 'Add picture'}</button>
                      </form>
                    )}
                    <div ref={box} className="write-box blog-post__body" contentEditable role="textbox" aria-multiline="true" aria-labelledby="write-label" aria-describedby="write-hint"
                      onInput={() => keep(title)} onPaste={paste} onDrop={(e) => e.preventDefault()} suppressContentEditableWarning />
                    <p className="small muted">{words.toLocaleString('en-GB')} {words === 1 ? 'word' : 'words'}</p>
                  </div>
                  {error && <p className="form-error" role="alert">{error}</p>}
                  <p role="status" className={message ? undefined : 'sr-only'}>{message}</p>
                  {fresh ? (
                    <div className="stack-16">
                      <div className="blog-decide__row">
                        <button type="button" className="btn btn--accent" disabled={busy} onClick={() => save('next')}>Make it next</button>
                        <button type="button" className="btn btn--outline" disabled={busy} onClick={() => save('end')}>Add to the back of the queue</button>
                        <button type="button" className="btn btn--outline" disabled={busy} onClick={() => save('draft')}>Save as draft</button>
                      </div>
                      <p className="small muted">Nothing goes out yet. You'll see the finished post next, and approve it there.</p>
                      {post?.status === 'draft' && (sureDelete ? (
                        <div className="blog-decide__row">
                          <button type="button" className="btn btn--accent" disabled={busy} onClick={remove}>Yes, delete this draft</button>
                          <button type="button" className="btn btn--outline" onClick={() => setSureDelete(false)}>Keep it</button>
                        </div>
                      ) : <p><button type="button" className="write-delete" onClick={() => setSureDelete(true)}>Delete this draft</button></p>)}
                    </div>
                  ) : (
                    <div className="blog-decide__row">
                      <button type="button" className="btn btn--accent" disabled={busy} onClick={() => save(null)}>Save changes</button>
                      {post?.status === 'queued' && !post.is_next && <button type="button" className="btn btn--outline" disabled={busy} onClick={() => save('next')}>Save and make it next</button>}
                      <Link to={`/blog/${post?.slug}`} className="btn btn--outline">Back to the post</Link>
                    </div>
                  )}
                </>
              )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
