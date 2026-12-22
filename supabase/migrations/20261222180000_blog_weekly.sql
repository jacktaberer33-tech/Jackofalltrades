-- The weekly blog: Jack's Medium posts, oldest first. One at a time goes live on the site and out to members
-- on Sunday morning, only after Jack has approved that post. Posts are public once live_at has passed.
-- (The archive itself was loaded separately, from Jack's Medium export.)
create table public.blog_posts (
  medium_id text primary key,
  slug text not null unique,
  title text not null,
  body_html text not null,
  excerpt text not null default '',
  intro text not null default '',
  words int not null default 0,
  medium_url text not null,
  written_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued', 'approved', 'sending', 'sent', 'skipped')),
  note text,
  approved_at timestamptz,
  live_at timestamptz,
  broadcast_id text
);
create index blog_posts_queue_idx on public.blog_posts (status, written_at);
alter table public.blog_posts enable row level security;
revoke all on public.blog_posts from anon, authenticated;
-- `note` (Jack's own warnings) and the sending details stay out of reach of the website.
grant select (medium_id, slug, title, body_html, excerpt, words, medium_url, written_at, live_at) on public.blog_posts to anon, authenticated;
create policy "Live posts are public" on public.blog_posts for select to anon, authenticated using (live_at <= now());

-- Jack only: the post that's up next (or a given one by slug), with its email intro and any note.
create function public.blog_admin_next(p_slug text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.blog_posts;
begin
  if not private.is_admin() then return null; end if;
  select * into r from public.blog_posts b
   where case when p_slug is null then b.status in ('queued', 'approved') else b.slug = p_slug end
   order by b.written_at limit 1;
  if not found then return null; end if;
  return to_jsonb(r) || jsonb_build_object(
    'is_next', r.medium_id = (select b.medium_id from public.blog_posts b where b.status in ('queued', 'approved') order by b.written_at limit 1),
    'left', (select count(*) from public.blog_posts b where b.status in ('queued', 'approved')));
end $$;
revoke execute on function public.blog_admin_next(text) from public, anon;
grant execute on function public.blog_admin_next(text) to authenticated;

create function public.blog_admin_decide(p_medium_id text, p_decision text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'skipped', 'queued') then raise exception 'Unknown decision'; end if;
  update public.blog_posts
     set status = p_decision, approved_at = case when p_decision = 'approved' then now() end
   where medium_id = p_medium_id and status in ('queued', 'approved', 'skipped');
  if not found then raise exception 'That post has already gone out'; end if;
end $$;
revoke execute on function public.blog_admin_decide(text, text) from public, anon;
grant execute on function public.blog_admin_decide(text, text) to authenticated;

create function private.call_blog_weekly(p_job text)
returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://zbgktqrnnhntmozuzagk.supabase.co/functions/v1/blog-weekly',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := jsonb_build_object('job', p_job),
    timeout_milliseconds := 60000)
$$;
revoke execute on function private.call_blog_weekly(text) from public, anon, authenticated;
