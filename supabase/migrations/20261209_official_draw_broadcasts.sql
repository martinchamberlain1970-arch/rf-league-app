begin;

create table public.official_draw_broadcasts (
  competition_id uuid primary key references public.competitions(id) on delete cascade,
  roster jsonb not null check (jsonb_typeof(roster) = 'array'),
  reveals jsonb not null default '[]' check (jsonb_typeof(reveals) = 'array'),
  published_at timestamptz,
  replay_path text
);
alter table public.official_draw_broadcasts enable row level security;
revoke all on public.official_draw_broadcasts from public, anon, authenticated;
grant select, insert, update on public.official_draw_broadcasts to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('official-draw-replays', 'official-draw-replays', true, 41943040, array['video/mp4','video/webm'])
on conflict (id) do nothing;

create function public.start_official_draw(p_competition_id uuid, p_roster jsonb)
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
  if coalesce(cardinality(approved), 0) < (case when cup.name ~* '^(Albery Cup|Cross Cup|Fred Osbourne|Gary Webb|Hamilton Cup|Handicap Doubles|Henry Fidge|Hodge Cup|Jack Harvey|Lee Ford|Mick White)([[:space:]]|$)' then 4 else 2 end) then
    raise exception 'There are too few approved entries for this knockout draw.';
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

create function public.reveal_official_draw_entry(p_competition_id uuid, p_expected_count integer)
returns void
language plpgsql set search_path = ''
as $$
declare
  draw public.official_draw_broadcasts%rowtype;
  total integer;
  drawn integer;
  next_seat integer;
  started_at timestamptz := clock_timestamp();
  disclosed_at timestamptz;
begin
  select * into draw from public.official_draw_broadcasts where competition_id = p_competition_id for update;
  if not found or draw.published_at is not null then raise exception 'The live draw is unavailable.'; end if;
  total := jsonb_array_length(draw.roster);
  drawn := jsonb_array_length(draw.reveals);
  if drawn is distinct from p_expected_count or drawn >= total
    or started_at < (draw.reveals->-1->>'revealAt')::timestamptz then
    raise exception 'Wait for the current reveal or refresh the draw before continuing.';
  end if;
  select seat into next_seat from generate_series(0, total - 1) seat
    where not exists (select 1 from jsonb_array_elements(draw.reveals) entry where (entry->>'seat')::integer = seat)
    order by random() limit 1;
  disclosed_at := started_at + case when drawn + 1 = total then interval '0' else interval '1 millisecond' * (4000 + floor(random() * 2501)) end;
  update public.official_draw_broadcasts
    set reveals = reveals || jsonb_build_object('seat', next_seat, 'startedAt', started_at, 'revealAt', disclosed_at)
    where competition_id = p_competition_id;
end;
$$;

create function public.finish_official_draw(p_competition_id uuid, p_matches jsonb)
returns void
language plpgsql set search_path = ''
as $$
declare
  draw public.official_draw_broadcasts%rowtype;
  entry_ids uuid[];
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public_competition_team_submission'), 0);
  select * into draw from public.official_draw_broadcasts where competition_id = p_competition_id for update;
  if not found or draw.published_at is not null then raise exception 'The draw is unavailable or has already been published.'; end if;
  if jsonb_array_length(draw.reveals) <> jsonb_array_length(draw.roster) or clock_timestamp() < (draw.reveals->-1->>'revealAt')::timestamptz then
    raise exception 'Draw all entrants before publishing the fixtures.';
  end if;
  if (select name ~* '^Mick White([[:space:]]|$)' from public.competitions where id = p_competition_id) then
    perform public.publish_mick_white_draw(p_competition_id, p_matches);
  else
    select array_agg((entry->>'id')::uuid) into entry_ids from jsonb_array_elements(draw.roster) entry;
    perform public.publish_competition_opening_draw(p_competition_id, entry_ids, p_matches);
  end if;
  update public.official_draw_broadcasts set published_at = clock_timestamp() where competition_id = p_competition_id;
end;
$$;

revoke all on function public.start_official_draw(uuid,jsonb), public.reveal_official_draw_entry(uuid,integer), public.finish_official_draw(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.start_official_draw(uuid,jsonb), public.reveal_official_draw_entry(uuid,integer), public.finish_official_draw(uuid,jsonb) to service_role;

commit;
