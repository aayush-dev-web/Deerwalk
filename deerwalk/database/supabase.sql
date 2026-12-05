-- SajiloCare queue manager schema and policies.
-- Safe to re-run in Supabase SQL Editor.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists account_role text not null default 'patient',
  add column if not exists phone text,
  add column if not exists gender text;

alter table public.profiles
  drop constraint if exists profiles_gender_check;

update public.profiles
set gender = 'other'
where gender = 'non_binary';

alter table public.profiles
  add constraint profiles_gender_check
  check (gender in ('female', 'male', 'other'));

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_account_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_account_role_check
      check (account_role in ('patient', 'staff', 'admin'));
  end if;
end;
$$;

create table if not exists public.hospitals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  name text not null,
  average_consultation_minutes integer not null default 15
    check (average_consultation_minutes between 1 and 240),
  appointment_open_time time not null default time '09:00',
  appointment_close_time time not null default time '17:00',
  appointment_slot_minutes integer not null default 30
    check (appointment_slot_minutes between 10 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (hospital_id, name)
);

alter table public.hospitals
  add column if not exists timezone text not null default 'Asia/Kathmandu';
alter table public.departments
  add column if not exists appointment_open_time time not null default time '09:00',
  add column if not exists appointment_close_time time not null default time '17:00',
  add column if not exists appointment_slot_minutes integer not null default 30;

insert into public.hospitals (name, active)
select 'abc', true
where not exists (
  select 1 from public.hospitals where lower(trim(name)) = 'abc'
);

insert into public.departments (hospital_id, name)
select h.id, 'General Medicine'
from public.hospitals h
where lower(trim(h.name)) = 'abc'
  and not exists (
    select 1 from public.departments d
    where d.hospital_id = h.id and lower(trim(d.name)) = 'general medicine'
  );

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

create table if not exists public.hospital_members (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role text not null check (member_role in ('staff', 'admin')),
  created_at timestamptz not null default now(),
  unique (hospital_id, user_id)
);

create table if not exists public.staff_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  requested_hospital_name text not null
    check (char_length(trim(requested_hospital_name)) between 2 and 160),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null
);

create table if not exists public.daily_token_counters (
  department_id uuid not null references public.departments(id) on delete cascade,
  queue_date date not null,
  last_number integer not null default 0,
  primary key (department_id, queue_date)
);

create table if not exists public.queue_tokens (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id),
  patient_id uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  patient_name text not null,
  patient_phone text,
  queue_date date not null default current_date,
  token_number integer not null,
  status text not null default 'waiting'
    check (status in ('waiting', 'called', 'completed', 'skipped', 'cancelled')),
  estimated_wait_minutes integer not null default 0
    check (estimated_wait_minutes >= 0),
  created_at timestamptz not null default now(),
  called_at timestamptz,
  completed_at timestamptz,
  unique (department_id, queue_date, token_number)
);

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

create index if not exists queue_tokens_patient_date_idx
  on public.queue_tokens (patient_id, queue_date, created_at desc);
create index if not exists queue_tokens_department_date_idx
  on public.queue_tokens (department_id, queue_date, token_number);
create unique index if not exists queue_tokens_one_active_patient_idx
  on public.queue_tokens (department_id, queue_date, patient_id)
  where patient_id is not null and status in ('waiting', 'called');

create or replace function public.user_has_hospital_role(p_hospital_id uuid, p_allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.hospital_members hm
    where hm.hospital_id = p_hospital_id
      and hm.user_id = (select auth.uid())
      and hm.member_role = any (p_allowed_roles)
  );
$$;

create or replace function public.user_has_department_access(p_department_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.departments d
    join public.hospital_members hm on hm.hospital_id = d.hospital_id
    where d.id = p_department_id
      and hm.user_id = (select auth.uid())
      and hm.member_role in ('staff', 'admin')
  );
$$;

alter table public.profiles enable row level security;
alter table public.hospitals enable row level security;
alter table public.departments enable row level security;
alter table public.hospital_members enable row level security;
alter table public.staff_access_requests enable row level security;
alter table public.daily_token_counters enable row level security;
alter table public.queue_tokens enable row level security;
alter table public.appointments enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users can create their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "Read own profile" on public.profiles;
drop policy if exists "Update own profile details" on public.profiles;
create policy "Read own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);
create policy "Update own profile details"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Read active hospitals or assigned hospitals" on public.hospitals;
create policy "Read active hospitals or assigned hospitals"
  on public.hospitals for select
  to authenticated
  using (active or public.user_has_hospital_role(id, array['staff', 'admin']));

drop policy if exists "Read active departments or assigned departments" on public.departments;
create policy "Read active departments or assigned departments"
  on public.departments for select
  to authenticated
  using (
    public.user_has_hospital_role(hospital_id, array['staff', 'admin'])
    or (
      active
      and exists (
        select 1 from public.hospitals h
        where h.id = hospital_id and h.active
      )
    )
  );

drop policy if exists "Read own hospital membership" on public.hospital_members;
create policy "Read own hospital membership"
  on public.hospital_members for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.user_has_hospital_role(hospital_id, array['admin'])
  );

drop policy if exists "Read own staff access request" on public.staff_access_requests;
create policy "Read own staff access request"
  on public.staff_access_requests for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Read own or assigned queue tokens" on public.queue_tokens;
create policy "Read own or assigned queue tokens"
  on public.queue_tokens for select
  to authenticated
  using (
    patient_id = (select auth.uid())
    or public.user_has_department_access(department_id)
  );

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

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, phone) on public.profiles to authenticated;
revoke all on public.hospitals, public.departments, public.hospital_members, public.queue_tokens from anon, authenticated;
grant select on public.hospitals, public.departments, public.hospital_members, public.queue_tokens to authenticated;
revoke all on public.staff_access_requests from anon, authenticated;
grant select on public.staff_access_requests to authenticated;
revoke all on public.daily_token_counters from anon, authenticated;
revoke all on public.appointments, public.notifications from anon, authenticated;
grant select on public.appointments to authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

drop function if exists public.create_staff_invite(uuid, timestamptz);
drop function if exists public.claim_staff_invite(text, text);
drop function if exists public.activate_staff_with_invite(text);
drop table if exists public.staff_invites;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_staff boolean := new.raw_user_meta_data->>'requested_account_type' = 'hospital_staff';
  v_is_demo_staff boolean := lower(new.email) = 'diwashgiri64@gmail.com';
begin
  insert into public.profiles (id, email, display_name, avatar_url, gender, account_role)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      split_part(new.email, '@', 1)
    ),
    coalesce(
      nullif(new.raw_user_meta_data->>'avatar_url', ''),
      nullif(new.raw_user_meta_data->>'picture', '')
    ),
    case
      when new.raw_user_meta_data->>'gender' in ('female', 'male', 'other')
        then new.raw_user_meta_data->>'gender'
      else null
    end,
    case when v_is_demo_staff then 'staff' else 'patient' end
  )
  on conflict (id) do update set
    email = excluded.email,
    display_name = coalesce(excluded.display_name, public.profiles.display_name),
    avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
    gender = coalesce(excluded.gender, public.profiles.gender),
    account_role = case
      when lower(excluded.email) = 'diwashgiri64@gmail.com' then 'staff'
      else public.profiles.account_role
    end;

  if v_is_demo_staff then
    insert into public.hospital_members (hospital_id, user_id, member_role)
    select h.id, new.id, 'staff'
    from public.hospitals h
    where lower(trim(h.name)) = 'abc'
    on conflict (hospital_id, user_id)
    do update set member_role = excluded.member_role;
  elsif v_is_staff then
    insert into public.staff_access_requests (user_id, requested_hospital_name)
    values (
      new.id,
      coalesce(
        nullif(trim(new.raw_user_meta_data->>'requested_hospital_name'), ''),
        'Not provided'
      )
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

insert into public.profiles (id, email, display_name, avatar_url, gender)
select
  u.id,
  u.email,
  coalesce(
    nullif(u.raw_user_meta_data->>'full_name', ''),
    nullif(u.raw_user_meta_data->>'name', ''),
    split_part(u.email, '@', 1)
  ),
  coalesce(
    nullif(u.raw_user_meta_data->>'avatar_url', ''),
    nullif(u.raw_user_meta_data->>'picture', '')
  ),
  case
    when u.raw_user_meta_data->>'gender' in ('female', 'male', 'other')
      then u.raw_user_meta_data->>'gender'
    else null
  end
from auth.users u
where not exists (
  select 1 from public.profiles p where p.id = u.id
)
on conflict (id) do nothing;

insert into public.staff_access_requests (user_id, requested_hospital_name)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data->>'requested_hospital_name'), ''),
    'Not provided'
  )
from auth.users u
where u.raw_user_meta_data->>'requested_account_type' = 'hospital_staff'
on conflict (user_id) do nothing;

update public.profiles p
set account_role = 'staff'
from auth.users u
where p.id = u.id
  and lower(u.email) = 'diwashgiri64@gmail.com';

insert into public.hospital_members (hospital_id, user_id, member_role)
select h.id, u.id, 'staff'
from auth.users u
join public.profiles p on p.id = u.id
join public.hospitals h on lower(trim(h.name)) = 'abc'
where lower(u.email) = 'diwashgiri64@gmail.com'
on conflict (hospital_id, user_id)
do update set member_role = excluded.member_role;

update public.staff_access_requests sar
set status = 'approved',
    reviewed_at = coalesce(sar.reviewed_at, now())
from auth.users u
where sar.user_id = u.id
  and lower(u.email) = 'diwashgiri64@gmail.com';

create or replace function public.request_queue_token(p_department_id uuid)
returns public.queue_tokens
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text;
  v_role text;
  v_average_minutes integer;
  v_waiting_count integer;
  v_next_number integer;
  v_queue_date date := current_date;
  v_token public.queue_tokens;
begin
  if v_user_id is null then
    raise exception 'Sign in to request a queue token.';
  end if;

  select p.display_name, p.account_role
    into v_name, v_role
    from public.profiles p
    where p.id = v_user_id;
  if v_role is distinct from 'patient' then
    raise exception 'Only patient accounts can request online tokens.';
  end if;

  select d.average_consultation_minutes
    into v_average_minutes
    from public.departments d
    join public.hospitals h on h.id = d.hospital_id
    where d.id = p_department_id and d.active and h.active;
  if not found then
    raise exception 'That hospital service is not currently accepting tokens.';
  end if;

  select count(*)::integer
    into v_waiting_count
    from public.queue_tokens qt
    where qt.department_id = p_department_id
      and qt.queue_date = v_queue_date
      and qt.status in ('waiting', 'called');

  insert into public.daily_token_counters (department_id, queue_date, last_number)
  values (p_department_id, v_queue_date, 1)
  on conflict (department_id, queue_date)
  do update set last_number = public.daily_token_counters.last_number + 1
  returning last_number into v_next_number;

  begin
    insert into public.queue_tokens (
      department_id, patient_id, created_by, patient_name, queue_date,
      token_number, estimated_wait_minutes
    )
    values (
      p_department_id,
      v_user_id,
      v_user_id,
      coalesce(nullif(trim(v_name), ''), 'Patient'),
      v_queue_date,
      v_next_number,
      v_waiting_count * v_average_minutes
    )
    returning * into v_token;
  exception
    when unique_violation then
      raise exception 'You already have an active token for this service today.';
  end;
  return v_token;
end;
$$;

create or replace function public.issue_walk_in_token(
  p_department_id uuid,
  p_patient_name text,
  p_patient_phone text default null
)
returns public.queue_tokens
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_next_number integer;
  v_queue_date date := current_date;
  v_token public.queue_tokens;
begin
  if v_user_id is null or not public.user_has_department_access(p_department_id) then
    raise exception 'You are not authorized to register walk-in patients for this service.';
  end if;
  if length(trim(coalesce(p_patient_name, ''))) < 2 or length(trim(p_patient_name)) > 120 then
    raise exception 'Enter a patient name between 2 and 120 characters.';
  end if;
  if length(trim(coalesce(p_patient_phone, ''))) > 30 then
    raise exception 'Phone number must be 30 characters or fewer.';
  end if;
  if not exists (
    select 1 from public.departments d
    join public.hospitals h on h.id = d.hospital_id
    where d.id = p_department_id and d.active and h.active
  ) then
    raise exception 'That hospital service is not currently accepting tokens.';
  end if;

  insert into public.daily_token_counters (department_id, queue_date, last_number)
  values (p_department_id, v_queue_date, 1)
  on conflict (department_id, queue_date)
  do update set last_number = public.daily_token_counters.last_number + 1
  returning last_number into v_next_number;

  insert into public.queue_tokens (
    department_id, created_by, patient_name, patient_phone, queue_date, token_number
  )
  values (
    p_department_id,
    v_user_id,
    trim(p_patient_name),
    nullif(trim(coalesce(p_patient_phone, '')), ''),
    v_queue_date,
    v_next_number
  )
  returning * into v_token;
  return v_token;
end;
$$;

create or replace function public.update_queue_token(p_token_id uuid, p_action text)
returns public.queue_tokens
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token public.queue_tokens;
begin
  if p_action not in ('called', 'completed', 'skipped') then
    raise exception 'Invalid queue action.';
  end if;

  select * into v_token
    from public.queue_tokens
    where id = p_token_id
    for update;
  if not found then
    raise exception 'Queue token was not found.';
  end if;
  if not public.user_has_department_access(v_token.department_id) then
    raise exception 'You are not authorized to manage this queue.';
  end if;
  if (p_action = 'called' and v_token.status <> 'waiting')
    or (p_action in ('completed', 'skipped') and v_token.status <> 'called') then
    raise exception 'This token has already changed. Refresh the queue and try again.';
  end if;

  update public.queue_tokens
    set status = p_action,
        called_at = case when p_action = 'called' then now() else called_at end,
        completed_at = case when p_action in ('completed', 'skipped') then now() else completed_at end
    where id = p_token_id
    returning * into v_token;
  return v_token;
end;
$$;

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

revoke all on function public.user_has_hospital_role(uuid, text[]) from public, anon, authenticated;
revoke all on function public.user_has_department_access(uuid) from public, anon, authenticated;
revoke all on function public.request_queue_token(uuid) from public, anon, authenticated;
revoke all on function public.issue_walk_in_token(uuid, text, text) from public, anon, authenticated;
revoke all on function public.update_queue_token(uuid, text) from public, anon, authenticated;
revoke all on function public.available_appointment_slots(uuid, date) from public, anon, authenticated;
revoke all on function public.book_appointment(uuid, date, time) from public, anon, authenticated;
revoke all on function public.cancel_appointment(uuid) from public, anon, authenticated;
revoke all on function public.update_appointment_status(uuid, text) from public, anon, authenticated;
revoke all on function public.create_due_appointment_reminders() from public, anon, authenticated;
revoke all on function public.mark_notification_read(uuid) from public, anon, authenticated;
grant execute on function public.user_has_hospital_role(uuid, text[]) to authenticated;
grant execute on function public.user_has_department_access(uuid) to authenticated;
grant execute on function public.request_queue_token(uuid) to authenticated;
grant execute on function public.issue_walk_in_token(uuid, text, text) to authenticated;
grant execute on function public.update_queue_token(uuid, text) to authenticated;
grant execute on function public.available_appointment_slots(uuid, date) to authenticated;
grant execute on function public.book_appointment(uuid, date, time) to authenticated;
grant execute on function public.cancel_appointment(uuid) to authenticated;
grant execute on function public.update_appointment_status(uuid, text) to authenticated;
grant execute on function public.create_due_appointment_reminders() to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
