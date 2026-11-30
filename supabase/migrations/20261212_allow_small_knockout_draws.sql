begin;

create or replace function public.start_official_draw(p_competition_id uuid, p_roster jsonb)
returns void
language plpgsql set search_path = ''
as $$
declare
  cup public.competitions%rowtype;
  approved uuid[];
  team_cup boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public_competition_team_submission'), 0);
  select * into cup from public.competitions where id = p_competition_id for update;
  if not found or cup.is_archived or cup.is_completed or cup.competition_format <> 'knockout' then
    raise exception 'This knockout competition is unavailable.';
  end if;
  team_cup := cup.name ~* '^Mick White([[:space:]]|$)';
  if cup.signup_open and (cup.signup_deadline is null or cup.signup_deadline >= now()) then
    raise exception 'Close entries before starting the draw.';
  end if;
  if exists (select 1 from public.matches where competition_id = cup.id and not is_archived)
    or exists (select 1 from public.mick_white_draw_ties where competition_id = cup.id)
    or exists (select 1 from public.league_fixtures where cup_competition_id = cup.id) then
    raise exception 'The official draw or fixtures already exist.';
  end if;
  perform 1 from public.competition_entries where competition_id = cup.id and status in ('pending', 'approved') for update;
  if exists (select 1 from public.competition_entries where competition_id = cup.id and status = 'pending') then
    raise exception 'Review all pending entries before starting the draw.';
  end if;
  select array_agg(id order by id) into approved from public.competition_entries where competition_id = cup.id and status = 'approved';
  if coalesce(cardinality(approved), 0) < 2 then
    raise exception 'At least two approved entries are needed to run the draw.';
  end if;
  if approved is distinct from array(select (entrant->>'id')::uuid from jsonb_array_elements(p_roster) entrant order by 1) then
    raise exception 'Entries have changed. Refresh the competition before starting the draw.';
  end if;
  if team_cup and (
    exists (
      select 1 from public.competition_entries e
      where e.id = any(approved) and not exists (
        select 1 from public.league_teams t join public.league_seasons s on s.id = t.season_id
        where t.id = e.league_team_id and t.is_active and s.is_active and s.is_published
          and s.handicap_enabled = false and s.singles_count = 4 and s.doubles_count = 1
          and s.name ~* '(^|[^[:alnum:]])(division[[:space:]]+(1|one)|first[[:space:]]+division)([^[:alnum:]]|$)'
          and substring(s.name from '[0-9]{4}/[0-9]{4}$') = substring(cup.name from '[0-9]{4}/[0-9]{4}$')
      )
    ) or (select count(distinct t.season_id) from public.competition_entries e join public.league_teams t on t.id = e.league_team_id where e.id = any(approved)) <> 1
  ) then
    raise exception 'All entrants must belong to the same scratch Division One winter league.';
  end if;
  insert into public.official_draw_broadcasts (competition_id, roster) values (cup.id, p_roster)
  on conflict (competition_id) do nothing;
end;
$$;

create or replace function public.publish_mick_white_draw(p_competition_id uuid, p_opening_ties jsonb)
returns void
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  cup public.competitions%rowtype;
  approved_teams uuid[];
  drawn_teams uuid[];
  slots integer;
  total_rounds integer;
begin
  perform pg_advisory_xact_lock(hashtext('public_competition_team_submission'), 0);
  select * into cup from public.competitions where id = p_competition_id for update;
  if not found or cup.name !~* '^Mick White([[:space:]]|$)' or cup.is_archived or cup.is_completed then
    raise exception 'Select the active Mick White Memorial Cup.';
  end if;
  if cup.signup_open and (cup.signup_deadline is null or cup.signup_deadline >= now()) then
    raise exception 'Close entries before running the draw.';
  end if;
  if exists (select 1 from public.mick_white_draw_ties where competition_id = cup.id) then
    raise exception 'The official draw has already been published.';
  end if;
  if exists (select 1 from public.league_fixtures where cup_competition_id = cup.id) then
    raise exception 'Cup fixtures already exist. Review those fixtures before publishing a draw.';
  end if;

  perform 1 from public.competition_entries where competition_id = cup.id and status in ('pending','approved') for update;
  if exists (select 1 from public.competition_entries where competition_id = cup.id and status = 'pending') then
    raise exception 'Review all pending entries before running the draw.';
  end if;
  select array_agg(e.league_team_id order by e.league_team_id) into approved_teams
  from public.competition_entries e where e.competition_id = cup.id and e.status = 'approved';
  if coalesce(cardinality(approved_teams), 0) < 2 then
    raise exception 'At least two approved teams are needed to run the draw.';
  end if;
  if exists (
    select 1 from unnest(approved_teams) as entrant(team_id)
    where not exists (
      select 1 from public.league_teams t join public.league_seasons s on s.id = t.season_id
      where t.id = entrant.team_id and t.is_active and s.is_active and s.is_published
        and s.handicap_enabled = false and s.singles_count = 4 and s.doubles_count = 1
        and s.name ~* '(^|[^[:alnum:]])(division[[:space:]]+(1|one)|first[[:space:]]+division)([^[:alnum:]]|$)'
        and substring(s.name from '[0-9]{4}/[0-9]{4}$') = substring(cup.name from '[0-9]{4}/[0-9]{4}$')
    )
  ) or (select count(distinct season_id) from public.league_teams where id = any(approved_teams)) <> 1 then
    raise exception 'All entrants must belong to the same scratch Division One winter league.';
  end if;

  total_rounds := ceil(log(2, cardinality(approved_teams)::numeric));
  slots := 1 << (total_rounds - 1);
  if jsonb_typeof(p_opening_ties) is distinct from 'array' or jsonb_array_length(p_opening_ties) <> slots then
    raise exception 'The opening-round fixtures do not match the number of approved teams.';
  end if;
  select array_agg(team_id order by team_id) into drawn_teams
  from jsonb_to_recordset(p_opening_ties) as pair(home uuid, away uuid)
  cross join lateral unnest(array[pair.home, pair.away]) as team(team_id)
  where team_id is not null;
  if drawn_teams is distinct from approved_teams then
    raise exception 'Entries changed. Reload the competition before running the draw.';
  end if;

  insert into public.mick_white_draw_ties (competition_id, round_no, match_no, seed_home_team_id, seed_away_team_id)
  select cup.id, 1, n, (seed->>'home')::uuid, (seed->>'away')::uuid
  from jsonb_array_elements(p_opening_ties) with ordinality as opening(seed, n);
  insert into public.mick_white_draw_ties (competition_id, round_no, match_no)
  select cup.id, round, position
  from generate_series(2, total_rounds) as round
  cross join lateral generate_series(1, 1 << (total_rounds - round)) as position;
end;
$$;

commit;
