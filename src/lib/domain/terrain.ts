/* Remontées terrain : types et règles d'affichage (aucun accès aux données ici). */
export type FieldCategory = "cmd" | "stk" | "con" | "cli" | "aut";
export type FieldStatus = "new" | "seen" | "doing" | "done";

export const FIELD_CATEGORIES: Record<FieldCategory, string> = {
  cmd: "Erreur commande",
  stk: "Stock",
  con: "Concurrence",
  cli: "Mise à jour client",
  aut: "Autre remarque",
};
export const FIELD_CATEGORY_KEYS = Object.keys(FIELD_CATEGORIES) as FieldCategory[];
export const FIELD_STATUS: Record<FieldStatus, string> = { new: "Envoyé", seen: "Vu", doing: "En cours", done: "Résolu" };
export const FIELD_STEPS = Object.keys(FIELD_STATUS) as FieldStatus[];
export const INFO_KINDS = ["Rupture", "Retard de tournée", "Information"] as const;

export interface FieldMessage {
  id: string;
  kind: "msg" | "event";
  author: string | null;
  author_name: string;
  body: string;
  created_at: string;
}
export interface FieldReport {
  id: string;
  category: FieldCategory;
  client_name: string;
  urgent: boolean;
  status: FieldStatus;
  author: string | null;
  author_name: string;
  assignee: string | null;
  assignee_name: string | null;
  written_at: string;
  created_at: string;
  escalated_at: string | null;
  /** Prochaine livraison du client, AAAA-MM-JJ */
  deliver_on: string | null;
  messages: FieldMessage[];
  /** Adresses temporaires des photos */
  photos: string[];
}
export interface FieldInfo {
  id: string;
  kind: string;
  body: string;
  author_name: string;
  created_at: string;
  sent: number;
  read: number;
}
export interface FieldNotification {
  id: number;
  report_id: string | null;
  broadcast_id: string | null;
  title: string;
  body: string;
  created_at: string;
  read: boolean;
}
export interface FieldFeed {
  now: string;
  me: { id: string; name: string; staff: boolean; admin: boolean; manager: boolean };
  minutes: number;
  /** catégorie -> nom de la personne qui la reçoit */
  routes: Partial<Record<FieldCategory, string>>;
  settings: { routes: Partial<Record<FieldCategory, string>>; direction: string[]; urgent_minutes: number; managers: string[] } | null;
  staff: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  reports: FieldReport[];
  infos: FieldInfo[];
  notifications: FieldNotification[];
}

const PARIS = "Europe/Paris";
const day = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: PARIS });
const DAY = 86_400_000;

/** « 8 h 50 », « hier 8 h 50 » ou « lun. 21 déc. », toujours à l'heure de Paris */
export function when(s: string, now: number) {
  const d = new Date(s);
  const t = d.toLocaleTimeString("fr-FR", { hour: "numeric", minute: "2-digit", timeZone: PARIS }).replace(/^0(\d)/, "$1").replace(":", " h ");
  if (day(d) === day(new Date(now))) return t;
  if (day(d) === day(new Date(now - DAY))) return `hier ${t}`;
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: PARIS });
}

/** « 45 min », « 4 h » ou « 1 h 30 » */
export const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, "0")}` : ""}`);

/** Date de Paris, AAAA-MM-JJ, décalée de n jours */
export const parisDay = (now: number, n = 0) => {
  const d = new Date(day(new Date(now)) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const shortDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const HOLIDAYS = ["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25"];
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
/** Jour férié ; même calcul que field_day_off dans la base */
function holiday(d: string) {
  if (HOLIDAYS.includes(d.slice(5))) return true;
  const y = Number(d.slice(0, 4)), q = Math.floor;
  const a = y % 19, b = q(y / 100), c = y % 100;
  const h = (19 * a + b - q(b / 4) - q((b - q((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * q(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * q((a + 11 * h + 22 * l) / 451) + 114;
  const easter = new Date(Date.UTC(y, q(n / 31) - 1, (n % 31) + 1)).toISOString().slice(0, 10);
  return [1, 39, 50].some((k) => shift(easter, k) === d);
}
const weekday = (d: string) => new Date(d + "T12:00:00Z").getUTCDay();
/** Dernier jour travaillé avant la livraison : le rappel part ce jour-là */
export function eve(d: string) {
  let v = shift(d, -1);
  while (weekday(v) % 6 === 0 || holiday(v)) v = shift(v, -1);
  return v;
}
/** Les prochains jours de livraison proposés, sans les dimanches ni les jours fériés */
export const nextDays = (now: number, n = 5) =>
  Array.from({ length: n + 4 }, (_, i) => parisDay(now, i + 1))
    .filter((d) => weekday(d) !== 0 && !holiday(d))
    .slice(0, n);
/** Jours avant la livraison du client ; null si la date est inconnue ou la remontée résolue */
export const daysLeft = (r: Pick<FieldReport, "deliver_on" | "status">, now: number) =>
  r.deliver_on && r.status !== "done" ? Math.round((Date.parse(r.deliver_on) - Date.parse(parisDay(now))) / DAY) : null;
/** Plus aucun jour travaillé avant la livraison, ou livraison déjà passée */
export const deliverySoon = (r: Pick<FieldReport, "deliver_on" | "status">, now: number) => !!r.deliver_on && r.status !== "done" && eve(r.deliver_on) <= parisDay(now);

/** Un ticket urgent attend encore une prise en charge */
export const waiting = (r: Pick<FieldReport, "urgent" | "status">) => r.urgent && (r.status === "new" || r.status === "seen");

/** Minutes restantes avant l'alerte à la direction ; null si aucun délai ne court */
export function remaining(r: Pick<FieldReport, "urgent" | "status" | "created_at">, minutes: number, now: number) {
  if (!waiting(r)) return null;
  return Math.ceil(minutes - (now - new Date(r.created_at).getTime()) / 60_000);
}

/** Dépôt : les urgents en attente d'abord, puis les livraisons proches, puis du moins avancé au plus avancé, du plus ancien au plus récent */
export const sortDesk = (now: number) => (a: FieldReport, b: FieldReport) =>
  Number(waiting(b)) - Number(waiting(a)) || Number(deliverySoon(b, now)) - Number(deliverySoon(a, now)) || FIELD_STEPS.indexOf(a.status) - FIELD_STEPS.indexOf(b.status) || a.created_at.localeCompare(b.created_at);

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Recherche sans accents ni majuscules ; tous les mots doivent être présents */
export function matches(text: string, q: string) {
  const t = plain(text);
  return plain(q).split(/\s+/).every((w) => t.includes(w));
}
export const reportText = (r: FieldReport) => [r.client_name, r.author_name, r.assignee_name, FIELD_CATEGORIES[r.category], ...r.messages.map((m) => m.body)].join(" ");

export const firstWords = (r: FieldReport) => r.messages.find((m) => m.kind === "msg")?.body || "Photo jointe";
