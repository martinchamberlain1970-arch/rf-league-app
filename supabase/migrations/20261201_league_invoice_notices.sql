alter table public.league_invoices add column if not exists team_breakdown jsonb;

create table if not exists public.league_invoice_notices (
  invoice_id uuid not null references public.league_invoices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (invoice_id, user_id)
);

create index if not exists league_invoice_notices_user_idx
  on public.league_invoice_notices(user_id, created_at desc);

alter table public.league_invoice_notices enable row level security;
revoke all on public.league_invoice_notices from anon, authenticated;
grant select, insert on public.league_invoice_notices to service_role;
