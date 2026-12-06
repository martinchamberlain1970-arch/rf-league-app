-- No-login competition contact changes are requests, never direct player updates.
-- Only the service-role API may read or write them; approval is atomic.
create table if not exists public.competition_contact_requests (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  team_id uuid not null references public.league_teams(id) on delete cascade,
  requester_name text not null,
  phone_number text not null,
  phone_share_consent boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by_user_id uuid references public.app_users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists competition_contact_requests_status_created_idx
  on public.competition_contact_requests (status, created_at desc);
create index if not exists competition_contact_requests_player_created_idx
  on public.competition_contact_requests (player_id, created_at desc);
-- A second simultaneous submission must not create another pending change.
create unique index if not exists competition_contact_requests_one_pending_per_player_idx
  on public.competition_contact_requests (player_id) where status = 'pending';

alter table public.competition_contact_requests enable row level security;
revoke all on public.competition_contact_requests from public, anon, authenticated;
grant select, insert, update on public.competition_contact_requests to service_role;

create or replace function public.review_competition_contact_request(
  p_request_id uuid,
  p_approve boolean,
  p_reviewer_id uuid,
  p_review_note text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  requested public.competition_contact_requests%rowtype;
begin
  select * into requested from public.competition_contact_requests
  where id = p_request_id and status = 'pending' for update;
  if not found then raise exception 'This contact request is no longer pending.'; end if;

  if p_approve then
    insert into public.player_private_contacts
      (player_id, phone_number, phone_share_consent, source, updated_at)
    values
      (requested.player_id, requested.phone_number, requested.phone_share_consent,
       'approved_competition_contact_request', now())
    on conflict (player_id) do update
    set phone_number = excluded.phone_number,
        phone_share_consent = excluded.phone_share_consent,
        source = excluded.source,
        updated_at = excluded.updated_at;
  end if;

  update public.competition_contact_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      review_note = nullif(btrim(coalesce(p_review_note, '')), ''),
      reviewed_by_user_id = p_reviewer_id,
      reviewed_at = now()
  where id = p_request_id;
end;
$$;

revoke all on function public.review_competition_contact_request(uuid, boolean, uuid, text)
  from public, anon, authenticated;
grant execute on function public.review_competition_contact_request(uuid, boolean, uuid, text)
  to service_role;
