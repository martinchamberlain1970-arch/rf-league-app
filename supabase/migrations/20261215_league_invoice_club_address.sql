alter table public.league_invoices
  add column if not exists club_address text;

comment on column public.league_invoices.club_address is
  'Optional billing address saved on the issued invoice.';
