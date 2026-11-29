begin;

alter table public.lee_ford_practice_draws
  add column entrant_count smallint not null default 8 check (entrant_count in (8, 23));

update storage.buckets set file_size_limit = 20971520 where id = 'practice-draw-replays';

create or replace function public.reveal_lee_ford_practice_player(p_session_id uuid, p_expected_count integer)
returns void
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  rehearsal public.lee_ford_practice_draws%rowtype;
  seat integer;
  drawn_count integer;
  now_at timestamptz;
  roll_ms integer;
begin
  select * into rehearsal from public.lee_ford_practice_draws where id = p_session_id for update;
  if not found then raise exception 'This rehearsal could not be found.'; end if;
  drawn_count := jsonb_array_length(rehearsal.reveals);
  if drawn_count is distinct from p_expected_count or drawn_count >= rehearsal.entrant_count then return; end if;
  now_at := clock_timestamp();
  if drawn_count > 0 and (rehearsal.reveals->-1->>'revealAt')::timestamptz > now_at then return; end if;

  select candidate into seat from generate_series(0, rehearsal.entrant_count - 1) candidate
  where not exists (select 1 from jsonb_array_elements(rehearsal.reveals) r where (r->>'seat')::integer = candidate)
  order by random() limit 1;
  roll_ms := case when drawn_count = rehearsal.entrant_count - 1 then 0 else 4000 + floor(random() * 2501)::integer end;
  update public.lee_ford_practice_draws
  set reveals = reveals || jsonb_build_array(jsonb_build_object('seat', seat, 'startedAt', now_at, 'revealAt', now_at + roll_ms * interval '1 millisecond'))
  where id = rehearsal.id;
end;
$$;

commit;
