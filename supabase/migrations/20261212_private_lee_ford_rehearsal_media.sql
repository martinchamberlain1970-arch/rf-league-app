begin;

alter table public.lee_ford_private_rehearsals
  add column if not exists replay_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-lee-ford-media', 'private-lee-ford-media', false, 41943040,
  array['application/json', 'video/mp4', 'video/webm']::text[])
on conflict (id) do nothing;

commit;
