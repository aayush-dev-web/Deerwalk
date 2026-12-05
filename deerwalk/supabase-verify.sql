-- Run in Supabase SQL Editor to confirm the SajiloCare database setup.

select
  required.object_name,
  case
    when required.object_type = 'table'
      then to_regclass('public.' || required.object_name) is not null
    else to_regprocedure(required.object_name) is not null
  end as installed
from (
  values
    ('table', 'profiles'),
    ('table', 'hospitals'),
    ('table', 'departments'),
    ('table', 'hospital_members'),
    ('table', 'staff_access_requests'),
    ('table', 'queue_tokens'),
    ('table', 'appointments'),
    ('table', 'notifications'),
    ('function', 'public.request_queue_token(uuid)'),
    ('function', 'public.issue_walk_in_token(uuid,text,text)'),
    ('function', 'public.update_queue_token(uuid,text)'),
    ('function', 'public.available_appointment_slots(uuid,date)'),
    ('function', 'public.book_appointment(uuid,date,time)'),
    ('function', 'public.cancel_appointment(uuid)'),
    ('function', 'public.update_appointment_status(uuid,text)'),
    ('function', 'public.create_due_appointment_reminders()'),
    ('function', 'public.mark_notification_read(uuid)')
) as required(object_type, object_name)
order by required.object_type, required.object_name;

select
  (select count(*) from public.hospitals where active) as active_hospitals,
  (select count(*) from public.departments where active) as active_services,
  (select count(*) from public.appointments) as appointments,
  (select count(*) from public.queue_tokens) as queue_tokens;
