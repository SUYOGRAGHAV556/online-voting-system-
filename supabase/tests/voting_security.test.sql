begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(19);

create temporary table election_cases (
  election_key text primary key,
  election_id uuid not null
);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
    'admin-a@college.test', '', now(), '{"provider":"google","providers":["google"]}', '{"full_name":"Admin A"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
    'admin-b@college.test', '', now(), '{"provider":"google","providers":["google"]}', '{"full_name":"Admin B"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
    'voter-a@college.test', '', now(), '{"provider":"google","providers":["google"]}', '{"full_name":"Voter A"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated',
    'voter-b@college.test', '', now(), '{"provider":"google","providers":["google"]}', '{"full_name":"Voter B"}', now(), now())
on conflict (id) do nothing;

insert into public.admin_allowlist(email)
values ('admin-a@college.test'), ('admin-b@college.test')
on conflict do nothing;

select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin-a@college.test"}', true);
select extensions.lives_ok(
  $$select public.claim_admin_id('test-admin-a')$$,
  'an allowlisted account can claim its admin ID'
);
select extensions.lives_ok(
  $$insert into pg_temp.election_cases
    values ('active', public.admin_create_election('Active election',
      clock_timestamp() + interval '1 day', clock_timestamp() + interval '2 days'))$$,
  'an admin can create an election'
);
select extensions.lives_ok(
  $$insert into pg_temp.election_cases
    values ('future', public.admin_create_election('Future election',
      clock_timestamp() + interval '3 days', clock_timestamp() + interval '4 days'))$$,
  'an admin can create a future election'
);
update public.elections
set starts_at = clock_timestamp() - interval '1 minute',
    ends_at = clock_timestamp() + interval '1 hour'
where id = (select election_id from pg_temp.election_cases where election_key = 'active');

select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","email":"admin-b@college.test"}', true);
select extensions.lives_ok(
  $$select public.claim_admin_id('test-admin-b')$$,
  'a second allowlisted account can claim an admin ID'
);
select extensions.lives_ok(
  $$insert into pg_temp.election_cases
    values ('other-admin', public.admin_create_election('Other admin election',
      clock_timestamp() + interval '1 day', clock_timestamp() + interval '2 days'))$$,
  'another admin can create a separate election'
);

select set_config('request.jwt.claims',
  '{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated","email":"voter-a@college.test"}', true);
select extensions.lives_ok(
  $$select public.register_voter(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    'Voter A', 'A-001')$$,
  'a voter can register once'
);
select extensions.throws_ok(
  $$select public.register_voter(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    'Voter A', 'A-001')$$,
  '23505', 'duplicate key value violates unique constraint "voter_registrations_election_id_user_id_key"',
  'a voter cannot register twice for one election'
);

select set_config('request.jwt.claims',
  '{"sub":"20000000-0000-0000-0000-000000000002","role":"authenticated","email":"voter-b@college.test"}', true);
select extensions.lives_ok(
  $$select public.register_voter(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    'Voter B', 'B-001')$$,
  'a second voter can register'
);
select extensions.lives_ok(
  $$select public.register_voter(
    (select election_id from pg_temp.election_cases where election_key = 'future'),
    'Voter B', 'B-001')$$,
  'a voter can register for a future election'
);
select extensions.throws_ok(
  $$select public.cast_vote(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    (select id from public.candidates
      where election_id = (select election_id from pg_temp.election_cases where election_key = 'active')
      and is_nota))$$,
  '42501', 'Your registration is not approved',
  'an unapproved voter cannot cast a vote'
);

select set_config('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin-a@college.test"}', true);
select extensions.lives_ok(
  $$select public.admin_review_voters(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    array['20000000-0000-0000-0000-000000000001']::uuid[], 'approved')$$,
  'the owner admin can approve a voter'
);
select extensions.lives_ok(
  $$select public.admin_review_voters(
    (select election_id from pg_temp.election_cases where election_key = 'future'),
    array['20000000-0000-0000-0000-000000000002']::uuid[], 'approved')$$,
  'the owner admin can approve a voter in another election'
);
select extensions.throws_ok(
  $$select public.admin_turnout(
    (select election_id from pg_temp.election_cases where election_key = 'other-admin'))$$,
  '42501', 'Election admin access required',
  'an admin cannot read another admin election turnout'
);

select set_config('request.jwt.claims',
  '{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated","email":"voter-a@college.test"}', true);
select extensions.lives_ok(
  $$select public.cast_vote(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    (select id from public.candidates
      where election_id = (select election_id from pg_temp.election_cases where election_key = 'active')
      and is_nota))$$,
  'an approved voter can cast one vote while voting is open'
);
select extensions.throws_ok(
  $$select public.cast_vote(
    (select election_id from pg_temp.election_cases where election_key = 'active'),
    (select id from public.candidates
      where election_id = (select election_id from pg_temp.election_cases where election_key = 'active')
      and is_nota))$$,
  '23505', 'A vote has already been cast for this registration',
  'a second vote is rejected'
);
select extensions.throws_ok(
  $$select * from public.get_public_results(
    (select election_id from pg_temp.election_cases where election_key = 'active'))$$,
  'P0001', 'Results are not published',
  'candidate counters remain unavailable before publication'
);

select set_config('request.jwt.claims',
  '{"sub":"20000000-0000-0000-0000-000000000002","role":"authenticated","email":"voter-b@college.test"}', true);
select extensions.throws_ok(
  $$select public.cast_vote(
    (select election_id from pg_temp.election_cases where election_key = 'future'),
    (select id from public.candidates
      where election_id = (select election_id from pg_temp.election_cases where election_key = 'future')
      and is_nota))$$,
  'P0001', 'Voting is not open',
  'voting is rejected outside the election time window'
);

select extensions.ok(
  not has_table_privilege('authenticated', 'public.candidate_totals', 'select'),
  'app roles cannot read candidate counters directly'
);
select extensions.ok(
  not has_column_privilege('authenticated', 'public.voter_registrations', 'has_voted', 'select'),
  'app roles cannot read an individual voted flag'
);

select * from extensions.finish();
rollback;
