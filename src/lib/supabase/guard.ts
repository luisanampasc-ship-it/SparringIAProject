import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createServerSupabase } from "./server";

/**
 * Para rutas de API: con Supabase configurado exige sesión iniciada.
 * Devuelve { supabase, user }, null si estamos en modo demo, o una Response 401.
 */
export async function requireUser(): Promise<{ supabase: SupabaseClient; user: User } | null | Response> {
  const supabase = await createServerSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  if (!data.user) return Response.json({ error: "Inicia sesión para continuar." }, { status: 401 });
  return { supabase, user: data.user };
}

/** Minutos de simulador que le quedan este mes al usuario (límite del miembro menos lo usado, y nunca más que el saldo de la organización). */
export async function remainingMinutes(supabase: SupabaseClient, userId: string) {
  const { data: me } = await supabase.from("members").select("minute_limit").eq("user_id", userId).maybeSingle();
  const mine = Math.max(0, (me?.minute_limit ?? 0) - (await simulatorMinutesThisMonth(supabase, userId)));
  const org = await orgRemainingMinutes(supabase);
  return org === null ? mine : Math.min(mine, org);
}

/** Minutos de simulador usados este mes: del registro de consumo (script 0007) o, si no existe, de las sesiones guardadas. */
async function simulatorMinutesThisMonth(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.rpc("my_simulator_minutes");
  if (!error && typeof data === "number") return data;
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const { data: rows } = await supabase
    .from("sessions")
    .select("duration_min")
    .eq("rep_id", userId)
    .eq("type", "roleplay")
    .gte("started_at", start.toISOString());
  return (rows ?? []).reduce((a, r) => a + (r.duration_min ?? 0), 0);
}

export type UsageKind = "simulador" | "transcripcion" | "texto";

/**
 * Anota consumo en el registro de la organización (script 0007). Es idempotente por (tipo, referencia).
 * Sin el script 0007 no hace nada: el saldo se sigue calculando con las sesiones.
 */
export async function recordUsage(supabase: SupabaseClient, kind: UsageKind, minutes: number, ref: string) {
  const { error } = await supabase.rpc("record_usage", { p_kind: kind, p_minutes: Math.max(0, Math.round(minutes)), p_ref: ref });
  if (error && !/record_usage|function/i.test(error.message)) console.error("No se pudo registrar el consumo", error.message);
}

/**
 * Saldo de minutos de la organización (plan menos lo consumido; en la prueba gratuita cuenta todo lo usado).
 * null si la base de datos aún no tiene el script 0006 (entonces no se limita por organización).
 */
export async function orgRemainingMinutes(supabase: SupabaseClient): Promise<number | null> {
  const { data: org, error } = await supabase.from("organizations").select("plan_minutes").maybeSingle();
  if (error || typeof org?.plan_minutes !== "number") return null;
  const { data: used, error: usedError } = await supabase.rpc("org_minutes_used");
  if (usedError || typeof used !== "number") return null;
  return Math.max(0, org.plan_minutes - used);
}
