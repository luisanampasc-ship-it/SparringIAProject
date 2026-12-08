"use client";

import { Check, Hand, Mic, MicOff, Phone, PhoneOff, Play, Users, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/app-state";
import { PersonaDetails } from "@/components/persona-details";
import { VideoCallView } from "@/components/simulator/video-call";
import { PersonaAvatar } from "@/components/persona-face";
import { Badge, Button, Modal, Select } from "@/components/ui";
import { CURRENT_USER } from "@/lib/catalog";
import { minutesUsedThisMonth } from "@/lib/insights";
import { analyzeCall, pendingSession } from "@/lib/analyze-client";
import { analyzeTranscriptRules, withVoice, type CallResult } from "@/lib/call-analysis";
import type { CallType, Persona, TranscriptLine } from "@/lib/types";
import type { SessionConfig, VoiceConversation } from "@elevenlabs/client";

type VoiceOverrides = NonNullable<SessionConfig["overrides"]>;
import { cn, toneSoft } from "@/lib/utils";
import { detectPitch, prosodyOf, toSemitones } from "@/lib/prosody";
import { toneKind, toneOf } from "@/lib/voice-tone";

export type { Difficulty } from "@/lib/prospect-prompt";
import type { Difficulty } from "@/lib/prospect-prompt";

const DIFFICULTIES: { id: Difficulty; label: string; sub: string; dot: string }[] = [
  { id: "facil", label: "Fácil", sub: "Receptivo, pocas objeciones", dot: "bg-good" },
  { id: "medio", label: "Medio", sub: "Dudas reales, pide argumentos", dot: "bg-warn" },
  { id: "dificil", label: "Difícil", sub: "Escéptico y resistente", dot: "bg-bad" },
];

const CALL_CARDS: { id: CallType; icon: React.ElementType; title: string; en: string; intensity: string; intensityCls: string; text: string; checks: string[] }[] = [
  {
    id: "cold_call", icon: Phone, title: "Llamada en frío", en: "Cold call", intensity: "ALTA", intensityCls: "text-bad",
    text: "No te conoce ni sabe por qué llamas. Tienes diez segundos para captar su atención y conseguir una reunión o la venta.",
    checks: ["Apertura en 10 segundos", "Gancho relevante y directo", "Manejar el rechazo inicial", "Agendar o cerrar en la llamada"],
  },
  {
    id: "cualificacion", icon: Users, title: "Llamada de cualificación", en: "Inbound / qualification", intensity: "MEDIA", intensityCls: "text-warn",
    text: "Dejó sus datos en un formulario o en redes. Sabe quién eres, pero nunca habéis hablado. Cualifica el encaje y agenda la reunión de cierre.",
    checks: ["Preguntar por qué dejó sus datos", "Entender la situación actual", "Cualificar el encaje", "Agendar la videollamada de cierre"],
  },
  {
    id: "videollamada", icon: Video, title: "Videollamada de cierre", en: "Demo / closing call", intensity: "BAJA", intensityCls: "text-good",
    text: "Reservó la reunión en tu agenda y ya hubo un primer contacto. Rompe el hielo, haz el diagnóstico, presenta y cierra.",
    checks: ["Romper el hielo", "Diagnóstico de situación y objetivo", "Pitch adaptado a sus dolores", "Cerrar en la misma llamada"],
  },
];

export type TrainingConfig = { difficulty: Difficulty; callType: CallType; productId?: string };

export function TrainingConfigModal({ persona, onClose, onStart }: { persona: Persona | null; onClose: () => void; onStart: (cfg: TrainingConfig) => void }) {
  const { myOffer } = useApp();
  const catalog = myOffer.catalog ?? [];
  const [difficulty, setDifficulty] = useState<Difficulty>("medio");
  // Producto de la llamada: por defecto, el del catálogo que coincide con lo que se iba a ofrecer al crear el prospecto.
  const [productId, setProductId] = useState<string>(() => catalog.find((c) => persona?.offer && c.name.toLowerCase() === persona.offer.toLowerCase())?.id ?? "");
  const [callType, setCallType] = useState<CallType | null>(null);
  const [more, setMore] = useState(false);
  if (!persona) return null;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Seleccionar tipo de entrenamiento"
      subtitle={
        <>
          Practicando con <span className="font-medium text-primary-text">{persona.name}</span> — elige cómo quieres entrenar
        </>
      }
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" disabled={!callType} onClick={() => callType && onStart({ difficulty, callType, productId: productId || undefined })}>
            <Play className="size-4" /> Iniciar llamada
          </Button>
        </>
      }
    >
      <div className="rounded-xl border border-border p-3">
        <div className="flex gap-3">
          <PersonaAvatar persona={persona} className="size-12" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
              {persona.role} · {persona.company}
              <Badge className="bg-primary-soft text-primary-text">{persona.segment}</Badge>
              {persona.sector && persona.sector !== "Por confirmar" && <Badge className="bg-primary-soft text-primary-text">{persona.sector}</Badge>}
            </p>
            {!more && <p className="mt-1 line-clamp-2 text-xs text-muted">{persona.situation ?? persona.description}</p>}
          </div>
          <button onClick={() => setMore((m) => !m)} className="h-fit text-xs font-medium whitespace-nowrap text-primary-text">
            {more ? "Ver menos ↑" : "Ver ficha ↓"}
          </button>
        </div>
        {more && (
          <div className="mt-3 border-t border-border pt-3">
            <PersonaDetails persona={persona} />
          </div>
        )}
      </div>

      {catalog.length > 0 && (
        <>
          <p className="mt-5 mb-2 text-[10px] font-semibold tracking-wider text-faint uppercase">¿Qué le vas a ofrecer?</p>
          <Select
            className="w-full [&>select]:w-full"
            value={productId}
            onChange={setProductId}
            options={[
              { value: "", label: persona.offer ? `Lo indicado al crear el prospecto: ${persona.offer}` : "General (todo el catálogo)" },
              ...catalog.map((c) => ({ value: c.id, label: `${c.name}${c.price ? ` · ${c.price}` : ""}` })),
            ]}
          />
          <p className="mt-1 text-[11px] text-faint">El prospecto negociará con el precio y las condiciones de este producto o servicio, y conocerá el resto del catálogo.</p>
        </>
      )}

      <p className="mt-5 mb-2 text-[10px] font-semibold tracking-wider text-faint uppercase">Nivel de dificultad</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {DIFFICULTIES.map((d) => (
          <button key={d.id} onClick={() => setDifficulty(d.id)} className={cn("flex items-start gap-2 rounded-lg border p-3 text-left", difficulty === d.id ? "border-warn ring-2 ring-warn/20" : "border-border hover:border-primary/40")}>
            <span className={cn("mt-1.5 size-2 rounded-full", d.dot)} />
            <span className="flex-1">
              <span className="block text-sm font-medium text-text">{d.label}</span>
              <span className="block text-[11px] text-faint">{d.sub}</span>
            </span>
            {difficulty === d.id && <Check className="size-4 text-warn" />}
          </button>
        ))}
      </div>

      <p className="mt-5 mb-2 text-[10px] font-semibold tracking-wider text-faint uppercase">Tipo de llamada</p>
      <div className="grid gap-3 md:grid-cols-3">
        {CALL_CARDS.map((c) => (
          <button key={c.id} onClick={() => setCallType(c.id)} className={cn("rounded-xl border p-4 text-left transition", callType === c.id ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40")}>
            <div className="flex items-start justify-between">
              <c.icon className="size-6 text-primary" />
              <span className="text-right text-[10px] text-faint">
                {/* Sin duración orientativa: la idea es cumplir el objetivo en el menor tiempo posible. */}
                <span className={cn("font-bold", c.intensityCls)}>Intensidad {c.intensity.toLowerCase()}</span>
              </span>
            </div>
            <p className="mt-2 text-sm font-semibold text-text">{c.title}</p>
            <p className="text-[10px] text-faint italic">{c.en}</p>
            <p className="mt-2 text-xs text-muted">{c.text}</p>
            <ul className="mt-3 space-y-1">
              {c.checks.map((x) => (
                <li key={x} className="flex items-center gap-1.5 rounded bg-surface-2 px-2 py-1 text-[11px] text-muted">
                  <Check className="size-3 text-good" /> {x}
                </li>
              ))}
            </ul>
          </button>
        ))}
      </div>
    </Modal>
  );
}

const PROSPECT_LINES = [
  "¿Sí? ¿Quién es?",
  "Mira, ahora mismo estoy bastante liado, ¿de qué se trata?",
  "Ya, bueno… eso me lo dicen muchos. ¿Y en qué se diferencia lo de ustedes?",
  "¿Y de cuánto estamos hablando?",
  "Uf, no sé. Lo tendría que consultar.",
  "Ya, mándame algo por WhatsApp y lo vemos.",
];

/** Detección de turnos (modo demo). En producción la hace OpenAI Realtime con `turn_detection: { type: "server_vad" }`. */
const VOICE_THRESHOLD = 0.12; // nivel de micrófono a partir del cual consideramos que el comercial habla
const END_OF_TURN_MS = 1300; // silencio necesario para dar por terminado el turno del comercial
const MIN_SPEECH_MS = 500; // el comercial debe hablar al menos esto para que cuente como turno
const BARGE_IN_THRESHOLD = 0.28; // mientras habla el prospecto exigimos más volumen (evita que su propia voz por el altavoz cuente como interrupción)
const BARGE_IN_MS = 400; // y que la interrupción dure un mínimo

type Turn = "prospect" | "rep" | "thinking";

/** Medidas del micrófono durante una intervención del comercial. */
function newTurnStats() {
  return { sum: 0, frames: 0, pauses: 0, silentSince: 0, pitch: [] as number[], loud: [] as number[] };
}

type TurnMeasure = { t: number; text: string; seconds: number; levelSum: number; frames: number; pauses: number; pitch: number[]; loud: number[] };

/*
 * Voz del prospecto según su género. En modo demo usamos las voces del navegador;
 * en producción se sustituye por ElevenLabs (una voz por prospecto) o por la voz de OpenAI Realtime.
 */
const FEMALE_VOICES = /(m[oó]nica|paulina|helena|laura|luc[ií]a|elvira|sabina|dalia|paloma|marisol|conchita|esperanza|isabela|female|mujer|femenin)/i;
const MALE_VOICES = /(jorge|diego|pablo|juan|[aá]lvaro|ra[uú]l|enrique|carlos|miguel|andr[eé]s|alonso|male|hombre|masculin)/i;

function pickVoice(gender: Persona["gender"]) {
  try {
    const es = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("es"));
    const re = gender === "masculino" ? MALE_VOICES : FEMALE_VOICES;
    const other = gender === "masculino" ? FEMALE_VOICES : MALE_VOICES;
    const voice = es.find((v) => re.test(v.name)) ?? es.find((v) => !other.test(v.name)) ?? es[0] ?? null;
    // Si la voz elegida no es claramente del género buscado, ajustamos el tono para acercarla.
    const pitch = voice && re.test(voice.name) ? 1 : gender === "masculino" ? 0.7 : 1.25;
    return { voice, pitch, label: voice ? `${voice.name}${pitch !== 1 ? " (tono ajustado)" : ""}` : `Voz del navegador (${gender === "masculino" ? "grave" : "aguda"})` };
  } catch {
    return { voice: null, pitch: 1, label: "Voz del navegador" };
  }
}

// Reconocimiento de voz del navegador (Chrome/Edge). En producción: transcripción del audio con diarización.
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function createRecognition(): Recognition | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

/** Pantalla de pre-llamada + llamada en vivo (modo demo). */
export function CallScreen({ persona, config, onExit }: { persona: Persona; config: TrainingConfig; onExit: () => void }) {
  const { spendCredits, refreshUsage, addSession, updateSession, uploadRecording, rubrics, pushNotification, toast, sessions, minuteLimits, myOffer, credits } = useApp();
  const router = useRouter();
  const [phase, setPhase] = useState<"ready" | "live" | "ending">("ready");
  const [seconds, setSeconds] = useState(0); // duración total de la llamada
  const [billable, setBillable] = useState(0); // segundos que cuentan para créditos y límite
  const billableMs = useRef(0);
  const [muted, setMuted] = useState(false);
  const [turn, setTurn] = useState<Turn>("prospect");
  const [repTalking, setRepTalking] = useState(false);
  const [lines, setLines] = useState<{ who: "prospect" | "rep"; text: string; tone?: string }[]>([]);
  const [level, setLevel] = useState(0);
  const [micOk, setMicOk] = useState(true);
  const [interim, setInterim] = useState("");
  const [connecting, setConnecting] = useState(false);
  // Motor de voz: "eleven" (ElevenLabs Agents, si hay clave en el servidor) o "demo" (voz del navegador).
  const [engine, setEngine] = useState<"demo" | "eleven">("demo");
  const engineRef = useRef<"demo" | "eleven">("demo");
  const convo = useRef<VoiceConversation | null>(null);
  const elevenVoice = useRef("");
  const ended = useRef(false);
  const conversationId = useRef<string | null>(null);
  const endedByProspect = useRef(false);
  // Grabación del micrófono del comercial (en modo demo es la única; con ElevenLabs, respaldo).
  const recorder = useRef<MediaRecorder | null>(null);
  const recordedUrl = useRef<string | undefined>(undefined);
  const recordedBlob = useRef<Blob | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const live = useRef(false);
  const callStart = useRef(0);
  const repText = useRef(""); // texto reconocido del turno actual del comercial
  const captured = useRef<TranscriptLine[]>([]);
  const pendingRep = useRef<{ t: number; seconds: number; levelSum: number; frames: number; pauses: number; pitch: number[]; loud: number[] } | null>(null);
  const turnStats = useRef(newTurnStats());
  const totals = useRef({ voiceMs: 0, levelSum: 0, levelFrames: 0, longPauses: 0, pitchSum: 0, pitchCount: 0 });
  // Intervenciones del comercial que sonaron enojadas o tensas (para el análisis final).
  const angryLines = useRef<{ t: number; text: string; tone: string }[]>([]);
  const voice = useRef(pickVoice(persona.gender));
  const audioCtx = useRef<AudioContext | null>(null);
  const vad = useRef({ speechStart: 0, lastVoice: 0, heard: false });
  const turnRef = useRef<Turn>("prospect");
  const nextLine = useRef(0);
  const mutedRef = useRef(false);
  const transcriptEnd = useRef<HTMLDivElement>(null);
  const diffLabel = { facil: "fácil", medio: "medio", dificil: "difícil" }[config.difficulty];

  const limit = minuteLimits[CURRENT_USER.id] ?? 0;
  const used = minutesUsedThisMonth(sessions, CURRENT_USER.id);
  // Lo que quede antes: tu límite mensual o el saldo de la organización (p. ej. los 30 min de la prueba gratuita).
  const remainingMin = Math.max(0, Math.min(limit - used, credits));
  const remainingSec = remainingMin * 60 - billable;

  const setTurnBoth = (t: Turn) => {
    turnRef.current = t;
    setTurn(t);
  };

  useEffect(() => {
    mutedRef.current = muted;
    convo.current?.setMicMuted(muted);
  }, [muted]);

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ block: "nearest" });
  }, [lines]);

  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Minutos facturables: solo cuenta la conversación. El tiempo en que la IA prepara su
  // respuesta (turno "thinking", incluida la conexión inicial) no se descuenta.
  useEffect(() => {
    if (phase !== "live") return;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      if (turnRef.current !== "thinking") billableMs.current += now - last;
      last = now;
      setBillable(Math.floor(billableMs.current / 1000));
    }, 250);
    return () => clearInterval(t);
  }, [phase]);

  // Cada minuto de conversación consume un crédito.
  useEffect(() => {
    if (phase === "live" && billable > 0 && billable % 60 === 0) spendCredits(1);
  }, [billable, phase, spendCredits]);

  // Límite de minutos del colaborador: avisa al final y cuelga al llegar a cero.
  useEffect(() => {
    if (phase !== "live") return;
    if (remainingSec === 60) toast("Te queda 1 minuto de tu límite mensual de simulador");
    if (remainingSec <= 0) {
      toast("Has alcanzado tu límite mensual de minutos. La llamada se ha cerrado.");
      hangUp();
    }
  }, [remainingSec, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  /** El prospecto habla. Solo se llama cuando el comercial ha terminado su turno. */
  function prospectSpeaks() {
    // Si el comercial ha retomado la palabra mientras el prospecto "pensaba", no le pisamos: seguimos escuchando.
    if (performance.now() - vad.current.lastVoice < 400) {
      setTurnBoth("rep");
      return;
    }
    flushRepTurn();
    const idx = nextLine.current;
    if (idx >= PROSPECT_LINES.length) {
      setTurnBoth("rep");
      return;
    }
    nextLine.current = idx + 1;
    const text = PROSPECT_LINES[idx];
    setTurnBoth("prospect");
    setLines((l) => [...l, { who: "prospect", text }]);
    captured.current.push({ t: elapsed(), speaker: "prospect", text });
    const done = () => {
      if (turnRef.current === "prospect") setTurnBoth("rep");
    };
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "es-ES";
      if (voice.current.voice) u.voice = voice.current.voice;
      u.pitch = voice.current.pitch;
      u.onend = done;
      u.onerror = done;
      speechSynthesis.speak(u);
      // Por si el navegador no emite onend.
      setTimeout(done, 1200 + text.length * 70);
    } catch {
      setTimeout(done, 1200 + text.length * 60);
    }
  }

  /** El comercial cede el turno: marcamos su intervención y el prospecto "piensa" antes de responder. */
  function endRepTurn() {
    if (turnRef.current !== "rep") return;
    const spoken = vad.current.heard ? Math.max(1, Math.round((vad.current.lastVoice - vad.current.speechStart) / 1000)) : 0;
    vad.current.heard = false;
    const st = turnStats.current;
    // Acumulamos: si el comercial retoma la palabra antes de que el prospecto responda, sigue siendo el mismo turno.
    // El tono se calcula al escribir la línea, cuando ya tenemos el texto reconocido.
    pendingRep.current = {
      t: pendingRep.current?.t ?? Math.max(0, elapsed() - spoken),
      seconds: (pendingRep.current?.seconds ?? 0) + spoken,
      levelSum: (pendingRep.current?.levelSum ?? 0) + st.sum,
      frames: (pendingRep.current?.frames ?? 0) + st.frames,
      pauses: (pendingRep.current?.pauses ?? 0) + st.pauses,
      pitch: [...(pendingRep.current?.pitch ?? []), NaN, ...st.pitch],
      loud: [...(pendingRep.current?.loud ?? []), ...st.loud],
    };
    turnStats.current = newTurnStats();
    setTurnBoth("thinking");
    // Pequeña espera: deja que lleguen las últimas palabras reconocidas antes de que el prospecto responda.
    setTimeout(prospectSpeaks, 700 + Math.random() * 500);
  }

  /** Escribe en la transcripción lo que dijo el comercial en su turno (texto reconocido + tono medido). */
  function flushRepTurn() {
    const p = pendingRep.current;
    const text = repText.current.trim();
    if (!p && !text) return;
    const line: TranscriptLine = {
      t: p?.t ?? elapsed(),
      speaker: "rep",
      text: text || `(intervención de ${p?.seconds ?? 0} s sin transcribir)`,
      tone: p && text ? measureTone(line0(p, text)) : undefined,
    };
    captured.current.push(line);
    setLines((l) => [...l, { who: "rep", text: line.text, tone: line.tone }]);
    repText.current = "";
    setInterim("");
    pendingRep.current = null;
    turnStats.current = newTurnStats();
  }

  /** Tono de la intervención: texto + ritmo + pausas + volumen frente a la media del propio comercial. */
  function measureTone(m: TurnMeasure) {
    const tot = totals.current;
    const prosody = prosodyOf(m.pitch, m.loud, tot.pitchCount >= 60 ? tot.pitchSum / tot.pitchCount : NaN);
    const tone = toneOf({ text: m.text, seconds: m.seconds, level: m.frames ? m.levelSum / m.frames : 0, baseline: tot.levelFrames ? tot.levelSum / tot.levelFrames : 0, pauses: m.pauses, prosody });
    if (tone && toneKind(tone) === "bad") {
      angryLines.current.push({ t: m.t, text: m.text, tone });
      // Aviso en vivo: perder la calma con un cliente es el error más caro.
      if (/enojad/i.test(tone)) toast("Tu tono suena enojado: respira, baja el ritmo y vuelve a preguntar.");
    }
    return tone;
  }

  function line0(p: NonNullable<typeof pendingRep.current>, text: string): TurnMeasure {
    return { t: p.t, text, seconds: p.seconds, levelSum: p.levelSum, frames: p.frames, pauses: p.pauses, pitch: p.pitch, loud: p.loud };
  }

  function elapsed() {
    return callStart.current ? Math.round((performance.now() - callStart.current) / 1000) : 0;
  }

  // Bucle de detección de voz: decide cuándo ha terminado de hablar el comercial y gestiona las interrupciones.
  useEffect(() => {
    if (phase !== "live") return;
    const tick = setInterval(() => {
      const now = performance.now();
      const v = vad.current;
      const talking = now - v.lastVoice < 250;
      setRepTalking(talking);
      // Con ElevenLabs, los turnos e interrupciones los gestiona su agente.
      if (engineRef.current !== "demo") return;
      // Interrupción: si el comercial habla mientras el prospecto habla, el prospecto se calla y escucha.
      if (talking && turnRef.current === "prospect" && v.lastVoice - v.speechStart > BARGE_IN_MS) {
        try {
          speechSynthesis.cancel();
        } catch {
          /* noop */
        }
        setLines((l) => (l.length && l[l.length - 1].who === "prospect" ? [...l.slice(0, -1), { ...l[l.length - 1], text: `${l[l.length - 1].text} [interrumpido]` }] : l));
        const last = captured.current[captured.current.length - 1];
        if (last?.speaker === "prospect" && !last.text.endsWith("[interrumpido]")) last.text += " [interrumpido]";
        setTurnBoth("rep");
      }
      // Fin de turno: ha hablado lo suficiente y lleva un rato en silencio.
      if (turnRef.current === "rep" && v.heard && now - v.lastVoice > END_OF_TURN_MS && v.lastVoice - v.speechStart > MIN_SPEECH_MS) {
        endRepTurn();
      }
    }, 150);
    return () => clearInterval(tick);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Pide al servidor una sesión de ElevenLabs. Devuelve null si no está configurado (modo demo). */
  async function requestVoiceSession(): Promise<{ token: string; voiceName: string; overrides: VoiceOverrides } | null | "blocked"> {
    try {
      const res = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ persona, sellerOffer: myOffer, focusProductId: config.productId, difficulty: config.difficulty, callType: config.callType, remainingMinutes: remainingMin }),
      });
      if (res.status === 501) return null;
      const data = await res.json();
      if (res.status === 403) {
        toast(data.error ?? "Has alcanzado tu límite mensual de minutos");
        return "blocked";
      }
      if (!res.ok) {
        toast(`${data.error ?? "No se pudo conectar con ElevenLabs"}. La sesión seguirá en modo demo.`);
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  /** Conecta con el agente de ElevenLabs y traduce sus eventos a los turnos y la transcripción de la app. */
  async function startEleven(session: { token: string; voiceName: string; overrides: VoiceOverrides }) {
    const { Conversation } = await import("@elevenlabs/client");
    elevenVoice.current = session.voiceName;
    convo.current = (await Conversation.startSession({
      conversationToken: session.token,
      connectionType: "webrtc",
      overrides: session.overrides,
      onConnect: ({ conversationId: id }) => {
        conversationId.current = id;
      },
      onModeChange: ({ mode }) => {
        if (mode === "speaking") setTurnBoth("prospect");
        else if (turnRef.current === "prospect") setTurnBoth("rep");
      },
      onMessage: ({ role, message }) => {
        if (!message.trim()) return;
        if (role === "agent") {
          captured.current.push({ t: elapsed(), speaker: "prospect", text: message });
          setLines((l) => [...l, { who: "prospect", text: message }]);
          return;
        }
        // Intervención del comercial ya transcrita: tono medido con el micrófono durante su turno.
        const st = turnStats.current;
        const spoken = Math.max(1, Math.round((st.frames * 16) / 1000));
        const tone = st.frames ? measureTone({ t: Math.max(0, elapsed() - spoken), text: message, seconds: (st.frames * 16) / 1000, levelSum: st.sum, frames: st.frames, pauses: st.pauses, pitch: st.pitch, loud: st.loud }) : undefined;
        captured.current.push({ t: Math.max(0, elapsed() - spoken), speaker: "rep", text: message, tone });
        setLines((l) => [...l, { who: "rep", text: message, tone }]);
        turnStats.current = newTurnStats();
        // Desde aquí hasta que el prospecto empiece a hablar, la IA está preparando su respuesta: no cuenta.
        if (turnRef.current === "rep") setTurnBoth("thinking");
      },
      onDisconnect: (details) => {
        if (details.reason !== "user" && live.current) {
          if (details.reason === "error") toast(`Se cortó la llamada: ${details.message}`);
          else {
            // El prospecto colgó (end_call): por haber llegado a un acuerdo o tras tres errores seguidos.
            endedByProspect.current = true;
            toast("El prospecto colgó la llamada");
          }
          hangUp();
        }
      },
      onError: (message) => toast(`ElevenLabs: ${message}`),
    })) as VoiceConversation;
  }

  async function start() {
    if (remainingMin <= 0) {
      toast(credits <= 0 ? "Tu organización no tiene minutos disponibles. Revisa el saldo en Cuenta." : "Has alcanzado tu límite mensual de minutos de simulador");
      return;
    }
    setConnecting(true);
    const session = await requestVoiceSession();
    setConnecting(false);
    if (session === "blocked") return;
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream.current).connect(analyser);
      analyser.fftSize = 2048;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const wave = new Float32Array(analyser.fftSize);
      const loop = () => {
        if (!stream.current) return;
        analyser.getByteFrequencyData(data);
        const lv = mutedRef.current ? 0 : data.reduce((a, b) => a + b, 0) / data.length / 128;
        setLevel(lv);
        const now = performance.now();
        const st = turnStats.current;
        if (turnRef.current === "rep" && lv > VOICE_THRESHOLD) {
          // Estadísticas para el análisis de tono: volumen medio y pausas dentro del turno.
          st.sum += lv;
          st.frames += 1;
          // Altura de la voz en este fotograma (análisis de prosodia en el navegador).
          if (st.pitch.length < 4000) {
            analyser.getFloatTimeDomainData(wave);
            const hz = detectPitch(wave, ctx.sampleRate);
            const semi = hz ? toSemitones(hz) : NaN;
            st.pitch.push(semi);
            st.loud.push(lv);
            if (hz) {
              totals.current.pitchSum += semi;
              totals.current.pitchCount += 1;
            }
          }
          totals.current.levelSum += lv;
          totals.current.levelFrames += 1;
          totals.current.voiceMs += 16;
          if (st.silentSince && now - st.silentSince > 600) {
            st.pauses += 1;
            if (now - st.silentSince > 1000) totals.current.longPauses += 1;
          }
          st.silentSince = 0;
        } else if (turnRef.current === "rep" && st.frames && !st.silentSince) {
          st.silentSince = now;
        }
        if (lv > (turnRef.current === "prospect" ? BARGE_IN_THRESHOLD : VOICE_THRESHOLD)) {
          if (!vad.current.heard || now - vad.current.lastVoice > END_OF_TURN_MS) vad.current.speechStart = now;
          vad.current.heard = true;
          vad.current.lastVoice = now;
        }
        requestAnimationFrame(loop);
      };
      loop();
      startRecording(stream.current);
    } catch {
      setMicOk(false);
      toast("No se pudo acceder al micrófono: usa el botón «He terminado» para ceder el turno");
    }
    // Transcripción en directo de lo que dice el comercial (solo en modo demo; ElevenLabs transcribe por su cuenta).
    const rec = session ? null : createRecognition();
    if (rec) {
      rec.lang = "es-ES";
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        if (mutedRef.current) return;
        let partial = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) repText.current += `${r[0].transcript.trim()} `;
          else partial += r[0].transcript;
        }
        setInterim(partial);
      };
      // Chrome corta el reconocimiento tras unos segundos de silencio: lo reanudamos mientras dure la llamada.
      rec.onend = () => {
        if (live.current) {
          try {
            rec.start();
          } catch {
            /* ya iniciado */
          }
        }
      };
      rec.onerror = () => undefined;
      try {
        rec.start();
        recognition.current = rec;
      } catch {
        recognition.current = null;
      }
    }
    voice.current = pickVoice(persona.gender);
    live.current = true;
    callStart.current = performance.now();
    // Mientras conecta, el turno es "thinking" y no cuenta como minutos.
    setTurnBoth("thinking");
    if (session) {
      try {
        engineRef.current = "eleven";
        setEngine("eleven");
        setPhase("live");
        await startEleven(session);
        return;
      } catch (e) {
        console.error(e);
        toast("No se pudo iniciar la voz de ElevenLabs: la sesión seguirá en modo demo");
        engineRef.current = "demo";
        setEngine("demo");
      }
    }
    setPhase("live");
    // El prospecto descuelga y saluda; a partir de aquí siempre espera a que el comercial termine.
    setTimeout(prospectSpeaks, 900);
  }

  function startRecording(s: MediaStream) {
    try {
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(s);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        if (!chunks.length) return;
        recordedBlob.current = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        recordedUrl.current = URL.createObjectURL(recordedBlob.current);
      };
      rec.start(1000);
      recorder.current = rec;
    } catch {
      /* el navegador no permite grabar */
    }
  }

  function hangUp() {
    if (ended.current) return;
    if (recorder.current?.state === "recording") recorder.current.stop();
    ended.current = true;
    live.current = false;
    convo.current?.endSession().catch(() => undefined);
    convo.current = null;
    recognition.current?.stop();
    recognition.current = null;
    flushRepTurn();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    audioCtx.current?.close().catch(() => undefined);
    try {
      speechSynthesis.cancel();
    } catch {
      /* noop */
    }
    setPhase("ending");
    // La sesión registra los minutos de conversación (sin las esperas de la IA).
    const minutes = Math.max(1, Math.ceil(Math.floor(billableMs.current / 1000) / 60));
    const id = `rp-${crypto.randomUUID()}`;
    const transcript = [...captured.current];
    const transcribed = transcript.some((l) => l.speaker === "rep" && !l.text.startsWith("("));
    const tot = totals.current;
    // Se mide con el reloj (no con el estado) porque hangUp también se llama desde callbacks antiguos.
    const callSec = Math.max(1, elapsed());
    // Consumo: lo anota el servidor comprobando la duración real con ElevenLabs (no se puede borrar después).
    if (conversationId.current) {
      fetch("/api/voice/usage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: conversationId.current, billableSec: Math.floor(billableMs.current / 1000) }),
      })
        .catch(() => undefined)
        .finally(refreshUsage);
    }
    setTimeout(() => {
      // Si algo falla al preparar la sesión, se avisa y se cierra la pantalla (nunca queda bloqueada).
      try {
      const repName = CURRENT_USER.name;
      const ctx = { callType: config.callType, rubrics, repName, prospectName: persona.name, durationSec: callSec };
      // Tono medido con el micrófono durante la llamada.
      const angry = angryLines.current;
      const talkRatio = Math.min(100, Math.round((tot.voiceMs / 1000 / callSec) * 100));
      const tone = tot.levelFrames
        ? {
            talkRatio,
            pauses: tot.longPauses,
            energy: Math.min(100, Math.round((tot.levelSum / tot.levelFrames) * 180)),
            warmth: Math.max(0, 70 - 15 * angry.length),
            control: Math.max(0, Math.min(100, 85 - Math.abs(talkRatio - 45) - 10 * angry.length)),
          }
        : undefined;
      /** Añade a la evaluación lo medido en directo (tono y control emocional). */
      const withMeasured = (r: CallResult): CallResult => withVoice(r, tone, angry);
      // Evaluación inmediata sobre la transcripción real; si Claude está configurado, se sustituye en segundos.
      const quick = withMeasured(analyzeTranscriptRules(transcript, ctx));
      const base = {
        ...pendingSession({ id, type: "roleplay", callType: config.callType, prospectName: persona.name, repId: CURRENT_USER.id, hasAudio: true, durationMin: minutes }),
        ...quick,
        personaId: persona.id,
        status: "analizada" as const,
      };
      const s = {
        ...base,
        durationSec: callSec,
        // Siempre la transcripción real de la llamada, aunque sea corta: nunca texto de ejemplo.
        transcript,
        capture: {
          prospectVoice: engineRef.current === "eleven" ? `ElevenLabs · ${elevenVoice.current}` : voice.current.label,
          transcribed,
          micAudioUrl: conversationId.current ? recordedUrl.current : undefined,
          audioNote: conversationId.current ? "Grabación completa de la llamada (tú y el prospecto)." : "Grabación de tu micrófono: en modo demo la voz del prospecto no se graba.",
          conversationId: conversationId.current ?? undefined,
          endedByProspect: endedByProspect.current || undefined,
        },
        // Con ElevenLabs, la grabación completa se descarga de su servidor; en modo demo, la del micrófono.
        audioUrl: conversationId.current ? `/api/voice/audio?conversationId=${encodeURIComponent(conversationId.current)}` : recordedUrl.current,
        hasAudio: Boolean(conversationId.current || recordedUrl.current),
      };
      addSession(s);
      if (transcript.length >= 2)
        analyzeCall({ transcript, ...ctx, offer: myOffer }).then((r) => {
          if (r.analysisSource === "ia") updateSession(id, withMeasured(r));
        });
      // Con Supabase, la grabación del micrófono se guarda en Storage (respaldo y modo demo).
      if (recordedBlob.current) uploadRecording(id, recordedBlob.current).then((path) => path && updateSession(id, { audioPath: path }));
      pushNotification({ title: `Análisis de ${persona.name} listo`, body: `Puntuación: ${s.score}/100. Pulsa para ver la transcripción y el análisis.`, sessionId: id });
      router.push(`/llamadas?id=${id}&vista=transcripcion`);
      } catch (e) {
        console.error("No se pudo guardar la sesión", e);
        toast("No se pudo preparar el análisis de la llamada. Inténtalo de nuevo.");
        onExit();
      }
    }, 2200);
  }

  /** Volumen de la voz del prospecto (0-1) para animar la cara en la videollamada. */
  const prospectLevel = useCallback(() => {
    if (convo.current) return convo.current.getOutputVolume();
    // Modo demo: la voz del navegador no expone su volumen, así que simulamos el habla.
    const t = performance.now() / 1000;
    return 0.25 + 0.25 * Math.abs(Math.sin(t * 11)) + 0.15 * Math.abs(Math.sin(t * 17));
  }, []);

  const mm = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const status = turn === "prospect" ? "Hablando…" : turn === "thinking" ? "Pensando su respuesta…" : repTalking ? "Te está escuchando…" : "Tu turno: habla cuando quieras";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
      {phase === "ready" && (
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-2xl">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-2 p-3 text-left">
            <PersonaAvatar persona={persona} className="size-14" />
            <div>
              <p className="text-sm font-semibold text-text">{persona.name}</p>
              <p className="text-[11px] text-muted">
                {persona.role} · {persona.company}
              </p>
            </div>
          </div>
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-medium text-primary-text">
            <Mic className="size-3" /> Sesión de voz · <b>{diffLabel}</b>
          </span>
          <p className="mt-4 text-sm text-muted">Al pulsar el botón se activará el micrófono y empezará la sesión. Habla con naturalidad: el prospecto esperará a que termines antes de responder.</p>
          <p className={cn("mt-2 text-xs", remainingMin > 0 ? "text-faint" : "font-semibold text-bad")}>
            {remainingMin > 0 ? `Te quedan ${remainingMin} min de tu límite mensual` : "Has alcanzado tu límite mensual de minutos"}
          </p>
          <Button variant="primary" disabled={remainingMin <= 0 || connecting} className="mt-5 h-11 w-full rounded-full text-base shadow-lg shadow-primary/30" onClick={start}>
            <Play className="size-4" /> {connecting ? "Conectando…" : "Iniciar entrenamiento"}
          </Button>
          <button onClick={onExit} className="mt-3 text-xs text-faint hover:text-text">
            ← Volver al simulador
          </button>
        </div>
      )}

      {phase === "live" && (
        <div className={cn("flex w-full flex-col items-center rounded-2xl border border-border bg-surface p-6 shadow-2xl", config.callType === "videollamada" ? "max-w-2xl" : "max-w-md")}>
          <div className="flex w-full items-center justify-between text-xs">
            <p className="font-medium text-good">
              ● En llamada · {mm}
              <span className="block text-[10px] font-normal text-faint" title="No cuenta el tiempo que la IA tarda en responder">
                Minutos contados: {Math.floor(billable / 60)}:{String(billable % 60).padStart(2, "0")}
              </span>
            </p>
            <p className={cn(remainingSec <= 120 ? "font-semibold text-bad" : "text-faint")}>
              Límite: {Math.floor(Math.max(0, remainingSec) / 60)}:{String(Math.max(0, remainingSec) % 60).padStart(2, "0")} restantes
            </p>
          </div>
          {config.callType === "videollamada" ? (
            <div className="my-4 w-full">
              <VideoCallView persona={persona} speaking={turn === "prospect"} getLevel={prospectLevel} status={status} />
            </div>
          ) : (
            <>
              <div className="relative my-8">
                {turn === "prospect" && <span className="pulse-ring absolute inset-0 rounded-full bg-primary" />}
                <PersonaAvatar persona={persona} className="relative size-28" />
              </div>
              <p className="font-semibold text-text">{persona.name}</p>
              <p className="text-xs text-muted">{status}</p>
            </>
          )}
          <div className="mt-4 flex h-6 items-end gap-0.5" aria-label="Nivel de tu micrófono">
            {Array.from({ length: 16 }, (_, i) => (
              <span key={i} className={cn("w-1 rounded-full transition-all", repTalking ? "bg-primary" : "bg-faint")} style={{ height: `${muted ? 2 : Math.max(2, Math.min(24, level * 24 * (0.5 + Math.abs(Math.sin(i + seconds)))))}px` }} />
            ))}
          </div>
          <div className="mt-5 h-36 w-full space-y-1.5 overflow-y-auto rounded-lg bg-surface-2 p-3 text-xs">
            {lines.map((l, i) => (
              <p key={i} className={l.who === "prospect" ? "text-text" : "text-primary-text"}>
                <b>{l.who === "prospect" ? persona.name.split(" ")[0] : "Tú"}:</b> {l.text}
                {l.tone && <span className={cn("ml-1.5 rounded px-1 text-[10px]", toneKind(l.tone) ? toneSoft[toneKind(l.tone)!] : "bg-surface text-muted")}>{l.tone}</span>}
              </p>
            ))}
            {interim && (
              <p className="text-primary-text/70 italic">
                <b>Tú:</b> {interim}…
              </p>
            )}
            <div ref={transcriptEnd} />
          </div>
          <div className="mt-6 flex items-center gap-4">
            <button onClick={() => setMuted((m) => !m)} className={cn("grid size-12 place-items-center rounded-full border border-border", muted ? "bg-bad-soft text-bad" : "text-text")} aria-label="Silenciar">
              {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
            </button>
            {engine === "demo" && (
            <button
              onClick={endRepTurn}
              disabled={turn !== "rep"}
              className="flex h-12 items-center gap-1.5 rounded-full border border-border px-4 text-xs font-medium text-text hover:bg-surface-2 disabled:opacity-40"
              title="Úsalo si el prospecto no detecta que has terminado de hablar"
            >
              <Hand className="size-4" /> He terminado
            </button>
            )}
            <button onClick={hangUp} className="grid size-12 place-items-center rounded-full bg-bad text-white" aria-label="Colgar">
              <PhoneOff className="size-5" />
            </button>
          </div>
          {engine === "eleven" ? (
            <p className="mt-4 text-center text-[10px] text-faint">
              Conversación con voz real (ElevenLabs) · Voz: {elevenVoice.current}. Habla con naturalidad: el prospecto espera a que termines y, si le interrumpes, se calla.
              <br />
              Al colgar verás la transcripción y el tono de tu llamada.
            </p>
          ) : (
            <p className="mt-4 text-center text-[10px] text-faint">
              {micOk ? "El prospecto responde cuando haces una pausa de ~1 segundo. Si le interrumpes, se calla y te escucha." : "Sin micrófono: pulsa «He terminado» para que el prospecto responda."}
              <br />
              Voz del prospecto: {voice.current.label}. Al colgar verás la transcripción y el tono de tu llamada.
              <br />
              Modo demo: configura ElevenLabs (ELEVENLABS_API_KEY) para conversar con el prospecto con voz real.
            </p>
          )}
        </div>
      )}

      {phase === "ending" && (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center shadow-2xl">
          <div className="mx-auto size-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="mt-4 font-medium text-text">Analizando tu sesión…</p>
          <p className="mt-1 text-sm text-muted">En unos segundos verás tu puntuación y el feedback.</p>
        </div>
      )}
    </div>
  );
}
