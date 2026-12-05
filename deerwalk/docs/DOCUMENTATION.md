# SajiloCare

SajiloCare is a responsive hospital queue manager for patients, hospital staff, and administrators. Patients can request a digital token and check its status; authorized staff can register walk-ins and move tokens through the queue.

## What is included

- Email/password signup and login, six-digit email verification, and password recovery through Supabase Auth
- Google, Facebook, and GitHub sign-in from the login page
- Patient, staff, and admin experiences in the protected dashboard
- Online patient token requests, per-service daily numbering, and an estimated wait based on the configured average consultation time
- Staff walk-in registration and queue status updates (waiting, called, completed, or skipped)
- Automatic dashboard refresh every 20 seconds while open
- Supabase Row Level Security and role-checked database functions
- Responsive navy, sky-blue, and soft-white layout using the SajiloCare color theme

Public registration always creates a **patient** profile. Staff and admin access must be provisioned by a trusted database administrator; changing a role in browser code or user metadata cannot grant staff access.

## Technology

- HTML, CSS, and JavaScript
- Supabase Auth, Postgres, Row Level Security, and database functions
- Font Awesome Free icons, Google Fonts, and Unsplash imagery
- Render static-site hosting

## Supabase setup

1. Open the SajiloCare Supabase project and go to **SQL Editor**.
2. Run the full contents of [`database/supabase.sql`](../database/supabase.sql). The script is designed to be re-run as the schema evolves.
3. Keep the Supabase publishable key in browser code; never put a service-role or secret key in this project.
4. In **Authentication → URL Configuration**, add the exact local and deployed URLs. For example:

   ```text
   http://localhost:5500/pages/login.html
   https://your-app-name.onrender.com/pages/login.html
   ```

5. In **Authentication → Providers → Email**, enable email/password sign-in and email confirmation.
6. Configure the email OTP length to **6**. In the Confirm signup and Reset Password templates, use `{{ .Token }}` to send a one-time code instead of a confirmation link.
7. Set the Supabase password policy to match the frontend: at least 12 characters with uppercase, lowercase, a number, and a symbol.
8. Configure custom SMTP before relying on email delivery outside development.

The frontend verifies the Supabase-issued code using `verifyOtp`; it does not generate or store verification codes itself.

## Add a hospital and services

After running the schema, use the Supabase SQL Editor (trusted project administrator access) to add the initial hospital and service records. Example:

```sql
insert into public.hospitals (name, city)
values ('Example Community Hospital', 'Kathmandu')
returning id;
```

Copy the returned hospital UUID and use it to create services. Tune `average_consultation_minutes` to a realistic local estimate:

```sql
insert into public.departments (hospital_id, name, average_consultation_minutes)
values
  ('REPLACE-WITH-HOSPITAL-UUID', 'General Medicine', 15),
  ('REPLACE-WITH-HOSPITAL-UUID', 'Pediatrics', 20),
  ('REPLACE-WITH-HOSPITAL-UUID', 'Orthopedics', 25);
```

Patients can request tokens only for active hospitals and active services. Token numbering resets each service each day. The wait estimate is an approximation based on the number of active tokens and the configured average; it is not a guaranteed appointment time.

## Provision staff and administrators

First, each staff member must create and verify a normal SajiloCare account. Then a trusted project administrator can assign that account to a hospital in the SQL Editor. Replace the example email and hospital UUID:

```sql
update public.profiles
set account_role = 'admin'
where email = 'admin@example.com';

insert into public.hospital_members (hospital_id, user_id, member_role)
select 'REPLACE-WITH-HOSPITAL-UUID'::uuid, id, 'admin'
from auth.users
where email = 'admin@example.com'
on conflict (hospital_id, user_id)
do update set member_role = excluded.member_role;
```

To provision a staff user, set their profile role to `staff` and use `'staff'` as the membership role in the insert:

```sql
update public.profiles
set account_role = 'staff'
where email = 'staff@example.com';

insert into public.hospital_members (hospital_id, user_id, member_role)
select 'REPLACE-WITH-HOSPITAL-UUID'::uuid, id, 'staff'
from auth.users
where email = 'staff@example.com'
on conflict (hospital_id, user_id)
do update set member_role = excluded.member_role;
```

Use the SQL Editor only for trusted provisioning. Do not expose service-role credentials or add public role selection. A role without a matching hospital membership does not grant access to hospital queues.

## OAuth setup

Enable the relevant provider in Supabase under **Authentication → Providers** and configure its provider-side callback URL:

```text
https://mckdrmiixvuhplcoewqb.supabase.co/auth/v1/callback
```

- **Google:** create a Web OAuth client in Google Cloud Console, then add its client ID and secret to Supabase.
- **GitHub:** create an OAuth App in GitHub Developer Settings, then add its client ID and secret to Supabase.
- **Facebook:** configure Facebook Login in Meta for Developers, then add the app ID and secret to Supabase.

The allowed redirect URL list in Supabase must also include the local/deployed SajiloCare login URL. A first-time OAuth user receives a patient profile from the database trigger.

## Run locally

From the project directory, start a static server:

```powershell
python -m http.server 5500
```

Open `http://localhost:5500/`. The root `index.html` forwards to `pages/login.html`. The site also works with VS Code Live Server.

## Deploy to Render

1. Push the project to GitHub.
2. Create a Render **Static Site** and connect the repository.
3. Leave the build command empty and set the publish directory to `.`.
4. Add the deployed login URL to Supabase's allowed redirect URLs.
5. Verify signup, email code, sign-in, password recovery, a patient token, and staff queue actions.

## Database and access model

- `profiles.account_role` is set to `patient` by default; auth metadata cannot set a privileged role.
- `hospital_members` associates explicitly provisioned staff/admin users with a hospital.
- Patients can read only their own tokens. Staff/admin can read queue tokens only for an assigned hospital.
- Direct client-side token inserts and updates are not granted. Patients and staff use checked database functions for requests and queue actions.
- Profile reads are limited to the signed-in user's own record. Clients can update only the `display_name` and `phone` columns, not role fields.
- The database stores patient names and optional phone numbers on queue tokens, including walk-ins. Handle this data according to applicable privacy requirements and remove it when no longer needed.

## Project structure

```text
index.html                     Root entry point
login.html                     Legacy login redirect
pages/
  login.html                   SajiloCare sign-in
  signup.html                  Patient registration
  verify-email.html            Six-digit signup code
  forgot-password.html         Password recovery request
  reset-password.html          New password form
  terms.html                   Terms and privacy information
  dashboard.html               Patient/staff/admin dashboard
css/styles.css                 Shared authentication styling
js/
  app.js                       Login and OAuth
  signup.js                    Patient registration
  verify-email.js              Signup code verification
  dashboard.js                 Role-specific queue workflows
database/supabase.sql           Schema, RLS, and queue functions
docs/DOCUMENTATION.md           Setup and operating guide
```
