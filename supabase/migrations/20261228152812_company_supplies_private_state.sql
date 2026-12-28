-- Separate, revision-controlled private state for supplies. Warehouse access notes
-- are authenticated-encrypted in the browser before they reach this table.
create table if not exists public.company_supplies_state (
  id integer primary key check (id = 1),
  revision bigint not null default 0 check (revision >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.company_supplies_state enable row level security;
revoke all on table public.company_supplies_state from public, anon, authenticated;
grant select, insert, update on table public.company_supplies_state to service_role;
insert into public.company_supplies_state(id,payload)
values (1,'{"regions":[],"warehouses":[],"items":[],"movements":[],"operations":[]}'::jsonb)
on conflict(id) do nothing;
