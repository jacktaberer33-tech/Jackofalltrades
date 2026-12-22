-- Service enquiries from the Advice & services page. Written only by the enquiry function (service role);
-- RLS is on with no policies, so nobody can read or write them from the browser.
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  email text not null check (char_length(email) between 3 and 200),
  phone text check (phone is null or char_length(phone) <= 30),
  service text not null check (char_length(service) <= 40),
  message text not null check (char_length(message) between 10 and 2000),
  created_at timestamptz not null default now(),
  emailed_at timestamptz
);
alter table public.enquiries enable row level security;
revoke all on public.enquiries from anon, authenticated;
create index if not exists enquiries_email_created_idx on public.enquiries (email, created_at desc);
create index if not exists enquiries_created_idx on public.enquiries (created_at desc);

-- The privacy policy promises enquiries are deleted within 12 months.
select cron.schedule(
  'enquiries-cleanup',
  '42 3 * * *',
  $$delete from public.enquiries where created_at < now() - interval '12 months'$$
);
