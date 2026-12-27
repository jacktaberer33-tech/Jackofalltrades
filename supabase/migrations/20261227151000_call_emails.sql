-- Emails about 1:1 calls (see supabase/functions/call-mail). Jack hears the moment a call is booked, moved or
-- cancelled, and gets a reminder the morning before to send the video link.
create function private.call_call_mail(p_body jsonb)
returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://zbgktqrnnhntmozuzagk.supabase.co/functions/v1/call-mail',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := p_body,
    timeout_milliseconds := 30000)
$$;
revoke execute on function private.call_call_mail(jsonb) from public, anon, authenticated;

create function private.booking_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- Confirmation emails to members stay off until Jack has approved the wording.
  c_confirm constant boolean := false;
  b public.bookings; p record; v_event text;
begin
  if tg_op = 'DELETE' then b := old; v_event := 'cancelled';
  elsif tg_op = 'INSERT' then b := new; v_event := 'booked';
  else
    if new.slot_date = old.slot_date and new.slot_time = old.slot_time then return null; end if;
    b := new; v_event := 'moved';
  end if;
  if b.slot_date < private.today_london() then return null; end if;
  select name, tier into p from public.profiles where id = b.member_id;
  perform private.call_call_mail(jsonb_build_object(
    'job', 'event', 'event', v_event, 'member_id', b.member_id, 'name', p.name, 'tier', p.tier,
    'date', b.slot_date, 'time', b.slot_time,
    'old_date', case when tg_op = 'UPDATE' then old.slot_date end, 'old_time', case when tg_op = 'UPDATE' then old.slot_time end,
    'has_topic', coalesce(btrim(b.topic), '') <> '',
    'by_admin', coalesce(private.is_admin(), false), 'confirm', c_confirm, 'at', clock_timestamp()));
  return null;
exception when others then
  -- An email problem must never stop someone booking.
  raise warning 'booking_emails failed: %', sqlerrm;
  return null;
end $$;
revoke execute on function private.booking_emails() from public, anon, authenticated;
create trigger bookings_email after insert or update or delete on public.bookings
  for each row execute function private.booking_emails();

select cron.schedule('call-reminder', '0 8 * * *', $$select private.call_call_mail('{"job":"reminder"}'::jsonb)$$);
