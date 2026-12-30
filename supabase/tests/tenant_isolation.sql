-- Run against a disposable local Supabase database after migrating, as postgres.
-- All demo data rolls back. Never point at production.
begin;
insert into auth.users(id,raw_user_meta_data) values
('20000000-0000-4000-8000-000000000001','{"display_name":"Owner A"}'),
('20000000-0000-4000-8000-000000000002','{"display_name":"Owner B"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
do $$
declare project_a uuid; flag_a uuid; dev uuid; prod uuid; cfg uuid; prod_cfg uuid; issued uuid; rotated uuid;
begin
 insert into public.projects(name,slug) values('Sample test','sample-test') returning id into project_a;
 if (select count(*) from public.environments where project_id=project_a)<>3 then raise exception 'Missing default environments'; end if;
 select id into dev from public.environments where project_id=project_a and key='development';
 select id into prod from public.environments where project_id=project_a and key='production';
 insert into public.feature_flags(project_id,name,key,type,default_value) values(project_a,'Example','example','boolean','false') returning id into flag_a;
 select id into cfg from public.flag_configurations where flag_id=flag_a and environment_id=dev;
 select id into prod_cfg from public.flag_configurations where flag_id=flag_a and environment_id=prod;
 perform public.update_flag_configuration(cfg,true,'true',35,'[{"attribute":"role","operator":"equals","operand":"member","value":true}]',1);
 begin
  perform public.update_flag_configuration(prod_cfg,true,'true',100,'[]',1);
  raise exception 'Production confirmation bypassed';
 exception when invalid_parameter_value then null; end;
 if not exists(select 1 from public.flag_configurations where id=cfg and version=2 and rollout_percentage=35 and enabled)
 or not exists(select 1 from public.flag_configurations where id=prod_cfg and version=1 and not enabled)
 or not exists(select 1 from public.targeting_rules where configuration_id=cfg and attribute='role')
 then raise exception 'Configurations/rules need environment isolation'; end if;
 begin
  perform public.update_flag_configuration(cfg,false,'false',0,'[]',1);
  raise exception 'Stale configuration update accepted';
 exception when serialization_failure then null; end;
 select id into issued from public.create_api_key(project_a,dev,'Dev key','ff_test',repeat('a',64));
 select id into rotated from public.create_api_key(project_a,dev,'Dev key rotated','ff_test2',repeat('c',64),issued);
 perform public.revoke_api_key(rotated);
 perform public.create_api_key(project_a,prod,'Prod key','ff_test',repeat('b',64));
 if not exists(select 1 from public.audit_logs where project_id=project_a and resource_type='api_keys' and action='revoked')
 then raise exception 'Missing key revocation audit'; end if;
 if has_column_privilege('public.api_keys','key_hash','SELECT')
 then raise exception 'Authenticated role can read key hashes'; end if;
 perform set_config('featureflow.test_project',project_a::text,true);
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
do $$
declare project_a uuid:=current_setting('featureflow.test_project')::uuid; changed int;
begin
 if exists(select 1 from public.projects) or exists(select 1 from public.environments) or exists(select 1 from public.audit_logs) or
 exists(select 1 from public.api_keys) or exists(select 1 from public.feature_flags) or exists(select 1 from public.flag_configurations) or
 exists(select 1 from public.targeting_rules) then raise exception 'Cross-project row visible'; end if;
 update public.projects set name='Blocked' where id=project_a; get diagnostics changed=row_count;
 if changed<>0 then raise exception 'Cross-project project update permitted'; end if;
end $$;
set local role anon;
do $$
begin
 if has_table_privilege('public.projects','SELECT') or
    has_function_privilege('public.consume_evaluation_key(text,integer)','EXECUTE') or
    has_function_privilege('public.create_api_key(uuid,uuid,text,text,text,uuid)','EXECUTE')
 then raise exception 'Unauthenticated role has an unintended grant'; end if;
end $$;
set local role service_role;
do $$
declare st text; scoped uuid;
begin
 select status into st from public.consume_evaluation_key(repeat('a',64),2);
 if st<>'invalid' then raise exception 'Rotated key still accepted'; end if;
 select status into st from public.consume_evaluation_key(repeat('c',64),2);
 if st<>'invalid' then raise exception 'Revoked key still accepted'; end if;
 select status,project_id into st,scoped from public.consume_evaluation_key(repeat('b',64),2);
 if st<>'ok' or scoped<>current_setting('featureflow.test_project')::uuid then raise exception 'Valid key did not return tenant'; end if;
 select status into st from public.consume_evaluation_key(repeat('b',64),2);
 if st<>'ok' then raise exception 'Request budget ended too early'; end if;
 select status into st from public.consume_evaluation_key(repeat('b',64),2);
 if st<>'limited' then raise exception 'Request budget not enforced'; end if;
end $$;
rollback;
