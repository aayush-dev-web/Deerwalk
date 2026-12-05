-- Optional demo data for SajiloCare.
-- Run after supabase.sql and, for appointments, supabase-features.sql.
-- Re-running this script updates the demo services rather than duplicating them.

begin;

with demo_hospital as (
  insert into public.hospitals (name, city, timezone, active)
  select 'SajiloCare Demo Hospital', 'Kathmandu', 'Asia/Kathmandu', true
  where not exists (
    select 1
    from public.hospitals
    where lower(name) = lower('SajiloCare Demo Hospital')
      and city = 'Kathmandu'
  )
  returning id
),
selected_hospital as (
  select id from demo_hospital
  union all
  select id
  from public.hospitals
  where lower(name) = lower('SajiloCare Demo Hospital')
    and city = 'Kathmandu'
  limit 1
)
insert into public.departments (
  hospital_id,
  name,
  average_consultation_minutes,
  appointment_open_time,
  appointment_close_time,
  appointment_slot_minutes,
  active
)
select
  selected_hospital.id,
  services.name,
  services.average_consultation_minutes,
  time '09:00',
  time '17:00',
  30,
  true
from selected_hospital
cross join (
  values
    ('General Medicine', 15),
    ('Pediatrics', 20),
    ('Orthopedics', 25)
) as services(name, average_consultation_minutes)
on conflict (hospital_id, name) do update
set average_consultation_minutes = excluded.average_consultation_minutes,
    appointment_open_time = excluded.appointment_open_time,
    appointment_close_time = excluded.appointment_close_time,
    appointment_slot_minutes = excluded.appointment_slot_minutes,
    active = true;

commit;

select
  h.name as hospital,
  h.city,
  h.timezone,
  d.name as service,
  d.average_consultation_minutes,
  d.appointment_open_time,
  d.appointment_close_time,
  d.appointment_slot_minutes
from public.hospitals h
join public.departments d on d.hospital_id = h.id
where h.name = 'SajiloCare Demo Hospital'
  and h.city = 'Kathmandu'
order by d.name;
