import { callTypeLabel, SKILLS } from "./catalog";
import { buildScript, recomputeScore } from "./demo-data";
import type { Analysis, CallType, KeyMoment, ObjectionInstance, Outcome, ProspectTemp, Quality, RubricKey, Rubrics, Session, SkillResult, TranscriptLine } from "./types";
import { toneOf } from "./voice-tone";

/*
 * Análisis de una llamada a partir de su transcripción REAL.
 * Este es el análisis básico por reglas (sin clave de Claude): todo lo que muestra sale de frases
 * que se dijeron de verdad (citas literales, preguntas contadas, objeciones detectadas por palabras clave).
 * Con ANTHROPIC_API_KEY, /api/calls/analyze lo sustituye por un análisis completo con Claude.
 */

export type CallResult = Pick<Session, "score" | "subScores" | "outcome" | "prospectQuality" | "objections" | "skills" | "moments" | "analysis"> & {
  /** "ia": Claude; "reglas": análisis básico sobre la transcripción. */
  analysisSource: "ia" | "reglas";
  /** Si es "reglas": motivo por el que no se usó Claude. */
  analysisNote?: string;
};

export interface CallContext {
  callType: CallType;
  rubrics: Rubrics;
  repName: string;
  prospectName: string;
  /** Duración en segundos, si se conoce. */
  durationSec?: number;
}

/** Nombre del prospecto para los textos: si es un nombre de archivo o genérico, «el cliente». */
export function displayProspect(name: string) {
  return !name.trim() || /whatsapp|audio|grabaci[oó]n|transcripci[oó]n pegada|recording|\d{4}-\d{2}-\d{2}|\.(mp3|mp4|m4a|wav|ogg|webm)$/i.test(name) ? "el cliente" : name;
}

/** Nombre de quien no es el comercial en una transcripción pegada («Rosa: …»), si aparece. */
export function pastedProspectName(text: string, transcript: TranscriptLine[]) {
  const labels = text.split(/\r?\n/).map((r) => r.match(/^(?:\[?\d{1,2}:\d{2}\]?\s*)?([^:]{1,40}):/)?.[1]?.trim()).filter(Boolean) as string[];
  const first = labels[0];
  const other = labels.find((l) => l !== first && !/(cliente|prospecto|lead|comercial|vendedor|asesor|agente)/i.test(l));
  return transcript.length && other && /^\p{Lu}/u.test(other) ? other : undefined;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const short = (s: string, n = 180) => (s.length > n ? `${s.slice(0, n - 1).trim()}…` : s);

const QUESTION = /\?|^(que|como|cual|cuales|cuanto|cuanta|cuantos|cuantas|por que|para que|donde|cuando|quien)\b/;
const OPEN_Q = /^(¿)?\s*(que|como|cual|cuales|por que|para que|cuentame|explicame|dime)\b/;
const GREETING = /\b(hola|buen[oa]s|buenos dias|buenas tardes|buenas noches|que tal|alo)\b/;
const INTRO = /\b(soy|mi nombre es|le llamo de|te llamo de|le habla|te habla|me comunico de|llamo de)\b/;
const AGENDA = /\b(la idea es|el objetivo|te cuento como|le cuento como|habia pensado|unos minutos|primero .* luego|al final vemos|agenda|la llamada|esta reunion)\b/;
const PITCH = /\b(te explico|le explico|te presento|le presento|nuestro (programa|servicio|producto|plan)|ofrecemos|la solucion|incluyen?|lo que vas a tener|lo que va a tener|trabajamos con|tenemos|consiste en|el precio es|el precio seria|cuesta)\b/;
const PRICE = /(s\/\s?\d|\$\s?\d|\d[\d.,]*\s?(soles|dolares|euros|usd|pen|mil)\b|\bprecio\b|\bcuesta\b|\binversion (es|seria)\b|\bvale\b \d)/;
const MONEY_Q = /\b(presupuesto|cuanto (tienes|tiene|piensas|piensa|estas|esta) (pensado|dispuesto)|capacidad de inversion|cuanto invert|rango de inversion)\b/;
const QUANT_Q = /\b(cuant[oa]s?|cuanto dinero|cuanto te cuesta|cuanto le cuesta|cuantas horas|cuantos clientes|que porcentaje)\b/;
const INTEREST_CHECK = /\b(del 1 al 10|del uno al diez|de 1 a 10|de uno a diez)\b/;
const PAIN = /\b(problema|me cuesta|no consigo|no logro|techo|necesito|preocupa|pierdo|perdemos|dificil|complicado|no me alcanza|frustra|estancad|no funciona|me falta|nos falta)\b/;
const EMPATHY = /\b(entiendo|claro|tiene sentido|es normal|te entiendo|le entiendo|comprendo|logico|perfecto)\b/;
const CLOSE = /\b(te parece si|le parece si|empezamos|empecemos|agendamos|agendemos|cerramos|firmamos|lo hacemos|te envio el contrato|le envio el contrato|reservamos|que dia|te gustaria empezar|le gustaria empezar|avanzamos|arrancamos|te inscribo|lo dejamos|quedamos)\b/;
const ACCEPT = /\b(trato hecho|me apunto|lo tomo|acepto|adelante|empecemos|vamos con|de acuerdo|dale|me interesa|si,? (claro|perfecto|empecemos|vamos)|hagamoslo|me convence)\b/;
const NEXT_STEP = /\b(reunion|agendar|agendamos|llamada|el lunes|el martes|el miercoles|el jueves|el viernes|la semana|manana|demo|propuesta|cotizacion|enviame|mandame)\b/;
const DOUBT = /\b(pensarlo|pensar|darle una vuelta|lo pienso|lo veo|te aviso|le aviso|consultar|ver con|no se)\b/;
const REJECT = /\b(no me interesa|no gracias|no por ahora|no necesito|no lo necesito|no es para mi|no estoy interesad)\b/;

const OBJECTION_RULES: [string, RegExp][] = [
  ["Dinero / Capacidad de inversión", /\b(caro|precio|presupuesto|no me alcanza|dinero|permitir|no puedo pagar|muy alto|descuento|costoso)\b/],
  ["Autoridad / Decisión compartida", /\b(consultar|consultarlo|mi socio|mi socia|mi jefe|mi jefa|mi esposa|mi esposo|mi pareja|el gerente|el directorio|decidir con|no decido|lo veo con)\b/],
  ["Tiempo / No es el momento", /\b(no es el momento|ahora no|mas adelante|no tengo tiempo|ocupad|el proximo mes|el ano que viene|despues)\b/],
  ["Confianza / Credibilidad", /\b(funciona de verdad|garantia|no se si funciona|confiar|ya probe|probe|otras veces|me han vendido|no me fio)\b/],
  ["Necesidad / No ve el problema", /\b(no necesito|no lo necesito|ya tengo|ya tenemos|estamos bien|no me interesa|no hace falta)\b/],
  ["Indecisión / Me lo tengo que pensar", /\b(pensarlo|pensar|darle una vuelta|lo pienso|te aviso|le aviso|lo voy a ver|no estoy segur)\b/],
  ["Logística / Operativa", /\b(como funciona|horario|instalacion|implementacion|cuanto tarda|plazo|entrega|me tomaria tiempo|tiempo para aprovechar)\b/],
];

/**
 * Tono por el texto (grabaciones subidas o transcripciones pegadas, sin medir la voz en directo).
 * Solo se marca lo que el texto deja ver con seguridad (nervios, muletillas, enojo); «Seguro» o «Enérgico»
 * necesitan medir la voz, así que aquí no se asignan.
 */
export function tagTranscriptTones(lines: TranscriptLine[]): TranscriptLine[] {
  return lines.map((l) => {
    if (l.speaker !== "rep" || l.tone) return l;
    const words = l.text.split(/\s+/).length;
    const tone = toneOf({ text: l.text, seconds: Math.max(1, words / 2.5), level: 0, baseline: 0, pauses: 0 });
    return tone && /nervios|dubitativ|enojad|tens/i.test(tone) ? { ...l, tone } : l;
  });
}

function clamp(n: number, min = 0, max = 25) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** Análisis básico por reglas sobre la transcripción real. */
export function analyzeTranscriptRules(transcript: TranscriptLine[], ctx: CallContext): CallResult {
  const lines = transcript.filter((l) => l.text.trim());
  const rep = lines.map((l, i) => ({ ...l, i, n: norm(l.text) })).filter((l) => l.speaker === "rep");
  const pro = lines.map((l, i) => ({ ...l, i, n: norm(l.text) })).filter((l) => l.speaker === "prospect");
  const all = lines.map((l, i) => ({ ...l, i, n: norm(l.text) }));
  const words = (ls: { text: string }[]) => ls.reduce((a, l) => a + l.text.split(/\s+/).filter(Boolean).length, 0);
  const repWords = words(rep);
  const proWords = words(pro);
  const talkRatio = repWords + proWords ? Math.round((repWords / (repWords + proWords)) * 100) : 0;
  const repFirst = ctx.repName.split(" ")[0] || "El comercial";
  const prospect = displayProspect(ctx.prospectName);
  const Prospect = prospect[0].toUpperCase() + prospect.slice(1);

  // Apertura
  const opening = rep.slice(0, 3);
  const greet = opening.some((l) => GREETING.test(l.n));
  const intro = opening.some((l) => INTRO.test(l.n));
  const agendaLine = rep.slice(0, 5).find((l) => AGENDA.test(l.n));

  // Diagnóstico
  const pitchLine = rep.find((l) => PITCH.test(l.n));
  const pitchAt = pitchLine?.i ?? Infinity;
  const questions = rep.filter((l) => QUESTION.test(l.n.trim()) || l.text.includes("?"));
  const qBefore = questions.filter((l) => l.i < pitchAt);
  const openQs = questions.filter((l) => OPEN_Q.test(l.n.trim()));
  const painLine = pro.find((l) => PAIN.test(l.n));
  const deepAfterPain = painLine ? all.slice(painLine.i + 1, painLine.i + 2).find((l) => l.speaker === "rep" && (l.text.includes("?") || QUESTION.test(l.n))) : undefined;
  const interestLine = rep.find((l) => INTEREST_CHECK.test(l.n));
  const moneyQ = rep.find((l) => MONEY_Q.test(l.n) && l.i < pitchAt);
  const quantQ = rep.find((l) => QUANT_Q.test(l.n));
  const priceLine = rep.find((l) => PRICE.test(l.n));

  // Objeciones: frases del prospecto, y cómo respondió el comercial justo después.
  const objections: ObjectionInstance[] = [];
  const seen = new Set<string>();
  for (const p of pro) for (const [cat, re] of OBJECTION_RULES) {
    if (!re.test(p.n) || seen.has(cat)) continue;
    seen.add(cat);
    const reply = all.slice(p.i + 1).find((l) => l.speaker === "rep");
    const asked = reply && (reply.text.includes("?") || QUESTION.test(reply.n));
    const empathic = reply && EMPATHY.test(reply.n);
    const quality: Quality = !reply ? "mal" : asked && empathic ? "bien" : asked || empathic ? "regular" : "mal";
    objections.push({ category: cat, detectedVia: "palabras del prospecto", quote: short(p.text, 200), quality, script: buildScript(cat, short(p.text, 200)) });
  }

  // Cierre y resultado
  const tailRep = rep.slice(-4);
  const closeLine = [...tailRep].reverse().find((l) => CLOSE.test(l.n)) ?? rep.find((l) => CLOSE.test(l.n) && l.i > pitchAt);
  const tailPro = pro.slice(-3).map((l) => l.n).join(" ");
  const accepted = ACCEPT.test(tailPro) && !DOUBT.test(pro.at(-1)?.n ?? "");
  const rejected = REJECT.test(tailPro);
  const nextStep = NEXT_STEP.test(tailPro) || NEXT_STEP.test(norm(closeLine?.text ?? ""));
  const doubt = DOUBT.test(tailPro);
  const outcome: Outcome = rejected ? "perdida" : accepted && closeLine ? "ganada" : nextStep && !doubt ? "en_avance" : "seguimiento";
  const prospectQuality: ProspectTemp = rejected ? "frio" : accepted ? "caliente" : painLine || interestLine ? "tibio" : "frio";

  // Puntuaciones (sobre 25)
  const qualityPts: Record<Quality, number> = { bien: 23, regular: 15, mal: 7 };
  const subScores: Record<RubricKey, number> = {
    apertura: clamp(7 + (greet ? 5 : 0) + (intro ? 6 : 0) + (agendaLine ? 7 : 0)),
    diagnostico: clamp(4 + qBefore.length * 3 + openQs.length + (painLine ? 3 : 0) + (deepAfterPain ? 3 : 0) + (quantQ ? 2 : 0) + (moneyQ ? 2 : 0) - (talkRatio > 70 ? 4 : 0)),
    // Presentación: propuesta de valor clara y conectada con lo que contó el cliente (después de diagnosticar).
    presentacion: clamp(pitchLine ? 10 + (pitchLine.text.split(/\s+/).length <= 60 ? 4 : 0) + (qBefore.length >= 2 ? 5 : 0) + (painLine && pitchAt > painLine.i ? 6 : 0) : 5),
    objeciones: objections.length ? clamp(objections.reduce((a, o) => a + qualityPts[o.quality], 0) / objections.length) : 17,
    cierre: clamp((closeLine ? 13 : 5) + ({ ganada: 10, en_avance: 7, seguimiento: 2, perdida: 0 } as const)[outcome]),
  };

  // Habilidades detectables en el texto
  const q = (ok: boolean, partial = false): Quality => (ok ? "bien" : partial ? "regular" : "mal");
  const checks: Record<string, Quality | undefined> = {
    "Conexión inicial": q(greet && intro, greet || intro),
    "Marco de la llamada": q(Boolean(agendaLine)),
    "Cualificación de necesidades": q(qBefore.length >= 3, qBefore.length >= 1),
    "Detección del dolor": q(Boolean(painLine)),
    "Cuantificación del dolor": painLine ? q(Boolean(quantQ)) : undefined,
    "Cualificación de dinero": priceLine ? q(Boolean(moneyQ)) : undefined,
    "Sondeo profundo": painLine ? q(Boolean(deepAfterPain)) : undefined,
    "Chequeo de interés": interestLine ? "bien" : undefined,
    "Claridad en la propuesta de valor": pitchLine ? q(pitchLine.text.split(/\s+/).length <= 60, true) : undefined,
    "Cierre con compromiso": q(Boolean(closeLine)),
  };
  const skills: SkillResult[] = SKILLS.filter((s) => s.appliesTo.includes(ctx.callType)).map((s) => ({ skill: s.name, result: checks[s.name] ?? "no_aplica" }));

  // Momentos clave: siempre con frases reales
  const moments: KeyMoment[] = [];
  const prospectReply = (i: number) => all.slice(i + 1).find((l) => l.speaker === "prospect")?.text;
  if (agendaLine) moments.push({ kind: "fuerte", level: "Media", skill: "Marco de la llamada", title: "Marco de la llamada", repQuote: short(agendaLine.text), prospectQuote: prospectReply(agendaLine.i), explanation: "Explicó cómo iba a ser la conversación, así el prospecto sabe qué esperar.", suggestion: "Mantén este hábito y añade cuánto durará la llamada.", t: agendaLine.t });
  if (painLine && !deepAfterPain) {
    const after = all.slice(painLine.i + 1).find((l) => l.speaker === "rep");
    if (after) moments.push({ kind: "debil", level: "Alta", skill: "Sondeo profundo", title: "Dolor sin profundizar", repQuote: short(after.text), prospectQuote: short(painLine.text), explanation: "El prospecto contó un problema y no se hizo una pregunta de seguimiento para entenderlo mejor.", suggestion: "Pregunta de segundo nivel: «¿Desde cuándo te pasa?» o «¿Qué te cuesta no resolverlo?».", t: after.t });
  }
  if (interestLine) moments.push({ kind: "fuerte", level: "Media", skill: "Chequeo de interés", title: "Chequeo de interés", repQuote: short(interestLine.text), prospectQuote: prospectReply(interestLine.i), explanation: "Pidió al prospecto que valorara su interés: da información para el cierre.", suggestion: "Si la nota no es 10, pregunta qué falta para llegar a 10.", t: interestLine.t });
  const badObj = objections.find((o) => o.quality === "mal");
  if (badObj) {
    const p = pro.find((l) => short(l.text, 200) === badObj.quote);
    const reply = p && all.slice(p.i + 1).find((l) => l.speaker === "rep");
    if (p) moments.push({ kind: "debil", level: "Alta", skill: "Reencuadre", title: `Objeción sin resolver (${badObj.category.split(" /")[0]})`, repQuote: reply ? short(reply.text) : "(no respondió)", prospectQuote: badObj.quote, explanation: "La respuesta no exploró la objeción con una pregunta ni la reconoció.", suggestion: badObj.script.keyQuestion, t: reply?.t ?? p.t });
  }
  if (closeLine) moments.push({ kind: outcome === "ganada" || outcome === "en_avance" ? "fuerte" : "debil", level: "Alta", skill: "Cierre con compromiso", title: "Petición de compromiso", repQuote: short(closeLine.text), prospectQuote: prospectReply(closeLine.i), explanation: outcome === "ganada" || outcome === "en_avance" ? "Pidió un compromiso concreto y el prospecto avanzó." : "Pidió un compromiso, pero el prospecto no lo cerró.", suggestion: "Propón un siguiente paso con fecha y hora concretas.", t: closeLine.t });
  else if (rep.length) {
    const last = rep.at(-1)!;
    moments.push({ kind: "debil", level: "Alta", skill: "Cierre con compromiso", title: "Sin petición de compromiso", repQuote: short(last.text), explanation: "La llamada terminó sin pedir un siguiente paso concreto.", suggestion: "Antes de colgar: «¿Te parece si lo dejamos agendado para el jueves a las 10?».", t: last.t });
  }

  const outcomeText: Record<Outcome, string> = { ganada: "el prospecto aceptó avanzar", en_avance: "quedó un siguiente paso acordado", seguimiento: "el prospecto no se decidió y queda pendiente de seguimiento", perdida: "el prospecto rechazó la propuesta" };
  const dur = ctx.durationSec ? `${Math.floor(ctx.durationSec / 60)}:${String(Math.round(ctx.durationSec % 60)).padStart(2, "0")} min` : "";
  const strengthsList = [greet && intro && "se presentó con claridad", agendaLine && "marcó la agenda de la conversación", qBefore.length >= 3 && `hizo ${qBefore.length} preguntas antes de presentar la solución`, interestLine && "comprobó el nivel de interés", closeLine && "pidió un compromiso"].filter(Boolean) as string[];
  const weakList = [
    !agendaLine && "no marcó la agenda al inicio",
    qBefore.length < 2 && "hizo pocas preguntas antes de presentar",
    painLine && !deepAfterPain && "no profundizó en el problema que contó el prospecto",
    priceLine && !moneyQ && "habló de precio sin explorar antes el presupuesto",
    badObj && `no trabajó bien la objeción «${short(badObj.quote, 80)}»`,
    !closeLine && "no pidió un siguiente paso concreto",
    talkRatio > 65 && `habló demasiado (${talkRatio}% del tiempo)`,
  ].filter(Boolean) as string[];
  const priority = weakList[0] ?? "consolidar lo que ya hace bien";
  const prioritySkill = !agendaLine ? "Marco de la llamada" : qBefore.length < 2 ? "Cualificación de necesidades" : painLine && !deepAfterPain ? "Sondeo profundo" : badObj ? "Reencuadre" : !closeLine ? "Cierre con compromiso" : "Pitch estructurado";

  const analysis: Analysis = {
    context: `${callTypeLabel(ctx.callType)}${dur ? ` de ${dur}` : ""} entre ${ctx.repName} y ${prospect}. ${repFirst} habló el ${talkRatio}% de las palabras e hizo ${questions.length} pregunta${questions.length === 1 ? "" : "s"}. Resultado estimado: ${outcomeText[outcome]}.`,
    strengths: strengthsList.length ? `${repFirst} ${strengthsList.join(", ")}.` : "No se detectaron puntos fuertes claros en la transcripción.",
    clientResponse: painLine ? `${Prospect} contó: «${short(painLine.text, 160).replace(/\.$/, "")}».${objections.length ? ` Planteó ${objections.length === 1 ? "una objeción" : `${objections.length} objeciones`}: ${objections.map((o) => o.category.split(" /")[0].toLowerCase()).join(", ")}.` : ""}` : objections.length ? `${Prospect} planteó: «${objections[0].quote}».` : `${Prospect} no expresó un problema concreto en la conversación.`,
    overall: weakList.length ? `A mejorar: ${weakList.slice(0, 3).join("; ")}.` : "Llamada bien estructurada según los criterios que se pueden medir en la transcripción.",
    globalFeedback: `${repFirst}, ${strengthsList.length ? `lo mejor de esta llamada: ${strengthsList[0]}. ` : ""}Lo siguiente que conviene trabajar: ${priority}.`,
    priority: `Durante las próximas llamadas, enfócate en: ${priority}.`,
    prioritySkill,
    developmentAreas: [
      ...(painLine && !deepAfterPain ? [{ skill: "Sondeo profundo", quote: short(painLine.text), impact: "El problema del prospecto quedó en la superficie y no se convirtió en urgencia." }] : []),
      ...(priceLine && !moneyQ ? [{ skill: "Cualificación de dinero", quote: short(priceLine.text), impact: "El precio llegó sin conocer antes el presupuesto del prospecto." }] : []),
      ...(badObj ? [{ skill: "Reencuadre", quote: badObj.quote, impact: "La objeción quedó abierta y pesó en la decisión final." }] : []),
    ],
    missedOpportunities: [
      ...(painLine && !quantQ ? [`Cuando ${prospect} dijo «${short(painLine.text, 100)}», se podía haber preguntado cuánto le cuesta ese problema.`] : []),
      ...(!interestLine && ctx.callType !== "cold_call" ? ["No se comprobó el nivel de interés (por ejemplo, del 1 al 10) antes de presentar."] : []),
    ],
    outcomeReasoning: `Estimación por las últimas frases del prospecto: ${outcomeText[outcome]}${pro.at(-1) ? ` («${short(pro.at(-1)!.text, 120)}»)` : ""}.`,
    nextStep: outcome === "ganada" ? "Confirmar por escrito lo acordado y los pasos de inicio." : outcome === "en_avance" ? "Confirmar la fecha del siguiente paso y enviar un resumen de la llamada." : outcome === "perdida" ? "Preguntar el motivo real del no y dejar la puerta abierta para más adelante." : "Volver a contactar en 48 horas con una pregunta concreta sobre su duda principal.",
    closeObjective: ctx.callType === "videollamada" ? "Cerrar la venta o un compromiso firme en la llamada." : ctx.callType === "cualificacion" ? "Agendar la reunión de cierre con fecha." : "Conseguir una reunión o un siguiente paso.",
    mainFailure: weakList[0] ? weakList[0][0].toUpperCase() + weakList[0].slice(1) + "." : "Sin fallos graves detectables en la transcripción.",
    levers: [
      ...(!agendaLine ? ["Abrir con la agenda: qué vais a ver y cuánto durará."] : []),
      ...(qBefore.length < 3 ? ["Hacer al menos tres preguntas abiertas antes de presentar."] : []),
      ...(priceLine && !moneyQ ? ["Preguntar por presupuesto y prioridades antes de dar el precio."] : []),
      ...(!closeLine ? ["Terminar siempre proponiendo un siguiente paso con fecha."] : []),
    ].slice(0, 4),
    summary: `${callTypeLabel(ctx.callType)} con ${prospect}: ${outcomeText[outcome]}.`,
  };

  const partial = { callType: ctx.callType, subScores } as Session;
  return { score: recomputeScore(partial, ctx.rubrics), subScores, outcome, prospectQuality, objections, skills, moments: moments.slice(0, 5), analysis, analysisSource: "reglas" };
}

/** Convierte "Nombre: texto" (o "Comercial:/Cliente:") en líneas de transcripción. La primera persona que habla se toma como comercial. */
export function parsePastedTranscript(text: string, repHint?: string): TranscriptLine[] {
  const rows = text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  const out: TranscriptLine[] = [];
  let repLabel: string | null = null;
  let t = 0;
  for (const row of rows) {
    const m = row.match(/^(?:\[?(\d{1,2}):(\d{2})\]?\s*)?([^:]{1,40}):\s*(.+)$/);
    if (!m) {
      if (out.length) out[out.length - 1].text += ` ${row}`;
      continue;
    }
    const label = norm(m[3].trim());
    const isRepWord = /(comercial|vendedor|asesor|agente|rep)\b/.test(label) || (repHint && label.includes(norm(repHint.split(" ")[0])));
    const isProWord = /(cliente|prospecto|lead|customer)\b/.test(label);
    if (!repLabel && !isProWord) repLabel = label;
    const speaker: TranscriptLine["speaker"] = isRepWord ? "rep" : isProWord ? "prospect" : label === repLabel ? "rep" : "prospect";
    t = m[1] ? Number(m[1]) * 60 + Number(m[2]) : out.length ? t + Math.max(3, Math.round(out[out.length - 1].text.split(/\s+/).length / 2.5)) : 0;
    out.push({ t, speaker, text: m[4].trim() });
  }
  return out;
}

/** Área de desarrollo «Control emocional» cuando la voz sonó enojada o tensa. */
export function emotionalArea(angry: { text: string; tone: string }[]) {
  if (!angry.length) return null;
  const n = angry.length;
  return {
    skill: "Control emocional",
    quote: angry[0].text.slice(0, 200),
    impact: `Tu voz sonó ${angry.some((a) => /enojad/i.test(a.tone)) ? "enojada" : "tensa"} en ${n} intervención${n > 1 ? "es" : ""}. Con un cliente, subir el tono o mostrar impaciencia rompe la confianza: baja el ritmo, respira y responde con una pregunta.`,
  };
}

/** Añade a la evaluación lo medido en la voz: indicadores de tono y, si hubo enojo, «Control emocional». */
export function withVoice<T extends { analysis: Analysis | null }>(r: T, tone: Analysis["tone"] | undefined, angry: { text: string; tone: string }[]): T {
  if (!r.analysis) return r;
  const area = emotionalArea(angry);
  const others = r.analysis.developmentAreas.filter((d) => !area || d.skill !== area.skill);
  return { ...r, analysis: { ...r.analysis, tone: tone ?? r.analysis.tone, developmentAreas: area ? [area, ...others] : others } };
}
