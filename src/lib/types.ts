export type SessionType = "real" | "roleplay";
export type CallType = "cold_call" | "cualificacion" | "videollamada";
export type Outcome = "ganada" | "en_avance" | "perdida" | "seguimiento";
export type Quality = "bien" | "regular" | "mal";
export type ProspectTemp = "caliente" | "tibio" | "frio";
export type RubricKey = "apertura" | "diagnostico" | "presentacion" | "objeciones" | "cierre";
export type Role = "admin" | "manager" | "comercial";

export interface Rep {
  id: string;
  name: string;
  initials: string;
  role: Role;
  email: string;
  active: boolean;
}

export type Gender = "masculino" | "femenino";

export interface Persona {
  id: string;
  name: string;
  /** Determina el nombre sugerido, la cara ilustrada y la voz del prospecto en la llamada. */
  gender?: Gender;
  role: string;
  company: string;
  sector: string;
  tags: string[];
  segment: "B2B" | "B2C";
  description: string;
  personality: string;
  objections: string[];
  createdBy: string;
  /** Foto opcional (data URL). Si no hay, se dibuja una cara ilustrada a partir del nombre. */
  photo?: string;
  /** Situación y retos del prospecto (texto breve). */
  situation?: string;
  /** Datos de la empresa leídos de su web (prospectos creados desde web). */
  companyInfo?: CompanyInfo;
  /** true si el nombre es de una persona real (escrito por el comercial o publicado en la web). */
  realName?: boolean;
  /** De dónde sale el nombre: LinkedIn u otra fuente (escrito por el comercial), la web de la empresa o ficticio. */
  nameSource?: NameSource;
  /** Lo que el comercial le iba a vender cuando se creó el prospecto. */
  offer?: string;
  /** Nivel de decisión en la compra (B2B): decide, propone a un superior o solo recoge información. */
  authority?: Authority;
}

export type CompanySize = "pyme" | "mediana" | "grande";
export type Authority = "decide" | "propone" | "informa";
export type NameSource = "linkedin" | "otra" | "web" | "ficticio";

export interface CompanyInfo {
  /** "cliente": la empresa a la que vendes. "tu_negocio": tu propia web (el prospecto es tu cliente ideal). */
  relation: "cliente" | "tu_negocio";
  name: string;
  sector: string;
  size: CompanySize;
  offering: string[];
  customers: string;
  summary: string;
  host: string;
  pagesRead: number;
  source: "ia" | "reglas";
  /** true si la lista de lo que vende es aproximada (sin IA y con pocos datos en la web). */
  offeringApprox?: boolean;
}

/** Qué vende el comercial: sirve para elegir con quién hablará y qué objeciones pondrá el prospecto. */
export interface MyOffer {
  company: string;
  /** Resumen de lo que vende la empresa. */
  product: string;
  /** Precio de referencia general (versión anterior al catálogo; se migra a un producto). */
  price?: string;
  /** Condiciones generales: formas de pago, plazos, garantías… */
  terms?: string;
  /** Ventajas o diferenciales generales. */
  advantages?: string;
  /** Catálogo de productos y servicios, cada uno con su precio y condiciones. */
  catalog?: CatalogItem[];
}

export interface CatalogItem {
  id: string;
  name: string;
  kind: "producto" | "servicio";
  price: string;
  terms?: string;
  advantages?: string;
}

export interface TranscriptLine {
  t: number; // segundos
  /** Fin de la intervención en segundos (llamadas transcritas desde audio). */
  end?: number;
  speaker: "rep" | "prospect";
  text: string;
  /** Tono detectado en la intervención (solo en llamadas grabadas en el simulador). */
  tone?: string;
}

export interface ScriptBranch {
  ifAnswer: string;
  reply: string;
}

export interface ObjectionScript {
  quote: string;
  keyQuestion: string;
  branches: ScriptBranch[];
  close: string;
}

export interface ObjectionInstance {
  category: string;
  detectedVia: string;
  quote: string;
  quality: Quality;
  script: ObjectionScript;
}

export interface SkillResult {
  skill: string;
  result: Quality | "no_aplica";
}

export interface KeyMoment {
  kind: "fuerte" | "debil";
  level: "Alta" | "Media" | "Baja";
  skill: string;
  title: string;
  repQuote: string;
  prospectQuote?: string;
  explanation: string;
  suggestion: string;
  t: number;
}

export interface Analysis {
  context: string;
  strengths: string;
  clientResponse: string;
  overall: string;
  globalFeedback: string;
  priority: string;
  prioritySkill: string;
  developmentAreas: { skill: string; quote: string; impact: string }[];
  missedOpportunities: string[];
  outcomeReasoning: string;
  nextStep: string;
  closeObjective: string;
  mainFailure: string;
  levers: string[];
  summary: string;
  tone?: { talkRatio: number; pauses: number; energy: number; warmth: number; control: number };
}

export interface Session {
  id: string;
  type: SessionType;
  callType: CallType;
  repId: string | null;
  prospectName: string;
  personaId?: string;
  date: Date;
  durationMin: number;
  /** Duración real de la llamada en segundos (sesiones del simulador). durationMin es la que cuenta para créditos. */
  durationSec?: number;
  status: "analizada" | "sin_analisis" | "procesando";
  score: number;
  /** Sobre 25. Las llamadas antiguas pueden no tener «presentacion». */
  subScores: Partial<Record<RubricKey, number>>;
  outcome: Outcome;
  outcomeSource: "ia" | "manual";
  prospectQuality: ProspectTemp;
  objections: ObjectionInstance[];
  skills: SkillResult[];
  moments: KeyMoment[];
  analysis: Analysis | null;
  /** De dónde sale la evaluación: "ia" (Claude) o "reglas" (análisis básico sobre la transcripción real). */
  analysisSource?: "ia" | "reglas";
  /** Por qué no se usó Claude (sin clave, error de la API, tiempo agotado…). */
  analysisNote?: string;
  transcript: TranscriptLine[];
  versions: number;
  hasAudio: boolean;
  audioUrl?: string;
  /** Ruta de la grabación en Supabase Storage (bucket "recordings"). */
  audioPath?: string;
  /** Datos capturados en directo en una sesión del simulador. */
  capture?: {
    prospectVoice: string;
    transcribed: boolean;
    /** Grabación de respaldo del micrófono del comercial (solo su voz), si la principal no carga. */
    micAudioUrl?: string;
    /** Nota bajo el reproductor (p. ej. "Grabación completa de ElevenLabs"). */
    audioNote?: string;
    /** Id de la conversación en ElevenLabs (para descargar su grabación). */
    conversationId?: string;
    /** Copia permanente de la grabación completa en Supabase Storage. */
    fullAudioPath?: string;
    /** true si fue el prospecto quien colgó (acuerdo o tres errores seguidos del comercial). */
    endedByProspect?: boolean;
  };
}

export interface RubricCategory {
  key: RubricKey;
  name: string;
  description: string;
  weight: number;
}

export type Rubrics = Record<CallType, RubricCategory[]>;

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  sessionId?: string;
  date: Date;
  archived: boolean;
}

export interface Integration {
  id: string;
  name: string;
  category: string;
  description: string;
  connected: boolean;
}
