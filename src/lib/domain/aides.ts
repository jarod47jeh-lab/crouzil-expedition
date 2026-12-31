/* Heures des aides-chauffeurs : règles pures, partagées par le téléphone (affichage immédiat, même sans réseau) et le serveur.
   Heures en minutes depuis minuit à Paris, dates en AAAA-MM-JJ. */
import { fmtDur } from "./worktime.ts";

export type FixField = "start_min" | "end_min" | "pause_min";
export interface HelperDay {
  date: string;
  start_min: number;
  end_min: number | null;
  pause_min: number;
  /** Pause en cours depuis cette heure */
  pause_from: number | null;
  driver: string;
  truck: string | null;
  tour: string | null;
  /** Saisie après coup, sans les boutons */
  manual: boolean;
  /** Reçue longtemps après l'heure annoncée par le téléphone */
  late: boolean;
  /** by : corrigée par le bureau, et par qui */
  fixes: { f: FixField; from: number; to: number; by?: string }[];
  /** Créée par le bureau, et par qui (lu par l'Espace Expédition seulement) */
  added_by?: string | null;
}
export interface HelperWeek {
  monday: string;
  signed_at: string | null;
  /** Vide alors que signed_at est rempli : signée sur la fiche papier (semaines recopiées au bureau, avant l'application) */
  signature: string | null;
  ask: string | null;
  ask_by: string | null;
  validated_at: string | null;
  validated_by_name: string | null;
}
export interface Trip {
  driver: string;
  truck: string | null;
  tour: string | null;
}
export interface Hours {
  start_min: number;
  end_min: number;
  pause_min: number;
}
interface Base {
  id: string;
  /** Instant noté par le téléphone (ISO) */
  at: string;
  date: string;
}
export type DayEvent = Base & (({ kind: "start" } & Trip) | { kind: "pause" } | { kind: "resume" } | { kind: "end"; pause?: number } | ({ kind: "save" } & Trip & Hours));
export type SignEvent = Base & { kind: "sign"; total: number; signature: string };
export type HelperEvent = DayEvent | SignEvent;
export interface PauseRule {
  pauseFrom: number;
  pauseShort: number;
  serviceDay: number;
}

const PARIS = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Date et minute de Paris, quel que soit le réglage du téléphone */
export function paris(at: string | number | Date) {
  const [date, t] = PARIS.format(new Date(at)).split(" ");
  const [h, m] = t.split(":").map(Number);
  return { date, min: h * 60 + m };
}
export const shift = (date: string, n: number) => new Date(Date.parse(date + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const mondayOf = (date: string) => shift(date, -((new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7));
export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && shift(s, 0) === s;
const say = (date: string, o: Intl.DateTimeFormatOptions) => new Date(date + "T12:00:00Z").toLocaleDateString("fr-FR", { timeZone: "UTC", ...o }).replace(/(^| )1(?= [a-zéû]|$)/, (_, a) => `${a}1er`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const dayName = (date: string) => cap(say(date, { weekday: "long" }));
export const dayLong = (date: string) => cap(say(date, { weekday: "long", day: "numeric", month: "long" }));
export const weekLabel = (monday: string, last = 4) => {
  const end = shift(monday, last);
  return `du ${say(monday, monday.slice(0, 7) === end.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "long" })} au ${say(end, { day: "numeric", month: "long", year: "numeric" })}`;
};

/** Période choisie : « du 1er au 15 décembre 2026 » */
export const rangeLabel = (from: string, to: string) => {
  const full = { day: "numeric", month: "long", year: "numeric" } as const;
  if (from === to) return `le ${say(from, full)}`;
  return `du ${say(from, from.slice(0, 7) === to.slice(0, 7) ? { day: "numeric" } : from.slice(0, 4) === to.slice(0, 4) ? { day: "numeric", month: "long" } : full)} au ${say(to, full)}`;
};

/** Temps de travail, pauses déduites ; now sert aux journées en cours */
export const workOf = (d: HelperDay, now = d.start_min) => {
  const end = d.end_min ?? Math.max(now, d.start_min);
  return end - d.start_min - d.pause_min - (d.pause_from != null ? Math.max(0, end - d.pause_from) : 0);
};
/** Total de la semaine, ou null si une journée n'est pas terminée ou si rien n'est saisi */
export const weekTotal = (days: HelperDay[]) => (days.length && days.every((d) => d.end_min != null) ? days.reduce((n, d) => n + workOf(d), 0) : null);
/** Heures terminées des n dernières semaines, jusqu'à celle de monday */
export const weekHistory = (days: HelperDay[], monday: string, n: number) =>
  Array.from({ length: n }, (_, i) => shift(monday, (i - n + 1) * 7)).map((m) => ({ monday: m, min: days.reduce((s, d) => s + (d.end_min != null && mondayOf(d.date) === m ? workOf(d) : 0), 0) }));
export const flagsOf = (d: HelperDay, r: PauseRule) => {
  if (d.end_min == null) return [];
  const out: string[] = [];
  if (d.end_min - d.start_min >= r.serviceDay) out.push(`${fmtDur(r.serviceDay).replace("h00", " h")} ou plus`);
  if (workOf(d) >= r.pauseFrom && d.pause_min < r.pauseShort) out.push("Pause à vérifier");
  return out;
};
const FIX: Record<FixField, string> = { start_min: "Prise en charge", end_min: "Fin de tournée", pause_min: "Pause" };
export const fixText = (x: HelperDay["fixes"][number]) => {
  const v = (n: number) => (x.f === "pause_min" ? (n ? `${n} min` : "aucune") : fmtDur(n));
  return `${FIX[x.f]} : ${v(x.from)} remplacé par ${v(x.to)}${x.by ? ` (${x.by})` : ""}`;
};
/** Première semaine à signer. Avant, tout est validé d'office (helper_sign_from dans la base) */
export const SIGN_FROM = "2026-12-28";
export const onPaper = (w: HelperWeek | undefined) => !!w?.signed_at && !w.signature;
export const weekState = (w: HelperWeek | undefined, days: HelperDay[]) =>
  w?.validated_at ? "ok" : w?.ask ? "ask" : w?.signed_at ? "todo" : days.length ? "open" : "none";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Jours en arrière que l'aide peut encore corriger */
export const BACK = 28;

/** Relit ce qui arrive du téléphone. Renvoie un message si c'est refusé. */
export function readEvent(x: unknown, now: number): HelperEvent | string {
  const e = (x || {}) as Record<string, unknown>;
  const at = typeof e.at === "string" ? Date.parse(e.at) : NaN;
  if (typeof e.id !== "string" || !UUID.test(e.id) || !isDate(e.date) || Number.isNaN(at)) return "Saisie illisible.";
  if (at > now + 5 * 60000) return "L'heure de ton téléphone est en avance. Règle-la, puis recommence.";
  const today = paris(now).date;
  if (e.date > today && e.kind !== "sign") return "Cette journée n'est pas encore arrivée.";
  if (e.date < shift(today, -BACK - 7)) return "Cette journée est trop ancienne. Vois avec ton responsable.";
  const base = { id: e.id, at: new Date(at).toISOString(), date: e.date };
  const trip = { driver: str(e.driver, 80), truck: str(e.truck, 80) || null, tour: str(e.tour, 20) || null };
  const live = paris(at).date === e.date;
  switch (e.kind) {
    case "start":
      return !live ? "Saisie illisible." : trip.driver ? { ...base, kind: "start", ...trip } : "Indique ton chauffeur.";
    case "pause":
    case "resume":
      return live ? { ...base, kind: e.kind } : "La journée est passée. Corrige les heures.";
    case "end":
      if (!live) return "La journée est passée. Corrige les heures.";
      return e.pause === undefined ? { ...base, kind: "end" } : int(e.pause, 0, 240) ? { ...base, kind: "end", pause: e.pause as number } : "Pause illisible.";
    case "save": {
      if (!int(e.start_min, 0, 1439) || !int(e.end_min, 1, 1439) || !int(e.pause_min, 0, 600)) return "Indique les deux heures.";
      if (!trip.driver) return "Indique ton chauffeur.";
      const h = { start_min: e.start_min as number, end_min: e.end_min as number, pause_min: e.pause_min as number };
      return checkHours(h, e.date, now) || { ...base, kind: "save", ...trip, ...h };
    }
    case "sign":
      if (mondayOf(e.date) !== e.date || !int(e.total, 0, 10080)) return "Saisie illisible.";
      if (typeof e.signature !== "string" || e.signature.length > 200000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(e.signature)) return "Signature illisible.";
      return { ...base, kind: "sign", total: e.total as number, signature: e.signature };
    default:
      return "Saisie illisible.";
  }
}
/** Champ concerné quand checkHours refuse, pour y montrer le message */
export const badField = (h: Hours) => (h.end_min > h.start_min && h.pause_min >= h.end_min - h.start_min ? "pause" : "end");
export function checkHours(h: Hours, date: string, now: number): string | null {
  if (h.end_min <= h.start_min) return "La fin doit être après le début.";
  if (h.pause_min >= h.end_min - h.start_min) return "La pause est plus longue que la journée.";
  const t = paris(now);
  if (date === t.date && h.end_min > t.min + 5) return "L'heure de fin n'est pas encore arrivée.";
  return null;
}

/** Effet d'un geste sur la journée. Renvoie un message si le geste n'a pas de sens. */
export function applyEvent(d: HelperDay | undefined, e: DayEvent, received = Date.parse(e.at)): HelperDay | string {
  const { min } = paris(e.at);
  const late = received - Date.parse(e.at) > 10 * 60000;
  if (e.kind === "start") {
    if (d) return "Cette journée est déjà commencée.";
    return { date: e.date, start_min: min, end_min: null, pause_min: 0, pause_from: null, driver: e.driver, truck: e.truck, tour: e.tour, manual: false, late, fixes: [] };
  }
  if (e.kind === "save") {
    const trip = { driver: e.driver, truck: e.truck, tour: e.tour };
    const h = { start_min: e.start_min, end_min: e.end_min, pause_min: e.pause_min };
    if (!d) return { date: e.date, ...h, pause_from: null, ...trip, manual: true, late: false, fixes: [] };
    const old = { start_min: d.start_min, end_min: d.end_min, pause_min: d.pause_min };
    const fixes = (Object.keys(FIX) as FixField[]).flatMap((f) => (old[f] != null && old[f] !== h[f] ? [{ f, from: old[f] as number, to: h[f] }] : []));
    // journée jamais terminée avec le bouton : la fin est une saisie à la main
    return { ...d, ...h, pause_from: null, ...trip, manual: d.manual || d.end_min == null, fixes: [...d.fixes, ...fixes] };
  }
  if (!d) return "Cette journée n'est pas commencée.";
  if (d.end_min != null) return "Cette journée est déjà terminée.";
  if (e.kind === "pause") return d.pause_from != null ? "Tu es déjà en pause." : { ...d, pause_from: min, late: d.late || late };
  const paused = d.pause_from == null ? 0 : Math.max(0, min - d.pause_from);
  if (e.kind === "resume") return d.pause_from == null ? "Tu n'es pas en pause." : { ...d, pause_min: d.pause_min + paused, pause_from: null, late: d.late || late };
  const pause_min = d.pause_min + paused + (e.pause || 0);
  if (min <= d.start_min) return "Tu viens de commencer. Attends une minute.";
  if (pause_min >= min - d.start_min) return "La pause est plus longue que la journée.";
  return { ...d, end_min: min, pause_min, pause_from: null, late: d.late || late };
}
