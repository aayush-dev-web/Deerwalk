# SajiloCare

SajiloCare is a responsive hospital queue manager for patients, hospital staff, and administrators. Patients can request a digital token and check its status; authorized staff can register walk-ins and move tokens through the queue.

## What is included

- Email/password signup and login, six-digit email verification, and password recovery through Supabase Auth
- Password login by email or international-format phone, with email-code password recovery
- Google sign-in from the login page
- Patient, staff, and admin experiences in the protected dashboard
- Online patient token requests, per-service daily numbering, and an estimated wait based on the configured average consultation time
- Patient appointments with live slot availability, patient cancellation, staff completion/no-show, and hospital-local appointment times
- In-app queue and appointment notifications, including upcoming-appointment reminders while the patient dashboard is open
- Staff walk-in registration and queue status updates (waiting, called, completed, or skipped)
- Automatic dashboard refresh every 20 seconds while open
- Supabase Row Level Security and role-checked database functions
- Responsive navy, sky-blue, and soft-white layout using the SajiloCare color theme
- The supplied SajiloCare wordmark and standalone icon in `logo1.png` and `logo2.png`

During registration, users can choose **Patient** or **Hospital staff**. Patient signups create a patient profile. Hospital staff signups submit the hospital/clinic name as an access request; the account remains a patient until a trusted database administrator reviews the request and provisions staff access. Changing a role in browser code or user metadata cannot grant staff access.
Gender is an optional patient profile detail; the choices are Female, Male, and Another gender. Hospital staff accounts do not collect gender. Apply the current root `supabase.sql` schema in Supabase to persist this value on `profiles`.

## Technology

- HTML, CSS, and JavaScript
- Supabase Auth, Postgres, Row Level Security, and database functions
- Font Awesome Free icons, Google Fonts, and Unsplash imagery
- Render static-site hosting

## Supabase setup

1. In Supabase, create a project and open **SQL Editor → New query**.
2. Open the root [`supabase.sql`](../supabase.sql), copy the entire file into the query, and run it. It creates the profile, hospital, service, membership, staff-request, counter, and queue tables; policies; and queue RPC functions. It is safe to re-run. The same script is also kept at [`database/supabase.sql`](../database/supabase.sql) for the existing database folder.
3. If the original `supabase.sql` was already run before appointments and notifications were added, run the separate root-level [`supabase-features.sql`](../supabase-features.sql) migration once. This adds appointment scheduling, in-app notifications, their access policies, and the required database functions without replacing existing data. It is safe to re-run.
4. To add sample hospital and service data, run [`supabase-demo-data.sql`](../supabase-demo-data.sql). It inserts or updates one clearly named demo hospital and three example services; remove or rename these demo records before using a production directory.
5. To check that the tables and RPC functions exist, run [`supabase-verify.sql`](../supabase-verify.sql). All expected entries in the `installed` column should be `true`.
6. This is a static frontend using Supabase Auth and Postgres as its backend. There is no separate API server to deploy. The frontend needs the project URL and a publishable/anon key only; never put a service-role or secret key in browser code.
7. In **Authentication → URL Configuration**, set the local Site URL while developing and add the exact local and deployed URLs to the redirect allow-list. For example:

   ```text
   Site URL: http://localhost:5500
   Redirect URL: http://localhost:5500/**
   Redirect URL: https://your-app-name.onrender.com/**
   ```

8. In **Authentication → Providers → Email**, enable email/password signup and email confirmation. Set the email OTP length to **6**.
9. Configure a custom SMTP provider before editing templates. Supabase's default email service does not allow custom template editing and is rate-limited; it uses the default confirmation link. One option is Resend: verify a domain you own in Resend, create an API key, then open **Authentication → Emails → SMTP Settings** in Supabase and enter your sender email/name with host `smtp.resend.com`, port `465`, username `resend`, and the API key as the SMTP password. Keep the API key in Supabase only; never put it in frontend code.
10. After custom SMTP is enabled, open **Authentication → Emails → Confirm signup**. Switch from **Preview** to **Source** and make the message send a code by including `{{ .Token }}`. Do not use only `{{ .ConfirmationURL }}`; that sends a clickable link instead. For example:

   ```html
   <h2>Verify your SajiloCare account</h2>
   <p>Your six-digit verification code is: <strong>{{ .Token }}</strong></p>
   ```

11. In **Authentication → Emails → Reset Password**, likewise include `{{ .Token }}` rather than only `{{ .ConfirmationURL }}` so the in-page recovery flow receives a code:

   ```html
   <h2>Reset your SajiloCare password</h2>
   <p>Your six-digit password reset code is: <strong>{{ .Token }}</strong></p>
   ```

   Keep the template’s Supabase-generated token value exactly as `{{ .Token }}`. Signup verification now stays on the account-creation page; password recovery requests and verifies its code on the forgot-password page.
12. Set the Supabase minimum password length to at least 8 characters. The signup and password recovery forms accept passwords once the strength meter reaches two of four bars; if Supabase is configured with stricter character requirements, it can still reject a password after the form accepts it. Longer, unique passwords are strongly recommended.
13. Password reset codes are sent to the email address entered on the recovery page. Phone-number login can be used with password when a verified phone number is configured for the account.

The frontend verifies the Supabase-issued code using `verifyOtp`; it does not generate or store verification codes itself. A code is unique to the signup or password-reset request—there is no fixed demo code.

## Add a hospital and services

After running the schema, use the Supabase SQL Editor (trusted project administrator access) to add the initial hospital and service records. Example:

```sql
insert into public.hospitals (name, city)
values ('Example Community Hospital', 'Kathmandu')
returning id;
```

Copy the returned hospital UUID and replace the placeholder below before creating services. Tune `average_consultation_minutes` to a realistic local estimate:

```sql
insert into public.departments (hospital_id, name, average_consultation_minutes)
values
  ('REPLACE-WITH-HOSPITAL-UUID', 'General Medicine', 15),
  ('REPLACE-WITH-HOSPITAL-UUID', 'Pediatrics', 20),
  ('REPLACE-WITH-HOSPITAL-UUID', 'Orthopedics', 25);
```

Patients can request tokens only for active hospitals and active services. Token numbering resets each service each day. The wait estimate is an approximation based on the number of active tokens and the configured average; it is not a guaranteed appointment time.

## Test a patient account

1. Run the static site locally with `python -m http.server 5500` from the project root and open `http://localhost:5500/pages/signup.html`.
2. Create a Patient account with an email inbox you can access, then enter the six-digit code sent by Supabase.
3. Sign in at `http://localhost:5500/pages/login.html`. The dashboard uses the profile's saved gender to choose its patient background.
4. Add at least one active hospital and service using the SQL above before testing a queue token. The app cannot return real hospital or queue data until these rows exist.
5. To test appointments, select a service, choose a future date and an available time, then book. Check **My appointments** and **Notifications** after booking.

## Provision staff and administrators

Staff can register with their Gmail/email and password by choosing **Hospital staff** at signup; no invitation code is required. Only the single demo email `diwashgiri64@gmail.com` is automatically assigned staff access to the `abc` hospital. The schema creates that demo hospital and a `General Medicine` service if they do not exist. Other staff signups create pending requests and remain patients until a trusted administrator approves them and assigns a hospital, preventing public registration from granting access to private hospital queues.

Run the updated root [`supabase.sql`](../supabase.sql) in Supabase SQL Editor to remove the previous invitation-code objects, install the demo-account setup and pending-request trigger, and backfill missing profile rows for existing Auth users. The demo user's password is never stored in source code; create or reset it through Supabase Auth. Review other pending requests in the Supabase SQL Editor:

```sql
select sar.created_at, sar.requested_hospital_name, p.display_name, p.email
from public.staff_access_requests sar
join public.profiles p on p.id = sar.user_id
where sar.status = 'pending'
order by sar.created_at;
```

After confirming their affiliation, a trusted administrator can assign the account to a hospital. Replace the email and hospital UUID:

```sql
update public.profiles
set account_role = 'staff'
where email = 'staff@example.com';

insert into public.hospital_members (hospital_id, user_id, member_role)
select 'REPLACE-WITH-HOSPITAL-UUID'::uuid, id, 'staff'
from auth.users
where email = 'staff@example.com'
on conflict (hospital_id, user_id)
do update set member_role = 'staff';

update public.staff_access_requests
set status = 'approved', reviewed_at = now()
where user_id = (select id from auth.users where email = 'staff@example.com');
```

For an administrator account, use `account_role = 'admin'` and `member_role = 'admin'` in the same steps. Other staff can sign in with their Gmail and password after the administrator has assigned access. A role without a matching hospital membership does not grant access to hospital queues.

If the dashboard says the SajiloCare profile is not configured, rerun the updated root schema once to backfill the profile for existing Auth users.

## Google sign-in setup

Running the SQL schema does not enable Google OAuth. Configure the provider in both Supabase and Google Cloud:

1. In Supabase, open **Authentication → Sign In / Providers → Google**, enable the provider, and copy the displayed callback URL.
2. In Google Cloud Console, create an OAuth client with application type **Web application**. Add the exact Supabase callback URL under **Authorized redirect URIs**—not the SajiloCare login URL.
3. Paste the Google OAuth client ID and client secret into the Google provider settings in Supabase, then save.
4. In Supabase **Authentication → URL Configuration**, set the local Site URL and allow `http://localhost:5500/**` plus your deployed site's URL pattern. Google returns to Supabase first; Supabase then redirects to SajiloCare.
5. If the Google consent screen is in **Testing** mode, add your Google account under **Test users**. Publish the consent screen when ready for general users.

The Supabase callback for the project currently configured in the website is:

```text
https://mckdrmiixvuhplcoewqb.supabase.co/auth/v1/callback
```

A first-time Google user receives a patient profile from the database trigger. Do not put the Google client secret in the website's JavaScript.

## Appointments and notifications

- The base `supabase.sql` creates the core schema. Existing installs use the separate `supabase-features.sql` migration for appointment availability, booking/cancellation/status RPCs, notifications, and their access policies.
- Appointments are bookable up to 60 days ahead. Services default to 9:00 AM–5:00 PM with one 30-minute appointment per slot. Configure hours and slot length per department in the SQL Editor; use each hospital's IANA timezone in `hospitals.timezone`.
- Patients can view and cancel their future appointments. Hospital staff can see upcoming appointments for services assigned to them and mark them complete or no-show after the scheduled time.
- Queue and appointment database triggers create in-app notifications. The patient dashboard checks for upcoming appointments and refreshes notifications while open. These are not email, SMS, browser push, or guaranteed background reminders; those need a separately configured delivery provider and scheduled server-side job.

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
5. Verify signup, email-code confirmation, sign-in, email-code password recovery, a patient token, and staff queue actions.

## What runs as the backend

- Supabase Auth handles account creation, email confirmation, sign-in, OAuth, and password recovery.
- The `handle_new_user` database trigger creates each profile and saves a validated gender choice. It records hospital staff requests as pending and never grants staff privileges from public signup metadata.
- Row Level Security restricts profile, hospital, membership, staff-request, and queue reads to the authenticated user or assigned hospital staff.
- `request_queue_token`, `issue_walk_in_token`, and `update_queue_token` are Postgres RPCs. They validate role/access and allocate queue numbers in the database; the browser cannot directly insert or update queue tokens.
- The app has no separate Express/Node backend. Do not deploy Supabase service-role credentials to the browser or a static-host environment.

## Database and access model

- `profiles.account_role` is set to `patient` by default; auth metadata cannot set a privileged role.
- `hospital_members` associates explicitly provisioned staff/admin users with a hospital.
- Patients can read only their own tokens. Staff/admin can read queue tokens only for an assigned hospital.
- Direct client-side token inserts and updates are not granted. Patients and staff use checked database functions for requests and queue actions.
- Profile reads are limited to the signed-in user's own record. Clients can update only the `display_name` and `phone` columns; signup gender is stored by the auth trigger, not accepted as a client role or privilege field.
- The database stores patient names and optional phone numbers on queue tokens, including walk-ins. Handle this data according to applicable privacy requirements and remove it when no longer needed.

## Project structure

```text
index.html                     Root entry point
login.html                     Legacy login redirect
pages/
  login.html                   SajiloCare sign-in
  signup.html                  Patient registration
  verify-email.html            Redirects legacy signup links to inline verification
  forgot-password.html         Password recovery request
  reset-password.html          New password form
  terms.html                   Terms and privacy information
  dashboard.html               Patient/staff/admin dashboard
css/styles.css                 Shared authentication styling
supabase.sql                    Easy-to-find Supabase setup script
supabase-features.sql           Upgrade for appointment and notification features
supabase-demo-data.sql          Optional demo hospital and service records
supabase-verify.sql             SQL setup verification queries
js/
  app.js                       Login and OAuth
  signup.js                    Patient registration
  dashboard.js                 Role-specific queue workflows
database/supabase.sql           Schema, RLS, and queue functions
docs/DOCUMENTATION.md           Setup and operating guide
```
