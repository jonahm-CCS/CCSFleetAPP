create function public.fleet_require_inspection(vehicle_id text, vehicle_version integer)
returns jsonb language plpgsql set search_path='' set lock_timeout='2s' as $$
declare s public.fleet_state; v jsonb; item jsonb; stamp timestamptz:=now(); updated jsonb;
begin
 select * into strict s from public.fleet_state where id=1 for update;
 select x into v from jsonb_array_elements(s.payload#>'{records,vehicles}') x where x->>'id'=vehicle_id;
 if v is null or coalesce(v->>'mergedInto','')<>'' or
 lower(trim(v->>'operationalState')) in ('disposed','totalled','totaled','total loss') or
 lower(trim(v->>'condition')) in ('disposed','totalled','totaled','total loss')
 then return jsonb_build_object('error','Vehicle is unavailable or exempt from inspection.'); end if;
 select x into item from jsonb_array_elements(s.payload#>'{records,inspections}') x where x->>'vehicleId'=vehicle_id and x->>'status'='Needed' limit 1;
 if item is not null then return item; end if;
 if vehicle_version is null or vehicle_version::text is distinct from v->>'version' then return jsonb_build_object('error','Vehicle changed. Refresh and retry.'); end if;
 item:=jsonb_build_object('id',gen_random_uuid(),'vehicleId',vehicle_id,'vin',v->>'vin','plate',v->>'plate','asset',concat_ws(' ',v->>'year',v->>'make',v->>'model'),'manual',true,'sourceFilename','Vehicle register','createdAt',stamp,'status','Needed','version',1);
 updated:=jsonb_set(s.payload,'{records,inspections}',coalesce(s.payload#>'{records,inspections}','[]'::jsonb)||jsonb_build_array(item));
 updated:=jsonb_set(updated,'{audit}',coalesce(updated->'audit','[]'::jsonb)||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'time',stamp,'action','Inspection required','vehicleId',vehicle_id,'note','Marked as needing inspection from the vehicle register.','after',v)));
 perform public.fleet_commit(s.revision,updated);
 return item;
end $$;
revoke all on function public.fleet_require_inspection(text,integer) from public,anon,authenticated;
grant execute on function public.fleet_require_inspection(text,integer) to service_role;
