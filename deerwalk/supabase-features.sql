-- Add appointment scheduling and in-app notifications to an existing SajiloCare
-- database created with supabase.sql. Safe to re-run in Supabase SQL Editor.

begin;

alter table public.hospitals
  add column if not exists timezone text not null default 'Asia/Kathmandu';

alter table public.departments
  add column if not exists appointment_open_time time not null default time '09:00',
  add column if not exists appointment_close_time time not null default time '17:00',
  add column if not exists appointment_slot_minutes integer not null default 30;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'departments_appointment_hours_check'
      and conrelid = 'public.departments'::regclass
  ) then
    alter table public.departments
      add constraint departments_appointment_hours_check
      check (appointment_open_time < appointment_close_time);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'departments_appointment_slot_minutes_check'
      and conrelid = 'public.departments'::regclass
  ) then
    alter table public.departments
      add constraint departments_appointment_slot_minutes_check
      check (appointment_slot_minutes between 10 and 120);
  end if;
end;
$$;

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  patient_name text not null,
  appointment_date date not null,
  appointment_time time not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'cancelled', 'completed', 'no_show')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz
);

alter table public.appointments
  add column if not exists patient_name text;
update public.appointments a
set patient_name = coalesce(nullif(p.display_name, ''), 'Patient')
from public.profiles p
where p.id = a.patient_id and a.patient_name is null;
alter table public.appointments
  alter column patient_name set not null;

create unique index if not exists appointments_one_active_slot_idx
  on public.appointments (department_id, appointment_date, appointment_time)
  where status = 'scheduled';
create index if not exists appointments_patient_schedule_idx
  on public.appointments (patient_id, appointment_date, appointment_time);
create index if not exists appointments_department_schedule_idx
  on public.appointments (department_id, appointment_date, appointment_time)
  where status = 'scheduled';

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  appointment_id uuid references public.appointments(id) on delete cascade,
  queue_token_id uuid references public.queue_tokens(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_recent_idx
  on public.notifications (user_id, created_at desc);
create unique index if not exists notifications_appointment_type_once_idx
  on public.notifications (appointment_id, type)
  where appointment_id is not null;
create unique index if not exists notifications_queue_type_once_idx
  on public.notifications (queue_token_id, type)
  where queue_token_id is not null;

alter table public.appointments enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Read own or assigned appointments" on public.appointments;
create policy "Read own or assigned appointments"
  on public.appointments for select
  to authenticated
  using (
    patient_id = (select auth.uid())
    or public.user_has_department_access(department_id)
  );

drop policy if exists "Read own notifications" on public.notifications;
create policy "Read own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Update own notification read state" on public.notifications;
create policy "Update own notification read state"
  on public.notifications for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.appointments, public.notifications from anon, authenticated;
grant select on public.appointments, public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create or replace function public.notify_appointment_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_title text;
  v_body text;
  v_type text;
begin
  if tg_op = 'INSERT' then
    v_type := 'appointment_booked';
    v_title := 'Appointment booked';
    v_body := 'Your appointment is scheduled for '
      || to_char(new.appointment_date, 'Mon FMDD, YYYY')
      || ' at ' || to_char(new.appointment_time, 'FMHH12:MI AM') || '.';
  elsif new.status is distinct from old.status then
    v_type := 'appointment_' || new.status;
    v_title := case new.status
      when 'cancelled' then 'Appointment cancelled'
      when 'completed' then 'Appointment completed'
      when 'no_show' then 'Appointment marked as missed'
      else 'Appointment updated'
    end;
    v_body := case new.status
      when 'cancelled' then 'Your appointment on '
        || to_char(new.appointment_date, 'Mon FMDD, YYYY')
        || ' at ' || to_char(new.appointment_time, 'FMHH12:MI AM') || ' was cancelled.'
      when 'completed' then 'Your appointment on '
        || to_char(new.appointment_date, 'Mon FMDD, YYYY')
        || ' has been marked complete.'
      when 'no_show' then 'Your appointment on '
        || to_char(new.appointment_date, 'Mon FMDD, YYYY')
        || ' has been marked as missed.'
      else 'Your appointment details have changed.'
    end;
  else
    return new;
  end if;

  insert into public.notifications (user_id, type, title, body, appointment_id)
  values (new.patient_id, v_type, v_title, v_body, new.id)
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists appointments_notify_changes on public.appointments;
create trigger appointments_notify_changes
  after insert or update on public.appointments
  for each row execute procedure public.notify_appointment_change();

create or replace function public.notify_queue_token_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_type text;
  v_title text;
  v_body text;
begin
  if new.patient_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_type := 'queue_token_booked';
    v_title := 'Queue token issued';
    v_body := 'Your token is #' || lpad(new.token_number::text, 3, '0') || '.';
  elsif new.status is distinct from old.status then
    v_type := 'queue_' || new.status;
    v_title := case new.status
      when 'called' then 'It is your turn'
      when 'completed' then 'Queue visit completed'
      when 'skipped' then 'Queue token skipped'
      when 'cancelled' then 'Queue token cancelled'
      else 'Queue status updated'
    end;
    v_body := 'Your token #' || lpad(new.token_number::text, 3, '0')
      || ' is now ' || replace(new.status, '_', ' ') || '.';
  else
    return new;
  end if;

  insert into public.notifications (user_id, type, title, body, queue_token_id)
  values (new.patient_id, v_type, v_title, v_body, new.id)
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists queue_tokens_notify_changes on public.queue_tokens;
create trigger queue_tokens_notify_changes
  after insert or update on public.queue_tokens
  for each row execute procedure public.notify_queue_token_change();

create or replace function public.available_appointment_slots(
  p_department_id uuid,
  p_appointment_date date
)
returns table (slot_time time, available boolean)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_timezone text;
  v_open time;
  v_close time;
  v_slot_minutes integer;
  v_today date;
  v_minute integer;
  v_slot time;
begin
  if v_user_id is null then
    raise exception 'Sign in to view appointment availability.';
  end if;

  select account_role into v_role
  from public.profiles where id = v_user_id;
  if v_role is distinct from 'patient' then
    raise exception 'Only patient accounts can book appointments.';
  end if;

  select h.timezone, d.appointment_open_time, d.appointment_close_time,
         d.appointment_slot_minutes
    into v_timezone, v_open, v_close, v_slot_minutes
    from public.departments d
    join public.hospitals h on h.id = d.hospital_id
    where d.id = p_department_id and d.active and h.active;
  if not found then
    raise exception 'That hospital service is not currently accepting appointments.';
  end if;

  v_timezone := coalesce(nullif(v_timezone, ''), 'Asia/Kathmandu');
  v_today := (now() at time zone v_timezone)::date;
  if p_appointment_date < v_today or p_appointment_date > v_today + 60 then
    raise exception 'Choose a date within the next 60 days.';
  end if;

  for v_minute in
    select generate_series(
      extract(hour from v_open)::integer * 60 + extract(minute from v_open)::integer,
      extract(hour from v_close)::integer * 60 + extract(minute from v_close)::integer - v_slot_minutes,
      v_slot_minutes
    )
  loop
    v_slot := make_time(v_minute / 60, v_minute % 60, 0);
    if (p_appointment_date + v_slot) at time zone v_timezone > now() then
      return query
      select v_slot, not exists (
        select 1
        from public.appointments a
        where a.department_id = p_department_id
          and a.appointment_date = p_appointment_date
          and a.appointment_time = v_slot
          and a.status = 'scheduled'
      );
    end if;
  end loop;
end;
$$;

create or replace function public.book_appointment(
  p_department_id uuid,
  p_appointment_date date,
  p_appointment_time time
)
returns public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_patient_name text;
  v_available boolean;
  v_appointment public.appointments;
begin
  if v_user_id is null then
    raise exception 'Sign in to book an appointment.';
  end if;
  select display_name into v_patient_name
  from public.profiles where id = v_user_id;

  select s.available into v_available
  from public.available_appointment_slots(p_department_id, p_appointment_date) s
  where s.slot_time = p_appointment_time;
  if not coalesce(v_available, false) then
    raise exception 'That appointment slot is unavailable. Choose another time.';
  end if;

  insert into public.appointments (
    department_id, patient_id, patient_name, appointment_date, appointment_time
  ) values (
    p_department_id, v_user_id, coalesce(nullif(trim(v_patient_name), ''), 'Patient'),
    p_appointment_date, p_appointment_time
  )
  returning * into v_appointment;
  return v_appointment;
exception
  when unique_violation then
    raise exception 'That appointment slot was just booked. Choose another time.';
end;
$$;

create or replace function public.cancel_appointment(p_appointment_id uuid)
returns public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_appointment public.appointments;
  v_timezone text;
begin
  if v_user_id is null then
    raise exception 'Sign in to cancel an appointment.';
  end if;

  select a.* into v_appointment
  from public.appointments a
  join public.departments d on d.id = a.department_id
  where a.id = p_appointment_id and a.patient_id = v_user_id
  for update of a;
  if not found then
    raise exception 'Appointment not found.';
  end if;
  select h.timezone into v_timezone
  from public.departments d
  join public.hospitals h on h.id = d.hospital_id
  where d.id = v_appointment.department_id;
  if v_appointment.status <> 'scheduled' then
    raise exception 'Only scheduled appointments can be cancelled.';
  end if;
  if (v_appointment.appointment_date + v_appointment.appointment_time)
      at time zone coalesce(nullif(v_timezone, ''), 'Asia/Kathmandu') <= now() then
    raise exception 'A started or past appointment cannot be cancelled.';
  end if;

  update public.appointments
    set status = 'cancelled', cancelled_at = now(), updated_at = now()
    where id = p_appointment_id
    returning * into v_appointment;
  return v_appointment;
end;
$$;

create or replace function public.update_appointment_status(
  p_appointment_id uuid,
  p_status text
)
returns public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_appointment public.appointments;
  v_timezone text;
begin
  if p_status not in ('completed', 'no_show') then
    raise exception 'Invalid appointment status.';
  end if;
  if (select auth.uid()) is null then
    raise exception 'Sign in to update an appointment.';
  end if;

  select a.* into v_appointment
  from public.appointments a
  join public.departments d on d.id = a.department_id
  where a.id = p_appointment_id
  for update of a;
  if not found then
    raise exception 'Appointment not found.';
  end if;
  select h.timezone into v_timezone
  from public.departments d
  join public.hospitals h on h.id = d.hospital_id
  where d.id = v_appointment.department_id;
  if not public.user_has_department_access(v_appointment.department_id) then
    raise exception 'You are not authorized to update this appointment.';
  end if;
  if v_appointment.status <> 'scheduled' then
    raise exception 'This appointment has already been updated.';
  end if;
  if (v_appointment.appointment_date + v_appointment.appointment_time)
      at time zone coalesce(nullif(v_timezone, ''), 'Asia/Kathmandu') > now() then
    raise exception 'A future appointment cannot be marked complete or missed.';
  end if;

  update public.appointments
    set status = p_status, updated_at = now()
    where id = p_appointment_id
    returning * into v_appointment;
  return v_appointment;
end;
$$;

create or replace function public.create_due_appointment_reminders()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_count integer;
begin
  if v_user_id is null then
    raise exception 'Sign in to check appointment reminders.';
  end if;

  insert into public.notifications (user_id, type, title, body, appointment_id)
  select
    a.patient_id,
    'appointment_reminder',
    'Upcoming appointment',
    'Your appointment is within 24 hours: '
      || to_char(a.appointment_date, 'Mon FMDD, YYYY')
      || ' at ' || to_char(a.appointment_time, 'FMHH12:MI AM') || '.',
    a.id
  from public.appointments a
  join public.departments d on d.id = a.department_id
  join public.hospitals h on h.id = d.hospital_id
  where a.patient_id = v_user_id
    and a.status = 'scheduled'
    and (a.appointment_date + a.appointment_time)
      at time zone coalesce(nullif(h.timezone, ''), 'Asia/Kathmandu')
      between now() and now() + interval '24 hours'
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to update notifications.';
  end if;
  update public.notifications
    set read_at = coalesce(read_at, now())
    where id = p_notification_id and user_id = (select auth.uid());
  if not found then
    raise exception 'Notification not found.';
  end if;
end;
$$;

revoke all on function public.available_appointment_slots(uuid, date) from public, anon, authenticated;
revoke all on function public.book_appointment(uuid, date, time) from public, anon, authenticated;
revoke all on function public.cancel_appointment(uuid) from public, anon, authenticated;
revoke all on function public.update_appointment_status(uuid, text) from public, anon, authenticated;
revoke all on function public.create_due_appointment_reminders() from public, anon, authenticated;
revoke all on function public.mark_notification_read(uuid) from public, anon, authenticated;
grant execute on function public.available_appointment_slots(uuid, date) to authenticated;
grant execute on function public.book_appointment(uuid, date, time) to authenticated;
grant execute on function public.cancel_appointment(uuid) to authenticated;
grant execute on function public.update_appointment_status(uuid, text) to authenticated;
grant execute on function public.create_due_appointment_reminders() to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;

commit;
