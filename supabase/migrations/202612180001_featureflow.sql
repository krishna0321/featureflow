begin;
create schema if not exists featureflow_internal;
revoke all on schema featureflow_internal from public,anon,authenticated;

create table public.profiles(
 id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 display_name text not null check(length(btrim(display_name)) between 1 and 100),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.projects(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 100),
 slug text not null check(length(slug)<=80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 description text not null default '' check(length(description)<=1000),
 archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(owner_id,slug)
);
create table public.project_members(
 project_id uuid not null references public.projects(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check(role in ('owner','editor','viewer')),
 created_at timestamptz not null default now(), primary key(project_id,user_id)
);
create index project_members_user on public.project_members(user_id,project_id);
create table public.environments(
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 100),
 key text not null check(length(key)<=64 and key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(project_id,key), unique(project_id,id)
);
create function featureflow_internal.flag_value_matches(kind text, val jsonb) returns boolean
language sql immutable strict set search_path='' as $$
 select jsonb_typeof(val)=kind
$$;
create table public.feature_flags(
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 100),
 key text not null check(length(key)<=80 and key ~ '^[a-z0-9]+([-_.][a-z0-9]+)*$'),
 description text not null default '' check(length(description)<=1000),
 type text not null check(type in ('boolean','string','number')),
 default_value jsonb not null check(featureflow_internal.flag_value_matches(type,default_value) and pg_column_size(default_value)<=8192),
 tags text[] not null default '{}' check(cardinality(tags)<=20 and pg_column_size(tags)<=2048),
 archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(project_id,key), unique(project_id,id)
);
create table public.flag_configurations(
 id uuid primary key default gen_random_uuid(), project_id uuid not null,
 flag_id uuid not null, environment_id uuid not null,
 enabled boolean not null default false,
 value jsonb not null check(pg_column_size(value)<=8192),
 rollout_percentage integer not null default 100 check(rollout_percentage between 0 and 100),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(flag_id,environment_id), unique(project_id,id),
 foreign key(project_id,flag_id) references public.feature_flags(project_id,id) on delete cascade,
 foreign key(project_id,environment_id) references public.environments(project_id,id) on delete cascade
);
create index flag_configurations_environment on public.flag_configurations(project_id,environment_id);
create table public.targeting_rules(
 id uuid primary key default gen_random_uuid(), project_id uuid not null, configuration_id uuid not null,
 priority integer not null default 0 check(priority between 0 and 999),
 attribute text not null check(attribute ~ '^[A-Za-z][A-Za-z0-9_.-]{0,63}$'),
 operator text not null check(operator in ('equals','not_equals','contains','one_of')),
 operand jsonb not null check(pg_column_size(operand)<=4096),
 value jsonb not null check(pg_column_size(value)<=8192),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(project_id,configuration_id) references public.flag_configurations(project_id,id) on delete cascade
);
create index targeting_rules_order on public.targeting_rules(configuration_id,priority,id);
create table public.api_keys(
 id uuid primary key default gen_random_uuid(), project_id uuid not null, environment_id uuid not null,
 name text not null check(length(btrim(name)) between 1 and 100),
 prefix text not null check(length(prefix) between 4 and 30 and prefix ~ '^[A-Za-z0-9_-]+$'),
 key_hash text not null unique check(key_hash ~ '^[0-9a-f]{64}$'),
 created_by uuid references auth.users(id) on delete set null,
 last_used_at timestamptz, revoked_at timestamptz, created_at timestamptz not null default now(),
 foreign key(project_id,environment_id) references public.environments(project_id,id) on delete cascade
);
create index api_keys_environment on public.api_keys(project_id,environment_id);
create table featureflow_internal.evaluation_rate(
 key_id uuid primary key references public.api_keys(id) on delete cascade,
 window_start timestamptz not null,
 requests integer not null check(requests>0)
);
create table public.audit_logs(
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null, resource_type text not null, resource_id uuid not null,
 changes jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index audit_logs_project_recent on public.audit_logs(project_id,created_at desc,id);

create function featureflow_internal.can_read(p_project uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.project_members m where m.project_id=p_project and m.user_id=auth.uid())
$$;
create function featureflow_internal.can_write(p_project uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.project_members m where m.project_id=p_project and m.user_id=auth.uid() and m.role in ('owner','editor'))
$$;
create function featureflow_internal.owns(p_project uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.projects p where p.id=p_project and p.owner_id=auth.uid())
$$;
create function featureflow_internal.stamp() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=clock_timestamp(); return new; end $$;

create function featureflow_internal.bootstrap_profile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,display_name)
 values(new.id,coalesce(nullif(left(btrim(new.raw_user_meta_data->>'display_name'),100),''),'FeatureFlow member'))
 on conflict(id) do nothing;
 return new;
end $$;
create trigger featureflow_profile_created after insert on auth.users for each row execute function featureflow_internal.bootstrap_profile();
insert into public.profiles(id,display_name)
 select id,coalesce(nullif(left(btrim(raw_user_meta_data->>'display_name'),100),''),'FeatureFlow member')
 from auth.users on conflict(id) do nothing;

create function featureflow_internal.bootstrap_project() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.project_members(project_id,user_id,role) values(new.id,new.owner_id,'owner');
 insert into public.environments(project_id,name,key)
 values(new.id,'Development','development'),(new.id,'Staging','staging'),(new.id,'Production','production');
 return new;
end $$;
create trigger bootstrap_project after insert on public.projects for each row execute function featureflow_internal.bootstrap_project();
-- Serialize sibling insertions so concurrent new flags and environments cannot miss a configuration.
create function featureflow_internal.lock_project() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform id from public.projects where id=new.project_id for update;
 return new;
end $$;
create trigger lock_flag_project before insert on public.feature_flags for each row execute function featureflow_internal.lock_project();
create trigger lock_environment_project before insert on public.environments for each row execute function featureflow_internal.lock_project();

create function featureflow_internal.bootstrap_configurations() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='feature_flags' then
  insert into public.flag_configurations(project_id,flag_id,environment_id,value)
  select new.project_id,new.id,e.id,new.default_value from public.environments e where e.project_id=new.project_id
  on conflict(flag_id,environment_id) do nothing;
 else
  insert into public.flag_configurations(project_id,flag_id,environment_id,value)
  select new.project_id,f.id,new.id,f.default_value from public.feature_flags f where f.project_id=new.project_id
  on conflict(flag_id,environment_id) do nothing;
 end if;
 return new;
end $$;
create trigger bootstrap_flag_config after insert on public.feature_flags for each row execute function featureflow_internal.bootstrap_configurations();
create trigger bootstrap_environment_config after insert on public.environments for each row execute function featureflow_internal.bootstrap_configurations();

create function featureflow_internal.check_config_value() returns trigger
language plpgsql set search_path='' as $$
declare kind text;
begin
 select f.type into kind from public.feature_flags f where f.id=new.flag_id and f.project_id=new.project_id;
 if featureflow_internal.flag_value_matches(kind,new.value) is distinct from true
 then raise exception 'Configuration value must match its flag type' using errcode='22023'; end if;
 return new;
end $$;
create trigger check_config_value before insert or update of value on public.flag_configurations
 for each row execute function featureflow_internal.check_config_value();

create function featureflow_internal.audit_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb; p uuid; rid uuid; action_name text; change_record jsonb:='{}';
begin
 r:=case when TG_OP='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 rid:=(r->>'id')::uuid;
 p:=case when TG_TABLE_NAME='projects' then rid else (r->>'project_id')::uuid end;
 if not exists(select 1 from public.projects where id=p) then return null; end if;
 action_name:=case TG_OP when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
 if TG_TABLE_NAME='api_keys' then
  if TG_OP='UPDATE' then
   if old.revoked_at is not distinct from new.revoked_at then return null; end if;
   action_name:='revoked';
  end if;
  change_record:=jsonb_build_object('environment_id',r->>'environment_id');
 elsif TG_TABLE_NAME='flag_configurations' then
  change_record:=jsonb_build_object('flag_id',r->>'flag_id','environment_id',r->>'environment_id','enabled',r->'enabled','rollout_percentage',r->'rollout_percentage','version',r->'version');
 elsif TG_TABLE_NAME='projects' or TG_TABLE_NAME='environments' or TG_TABLE_NAME='feature_flags' then
  change_record:=jsonb_build_object('archived',r->>'archived_at' is not null);
 end if;
 insert into public.audit_logs(project_id,actor_id,action,resource_type,resource_id,changes)
 values(p,auth.uid(),action_name,TG_TABLE_NAME,rid,change_record);
 return null;
end $$;
do $$
declare t text;
begin
 foreach t in array array['profiles','projects','environments','feature_flags','flag_configurations','targeting_rules'] loop
  execute format('create trigger stamp before update on public.%I for each row execute function featureflow_internal.stamp()',t);
 end loop;
 foreach t in array array['projects','environments','feature_flags','flag_configurations','api_keys'] loop
  execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function featureflow_internal.audit_change()',t);
 end loop;
end $$;

alter table public.profiles enable row level security;
create policy profile_self_select on public.profiles for select to authenticated using (id=(select auth.uid()));
create policy profile_self_insert on public.profiles for insert to authenticated with check (id=(select auth.uid()));
create policy profile_self_update on public.profiles for update to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));

alter table public.projects enable row level security;
create policy project_read on public.projects for select to authenticated using(owner_id=(select auth.uid()) or featureflow_internal.can_read(id));
create policy project_create on public.projects for insert to authenticated with check(owner_id=(select auth.uid()));
create policy project_update on public.projects for update to authenticated using(featureflow_internal.owns(id)) with check(owner_id=(select auth.uid()));
create policy project_delete on public.projects for delete to authenticated using(featureflow_internal.owns(id));

do $$
declare t text;
begin
 foreach t in array array['project_members','environments','feature_flags','flag_configurations','targeting_rules','api_keys','audit_logs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy tenant_read on public.%I for select to authenticated using (featureflow_internal.can_read(project_id))',t);
 end loop;
 foreach t in array array['environments','feature_flags'] loop
  execute format('create policy tenant_insert on public.%I for insert to authenticated with check (featureflow_internal.can_write(project_id))',t);
  execute format('create policy tenant_update on public.%I for update to authenticated using (featureflow_internal.can_write(project_id)) with check (featureflow_internal.can_write(project_id))',t);
  execute format('create policy tenant_delete on public.%I for delete to authenticated using (featureflow_internal.can_write(project_id))',t);
 end loop;
end $$;

revoke all on public.profiles,public.projects,public.project_members,public.environments,public.feature_flags,public.flag_configurations,public.targeting_rules,public.api_keys,public.audit_logs from public,anon,authenticated,service_role;
grant select on public.profiles,public.projects,public.project_members,public.environments,public.feature_flags,public.flag_configurations,public.targeting_rules,public.audit_logs to authenticated;
grant insert(display_name),update(display_name) on public.profiles to authenticated;
grant insert(name,slug,description),update(name,slug,description,archived_at),delete on public.projects to authenticated;
grant insert(project_id,name,key),update(name,archived_at),delete on public.environments to authenticated;
grant insert(project_id,name,key,description,type,default_value,tags),update(name,key,description,default_value,tags,archived_at),delete on public.feature_flags to authenticated;
grant select(id,project_id,environment_id,name,prefix,created_by,last_used_at,revoked_at,created_at) on public.api_keys to authenticated;
grant select on public.feature_flags,public.flag_configurations,public.targeting_rules,public.environments to service_role;

-- Mutate version, value and rule list in one transaction. Production confirmation is
-- an intentional-client safety rail; RLS/role membership provides authorization.
create function public.update_flag_configuration(
 p_id uuid, p_enabled boolean, p_value jsonb, p_rollout_percentage integer,
 p_rules jsonb, p_expected_version integer, p_confirm_production boolean default false
) returns public.flag_configurations language plpgsql security definer set search_path='' as $$
declare cfg public.flag_configurations; v_env text; v_type text;
begin
 select c.* into cfg
 from public.flag_configurations c
 join public.environments e on e.id=c.environment_id and e.project_id=c.project_id
 join public.feature_flags f on f.id=c.flag_id and f.project_id=c.project_id
 join public.projects p on p.id=c.project_id
 where c.id=p_id and featureflow_internal.can_write(c.project_id)
   and p.archived_at is null and e.archived_at is null and f.archived_at is null for update of c;
 if not found then raise exception 'Configuration not found or access denied' using errcode='42501'; end if;
 select e.key into v_env from public.environments e where e.id=cfg.environment_id and e.project_id=cfg.project_id;
 select f.type into v_type from public.feature_flags f where f.id=cfg.flag_id and f.project_id=cfg.project_id;
 if v_env='production' and p_confirm_production is distinct from true then
  raise exception 'Production confirmation required' using errcode='22023';
 end if;
 if p_expected_version is distinct from cfg.version then
  raise exception 'Configuration changed; refresh before retrying' using errcode='40001';
 end if;
 if p_enabled is null or p_rollout_percentage is null or p_rollout_percentage not between 0 and 100 or
    featureflow_internal.flag_value_matches(v_type,p_value) is distinct from true
 then raise exception 'Invalid configuration values' using errcode='22023'; end if;
 if jsonb_typeof(p_rules) is distinct from 'array'
 then raise exception 'Rules must be an array' using errcode='22023'; end if;
 if jsonb_array_length(p_rules)>30 or pg_column_size(p_rules)>65536
 then raise exception 'Too many targeting rules' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(p_rules) as rules(r)
           where jsonb_typeof(r)<>'object' or not (r ? 'operand') or not (r ? 'value')
           or featureflow_internal.flag_value_matches(v_type,r->'value') is distinct from true
           or (r->>'operator' = 'one_of' and jsonb_typeof(r->'operand')<>'array'))
 then raise exception 'Invalid rule or typed value' using errcode='22023'; end if;
 update public.flag_configurations c set enabled=p_enabled,value=p_value,rollout_percentage=p_rollout_percentage,version=c.version+1
 where c.id=cfg.id returning c.* into cfg;
 delete from public.targeting_rules where configuration_id=cfg.id and project_id=cfg.project_id;
 insert into public.targeting_rules(project_id,configuration_id,priority,attribute,operator,operand,value)
 select cfg.project_id,cfg.id,coalesce((r->>'priority')::integer,(ord-1)::integer),r->>'attribute',r->>'operator',r->'operand',r->'value'
 from jsonb_array_elements(p_rules) with ordinality as rules(r,ord);
 return cfg;
end $$;

create function public.create_api_key(
 p_project_id uuid, p_environment_id uuid,p_name text,p_prefix text,p_key_hash text,p_rotate_id uuid default null
) returns table(
 id uuid,project_id uuid,environment_id uuid,name text,prefix text,created_by uuid,
 last_used_at timestamptz,revoked_at timestamptz,created_at timestamptz
) language plpgsql security definer set search_path='' as $$
begin
 if not featureflow_internal.owns(p_project_id) or not exists(
  select 1 from public.environments e join public.projects p on p.id=e.project_id
  where e.id=p_environment_id and e.project_id=p_project_id and p.archived_at is null and e.archived_at is null
 ) then raise exception 'Environment not found or access denied' using errcode='42501'; end if;
 if p_rotate_id is not null then
  update public.api_keys k set revoked_at=now()
  where k.id=p_rotate_id and k.project_id=p_project_id and k.environment_id=p_environment_id and k.revoked_at is null;
  if not found then raise exception 'Active key not found' using errcode='22023'; end if;
 end if;
 return query insert into public.api_keys as k(project_id,environment_id,name,prefix,key_hash,created_by)
 values(p_project_id,p_environment_id,p_name,p_prefix,p_key_hash,auth.uid())
 returning k.id,k.project_id,k.environment_id,k.name,k.prefix,k.created_by,k.last_used_at,k.revoked_at,k.created_at;
end $$;
create function public.revoke_api_key(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare changed uuid;
begin
 update public.api_keys k set revoked_at=coalesce(k.revoked_at,now())
  where k.id=p_id and featureflow_internal.owns(k.project_id) returning k.id into changed;
 return changed is not null;
end $$;

-- A fixed-window request budget, atomically checked in Postgres across all
-- instances. Invalid keys do not create tracking rows.
create function public.consume_evaluation_key(p_key_hash text,p_limit integer default 120)
returns table(status text,project_id uuid,environment_id uuid)
language plpgsql security definer set search_path='' as $$
declare k public.api_keys; minute_start timestamptz; current_count integer;
begin
 if p_limit is null or p_limit not between 1 and 10000 then raise exception 'Invalid rate limit'; end if;
 select a.* into k from public.api_keys a
 join public.environments e on e.id=a.environment_id and e.project_id=a.project_id
 join public.projects p on p.id=a.project_id
 where a.key_hash=p_key_hash and a.revoked_at is null and e.archived_at is null and p.archived_at is null
 for update of a;
 if not found then return query select 'invalid'::text,null::uuid,null::uuid; return; end if;
 minute_start:=date_trunc('minute',clock_timestamp());
 insert into featureflow_internal.evaluation_rate as r(key_id,window_start,requests)
 values(k.id,minute_start,1)
 on conflict(key_id) do update set window_start=excluded.window_start,
 requests=case when r.window_start=excluded.window_start then r.requests+1 else 1 end
 where r.window_start<>excluded.window_start or r.requests<p_limit
 returning requests into current_count;
 if current_count is null then return query select 'limited'::text,null::uuid,null::uuid; return; end if;
 if k.last_used_at is null or k.last_used_at<minute_start then
  update public.api_keys a set last_used_at=clock_timestamp() where a.id=k.id;
 end if;
 return query select 'ok'::text,k.project_id,k.environment_id;
end $$;

revoke execute on all functions in schema featureflow_internal from public,anon,authenticated,service_role;
grant usage on schema featureflow_internal to authenticated,service_role;
grant execute on function featureflow_internal.can_read(uuid),featureflow_internal.can_write(uuid),featureflow_internal.owns(uuid),featureflow_internal.flag_value_matches(text,jsonb) to authenticated;
revoke execute on function public.update_flag_configuration(uuid,boolean,jsonb,integer,jsonb,integer,boolean),public.create_api_key(uuid,uuid,text,text,text,uuid),public.revoke_api_key(uuid),public.consume_evaluation_key(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.update_flag_configuration(uuid,boolean,jsonb,integer,jsonb,integer,boolean),public.create_api_key(uuid,uuid,text,text,text,uuid),public.revoke_api_key(uuid) to authenticated;
grant execute on function public.consume_evaluation_key(text,integer) to service_role;
commit;
