-- PoshFlow database setup. Paste this whole file into Supabase → SQL Editor → New query → Run.

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null default 'My home office',
  room jsonb not null,                 -- size, hemisphere, door, windows, desk, furniture
  current_layout jsonb,                -- where the desk is now + rule scores
  recommended_layout jsonb,            -- recommended desk + furniture positions + rule scores
  before_score int,
  after_score int,
  explanation text,                    -- AI explanation
  backdrop_critique jsonb,             -- AI backdrop check (text only; photos are never stored)
  created_at timestamptz not null default now()
);

alter table public.rooms enable row level security;

-- Each person can only see, add and delete their own rooms.
drop policy if exists "read own rooms" on public.rooms;
create policy "read own rooms" on public.rooms for select using (auth.uid() = user_id);

drop policy if exists "add own rooms" on public.rooms;
create policy "add own rooms" on public.rooms for insert with check (auth.uid() = user_id);

drop policy if exists "delete own rooms" on public.rooms;
create policy "delete own rooms" on public.rooms for delete using (auth.uid() = user_id);

create index if not exists rooms_user_created on public.rooms (user_id, created_at desc);

-- Table permissions for signed-in users. Newer Supabase projects do not grant these
-- automatically; without them saving fails with "permission denied for table rooms".
-- Row-level security above still limits each person to their own rooms.
grant usage on schema public to authenticated;
grant select, insert, delete on public.rooms to authenticated;
