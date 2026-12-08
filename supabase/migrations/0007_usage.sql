-- Sparring IA · registro de consumo de minutos
-- El saldo ya no se calcula con las sesiones guardadas (que se pueden borrar o editar), sino con este registro:
-- solo se le pueden AÑADIR filas, a través de la función record_usage. Nadie puede borrarlas ni editarlas desde la app.
-- Requiere el script 0006 (plan de prueba).

create table if not exists public.usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations on delete cascade,
  user_id uuid references auth.users on delete set null,
  kind text not null check (kind in ('simulador', 'transcripcion', 'texto', 'historico')),
  minutes integer not null check (minutes between 0 and 600),
  ref text not null,
  created_at timestamptz not null default now(),
  unique (org_id, kind, ref)
);
create index if not exists usage_org_date on public.usage (org_id, created_at desc);
create index if not exists usage_user_date on public.usage (user_id, created_at desc);

alter table public.usage enable row level security;
drop policy if exists usage_select on public.usage;
create policy usage_select on public.usage for select to authenticated using (org_id = public.my_org());
-- Sin políticas de insert/update/delete: desde la app solo se escribe con record_usage.
grant select on public.usage to authenticated;

-- Añade consumo a la organización de quien llama. Es idempotente por (tipo, referencia):
-- repetir la misma llamada o transcripción no cobra dos veces.
create or replace function public.record_usage(p_kind text, p_minutes integer, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_org() is null then raise exception 'Sin organización'; end if;
  if p_kind not in ('simulador', 'transcripcion', 'texto') then raise exception 'Tipo de consumo no válido'; end if;
  if p_ref is null or length(p_ref) = 0 or length(p_ref) > 200 then raise exception 'Referencia no válida'; end if;
  insert into public.usage (org_id, user_id, kind, minutes, ref)
  values (public.my_org(), auth.uid(), p_kind, least(greatest(coalesce(p_minutes, 0), 0), 600), p_ref)
  on conflict (org_id, kind, ref) do nothing;
end
$$;
grant execute on function public.record_usage(text, integer, text) to authenticated;

-- Consumo histórico: las sesiones que ya existían pasan al registro una sola vez.
insert into public.usage (org_id, user_id, kind, minutes, ref, created_at)
select org_id, rep_id, 'historico', least(greatest(duration_min, 0), 600), id, started_at
from public.sessions
on conflict (org_id, kind, ref) do nothing;

-- Minutos consumidos por la organización: en la prueba cuentan todos; en el plan de equipo, los del mes actual.
create or replace function public.org_minutes_used() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(u.minutes), 0)::integer
  from public.usage u
  join public.organizations o on o.id = u.org_id
  where u.org_id = public.my_org()
    and (o.plan = 'prueba' or u.created_at >= date_trunc('month', now()))
$$;
grant execute on function public.org_minutes_used() to authenticated;

-- Minutos de simulador que lleva cada persona este mes (para su límite mensual).
create or replace function public.my_simulator_minutes() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(minutes), 0)::integer
  from public.usage
  where org_id = public.my_org() and user_id = auth.uid()
    and kind in ('simulador', 'historico')
    and created_at >= date_trunc('month', now())
    and (kind = 'simulador' or ref in (select id from public.sessions where type = 'roleplay'))
$$;
grant execute on function public.my_simulator_minutes() to authenticated;
