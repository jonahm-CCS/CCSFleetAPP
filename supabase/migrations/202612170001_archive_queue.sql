-- Durable driver archive jobs; preserve the existing optimistic version checks.
create table public.fleet_archive_jobs (
  id uuid primary key,
  driver_id text not null,
  expected_version integer not null,
  note text not null check (char_length(trim(note)) between 3 and 5000),
  status text not null default 'queued' check(status in ('queued','completed','conflict','failed','canceled')),
  attempts integer not null default 0,
  detail text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now()
);
alter table public.fleet_archive_jobs enable row level security;
revoke all on public.fleet_archive_jobs from public,anon,authenticated;
grant select,insert,update on public.fleet_archive_jobs to service_role;
create unique index fleet_archive_one_pending on public.fleet_archive_jobs(driver_id,expected_version) where status='queued';
create index fleet_archive_due on public.fleet_archive_jobs(next_attempt_at) where status='queued';

-- Equivalent to the existing server's insurance-driver name match:
-- normalize accents; reorder comma-delimited names; allow missing middle names/initials.
create function public.fleet_name_parts(value text) returns text[]
language plpgsql immutable strict set search_path='' as $$
declare v text; comma int;
begin
 v:=upper(trim(regexp_replace(normalize(value,NFKD), '[̀-ͯ]', '', 'g')));
 comma:=strpos(v,',');
 if comma>0 then v:=substring(v from comma+1)||' '||substring(v for comma-1); end if;
 v:=trim(regexp_replace(v,'[^A-Z[:space:]]','','g'));
 if v='' then return array[]::text[]; end if;
 return regexp_split_to_array(v,'[[:space:]]+');
end $$;
create function public.fleet_same_driver_name(a text,b text) returns boolean
language plpgsql immutable set search_path='' as $$
declare x text[]:=public.fleet_name_parts(coalesce(a,'')); y text[]:=public.fleet_name_parts(coalesce(b,'')); nx int:=cardinality(x); ny int:=cardinality(y); i int;
begin
 if nx=0 or ny=0 then return false; end if;
 if not ((x[1]=y[1] and x[nx]=y[ny]) or (x[1]=y[ny] and x[nx]=y[1])) then return false; end if;
 if nx<=2 or ny<=2 then return true; end if;
 if nx<>ny then return false; end if;
 for i in 2..nx-1 loop
  if x[i]<>y[i] and not ((length(x[i])=1 or length(y[i])=1) and left(x[i],1)=left(y[i],1)) then return false; end if;
 end loop;
 return true;
end $$;

-- Pure transform: separately testable without altering fleet records.
create function public.fleet_archive_payload(p jsonb,requested_driver text,expected integer,reason text,stamp timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare d jsonb; drivers jsonb; vehicles jsonb; updated jsonb; replacement jsonb;
begin
 select x into d from jsonb_array_elements(coalesce(p#>'{records,drivers}','[]'::jsonb)) x
 where x->>'id'=requested_driver and coalesce(x->>'voidedByUpload','') not in ('true','1') limit 1;
 if d is null then return jsonb_build_object('status','conflict','detail','Driver no longer exists. Reopen the record and review.'); end if;
 if d->'archived'='true'::jsonb then return jsonb_build_object('status','completed','detail','Driver was already archived.'); end if;
 if d->>'version' is distinct from expected::text then return jsonb_build_object('status','conflict','detail','Driver changed after you requested this archive. Review the current record and confirm again.'); end if;
 replacement:=d||jsonb_build_object('archived',true,'archivedAt',stamp,'archiveNote',trim(reason),'updatedAt',stamp,'version',expected+1,
  'statusHistory',(case when jsonb_typeof(d->'statusHistory')='array' then d->'statusHistory' else '[]'::jsonb end)||jsonb_build_array(jsonb_build_object('archived',true,'note',trim(reason),'at',stamp)));
 select coalesce(jsonb_agg(case when x->>'id'=requested_driver then replacement else x end order by ord),'[]'::jsonb)
 into drivers from jsonb_array_elements(p#>'{records,drivers}') with ordinality t(x,ord);
 select coalesce(jsonb_agg(case when coalesce(v->>'mergedInto','')='' and
  ((v->>'driverId'=requested_driver) or
   (coalesce(v->>'driverId','')='' and coalesce(d->>'mergedInto','')='' and
    (public.fleet_same_driver_name(d->>'name',v->>'driver') or exists(
     select 1 from jsonb_array_elements_text(case when jsonb_typeof(d->'aliases')='array' then d->'aliases' else '[]'::jsonb end) a
     where public.fleet_same_driver_name(a,v->>'driver')))))
  then v||jsonb_build_object('driver','','driverId','','version',coalesce((v->>'version')::int,0)+1,'updatedAt',stamp) else v end order by ord),'[]'::jsonb)
 into vehicles from jsonb_array_elements(coalesce(p#>'{records,vehicles}','[]'::jsonb)) with ordinality t(v,ord);
 updated:=jsonb_set(jsonb_set(p,'{records,drivers}',drivers),'{records,vehicles}',vehicles);
 updated:=jsonb_set(updated,'{audit}',coalesce(updated->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'time',stamp,'action','Driver archived','vehicleId','','note',(d->>'name')||': '||trim(reason),'before',null,'after',null)));
 return jsonb_build_object('status','completed','detail','Driver archived. Vehicle assignments cleared.','payload',updated);
end $$;

-- Worker processes one confirmed job per transaction. The state, audit, revision backup,
-- and successful job acknowledgement commit atomically. No blind overwrite on conflicts.
create function public.fleet_process_archive_job() returns text
language plpgsql set search_path='' set lock_timeout='2s' as $$
declare j public.fleet_archive_jobs; s public.fleet_state; result jsonb; n int;
begin
 select * into j from public.fleet_archive_jobs where status='queued' and next_attempt_at<=now() order by next_attempt_at,created_at limit 1 for update skip locked;
 if not found then return 'idle'; end if;
 n:=j.attempts+1;
 begin
  select * into strict s from public.fleet_state where id=1 for update;
  result:=public.fleet_archive_payload(s.payload,j.driver_id,j.expected_version,j.note,clock_timestamp());
  if result ? 'payload' then perform public.fleet_commit(s.revision,result->'payload'); end if;
  update public.fleet_archive_jobs set status=result->>'status',detail=result->>'detail',attempts=n,updated_at=now() where id=j.id;
  return result->>'status';
 exception when others or query_canceled then
  update public.fleet_archive_jobs set status=case when n>=12 then 'failed' else 'queued' end,
   detail=case when n>=12 then 'Could not save after repeated attempts. Reopen the employee record to review and retry.' else 'Storage busy — retry scheduled.' end,
   attempts=n,updated_at=now(),next_attempt_at=now()+make_interval(secs=>least(300,15*power(2,least(n-1,5)))::int) where id=j.id;
  return 'retry';
 end;
end $$;

revoke all on function public.fleet_name_parts(text),public.fleet_same_driver_name(text,text),public.fleet_archive_payload(jsonb,text,integer,text,timestamptz),public.fleet_process_archive_job() from public,anon,authenticated;
-- No browser/direct anonymous execution. Worker is run by the database scheduler.
grant execute on function public.fleet_process_archive_job() to service_role;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('fleet-driver-archive-worker','30 seconds','set statement_timeout = ''60s''; select public.fleet_process_archive_job();');
