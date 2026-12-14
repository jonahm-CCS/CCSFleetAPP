create table public.company_devices (
 id integer primary key,
 status text not null check(status in ('Active','Inactive','Unknown')),
 version integer not null default 1,
 encrypted text not null,
 access_hash text not null
);
alter table public.company_devices enable row level security;
revoke all on public.company_devices from public,anon,authenticated;
grant select,update(status,version) on public.company_devices to service_role;
