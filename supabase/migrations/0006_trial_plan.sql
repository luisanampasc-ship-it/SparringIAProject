-- Sparring IA · plan de prueba gratuita
-- Las organizaciones nuevas empiezan en "prueba" con 30 minutos en total (no se renuevan cada mes).
-- Las organizaciones que ya existían pasan a "equipo" con 300 minutos al mes, como hasta ahora.

alter table public.organizations add column if not exists plan text not null default 'prueba';
alter table public.organizations add column if not exists plan_minutes integer not null default 30;
alter table public.organizations drop constraint if exists organizations_plan_check;
alter table public.organizations add constraint organizations_plan_check check (plan in ('prueba', 'equipo'));

-- Organizaciones creadas antes de este script: conservan su plan de 300 min/mes.
update public.organizations set plan = 'equipo', plan_minutes = 300
where plan = 'prueba' and created_at < timestamptz '2026-12-09 00:00:00+00';

-- Solo la administración de Sparring IA (SQL / service role) puede cambiar el plan, no los usuarios de la app.
create or replace function public.protect_org_plan() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.plan is distinct from old.plan or new.plan_minutes is distinct from old.plan_minutes)
     and coalesce(auth.role(), '') in ('authenticated', 'anon') then
    raise exception 'El plan solo lo puede cambiar Sparring IA.';
  end if;
  return new;
end
$$;
drop trigger if exists protect_org_plan on public.organizations;
create trigger protect_org_plan before update on public.organizations for each row execute function public.protect_org_plan();

-- Minutos consumidos: en la prueba cuentan todos; en el plan de equipo, solo los del mes actual.
create or replace function public.org_minutes_used() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(s.duration_min), 0)::integer
  from public.sessions s
  join public.organizations o on o.id = s.org_id
  where s.org_id = public.my_org()
    and (o.plan = 'prueba' or s.started_at >= date_trunc('month', now()))
$$;
grant execute on function public.org_minutes_used() to authenticated;

-- Alta de usuarios: quien crea su propia organización empieza con el límite de la prueba (30 min).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_invite public.invites%rowtype;
  v_org uuid;
  v_role text;
  v_limit integer;
begin
  select * into v_invite from public.invites where lower(email) = lower(new.email) order by created_at desc limit 1;
  if found then
    v_org := v_invite.org_id;
    v_role := v_invite.role;
    v_limit := v_invite.minute_limit;
    delete from public.invites where id = v_invite.id;
  else
    insert into public.organizations (name)
    values (coalesce(nullif(new.raw_user_meta_data ->> 'org_name', ''), 'Mi organización'))
    returning id into v_org;
    v_role := 'admin';
    v_limit := 30; -- prueba gratuita: 30 minutos
  end if;
  insert into public.members (org_id, user_id, name, email, role, minute_limit)
  values (v_org, new.id, coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)), new.email, v_role, v_limit)
  on conflict do nothing;
  return new;
end
$$;
