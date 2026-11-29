begin;

create table public.lee_ford_practice_draws (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  previous_id uuid unique references public.lee_ford_practice_draws(id),
  reveals jsonb not null default '[]',
  replay_path text
);
alter table public.lee_ford_practice_draws enable row level security;
revoke all on public.lee_ford_practice_draws from public, anon, authenticated;
grant select, insert, update on public.lee_ford_practice_draws to service_role;

insert into public.lee_ford_practice_draws default values;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('practice-draw-replays', 'practice-draw-replays', true, 5242880, array['video/webm','video/mp4']);

create function public.reveal_lee_ford_practice_player(p_session_id uuid, p_expected_count integer)
returns void
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare
  rehearsal public.lee_ford_practice_draws%rowtype;
  seat integer;
  drawn_count integer;
  now_at timestamptz;
begin
  select * into rehearsal from public.lee_ford_practice_draws where id = p_session_id for update;
  if not found then raise exception 'This rehearsal could not be found.'; end if;
  drawn_count := jsonb_array_length(rehearsal.reveals);
  if drawn_count is distinct from p_expected_count or drawn_count >= 8 then return; end if;
  now_at := clock_timestamp();
  if drawn_count > 0 and (rehearsal.reveals->-1->>'revealAt')::timestamptz > now_at then return; end if;

  select candidate into seat from generate_series(0, 7) candidate
  where not exists (select 1 from jsonb_array_elements(rehearsal.reveals) r where (r->>'seat')::integer = candidate)
  order by random() limit 1;
  update public.lee_ford_practice_draws
  set reveals = reveals || jsonb_build_array(jsonb_build_object('seat', seat, 'revealAt', now_at + interval '2.8 seconds'))
  where id = rehearsal.id;
end;
$$;

revoke all on function public.reveal_lee_ford_practice_player(uuid,integer) from public, anon, authenticated;
grant execute on function public.reveal_lee_ford_practice_player(uuid,integer) to service_role;
commit;
