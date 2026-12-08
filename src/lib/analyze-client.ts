"use client";

import { getSupabase } from "@/lib/supabase/client";
import { measureRecordingVoice, type VoiceMeasures } from "@/lib/recording-voice";

import { analyzeTranscriptRules, displayProspect, type CallResult } from "./call-analysis";
import type { CallType, MyOffer, Rubrics, Session, TranscriptLine } from "./types";

/*
 * Llamadas del navegador al análisis real de llamadas (transcripción + evaluación).
 */

const DEMO_MAX_BYTES = 4 * 1024 * 1024; // límite de subida directa a una función de Vercel

export class AnalyzeError extends Error {}

/** Transcribe una grabación: desde Storage (con Supabase) o enviando el archivo (modo demo, máx. 4 MB). */
export async function transcribeRecording(opts: { audioPath?: string | null; file?: Blob }): Promise<{ transcript: TranscriptLine[]; durationSec: number }> {
  let res: Response;
  if (opts.audioPath) {
    res = await fetch("/api/calls/transcribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ audioPath: opts.audioPath }) });
  } else if (opts.file) {
    if (opts.file.size > DEMO_MAX_BYTES) throw new AnalyzeError("En modo demo solo se pueden transcribir audios de hasta 4 MB. Con tu cuenta (Supabase) no hay este límite.");
    const form = new FormData();
    form.append("file", opts.file);
    res = await fetch("/api/calls/transcribe", { method: "POST", body: form });
  } else throw new AnalyzeError("No hay audio que transcribir.");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AnalyzeError(data.error ?? "No se pudo transcribir el audio.");
  return data;
}

function offerText(offer?: MyOffer | null) {
  if (!offer) return undefined;
  const items = (offer.catalog ?? []).map((c) => `${c.name}${c.price ? ` (${c.price})` : ""}`).join("; ");
  return [offer.company && `Empresa: ${offer.company}`, offer.product && `Vende: ${offer.product}`, items && `Catálogo: ${items}`].filter(Boolean).join(". ") || undefined;
}

/** Evalúa la transcripción con Claude (si está configurado) o con el análisis básico; nunca con datos de ejemplo. */
export async function analyzeCall(opts: { transcript: TranscriptLine[]; callType: CallType; rubrics: Rubrics; repName: string; prospectName: string; durationSec?: number; offer?: MyOffer | null; voiceSummary?: string }): Promise<CallResult> {
  const local = (analysisNote: string): CallResult => ({ ...analyzeTranscriptRules(opts.transcript, opts), analysisNote });
  try {
    const res = await fetch("/api/calls/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        transcript: opts.transcript.slice(0, 1500).map((l) => ({ ...l, text: l.text.slice(0, 4000) })),
        callType: opts.callType,
        rubric: opts.rubrics[opts.callType],
        repName: opts.repName,
        prospectName: displayProspect(opts.prospectName),
        durationSec: opts.durationSec,
        offer: offerText(opts.offer),
        voiceSummary: opts.voiceSummary,
      }),
    });
    if (!res.ok) return local(res.status === 504 ? "El análisis con Claude superó el tiempo máximo del servidor (5 min)." : `El servidor de análisis respondió con error ${res.status}.`);
    return (await res.json()) as CallResult;
  } catch {
    return local("No se pudo contactar con el servidor de análisis.");
  }
}

/** Sesión vacía mientras se procesa (sin datos de ejemplo). */
export function pendingSession(opts: { id: string; type: Session["type"]; callType: CallType; prospectName: string; repId: string | null; hasAudio: boolean; audioUrl?: string; durationMin: number }): Session {
  return {
    id: opts.id,
    type: opts.type,
    callType: opts.callType,
    repId: opts.repId,
    prospectName: opts.prospectName,
    date: new Date(),
    durationMin: opts.durationMin,
    status: "procesando",
    score: 0,
    subScores: { apertura: 0, diagnostico: 0, presentacion: 0, objeciones: 0, cierre: 0 },
    outcome: "seguimiento",
    outcomeSource: "ia",
    prospectQuality: "tibio",
    objections: [],
    skills: [],
    moments: [],
    analysis: null,
    transcript: [],
    versions: 1,
    hasAudio: opts.hasAudio,
    audioUrl: opts.audioUrl,
  };
}

/** Descarga una grabación guardada en Supabase Storage (para medir la voz al reanalizar). */
export async function downloadRecording(audioPath: string): Promise<Blob | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.storage.from("recordings").download(audioPath);
  return error ? null : data;
}

/** Mide el tono de voz de la grabación; si el navegador no puede decodificarla, sigue sin tono. */
export async function measureVoiceSafe(blob: Blob | null | undefined, transcript: TranscriptLine[]): Promise<VoiceMeasures | null> {
  if (!blob) return null;
  try {
    return await measureRecordingVoice(blob, transcript);
  } catch {
    return null;
  }
}
