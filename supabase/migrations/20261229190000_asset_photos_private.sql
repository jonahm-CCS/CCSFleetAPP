-- Encrypted photos are fetched per asset, never included in inventory bootstrap.
create table public.asset_photos (
 id uuid primary key,
 kind text not null check (kind in ('device','supply')),
 owner_id text not null check (length(owner_id) between 1 and 80),
 slot smallint not null check (slot between 1 and 12),
 ciphertext text not null check (length(ciphertext) between 40 and 1100000),
 created_at timestamptz not null default now(),
 unique(kind,owner_id,slot)
);
alter table public.asset_photos enable row level security;
revoke all on public.asset_photos from public, anon, authenticated;
grant select, insert, delete on public.asset_photos to service_role;
