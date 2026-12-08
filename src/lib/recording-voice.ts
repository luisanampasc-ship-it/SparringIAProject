"use client";

import { detectPitch, prosodyOf, toSemitones } from "./prosody";
import type { Analysis, TranscriptLine } from "./types";
import { toneKind, toneOf } from "./voice-tone";

/*
 * Análisis de la voz en una grabación subida (llamadas reales), en el navegador.
 * Se decodifica el audio a 16 kHz y, en cada intervención del comercial (tiempos de la transcripción),
 * se mide la altura de la voz, el volumen, las pausas y el temblor. Con eso se etiqueta el tono de
 * cada intervención con las mismas reglas que el simulador (nervios, inseguridad, enojo, seguridad…).
 * La referencia es la propia voz del comercial en esa llamada, no un umbral fijo.
 */

const RATE = 16000;
const WIN = 1024; // 64 ms
const HOP = 512; // 32 ms
const HOP_SEC = HOP / RATE;

export interface VoiceMeasures {
  transcript: TranscriptLine[];
  tone?: NonNullable<Analysis["tone"]>;
  /** Intervenciones que sonaron enojadas o tensas. */
  angry: { t: number; text: string; tone: string }[];
  /** Resumen en texto para el análisis con IA. */
  summary?: string;
}

async function decode(blob: Blob): Promise<Float32Array> {
  const data = await blob.arrayBuffer();
  // decodeAudioData remuestrea al ritmo del contexto (16 kHz): menos datos y cálculo más rápido.
  const ctx = new OfflineAudioContext(1, RATE, RATE);
  const buf = await ctx.decodeAudioData(data);
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return out;
}

function rmsAt(samples: Float32Array, start: number) {
  let s = 0;
  const end = Math.min(samples.length, start + WIN);
  for (let i = start; i < end; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / Math.max(1, end - start));
}

const pause = () => new Promise((r) => setTimeout(r, 0));

/** Mide la voz del comercial en la grabación y etiqueta el tono de cada intervención. */
export async function measureRecordingVoice(blob: Blob, transcript: TranscriptLine[]): Promise<VoiceMeasures> {
  const samples = await decode(blob);
  const total = samples.length / RATE;

  // Umbral de voz: por encima del ruido de fondo de esta grabación.
  const sample: number[] = [];
  for (let i = 0; i + WIN < samples.length; i += HOP * 8) sample.push(rmsAt(samples, i));
  sample.sort((a, b) => a - b);
  const noise = sample[Math.floor(sample.length * 0.2)] ?? 0;
  const threshold = Math.max(0.004, noise * 2.2);

  type Seg = { i: number; pitch: number[]; loud: number[]; pauses: number; voicedSec: number; seconds: number };
  const segs: Seg[] = [];
  let pitchSum = 0;
  let pitchN = 0;
  let levelSum = 0;
  let levelN = 0;
  let longPauses = 0;
  let repSec = 0;
  let speechSec = 0;
  let frames = 0;

  for (let i = 0; i < transcript.length; i++) {
    const l = transcript[i];
    const end = Math.min(total, l.end ?? transcript[i + 1]?.t ?? l.t + Math.max(2, l.text.split(/\s+/).length / 2.5));
    const seconds = Math.max(0, end - l.t);
    speechSec += seconds;
    if (l.speaker !== "rep" || seconds < 0.3) continue;
    repSec += seconds;
    const seg: Seg = { i, pitch: [], loud: [], pauses: 0, voicedSec: 0, seconds };
    let silentFrames = 0;
    let started = false;
    for (let s = Math.floor(l.t * RATE); s + WIN < Math.min(samples.length, end * RATE); s += HOP) {
      const lv = rmsAt(samples, s);
      if (lv > threshold) {
        if (started && silentFrames * HOP_SEC > 0.6) {
          seg.pauses++;
          if (silentFrames * HOP_SEC > 1) longPauses++;
        }
        silentFrames = 0;
        started = true;
        const hz = detectPitch(samples.subarray(s, s + WIN), RATE);
        const semi = hz ? toSemitones(hz) : NaN;
        seg.pitch.push(semi);
        seg.loud.push(lv);
        seg.voicedSec += HOP_SEC;
        levelSum += lv;
        levelN++;
        if (hz) {
          pitchSum += semi;
          pitchN++;
        }
      } else if (started) {
        silentFrames++;
        seg.pitch.push(NaN);
      }
      if (++frames % 1500 === 0) await pause(); // no bloquear la página en audios largos
    }
    segs.push(seg);
  }

  const basePitch = pitchN >= 60 ? pitchSum / pitchN : NaN;
  const baseLevel = levelN ? levelSum / levelN : 0;
  const out = transcript.map((l) => ({ ...l }));
  const angry: VoiceMeasures["angry"] = [];
  const counts = new Map<string, number>();
  let ranges = 0;
  let rangeN = 0;
  for (const seg of segs) {
    const l = out[seg.i];
    const prosody = prosodyOf(seg.pitch, seg.loud, basePitch);
    if (prosody) {
      ranges += prosody.range;
      rangeN++;
    }
    const level = seg.loud.length ? seg.loud.reduce((a, b) => a + b, 0) / seg.loud.length : 0;
    // Segundos hablando: la intervención sin sus silencios largos.
    const speaking = Math.max(seg.voicedSec, seg.seconds - seg.pauses * 0.8);
    const tone = toneOf({ text: l.text, seconds: speaking, level, baseline: baseLevel, pauses: seg.pauses, prosody });
    if (!tone) continue;
    l.tone = tone;
    counts.set(tone, (counts.get(tone) ?? 0) + 1);
    if (toneKind(tone) === "bad") angry.push({ t: l.t, text: l.text, tone });
  }

  const talkRatio = speechSec ? Math.round((repSec / speechSec) * 100) : 0;
  const nervous = [...counts.entries()].filter(([k]) => toneKind(k) === "warn").reduce((a, [, n]) => a + n, 0);
  const tone = levelN
    ? {
        talkRatio,
        pauses: longPauses,
        energy: Math.max(0, Math.min(100, Math.round(35 + (rangeN ? ranges / rangeN : 0) * 6))),
        warmth: Math.max(0, 70 - 15 * angry.length),
        control: Math.max(0, Math.min(100, 85 - Math.abs(talkRatio - 45) - 10 * angry.length - 3 * nervous)),
      }
    : undefined;
  const summary = tone
    ? `habló el ${talkRatio}% del tiempo, ${longPauses} pausas largas; tono por intervención: ${[...counts.entries()].map(([k, n]) => `${k} ×${n}`).join(", ") || "sin datos"}.`
    : undefined;
  return { transcript: out, tone, angry, summary };
}
