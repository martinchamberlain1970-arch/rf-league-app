begin;

-- Capture the approved field and cut-off Elo when the officer starts the draw.
-- Each 50 points of Elo difference adds 10 billiards points, rounded to the nearest band.
create function public.lock_2026_hamilton_handicaps(p_competition_id uuid)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  cutoff timestamptz;
  locked timestamptz;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public_competition_team_submission'), 0);
  select signup_deadline into cutoff
  from public.competitions
  where id = p_competition_id
    and name in ('Hamilton Cup (Singles Billiards) - 2026/2027', 'Hamilton Cup (Billiards Singles) - 2026/2027')
    and not is_archived and not is_completed
  for update;
  if not found or cutoff is null or now() <= cutoff then
    raise exception 'Hamilton Cup entries must have closed.';
  end if;

  select locked_at into locked from public.competition_handicap_locks where competition_id = p_competition_id;
  if found then return locked; end if;

  perform 1 from public.competition_entries where competition_id = p_competition_id for update;
  if exists (select 1 from public.competition_entries where competition_id = p_competition_id and status = 'pending') then
    raise exception 'Review pending Hamilton Cup entries before fixing targets.';
  end if;
  if (select count(distinct player_id) from public.competition_entries where competition_id = p_competition_id and status = 'approved') < 2 then
    raise exception 'At least two approved entrants are needed.';
  end if;

  insert into public.competition_handicap_locks(competition_id, locked_at) values (p_competition_id, cutoff);
  insert into public.competition_fixed_handicaps(competition_id, player_id, handicap, division_one)
  with entrant_elos as (
    select distinct p.id, coalesce(next_rating.rating_before, p.rating_snooker, 1000) as elo
    from public.competition_entries e
    join public.players p on p.id = e.player_id
    left join lateral (
      select r.rating_before from public.rating_events r
      where r.player_id = p.id and r.created_at > cutoff
      order by r.created_at, r.id limit 1
    ) next_rating on true
    where e.competition_id = p_competition_id and e.status = 'approved'
  )
  select p_competition_id, id, (round((elo - min(elo) over ())::numeric / 50) * 10)::integer, false
  from entrant_elos;
  return cutoff;
end
$$;

create function public.start_2026_hamilton_draw(p_competition_id uuid, p_roster jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.lock_2026_hamilton_handicaps(p_competition_id);
  perform public.start_official_draw(p_competition_id, p_roster);
end
$$;

revoke all on function public.lock_2026_hamilton_handicaps(uuid), public.start_2026_hamilton_draw(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.start_2026_hamilton_draw(uuid, jsonb) to service_role;

commit;
