-- Jack approved the wording on 27 December 2026: members now get a confirmation when a 1:1 is booked, moved or cancelled.
create or replace function private.booking_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c_confirm constant boolean := true;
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
