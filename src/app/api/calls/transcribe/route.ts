import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { orgRemainingMinutes, recordUsage, requireUser } from "@/lib/supabase/guard";
import type { TranscriptLine } from "@/lib/types";

/**
 * POST /api/calls/transcribe
 * Transcribe una llamada real subida por el comercial con ElevenLabs (voz a texto con separación de hablantes).
 * - Con Supabase: JSON { audioPath } → el audio ya está en Storage y ElevenLabs lo descarga con un enlace temporal
 *   (así no hay límite de tamaño en la subida a esta función).
 * - En modo demo: multipart con el archivo (máx. 4 MB, límite de Vercel).
 * Devuelve { transcript, durationSec }. ElevenLabs marca quién es el vendedor ("agent") y quién el cliente.
 */

export const runtime = "nodejs";
// Llamadas largas: la transcripción puede tardar más de un minuto.
export const maxDuration = 300;

type Word = { text: string; start?: number; end?: number; type: string; speakerId?: string };

/** Agrupa las palabras en intervenciones por hablante. */
function toTurns(words: Word[]): { speaker: string; t: number; end: number; text: string }[] {
  const turns: { speaker: string; t: number; end: number; text: string }[] = [];
  for (const w of words) {
    if (w.type === "audio_event") continue;
    const speaker = w.speakerId ?? "speaker_0";
    const last = turns.at(-1);
    if (last && last.speaker === speaker) {
      last.text += w.text;
      if (w.type === "word" && w.end) last.end = w.end;
    } else if (w.type === "word") turns.push({ speaker, t: Math.floor(w.start ?? 0), end: w.end ?? w.start ?? 0, text: w.text });
    else if (last) last.text += w.text;
  }
  return turns.map((t) => ({ ...t, text: t.text.replace(/\s+/g, " ").trim() })).filter((t) => t.text);
}

const ASKS = /\?|^(¿|qu[eé]|c[oó]mo|cu[aá]l|cu[aá]nto|por qu[eé])/i;

/** Si ElevenLabs no devolvió los papeles, el comercial es quien hace más preguntas (o, a igualdad, quien habla primero). */
function repSpeaker(turns: { speaker: string; text: string }[]) {
  if (turns.some((t) => t.speaker === "agent")) return "agent";
  const score = new Map<string, number>();
  for (const t of turns) score.set(t.speaker, (score.get(t.speaker) ?? 0) + (ASKS.test(t.text.trim()) ? 1 : 0));
  const first = turns[0]?.speaker;
  return [...score.entries()].sort((a, b) => b[1] - a[1] || (a[0] === first ? -1 : 1))[0]?.[0] ?? first;
}

export async function POST(req: Request) {
  if (!process.env.ELEVENLABS_API_KEY) return Response.json({ error: "Para transcribir audios hace falta configurar ElevenLabs (ELEVENLABS_API_KEY)." }, { status: 501 });
  const auth = await requireUser();
  if (auth instanceof Response) return auth;
  // Sin saldo en la organización no se transcribe (cada transcripción consume créditos de ElevenLabs).
  if (auth) {
    const left = await orgRemainingMinutes(auth.supabase);
    if (left !== null && left <= 0) return Response.json({ error: "Tu organización no tiene minutos disponibles. Revisa el saldo en Cuenta." }, { status: 402 });
  }

  const client = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });
  const common = { modelId: "scribe_v2", languageCode: "spa", diarize: true, numSpeakers: 2, detectSpeakerRoles: true, tagAudioEvents: false, timestampsGranularity: "word" as const };

  let request: Parameters<typeof client.speechToText.convert>[0];
  let usageRef: string | null = null;
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const body = (await req.json().catch(() => null)) as { audioPath?: string } | null;
    const path = body?.audioPath ?? "";
    if (!auth || !/^[\w-]+\/[\w.-]+$/.test(path)) return Response.json({ error: "Grabación no válida." }, { status: 400 });
    // El enlace temporal se firma con la sesión del usuario: solo funciona para grabaciones de su organización.
    const { data, error } = await auth.supabase.storage.from("recordings").createSignedUrl(path, 600);
    if (error || !data) return Response.json({ error: "No se encontró la grabación." }, { status: 404 });
    request = { ...common, sourceUrl: data.signedUrl };
    usageRef = path;
  } else {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return Response.json({ error: "Falta el archivo de audio." }, { status: 400 });
    request = { ...common, file };
  }

  try {
    const res = await client.speechToText.convert(request, { timeoutInSeconds: 280 });
    if (!("words" in res)) return Response.json({ error: "Respuesta inesperada del servicio de transcripción." }, { status: 502 });
    const turns = toTurns(res.words as Word[]);
    if (!turns.length) return Response.json({ error: "No se detectó voz en el audio." }, { status: 422 });
    const rep = repSpeaker(turns);
    const transcript: TranscriptLine[] = turns.map((t) => ({ t: t.t, end: Math.round(t.end * 10) / 10, speaker: t.speaker === rep ? "rep" : "prospect", text: t.text }));
    const lastEnd = (res.words as Word[]).reduce((m, w) => Math.max(m, w.end ?? 0), 0);
    const durationSec = Math.round(res.audioDurationSecs ?? lastEnd);
    // El consumo se anota en el servidor con la duración real del audio (una sola vez por grabación).
    if (auth && usageRef) await recordUsage(auth.supabase, "transcripcion", Math.max(1, Math.ceil(durationSec / 60)), usageRef);
    return Response.json({ transcript, durationSec, rolesFromAudio: rep === "agent" });
  } catch (e) {
    console.error("ElevenLabs STT:", e);
    const msg = e instanceof Error && /timeout/i.test(e.message) ? "La transcripción tardó demasiado. Prueba con un audio más corto." : "No se pudo transcribir el audio. Revisa el formato o inténtalo más tarde.";
    return Response.json({ error: msg }, { status: 502 });
  }
}
