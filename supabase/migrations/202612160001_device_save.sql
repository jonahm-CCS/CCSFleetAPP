create function public.save_company_device(p_hash text,p_id integer,p_version integer,p_status text,p_payload text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.company_devices;
begin
 if p_id<1 or p_version<0 or p_payload is null or length(p_payload) not between 40 and 65536
 or p_payload !~ '^[A-Za-z0-9+/]+={0,2}$' then return null; end if;
 if p_version=0 then
  insert into public.company_devices(id,status,encrypted,access_hash)
  select p_id,p_status,p_payload,p_hash from public.company_devices
  where id=1 and access_hash=p_hash and p_id=(select max(id)+1 from public.company_devices)
  on conflict do nothing returning * into saved;
 else
  update public.company_devices set status=p_status,version=version+1,
   encrypted=case when id=1 then split_part(encrypted,'.',1)||'.' else '' end||p_payload
   where id=p_id and version=p_version and access_hash=p_hash returning * into saved;
 end if;
 if saved.id is null then return null; end if;
 return jsonb_build_object('id',saved.id,'status',saved.status,'version',saved.version);
end $$;
revoke all on function public.save_company_device(text,integer,integer,text,text) from public,anon,authenticated;
grant execute on function public.save_company_device(text,integer,integer,text,text) to service_role;
