create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null default 'voter' check (role in ('voter', 'admin')),
  admin_id text,
  created_at timestamptz not null default now(),
  constraint admin_id_role_check check (
    (role = 'admin' and admin_id is not null) or (role = 'voter' and admin_id is null)
  )
);

create table public.admin_allowlist (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

create table public.elections (
  id uuid primary key default gen_random_uuid(),
  owner_admin_id uuid not null references public.profiles(id),
  title text not null check (char_length(trim(title)) between 3 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);

create table public.candidates (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  photo_path text,
  party text check (party is null or char_length(trim(party)) <= 80),
  party_logo_path text,
  is_nota boolean not null default false,
  sort_order integer not null default 0 check (sort_order >= 0),
  unique (election_id, id),
  unique (election_id, sort_order)
);

create unique index candidates_one_nota_per_election
  on public.candidates(election_id) where is_nota;

create table public.candidate_totals (
  election_id uuid not null,
  candidate_id uuid not null,
  vote_count bigint not null default 0 check (vote_count >= 0),
  primary key (election_id, candidate_id),
  foreign key (election_id, candidate_id)
    references public.candidates(election_id, id) on delete cascade
);

create table public.voter_registrations (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 100),
  roll_number text not null check (char_length(roll_number) between 2 and 32),
  approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected')),
  has_voted boolean not null default false,
  unique (election_id, user_id),
  unique (election_id, roll_number)
);

create table public.eligible_roll_numbers (
  election_id uuid not null references public.elections(id) on delete cascade,
  roll_number text not null check (char_length(roll_number) between 2 and 32),
  primary key (election_id, roll_number)
);

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections(id) on delete cascade,
  message text not null check (char_length(trim(message)) between 10 and 2000)
);

create table public.admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid not null references public.profiles(id),
  election_id uuid references public.elections(id) on delete set null,
  action text not null check (char_length(action) between 1 and 64),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.rate_limit_buckets (
  bucket_key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

create index voter_registrations_election_status_idx
  on public.voter_registrations(election_id, approval_status);
create index admin_audit_admin_time_idx
  on public.admin_audit(admin_id, created_at desc);
create index rate_limit_buckets_window_idx
  on public.rate_limit_buckets(window_started_at);
create unique index profiles_admin_id_case_insensitive_idx
  on public.profiles(lower(admin_id)) where admin_id is not null;

alter table public.profiles enable row level security;
alter table public.admin_allowlist enable row level security;
alter table public.elections enable row level security;
alter table public.candidates enable row level security;
alter table public.candidate_totals enable row level security;
alter table public.voter_registrations enable row level security;
alter table public.eligible_roll_numbers enable row level security;
alter table public.complaints enable row level security;
alter table public.admin_audit enable row level security;
alter table public.rate_limit_buckets enable row level security;

create or replace function public.is_election_admin(p_election_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.elections e
    where e.id = p_election_id and e.owner_admin_id = auth.uid()
  );
$$;

create or replace function public.is_approved_voter(p_election_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.voter_registrations v
    where v.election_id = p_election_id
      and v.user_id = auth.uid()
      and v.approval_status = 'approved'
  );
$$;

create or replace function public.is_election_admin_before_open(p_election_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.elections e
    where e.id = p_election_id
      and e.owner_admin_id = auth.uid()
      and e.starts_at > clock_timestamp()
      and e.published_at is null
  );
$$;

create or replace function public.is_published_election(p_election_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.elections e
    where e.id = p_election_id
      and e.published_at is not null
      and e.ends_at <= clock_timestamp()
  );
$$;

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles(id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_profile_for_auth_user();

create or replace function public.enforce_user_rate_limit(
  p_action text, p_limit integer, p_window_seconds integer
)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_key text;
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  if auth.uid() is null or p_action not in (
    'admin_claim', 'admin_create', 'candidate_edit', 'voter_review',
    'roll_import', 'publish_results', 'voter_registration'
  ) then
    raise exception 'Invalid rate-limit action' using errcode = '42501';
  end if;
  v_key := encode(digest(auth.uid()::text || ':' || p_action, 'sha256'), 'hex');
  insert into public.rate_limit_buckets(bucket_key, window_started_at, request_count)
  values (v_key, v_now, 1)
  on conflict (bucket_key) do update
  set window_started_at = case
        when public.rate_limit_buckets.window_started_at
          <= v_now - make_interval(secs => p_window_seconds) then v_now
        else public.rate_limit_buckets.window_started_at end,
      request_count = case
        when public.rate_limit_buckets.window_started_at
          <= v_now - make_interval(secs => p_window_seconds) then 1
        else public.rate_limit_buckets.request_count + 1 end
  returning request_count into v_count;
  delete from public.rate_limit_buckets
  where window_started_at < v_now - interval '1 day';
  if v_count > p_limit then
    raise exception 'Too many requests. Please wait before trying again' using errcode = 'P0001';
  end if;
end;
$$;

create policy "profiles_select_self" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "elections_public_read" on public.elections
  for select to anon, authenticated using (true);
create policy "candidates_visible_to_owner_voter_or_public" on public.candidates
  for select to anon, authenticated using (
    public.is_election_admin(election_id)
    or public.is_approved_voter(election_id)
    or public.is_published_election(election_id)
  );
create policy "voter_registration_scoped_read" on public.voter_registrations
  for select to authenticated using (
    user_id = auth.uid() or public.is_election_admin(election_id)
  );
create policy "eligible_rolls_owner_read" on public.eligible_roll_numbers
  for select to authenticated using (public.is_election_admin(election_id));
create policy "complaints_owner_read" on public.complaints
  for select to authenticated using (public.is_election_admin(election_id));
create policy "audit_owner_read" on public.admin_audit
  for select to authenticated using (admin_id = auth.uid());

revoke all on public.profiles, public.admin_allowlist, public.elections,
  public.candidates, public.candidate_totals, public.voter_registrations,
  public.eligible_roll_numbers, public.complaints, public.admin_audit,
  public.rate_limit_buckets from anon, authenticated;

grant select (id, display_name, role, admin_id, created_at)
  on public.profiles to authenticated;
grant select (id, owner_admin_id, title, starts_at, ends_at, published_at, created_at)
  on public.elections to anon, authenticated;
grant select (id, election_id, name, photo_path, party, party_logo_path, is_nota, sort_order)
  on public.candidates to anon, authenticated;
grant select (id, election_id, user_id, full_name, roll_number, approval_status)
  on public.voter_registrations to authenticated;
grant select (election_id, roll_number)
  on public.eligible_roll_numbers to authenticated;
grant select (id, election_id, message)
  on public.complaints to authenticated;
grant select (id, admin_id, election_id, action, details, created_at)
  on public.admin_audit to authenticated;

create or replace function public.claim_admin_id(p_admin_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'Sign in with an email account first' using errcode = '28000';
  end if;
  perform public.enforce_user_rate_limit('admin_claim', 5, 3600);
  if p_admin_id is null or p_admin_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$' then
    raise exception 'Admin ID must be 3-32 letters, numbers, dashes, or underscores';
  end if;
  if not exists (select 1 from public.admin_allowlist where email = v_email for update) then
    raise exception 'This account has not been authorized for admin access' using errcode = '42501';
  end if;

  update public.profiles
  set role = 'admin', admin_id = lower(trim(p_admin_id)), display_name =
    coalesce(nullif(display_name, ''), auth.jwt() ->> 'name', '')
  where id = auth.uid() and role = 'voter';
  if not found then
    raise exception 'This account already has an admin identity or is unavailable';
  end if;

  delete from public.admin_allowlist where email = v_email;
  insert into public.admin_audit(admin_id, action, details)
  values (auth.uid(), 'claim_admin_id', jsonb_build_object('admin_id', p_admin_id));
end;
$$;

create or replace function public.admin_create_election(
  p_title text, p_starts_at timestamptz, p_ends_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_election_id uuid;
begin
  perform public.enforce_user_rate_limit('admin_create', 10, 60);
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_starts_at <= clock_timestamp() or p_starts_at >= p_ends_at then
    raise exception 'The election start time must be in the future and before its end';
  end if;

  insert into public.elections(owner_admin_id, title, starts_at, ends_at)
  values (auth.uid(), trim(p_title), p_starts_at, p_ends_at)
  returning id into v_election_id;
  insert into public.candidates(election_id, name, is_nota, sort_order)
  values (v_election_id, 'None of the above', true, 2147483647);
  insert into public.candidate_totals(election_id, candidate_id)
  select v_election_id, id from public.candidates
  where election_id = v_election_id and is_nota;
  insert into public.admin_audit(admin_id, election_id, action)
  values (auth.uid(), v_election_id, 'create_election');
  return v_election_id;
end;
$$;

create or replace function public.admin_save_candidate(
  p_election_id uuid,
  p_candidate_id uuid,
  p_name text,
  p_photo_path text,
  p_party text,
  p_party_logo_path text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_candidate_id uuid;
  v_sort_order integer;
begin
  perform public.enforce_user_rate_limit('candidate_edit', 30, 60);
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.elections
    where id = p_election_id and starts_at > clock_timestamp() and published_at is null
  ) then
    raise exception 'Candidates can only be edited before voting opens';
  end if;
  if p_photo_path is null
    or p_photo_path !~ ('^' || p_election_id::text || '/[A-Za-z0-9_-]+\.(jpg|png|webp)$')
    or (p_party_logo_path is not null and p_party_logo_path
      !~ ('^' || p_election_id::text || '/[A-Za-z0-9_-]+\.(jpg|png|webp)$')) then
    raise exception 'Image paths must belong to this election';
  end if;

  if p_candidate_id is null then
    select coalesce(max(sort_order), -1) + 1 into v_sort_order
    from public.candidates where election_id = p_election_id and not is_nota;
    insert into public.candidates(election_id, name, photo_path, party, party_logo_path, sort_order)
    values (p_election_id, trim(p_name), nullif(trim(p_photo_path), ''),
      nullif(trim(p_party), ''), nullif(trim(p_party_logo_path), ''), v_sort_order)
    returning id into v_candidate_id;
    insert into public.candidate_totals(election_id, candidate_id)
    values (p_election_id, v_candidate_id);
  else
    update public.candidates
    set name = trim(p_name), photo_path = nullif(trim(p_photo_path), ''),
        party = nullif(trim(p_party), ''), party_logo_path = nullif(trim(p_party_logo_path), '')
    where id = p_candidate_id and election_id = p_election_id and not is_nota
    returning id into v_candidate_id;
    if v_candidate_id is null then
      raise exception 'Candidate not found';
    end if;
  end if;
  insert into public.admin_audit(admin_id, election_id, action, details)
  values (auth.uid(), p_election_id, 'save_candidate', jsonb_build_object('candidate_id', v_candidate_id));
  return v_candidate_id;
end;
$$;

create or replace function public.register_voter(
  p_election_id uuid, p_full_name text, p_roll_number text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_registration_id uuid;
  v_roll_number text := upper(trim(p_roll_number));
begin
  perform public.enforce_user_rate_limit('voter_registration', 5, 600);
  if auth.uid() is null then
    raise exception 'Sign in is required' using errcode = '28000';
  end if;
  if trim(p_full_name) !~ '^[[:alpha:]][[:alpha:] .''-]{1,98}$'
    or v_roll_number !~ '^[A-Z0-9/-]{2,32}$' then
    raise exception 'Enter a valid name and roll number';
  end if;
  if not exists (
    select 1 from public.elections
    where id = p_election_id and published_at is null and ends_at > clock_timestamp()
  ) then
    raise exception 'This election is not accepting registrations';
  end if;

  insert into public.voter_registrations(election_id, user_id, full_name, roll_number)
  values (p_election_id, auth.uid(), trim(p_full_name), v_roll_number)
  returning id into v_registration_id;
  return v_registration_id;
end;
$$;

create or replace function public.get_voter_state(p_election_id uuid)
returns table (
  full_name text, roll_number text, approval_status text, has_voted boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select v.full_name, v.roll_number, v.approval_status, v.has_voted
  from public.voter_registrations v
  where v.election_id = p_election_id and v.user_id = auth.uid();
$$;

create or replace function public.admin_review_voters(
  p_election_id uuid, p_user_ids uuid[], p_status text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  perform public.enforce_user_rate_limit('voter_review', 30, 60);
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('approved', 'rejected')
    or coalesce(cardinality(p_user_ids), 0) not between 1 and 500 then
    raise exception 'Invalid review request';
  end if;
  update public.voter_registrations
  set approval_status = p_status
  where election_id = p_election_id and user_id = any(p_user_ids)
    and approval_status = 'pending' and has_voted = false;
  get diagnostics v_count = row_count;
  insert into public.admin_audit(admin_id, election_id, action, details)
  values (auth.uid(), p_election_id, 'review_voters',
    jsonb_build_object('decision', p_status, 'count', v_count));
  return v_count;
end;
$$;

create or replace function public.admin_import_eligible_roll_numbers(
  p_election_id uuid, p_roll_numbers text[]
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  perform public.enforce_user_rate_limit('roll_import', 3, 3600);
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_roll_numbers), 0) not between 1 and 20000 then
    raise exception 'Upload must contain between 1 and 20,000 roll numbers';
  end if;
  if exists (
    select 1 from unnest(p_roll_numbers) as value
    where upper(trim(value)) !~ '^[A-Z0-9/-]{2,32}$'
  ) then
    raise exception 'Every row must contain a valid roll number';
  end if;
  insert into public.eligible_roll_numbers(election_id, roll_number)
  select p_election_id, upper(trim(value))
  from unnest(p_roll_numbers) as value
  where upper(trim(value)) ~ '^[A-Z0-9/-]{2,32}$'
  on conflict do nothing;
  get diagnostics v_count = row_count;
  insert into public.admin_audit(admin_id, election_id, action, details)
  values (auth.uid(), p_election_id, 'import_eligible_roll_numbers',
    jsonb_build_object('new_roll_numbers', v_count));
  return v_count;
end;
$$;

create or replace function public.admin_turnout(p_election_id uuid)
returns table (registered_count bigint, approved_count bigint, voted_count bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;
  return query
  select count(*)::bigint,
    count(*) filter (where v.approval_status = 'approved')::bigint,
    count(*) filter (where v.has_voted)::bigint
  from public.voter_registrations v where v.election_id = p_election_id;
end;
$$;

create or replace function public.cast_vote(p_election_id uuid, p_candidate_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_has_voted boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required' using errcode = '28000';
  end if;
  select approval_status, has_voted into v_status, v_has_voted
  from public.voter_registrations
  where election_id = p_election_id and user_id = auth.uid()
  for update;
  if not found then
    raise exception 'You are not registered for this election' using errcode = '42501';
  end if;
  if v_status <> 'approved' then
    raise exception 'Your registration is not approved' using errcode = '42501';
  end if;
  if v_has_voted then
    raise exception 'A vote has already been cast for this registration' using errcode = '23505';
  end if;
  if not exists (
    select 1 from public.elections
    where id = p_election_id and starts_at <= clock_timestamp()
      and ends_at > clock_timestamp() and published_at is null
  ) then
    raise exception 'Voting is not open';
  end if;
  if not exists (
    select 1 from public.candidates
    where id = p_candidate_id and election_id = p_election_id
  ) then
    raise exception 'Candidate does not belong to this election';
  end if;

  update public.voter_registrations
  set has_voted = true
  where election_id = p_election_id and user_id = auth.uid();
  update public.candidate_totals
  set vote_count = vote_count + 1
  where election_id = p_election_id and candidate_id = p_candidate_id;
  if not found then
    raise exception 'Candidate counter is unavailable';
  end if;
end;
$$;

create or replace function public.get_public_results(p_election_id uuid)
returns table (
  election_title text, candidate_id uuid, candidate_name text, party text,
  photo_path text, vote_count bigint, approved_count bigint,
  voted_count bigint, complaint_count bigint, is_nota boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.elections
    where id = p_election_id and ends_at <= clock_timestamp() and published_at is not null
  ) then
    raise exception 'Results are not published';
  end if;
  return query
  select e.title, c.id, c.name, c.party, c.photo_path, t.vote_count,
    (select count(*) from public.voter_registrations v
      where v.election_id = p_election_id and v.approval_status = 'approved'),
    (select count(*) from public.voter_registrations v
      where v.election_id = p_election_id and v.approval_status = 'approved' and v.has_voted),
    (select count(*) from public.complaints cp where cp.election_id = p_election_id),
    c.is_nota
  from public.elections e
  join public.candidates c on c.election_id = e.id
  join public.candidate_totals t on t.election_id = c.election_id and t.candidate_id = c.id
  where e.id = p_election_id
  order by t.vote_count desc, c.sort_order asc;
end;
$$;

create or replace function public.admin_publish_results(p_election_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.enforce_user_rate_limit('publish_results', 5, 3600);
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;
  update public.elections
  set published_at = clock_timestamp()
  where id = p_election_id and ends_at <= clock_timestamp() and published_at is null;
  if not found then
    raise exception 'Election has not closed, or results are already published';
  end if;
  insert into public.admin_audit(admin_id, election_id, action)
  values (auth.uid(), p_election_id, 'publish_results');
end;
$$;

create or replace function public.consume_rate_limit(
  p_bucket_key text, p_limit integer, p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  if auth.role() <> 'service_role' or p_bucket_key !~ '^[a-f0-9]{64}$'
    or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate-limit request' using errcode = '42501';
  end if;
  insert into public.rate_limit_buckets(bucket_key, window_started_at, request_count)
  values (p_bucket_key, v_now, 1)
  on conflict (bucket_key) do update
  set window_started_at = case
        when public.rate_limit_buckets.window_started_at
          <= v_now - make_interval(secs => p_window_seconds) then v_now
        else public.rate_limit_buckets.window_started_at end,
      request_count = case
        when public.rate_limit_buckets.window_started_at
          <= v_now - make_interval(secs => p_window_seconds) then 1
        else public.rate_limit_buckets.request_count + 1 end
  returning request_count into v_count;
  delete from public.rate_limit_buckets
  where window_started_at < v_now - interval '1 day';
  return v_count <= p_limit;
end;
$$;

create or replace function public.submit_complaint(p_election_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Complaint submissions must use the protected server endpoint'
      using errcode = '42501';
  end if;
  if not exists (select 1 from public.elections where id = p_election_id) then
    raise exception 'Election not found';
  end if;
  insert into public.complaints(election_id, message)
  values (p_election_id, trim(p_message));
end;
$$;

revoke all on function public.claim_admin_id(text) from public, anon;
revoke all on function public.enforce_user_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_create_election(text, timestamptz, timestamptz) from public, anon;
revoke all on function public.admin_save_candidate(uuid, uuid, text, text, text, text) from public, anon;
revoke all on function public.register_voter(uuid, text, text) from public, anon;
revoke all on function public.get_voter_state(uuid) from public, anon;
revoke all on function public.admin_review_voters(uuid, uuid[], text) from public, anon;
revoke all on function public.admin_import_eligible_roll_numbers(uuid, text[]) from public, anon;
revoke all on function public.admin_turnout(uuid) from public, anon;
revoke all on function public.cast_vote(uuid, uuid) from public, anon;
revoke all on function public.get_public_results(uuid) from public;
revoke all on function public.admin_publish_results(uuid) from public, anon;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.submit_complaint(uuid, text) from public, anon, authenticated;

grant execute on function public.claim_admin_id(text) to authenticated;
grant execute on function public.admin_create_election(text, timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_save_candidate(uuid, uuid, text, text, text, text) to authenticated;
grant execute on function public.register_voter(uuid, text, text) to authenticated;
grant execute on function public.get_voter_state(uuid) to authenticated;
grant execute on function public.admin_review_voters(uuid, uuid[], text) to authenticated;
grant execute on function public.admin_import_eligible_roll_numbers(uuid, text[]) to authenticated;
grant execute on function public.admin_turnout(uuid) to authenticated;
grant execute on function public.cast_vote(uuid, uuid) to authenticated;
grant execute on function public.get_public_results(uuid) to anon, authenticated;
grant execute on function public.admin_publish_results(uuid) to authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
grant execute on function public.submit_complaint(uuid, text) to service_role;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'election-assets', 'election-assets', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "election_assets_read_scoped" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'election-assets'
    and case
      when split_part(name, '/', 1) ~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_election_admin(split_part(name, '/', 1)::uuid)
        or public.is_approved_voter(split_part(name, '/', 1)::uuid)
        or public.is_published_election(split_part(name, '/', 1)::uuid)
      else false
    end
  );
create policy "election_assets_admin_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'election-assets'
    and case
      when split_part(name, '/', 1) ~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_election_admin_before_open(split_part(name, '/', 1)::uuid)
      else false
    end
  );
create policy "election_assets_admin_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'election-assets'
    and case
      when split_part(name, '/', 1) ~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_election_admin_before_open(split_part(name, '/', 1)::uuid)
      else false
    end
  )
  with check (
    bucket_id = 'election-assets'
    and case
      when split_part(name, '/', 1) ~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_election_admin_before_open(split_part(name, '/', 1)::uuid)
      else false
    end
  );
create policy "election_assets_admin_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'election-assets'
    and case
      when split_part(name, '/', 1) ~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_election_admin_before_open(split_part(name, '/', 1)::uuid)
      else false
    end
  );
