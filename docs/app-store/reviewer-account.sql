-- The App Review demo account: a confirmed, member-role user. Run once in the
-- Supabase SQL editor with REPLACE_WITH_PASSWORD substituted; the password
-- goes into App Store Connect → App Review Information and nowhere in git.
--
-- The profiles row is created by the auth trigger; the second statement
-- names it and confirms the role, so the reviewer cannot reach Settings.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token,
  reauthentication_token, is_super_admin
) values (
  '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated',
  'authenticated', 'reviewer@activeapps.io',
  crypt('REPLACE_WITH_PASSWORD', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"full_name":"App Reviewer"}',
  now(), now(), '', '', '', '', '', '', '', '', false
);

update public.profiles
   set full_name = 'App Reviewer', role = 'member', is_active = true
 where email = 'reviewer@activeapps.io';

-- To rotate the password later:
-- update auth.users set encrypted_password = crypt('NEW_PASSWORD', gen_salt('bf'))
--  where email = 'reviewer@activeapps.io';
