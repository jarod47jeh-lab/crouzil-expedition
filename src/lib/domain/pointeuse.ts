/* Relevés de la pointeuse (export Excel de Timy) : lecture du fichier et interprétation. Règles pures, sans dépendance. */
import { mondayOf, shift } from "./aides.ts";
import { fmtDur, fmtSpan, type WorkParams } from "./worktime.ts";

export interface ClockPerson {
  /** Matricule, sans zéros devant */
  badge: string;
  name: string;
  service: string | null;
  /** Heures du contrat par semaine */
  contract: number | null;
}
export type Span = [number | null, number | null];
export interface ClockDay {
  badge: string;
  date: string;
  spans: Span[];
  /** Une heure est suivie d'une étoile dans l'export */
  star: boolean;
  /** Heures pointées et comptabilisées, en centièmes comme dans l'export */
  worked: number | null;
  counted: number | null;
  corr: { code: string; h: number }[];
  balance: number | null;
}
export interface ClockFile {
  people: ClockPerson[];
  days: ClockDay[];
  from: string;
  to: string;
  /** Personnes dont la somme des jours ne retombe pas sur le total du fichier */
  mismatch: string[];
}

export const CODES: Record<string, string> = {
  REPAS: "Repas déduit",
  FERIE: "Férié",
  CP: "Congés payés",
  MAL: "Maladie",
  RC: "Repos compensateur",
  AT: "Accident du travail",
  ABS: "Absence",
  "ABS N.JUSTI": "Absence non justifiée",
  "CP S.SOLDE": "Congé sans solde",
  FOR: "Formation",
};
export const codeLabel = (c: string) => CODES[c] || c;

const text = (v: unknown) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const num = (v: unknown) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = text(v).replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
const dateOf = (s: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(s);
  return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2]}-${m[1]}` : null;
};
const title = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

/** Lit la feuille ligne par ligne. Chaque salarié a son bloc et ses propres colonnes. Lève une erreur lisible si ce n'est pas un relevé. */
export function readClock(rows: unknown[][]): ClockFile {
  const people = new Map<string, ClockPerson>();
  const days = new Map<string, ClockDay>();
  const mismatch: string[] = [];
  let last = "", who: ClockPerson | null = null, head: string[] = [];
  let sum = 0, n = 0;
  rows.forEach((r, line) => {
    const a = text(r[0]);
    const rest = (re: RegExp) => r.map(text).find((c) => re.test(c))?.replace(re, "").trim() || "";
    if (/^Nom\s*:/i.test(a)) {
      last = a.replace(/^Nom\s*:/i, "").trim();
      const badge = rest(/^Matricule\s*:/i).replace(/^0+(?=.)/, "");
      if (!badge) throw new Error(`Ligne ${line + 1} : matricule introuvable.`);
      const c = /\s(\d{2}(?:[.,]\d+)?)\s*H?$/i.exec(last);
      who = { badge, name: title(c ? last.slice(0, c.index) : last), service: null, contract: c ? Number(c[1].replace(",", ".")) : null };
      head = [];
      sum = n = 0;
    } else if (who && /^Pr[ée]nom\s*:/i.test(a)) {
      who.name = `${title(a.replace(/^Pr[ée]nom\s*:/i, "").trim())} ${who.name}`.trim();
      who.service = rest(/^Service\s*:/i) || null;
      people.set(who.badge, who);
    } else if (a === "Jour") head = r.map(text);
    else if (who && head.length && dateOf(a)) {
      const get = (h: string) => r[head.indexOf(h)];
      const has = (h: string) => head.includes(h);
      let star = false;
      const time = (h: string) => {
        const s = has(h) ? text(get(h)) : "";
        if (!s) return null;
        const m = /^(\d{1,2}):(\d{2})\s*(\*?)$/.exec(s);
        if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`Ligne ${line + 1} : heure illisible (${s}).`);
        if (m[3]) star = true;
        return Number(m[1]) * 60 + Number(m[2]);
      };
      const spans: Span[] = [];
      for (let k = 1; k <= 9; k++) {
        const x = time(`Déb${k}`), y = time(`Fin${k}`);
        if (x != null || y != null) spans.push([x, y]);
      }
      const corr = [1, 2, 3].flatMap((k) => {
        const code = has(`Corr ${k}`) ? text(get(`Corr ${k}`)) : "";
        return code ? [{ code, h: num(get(`Durée ${k}`)) ?? 0 }] : [];
      });
      const solde = head.findIndex((h) => /^Solde/.test(h));
      const date = dateOf(a)!;
      const d: ClockDay = { badge: who.badge, date, spans, star, worked: num(get("Hrs pointées")), counted: num(get("Hrs comptabilisées")), corr, balance: solde < 0 ? null : num(r[solde]) };
      sum += d.counted ?? 0;
      n++;
      days.set(who.badge + date, d);
    } else if (who && /^TOTAUX/i.test(a)) {
      const t = num(r[head.indexOf("Hrs comptabilisées")]);
      // chaque jour est arrondi au centième dans l'export
      if (Math.abs((t ?? 0) - sum) > 0.02 + n * 0.005) mismatch.push(who.name);
    }
  });
  const list = [...days.values()].sort((x, y) => x.date.localeCompare(y.date));
  if (!list.length) throw new Error("Ce fichier n'est pas un relevé de pointage Timy.");
  return { people: [...people.values()], days: list, from: list[0].date, to: list[list.length - 1].date, mismatch };
}

export type ClockRule = Pick<WorkParams, "pauseFrom" | "pauseShort" | "pauseLongFrom" | "pauseLong" | "pauseSlice" | "serviceDay" | "restLight" | "overtimeWeek" | "serviceWeekLight">;
export interface Note {
  label: string;
  detail: string;
  level: "bad" | "warn";
}
export interface ReadDay extends ClockDay {
  /** Minutes travaillées, repas déduit */
  work: number;
  /** Pause en minutes : temps entre deux badges, plus repas déduit */
  pause: number;
  notes: Note[];
}

/** Heures remises dans l'ordre quand la journée passe minuit */
const ordered = (spans: Span[]) => {
  let t = -1;
  return spans.map((s) => s.map((x) => (x == null ? null : (t = x < t ? x + 1440 : x))) as Span);
};
const lastOut = (d: ClockDay) => (d.spans.length ? ordered(d.spans)[d.spans.length - 1][1] : null);

export function readDay(d: ClockDay, before: ClockDay | undefined, P: ClockRule): ReadDay {
  const s = ordered(d.spans);
  const meal = d.corr.reduce((n, c) => n + (c.code === "REPAS" ? Math.round(-c.h * 60) : 0), 0);
  const gaps = s.slice(1).reduce((n, x, i) => {
    const g = x[0] != null && s[i][1] != null ? x[0] - s[i][1]! : 0;
    return n + (g >= P.pauseSlice ? g : 0);
  }, 0);
  const work = Math.max(0, Math.round((d.worked ?? 0) * 60) - meal);
  const pause = gaps + meal;
  const notes: Note[] = [];
  if (s.some((x) => x[0] == null || x[1] == null))
    notes.push({ label: "Badge manquant", detail: d.worked ? "Une entrée ou une sortie manque : la durée est à vérifier." : "Une entrée ou une sortie manque : la pointeuse compte 0 h pour cette journée.", level: "bad" });
  if (work > P.serviceDay) notes.push({ label: `Plus de ${fmtSpan(P.serviceDay)}`, detail: `${fmtDur(work)} de travail dans la journée.`, level: "bad" });
  const need = work > P.pauseLongFrom ? P.pauseLong : work >= P.pauseFrom ? P.pauseShort : 0;
  if (pause < need) notes.push({ label: pause ? "Pause trop courte" : "Pause à vérifier", detail: `${fmtDur(work)} de travail, ${pause ? `${fmtSpan(pause)} de pause` : "aucune pause"} dans la pointeuse. Minimum attendu : ${fmtSpan(need)}.`, level: "warn" });
  const out = before && before.date === shift(d.date, -1) ? lastOut(before) : null;
  if (out != null && s[0]?.[0] != null) {
    const rest = s[0][0] + 1440 - out;
    if (rest < P.restLight) notes.push({ label: "Repos court", detail: `${fmtDur(rest)} de repos depuis la veille, minimum ${fmtSpan(P.restLight)}.`, level: "warn" });
  }
  return { ...d, work, pause, notes };
}

export interface ClockWeek {
  monday: string;
  days: ReadDay[];
  work: number;
  /** Heures comptabilisées par la pointeuse, en minutes (congés et fériés compris) */
  counted: number;
  /** Les sept jours sont connus : sinon pas de comparaison au contrat */
  complete: boolean;
  gap: number | null;
  overtime: number | null;
}
export interface ClockRow {
  person: ClockPerson;
  weeks: ClockWeek[];
  /** Totaux du mois demandé seulement */
  present: number;
  work: number;
  counted: number;
  /** Semaines complètes dont le dimanche tombe dans le mois */
  gap: number | null;
  overtime: number;
  balance: number | null;
  toCheck: ReadDay[];
}

/** Premier et dernier jour à lire pour un mois : on prend la première semaine entière */
export const monthRange = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return { from: mondayOf(`${ym}-01`), to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
};

export function readMonth(people: ClockPerson[], all: ClockDay[], ym: string, P: ClockRule): ClockRow[] {
  return people
    .map((person): ClockRow | null => {
      const own = all.filter((d) => d.badge === person.badge).sort((a, b) => a.date.localeCompare(b.date));
      const days = own.map((d, i) => readDay(d, own[i - 1], P));
      const inMonth = days.filter((d) => d.date.startsWith(ym));
      if (!inMonth.length) return null;
      const weeks = [...new Set(days.map((d) => mondayOf(d.date)))].map((monday): ClockWeek => {
        const w = days.filter((d) => mondayOf(d.date) === monday);
        const work = w.reduce((n, d) => n + d.work, 0);
        const counted = Math.round(w.reduce((n, d) => n + (d.counted ?? 0), 0) * 60);
        const complete = w.length === 7;
        return { monday, days: w, work, counted, complete, gap: complete && person.contract != null ? counted - Math.round(person.contract * 60) : null, overtime: complete ? Math.max(0, work - P.overtimeWeek) : null };
      });
      const closed = weeks.filter((w) => shift(w.monday, 6).startsWith(ym));
      return {
        person,
        weeks,
        present: inMonth.filter((d) => d.spans.length).length,
        work: inMonth.reduce((n, d) => n + d.work, 0),
        counted: Math.round(inMonth.reduce((n, d) => n + (d.counted ?? 0), 0) * 60),
        gap: person.contract == null ? null : closed.reduce((n, w) => n + (w.gap ?? 0), 0),
        overtime: closed.reduce((n, w) => n + (w.overtime ?? 0), 0),
        balance: inMonth.reduce<number | null>((b, d) => d.balance ?? b, null),
        toCheck: inMonth.filter((d) => d.notes.length),
      };
    })
    .filter((r): r is ClockRow => !!r)
    .sort((a, b) => a.person.name.localeCompare(b.person.name, "fr"));
}
export const spanText = (d: ClockDay) => d.spans.map(([a, b]) => `${a == null ? "?" : fmtDur(a)} à ${b == null ? "?" : fmtDur(b)}`).join(", ");
export const signed = (m: number) => (m > 0 ? "+" : "") + fmtDur(m);
