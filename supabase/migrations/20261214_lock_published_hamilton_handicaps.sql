begin;

-- Backfill from the published draw's entrants and their Elo at the entry deadline.
-- Use the immutable draw roster so a later withdrawal cannot change the baseline.
do $$
declare
  cup_id uuid := 'f1c573e6-8ff7-4863-bedd-63ba2f74f103';
  cutoff timestamptz := '2026-11-30 23:59:00+00';
  entrant_ids uuid[];
  existing_cutoff timestamptz;
begin
  select array_agg((entrant->'ids'->>0)::uuid order by seat)
  into entrant_ids
  from public.official_draw_broadcasts d
  join public.competitions c on c.id = d.competition_id
  cross join lateral jsonb_array_elements(d.roster) with ordinality as r(entrant, seat)
  where c.id = cup_id and c.name = 'Hamilton Cup (Singles Billiards) - 2026/2027'
    and c.signup_deadline = cutoff and d.published_at is not null
    and jsonb_array_length(entrant->'ids') = 1;

  -- Test databases without the published competition have nothing to backfill.
  if entrant_ids is null and not exists (select 1 from public.competitions where id = cup_id) then return; end if;
  if coalesce(cardinality(entrant_ids), 0) < 2
    or cardinality(entrant_ids) <> (select count(distinct id) from unnest(entrant_ids) as p(id))
    or cardinality(entrant_ids) <> (select jsonb_array_length(roster) from public.official_draw_broadcasts where competition_id = cup_id)
  then
    raise exception 'Could not verify the published Hamilton Cup roster and entry deadline.';
  end if;

  insert into public.competition_handicap_locks(competition_id, locked_at)
    values (cup_id, cutoff) on conflict (competition_id) do nothing;
  select locked_at into existing_cutoff from public.competition_handicap_locks where competition_id = cup_id;
  if existing_cutoff <> cutoff then raise exception 'Hamilton Cup already has a different handicap cutoff.'; end if;

  insert into public.competition_fixed_handicaps(competition_id, player_id, handicap, division_one)
  with entrant_elos as (
    select p.id, coalesce(next_rating.rating_before, p.rating_snooker, 1000) as elo
    from public.players p
    left join lateral (
      select r.rating_before from public.rating_events r
      where r.player_id = p.id and r.created_at > cutoff
      order by r.created_at, r.id limit 1
    ) next_rating on true
    where p.id = any(entrant_ids)
  )
  select cup_id, id, (round((elo - min(elo) over ())::numeric / 50) * 10)::integer, false
  from entrant_elos
  on conflict (competition_id, player_id) do nothing;

  if (select count(*) from public.competition_fixed_handicaps
    where competition_id = cup_id and player_id = any(entrant_ids)) <> cardinality(entrant_ids)
  then raise exception 'Could not verify every Hamilton Cup handicap.'; end if;
end;
$$;

commit;
