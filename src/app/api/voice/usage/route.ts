import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { z } from "zod";
import { recordUsage, requireUser } from "@/lib/supabase/guard";

/**
 * POST /api/voice/usage: anota los minutos de una llamada del simulador al colgar.
 * La duración se comprueba con ElevenLabs (no se confía solo en el navegador):
 * se cobra el tiempo contado por el simulador, acotado entre la mitad y el total de la llamada real.
 */

export const runtime = "nodejs";

const Body = z.object({
  conversationId: z.string().regex(/^[A-Za-z0-9_-]{5,100}$/),
  billableSec: z.number().min(0).max(36000),
});

async function callDurationSec(conversationId: string) {
  if (!process.env.ELEVENLABS_API_KEY) return null;
  try {
    const client = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });
    const conv = await client.conversationalAi.conversations.get(conversationId);
    return typeof conv.metadata?.callDurationSecs === "number" ? conv.metadata.callDurationSecs : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const auth = await requireUser();
  if (auth instanceof Response) return auth;
  if (!auth) return Response.json({ ok: true, recorded: false }); // modo demo: el saldo es local
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Datos no válidos." }, { status: 400 });
  const { conversationId, billableSec } = parsed.data;
  // ElevenLabs puede tardar unos segundos en cerrar la conversación: se reintenta una vez.
  let real = await callDurationSec(conversationId);
  if (real === null) {
    await new Promise((r) => setTimeout(r, 3000));
    real = await callDurationSec(conversationId);
  }
  const seconds = real === null ? billableSec : Math.min(real, Math.max(billableSec, real / 2));
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  await recordUsage(auth.supabase, "simulador", minutes, conversationId);
  return Response.json({ ok: true, recorded: true, minutes });
}
