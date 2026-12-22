-- Jack can write posts on the site itself: drafts, a place in the queue, and pictures.
alter table public.blog_posts drop constraint blog_posts_status_check;
alter table public.blog_posts add constraint blog_posts_status_check
  check (status in ('draft', 'queued', 'approved', 'sending', 'sent', 'skipped'));
alter table public.blog_posts alter column medium_url drop not null;

-- The queue's running order. The archive runs in the order it was written; "next" slots a post in ahead of it.
alter table public.blog_posts add column queue_at timestamptz;
update public.blog_posts set queue_at = written_at;
create function private.blog_queue_at() returns trigger language plpgsql set search_path = '' as $$
begin new.queue_at := coalesce(new.queue_at, new.written_at); return new; end $$;
create trigger blog_posts_queue_at before insert on public.blog_posts for each row execute function private.blog_queue_at();
alter table public.blog_posts alter column queue_at set not null;
drop index public.blog_posts_queue_idx;
create index blog_posts_queue_idx on public.blog_posts (status, queue_at);

create or replace function public.blog_admin_next(p_slug text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.blog_posts;
begin
  if not private.is_admin() then return null; end if;
  select * into r from public.blog_posts b
   where case when p_slug is null then b.status in ('queued', 'approved') else b.slug = p_slug end
   order by b.queue_at limit 1;
  if not found then return null; end if;
  return to_jsonb(r) || jsonb_build_object(
    'is_next', r.medium_id = (select b.medium_id from public.blog_posts b where b.status in ('queued', 'approved') order by b.queue_at limit 1),
    'left', (select count(*) from public.blog_posts b where b.status in ('queued', 'approved')));
end $$;

-- Jack only: drafts, the queue in order, then skipped posts.
create function public.blog_admin_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('slug', b.slug, 'title', b.title, 'status', b.status, 'flagged', b.note is not null) order by b.queue_at)
    from public.blog_posts b where b.status in ('draft', 'queued', 'approved', 'skipped')), '[]'::jsonb);
end $$;
revoke execute on function public.blog_admin_list() from public, anon;
grant execute on function public.blog_admin_list() to authenticated;

-- Jack only: save a new post or an edit. p_place: 'draft', 'next', 'end', or null to leave it where it is.
create function public.blog_admin_save(p_medium_id text, p_title text, p_body_html text, p_excerpt text, p_intro text, p_words int, p_place text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.blog_posts; v_id text; v_slug text; v_base text; v_status text; v_queue timestamptz; n int := 1;
  lo timestamptz; hi timestamptz;
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 200 then raise exception 'Give it a title'; end if;
  if length(coalesce(p_body_html, '')) > 400000 then raise exception 'That post is too long'; end if;
  if p_place is not null and p_place not in ('draft', 'next', 'end') then raise exception 'Unknown place'; end if;
  -- Only the tags the site renders. Anything else is refused, whatever the browser sent.
  if position('<' in regexp_replace(p_body_html,
    '</?(p|h2|h3|ul|ol|li|blockquote|strong|em|figure|figcaption|pre|code|a)>|<(br|hr)>|<a href="(https?://|mailto:)[^"<>]*" target="_blank" rel="noopener noreferrer">|<img src="https://[^"<>]*" alt="[^"<>]*" loading="lazy"( referrerpolicy="no-referrer")?>',
    '', 'g')) > 0 then raise exception 'That post has formatting the site can''t show'; end if;

  if p_medium_id is not null then
    select * into r from public.blog_posts where medium_id = p_medium_id for update;
    if not found then raise exception 'No such post'; end if;
    if r.status = 'sending' then raise exception 'That post is going out right now'; end if;
    if r.status = 'sent' then p_place := null; end if;
  elsif p_place is null then p_place := 'draft';
  end if;

  v_slug := r.slug;
  if r.medium_id is null or r.status = 'draft' then
    v_base := btrim(left(btrim(regexp_replace(regexp_replace(lower(p_title), '[''’]', '', 'g'), '[^a-z0-9]+', '-', 'g'), '-'), 70), '-');
    if v_base in ('', 'write') then v_base := 'post'; end if;
    v_slug := v_base;
    while exists (select 1 from public.blog_posts b where b.slug = v_slug and b.medium_id is distinct from r.medium_id) loop
      n := n + 1; v_slug := v_base || '-' || n;
    end loop;
  end if;

  v_status := case when p_place = 'draft' then 'draft' when p_place is not null then 'queued' else r.status end;
  v_queue := coalesce(r.queue_at, now());
  if p_place = 'end' then
    v_queue := greatest(now(), (select max(b.queue_at) + interval '1 second' from public.blog_posts b where b.medium_id is distinct from r.medium_id));
  elsif p_place = 'next' then
    -- Ahead of everything waiting, but behind a post already approved for this Sunday.
    select min(b.queue_at) into hi from public.blog_posts b where b.status = 'queued' and b.medium_id is distinct from r.medium_id;
    select max(b.queue_at) into lo from public.blog_posts b where b.status = 'approved' and b.medium_id is distinct from r.medium_id and (hi is null or b.queue_at < hi);
    v_queue := case when hi is null then coalesce(lo + interval '1 second', now()) when lo is null then hi - interval '1 day' else lo + (hi - lo) / 2 end;
  end if;

  if r.medium_id is null then
    v_id := 'joat-' || replace(gen_random_uuid()::text, '-', '');
    insert into public.blog_posts (medium_id, slug, title, body_html, excerpt, intro, words, written_at, status, queue_at)
    values (v_id, v_slug, btrim(p_title), p_body_html, coalesce(p_excerpt, ''), coalesce(p_intro, ''), coalesce(p_words, 0), now(), v_status, v_queue);
  else
    update public.blog_posts set slug = v_slug, title = btrim(p_title), body_html = p_body_html, excerpt = coalesce(p_excerpt, ''),
      intro = coalesce(p_intro, ''), words = coalesce(p_words, 0), status = v_status, queue_at = v_queue,
      written_at = case when r.status = 'draft' then now() else written_at end,
      approved_at = case when v_status = 'approved' then approved_at when v_status = 'sent' then approved_at end
    where medium_id = r.medium_id;
  end if;
  return v_slug;
end $$;
revoke execute on function public.blog_admin_save(text, text, text, text, text, int, text) from public, anon;
grant execute on function public.blog_admin_save(text, text, text, text, text, int, text) to authenticated;

create function public.blog_admin_delete_draft(p_medium_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from public.blog_posts where medium_id = p_medium_id and status = 'draft';
  if not found then raise exception 'Only drafts can be deleted'; end if;
end $$;
revoke execute on function public.blog_admin_delete_draft(text) from public, anon;
grant execute on function public.blog_admin_delete_draft(text) to authenticated;

-- Pictures in posts. Anyone can view one by its address; only Jack can add them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blog', 'blog', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
create policy "Jack adds blog pictures" on storage.objects for insert to authenticated with check (bucket_id = 'blog' and private.is_admin());
