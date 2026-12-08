alter table public.voter_registrations
  add column if not exists age integer,
  add column if not exists department text;

alter table public.voter_registrations
  drop constraint if exists voter_registrations_age_check,
  drop constraint if exists voter_registrations_department_check,
  add constraint voter_registrations_age_check
    check (age is null or age between 16 and 100),
  add constraint voter_registrations_department_check
    check (department is null or char_length(trim(department)) between 2 and 100);

create or replace function public.claim_admin_id(p_admin_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'A temporary voter session is required' using errcode = '28000';
  end if;
  perform public.enforce_user_rate_limit('admin_claim', 5, 3600);
  if p_admin_id is null or p_admin_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$' then
    raise exception 'Admin ID must be 3-32 letters, numbers, dashes, or underscores';
  end if;

  update public.profiles
  set role = 'admin', admin_id = lower(trim(p_admin_id)), display_name =
    coalesce(nullif(display_name, ''), 'Election Admin')
  where id = auth.uid() and role = 'voter';
  if not found then
    raise exception 'This account already has an admin identity or is unavailable';
  end if;

  insert into public.admin_audit(admin_id, action, details)
  values (auth.uid(), 'claim_admin_id', jsonb_build_object('admin_id', p_admin_id, 'demo_mode', true));
end;
$$;

create or replace function public.register_voter(
  p_election_id uuid,
  p_full_name text,
  p_roll_number text,
  p_age integer,
  p_department text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_registration_id uuid;
  v_roll_number text := upper(trim(p_roll_number));
  v_department text := trim(p_department);
begin
  perform public.enforce_user_rate_limit('voter_registration', 5, 600);
  if auth.uid() is null then
    raise exception 'A temporary student session is required' using errcode = '28000';
  end if;
  if trim(p_full_name) !~ '^[[:alpha:]][[:alpha:] .''-]{1,98}$'
    or v_roll_number !~ '^[A-Z0-9/-]{2,32}$'
    or p_age not between 16 and 100
    or char_length(v_department) not between 2 and 100 then
    raise exception 'Enter a valid name, roll number, age, and department';
  end if;
  if not exists (
    select 1 from public.elections
    where id = p_election_id and published_at is null and ends_at > clock_timestamp()
  ) then
    raise exception 'This election is not accepting registrations';
  end if;

  insert into public.voter_registrations(
    election_id, user_id, full_name, roll_number, age, department
  )
  values (
    p_election_id, auth.uid(), trim(p_full_name), v_roll_number, p_age, v_department
  )
  returning id into v_registration_id;
  return v_registration_id;
end;
$$;

create or replace function public.get_voter_state(p_election_id uuid)
returns table (
  full_name text,
  roll_number text,
  age integer,
  department text,
  approval_status text,
  has_voted boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select v.full_name, v.roll_number, v.age, v.department, v.approval_status, v.has_voted
  from public.voter_registrations v
  where v.election_id = p_election_id and v.user_id = auth.uid();
$$;

grant execute on function public.claim_admin_id(text) to authenticated;
grant execute on function public.register_voter(uuid, text, text, integer, text) to authenticated;
grant execute on function public.get_voter_state(uuid) to authenticated;

grant select (
  id,
  election_id,
  user_id,
  full_name,
  roll_number,
  age,
  department,
  approval_status,
  has_voted
) on public.voter_registrations to authenticated;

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
    select 1
    from public.elections
    where id = p_election_id
      and starts_at > clock_timestamp()
      and published_at is null
  ) then
    raise exception 'Candidates can only be edited before voting opens';
  end if;
  if char_length(trim(p_name)) not between 1 and 100 then
    raise exception 'Candidate name is required';
  end if;
  if p_photo_path is not null
    and p_photo_path !~ ('^' || p_election_id::text || '/[A-Za-z0-9_-]+\.(jpg|png|webp)$') then
    raise exception 'Candidate photo path must belong to this election';
  end if;
  if p_party_logo_path is not null
    and p_party_logo_path !~ ('^' || p_election_id::text || '/[A-Za-z0-9_-]+\.(jpg|png|webp)$') then
    raise exception 'Party logo path must belong to this election';
  end if;

  if p_candidate_id is null then
    select coalesce(max(sort_order), -1) + 1
    into v_sort_order
    from public.candidates
    where election_id = p_election_id and not is_nota;

    insert into public.candidates(
      election_id, name, photo_path, party, party_logo_path, sort_order
    )
    values (
      p_election_id,
      trim(p_name),
      nullif(trim(p_photo_path), ''),
      nullif(trim(p_party), ''),
      nullif(trim(p_party_logo_path), ''),
      v_sort_order
    )
    returning id into v_candidate_id;

    insert into public.candidate_totals(election_id, candidate_id)
    values (p_election_id, v_candidate_id);
  else
    update public.candidates
    set name = trim(p_name),
        photo_path = nullif(trim(p_photo_path), ''),
        party = nullif(trim(p_party), ''),
        party_logo_path = nullif(trim(p_party_logo_path), '')
    where id = p_candidate_id
      and election_id = p_election_id
      and not is_nota
    returning id into v_candidate_id;

    if v_candidate_id is null then
      raise exception 'Candidate not found';
    end if;
  end if;

  insert into public.admin_audit(admin_id, election_id, action, details)
  values (
    auth.uid(),
    p_election_id,
    'save_candidate',
    jsonb_build_object('candidate_id', v_candidate_id)
  );

  return v_candidate_id;
end;
$$;

grant execute on function public.admin_save_candidate(
  uuid, uuid, text, text, text, text
) to authenticated;

create or replace function public.admin_start_election(p_election_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ends_at timestamptz;
begin
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;

  select ends_at
  into v_ends_at
  from public.elections
  where id = p_election_id
    and published_at is null
  for update;

  if not found then
    raise exception 'Election is unavailable';
  end if;
  if v_ends_at <= clock_timestamp() then
    raise exception 'The election end time must be in the future';
  end if;

  update public.elections
  set starts_at = clock_timestamp()
  where id = p_election_id;

  insert into public.admin_audit(admin_id, election_id, action)
  values (auth.uid(), p_election_id, 'start_election');
end;
$$;

create or replace function public.admin_delete_election(p_election_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.elections
    where id = p_election_id
      and published_at is not null
  ) then
    raise exception 'Published elections cannot be deleted';
  end if;

  insert into public.admin_audit(admin_id, election_id, action)
  values (auth.uid(), p_election_id, 'delete_election');

  delete from public.elections
  where id = p_election_id
    and owner_admin_id = auth.uid();
end;
$$;

grant execute on function public.admin_start_election(uuid) to authenticated;
grant execute on function public.admin_delete_election(uuid) to authenticated;

create or replace function public.admin_stop_election(p_election_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_starts_at timestamptz;
begin
  if not public.is_election_admin(p_election_id) then
    raise exception 'Election admin access required' using errcode = '42501';
  end if;

  select starts_at
  into v_starts_at
  from public.elections
  where id = p_election_id
    and published_at is null
  for update;

  if not found then
    raise exception 'Election is unavailable';
  end if;
  if v_starts_at > clock_timestamp() then
    raise exception 'The election has not started';
  end if;

  update public.elections
  set ends_at = clock_timestamp()
  where id = p_election_id
    and starts_at <= clock_timestamp();

  insert into public.admin_audit(admin_id, election_id, action)
  values (auth.uid(), p_election_id, 'stop_election');
end;
$$;

grant execute on function public.admin_stop_election(uuid) to authenticated;
