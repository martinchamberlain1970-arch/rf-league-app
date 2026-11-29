begin;

create table public.lee_ford_private_rehearsals (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  pool text[] not null check (cardinality(pool) >= 2),
  pending integer not null check (pending >= 0),
  reveals jsonb not null default '[]',
  expires_at timestamptz not null default now() + interval '24 hours'
);
alter table public.lee_ford_private_rehearsals enable row level security;
revoke all on public.lee_ford_private_rehearsals from public, anon, authenticated;
grant select, insert, update on public.lee_ford_private_rehearsals to service_role;

create function public.reveal_lee_ford_private_entrant(p_session_id uuid, p_owner_id uuid, p_expected_count integer)
returns void language plpgsql set search_path = ''
as $$
declare
  rehearsal public.lee_ford_private_rehearsals%rowtype;
  draw_count integer;
  next_seat integer;
  started_at timestamptz;
  roll_ms integer;
begin
  select * into rehearsal from public.lee_ford_private_rehearsals
    where id = p_session_id and owner_user_id = p_owner_id and expires_at > clock_timestamp() for update;
  if not found then raise exception 'This rehearsal has expired or is unavailable.'; end if;
  draw_count := jsonb_array_length(rehearsal.reveals);
  if draw_count is distinct from p_expected_count or draw_count >= cardinality(rehearsal.pool) then return; end if;
  started_at := clock_timestamp();
  if started_at < (rehearsal.reveals->-1->>'revealAt')::timestamptz then return; end if;

  select seat into next_seat from generate_series(0, cardinality(rehearsal.pool) - 1) seat
    where not exists (select 1 from jsonb_array_elements(rehearsal.reveals) r where (r->>'seat')::integer = seat)
    order by random() limit 1;
  roll_ms := case when draw_count + 1 = cardinality(rehearsal.pool) then 0 else 4000 + floor(random()*2501)::integer end;
  update public.lee_ford_private_rehearsals
    set reveals = reveals || jsonb_build_object('seat', next_seat, 'startedAt', started_at, 'revealAt', started_at + roll_ms * interval '1 millisecond')
    where id = rehearsal.id;
end;
$$;
revoke all on function public.reveal_lee_ford_private_entrant(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reveal_lee_ford_private_entrant(uuid,uuid,integer) to service_role;
commit;
