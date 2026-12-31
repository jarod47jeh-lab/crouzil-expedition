/* Import des heures des aides-chauffeurs : relit l'onglet « Détail par jour » de l'export Excel, ou le modèle à remplir. */
import { checkHours, isDate, paris, type Hours, type Trip } from "./aides.ts";

export type DayInput = Hours & Trip & { employee: string; date: string };
export interface ImportRow extends DayInput {
  /** Numéro de ligne dans le fichier */
  line: number;
  name: string;
}
export interface ImportFile {
  rows: ImportRow[];
  /** Lignes laissées de côté, et pourquoi */
  errors: { line: number; text: string }[];
}
/** Journée déjà enregistrée, telle que la base la connaît */
export type Known = Trip & { employee_id: string; date: string; start_min: number; end_min: number | null; pause_min: number; version: number };
export type Change = ImportRow & { version: number; before?: Known };

export const COLUMNS = ["Aide-chauffeur", "Date", "N° tournée", "Camion", "Chauffeur", "Prise en charge", "Fin de tournée", "Pause (min)"];
export const MAX_ROWS = 2000;

const text = (v: unknown) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** « Martin Lucas » et « Lucas MARTIN » désignent la même personne */
const nameKey = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");

export function readDate(v: unknown): string | null {
  // Excel compte les jours depuis le 30 décembre 1899
  if (typeof v === "number") return Number.isFinite(v) && v >= 36526 && v < 73051 ? new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10) : null;
  const s = text(v);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
  const d = m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s;
  return isDate(d) ? d : null;
}
/** 5h45, 5:45, 05:45:00, 5 h, ou une heure Excel (fraction de jour) */
export function readTime(v: unknown): number | null {
  if (typeof v === "number") return v >= 0 && v < 1 ? Math.round(v * 1440) : null;
  const m = text(v).match(/^(\d{1,2}) ?(?:h|:) ?(\d{2})?(?::\d{2})?$/i);
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2] || 0);
  return Number(m[2] || 0) < 60 && min < 1440 ? min : null;
}
export function readPause(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : v > 0 && v < 1 ? Math.round(v * 1440) : null;
  const s = text(v);
  if (!s || /^(aucune|sans|non|-|–)$/i.test(s)) return 0;
  const m = s.match(/^(\d{1,3}) ?(min|mn|minutes?)?\.?$/i);
  return m ? Number(m[1]) : readTime(s);
}

/** Cherche la ligne d'en-têtes dans tous les onglets, puis relit chaque journée */
export function readHours(sheets: unknown[][][], people: { id: string; name: string }[], now: number): ImportFile {
  const want = COLUMNS.map(norm);
  let table: unknown[][] | undefined, head = -1, at: number[] = [];
  for (const rows of sheets) {
    head = rows.slice(0, 30).findIndex((r) => {
      const cells = Array.from(r || [], (c) => norm(text(c)));
      at = want.map((w) => cells.indexOf(w));
      // tournée et camion sont facultatifs
      return at.every((i, k) => i >= 0 || k === 2 || k === 3);
    });
    if (head >= 0) {
      table = rows;
      break;
    }
  }
  if (!table) throw new Error(`Colonnes introuvables dans le fichier. Il faut : ${COLUMNS.join(", ")}.`);
  const byName = new Map<string, { id: string; name: string }[]>();
  for (const p of people) byName.set(nameKey(p.name), [...(byName.get(nameKey(p.name)) || []), p]);
  const today = paris(now).date;
  const out: ImportFile = { rows: [], errors: [] };
  const seen = new Map<string, number>();
  table.slice(head + 1).forEach((r, i) => {
    const line = head + 2 + i;
    const [name, date, tour, truck, driver, start, end, pause] = at.map((k) => (k < 0 ? null : r?.[k]));
    // ligne du modèle laissée vide, ou ligne de séparation
    if (!text(start) && !text(end)) return;
    const bad = (t: string) => void out.errors.push({ line, text: t });
    const found = byName.get(nameKey(text(name))) || [];
    if (!text(name)) return bad("Nom de l'aide-chauffeur manquant.");
    if (!found.length) return bad(`« ${text(name)} » n'est pas dans la liste des aides-chauffeurs.`);
    if (found.length > 1) return bad(`Plusieurs personnes s'appellent ${text(name)}.`);
    const d = readDate(date);
    if (!d) return bad(`${found[0].name} : date illisible (${text(date) || "vide"}).`);
    const who = `${found[0].name}, ${d.split("-").reverse().join("/")}`;
    if (d > today) return bad(`${who} : cette journée n'est pas encore arrivée.`);
    if (!text(end)) return bad(`${who} : fin de tournée manquante.`);
    const start_min = readTime(start), end_min = readTime(end), pause_min = readPause(pause);
    if (start_min == null || end_min == null) return bad(`${who} : heure illisible (${text(start_min == null ? start : end) || "vide"}). Écris par exemple 5h45.`);
    if (pause_min == null) return bad(`${who} : pause illisible (${text(pause)}). Écris des minutes, par exemple 30.`);
    if (!text(driver)) return bad(`${who} : chauffeur manquant.`);
    const err = checkHours({ start_min, end_min, pause_min }, d, now);
    if (err) return bad(`${who} : ${err.charAt(0).toLowerCase()}${err.slice(1)}`);
    const key = found[0].id + d;
    if (seen.has(key)) return bad(`${who} : déjà présente à la ligne ${seen.get(key)}.`);
    seen.set(key, line);
    out.rows.push({ line, employee: found[0].id, name: found[0].name, date: d, start_min, end_min, pause_min, driver: text(driver).slice(0, 80), truck: text(truck).slice(0, 80) || null, tour: text(tour).slice(0, 20) || null });
  });
  if (out.rows.length > MAX_ROWS) throw new Error(`Ce fichier est trop gros : ${MAX_ROWS} journées au plus.`);
  return out;
}

/** Compare le fichier à ce qui est déjà enregistré */
export function compareHours(rows: ImportRow[], known: Known[]) {
  const map = new Map(known.map((k) => [k.employee_id + k.date, k]));
  const added: Change[] = [], changed: Change[] = [];
  let same = 0;
  for (const r of rows) {
    const k = map.get(r.employee + r.date);
    if (!k) added.push({ ...r, version: 0 });
    else if ((["start_min", "end_min", "pause_min", "driver", "truck", "tour"] as const).every((f) => (k[f] ?? null) === (r[f] ?? null))) same++;
    else changed.push({ ...r, version: k.version, before: k });
  }
  return { added, changed, same };
}
