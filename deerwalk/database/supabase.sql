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
  add column if not exists phone text;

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
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (hospital_id, name)
);

create table if not exists public.hospital_members (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role text not null check (member_role in ('staff', 'admin')),
  created_at timestamptz not null default now(),
  unique (hospital_id, user_id)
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
alter table public.daily_token_counters enable row level security;
alter table public.queue_tokens enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users can create their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "Read own profile" on public.profiles;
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

drop policy if exists "Read own or assigned queue tokens" on public.queue_tokens;
create policy "Read own or assigned queue tokens"
  on public.queue_tokens for select
  to authenticated
  using (
    patient_id = (select auth.uid())
    or public.user_has_department_access(department_id)
  );

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, phone) on public.profiles to authenticated;
revoke all on public.hospitals, public.departments, public.hospital_members, public.queue_tokens from anon, authenticated;
grant select on public.hospitals, public.departments, public.hospital_members, public.queue_tokens to authenticated;
revoke all on public.daily_token_counters from anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update set
    email = excluded.email,
    display_name = coalesce(excluded.display_name, public.profiles.display_name),
    avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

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

revoke all on function public.user_has_hospital_role(uuid, text[]) from public, anon, authenticated;
revoke all on function public.user_has_department_access(uuid) from public, anon, authenticated;
revoke all on function public.request_queue_token(uuid) from public, anon, authenticated;
revoke all on function public.issue_walk_in_token(uuid, text, text) from public, anon, authenticated;
revoke all on function public.update_queue_token(uuid, text) from public, anon, authenticated;
grant execute on function public.user_has_hospital_role(uuid, text[]) to authenticated;
grant execute on function public.user_has_department_access(uuid) to authenticated;
grant execute on function public.request_queue_token(uuid) to authenticated;
grant execute on function public.issue_walk_in_token(uuid, text, text) to authenticated;
grant execute on function public.update_queue_token(uuid, text) to authenticated;
