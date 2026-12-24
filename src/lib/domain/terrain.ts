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
  me: { id: string; name: string; staff: boolean; admin: boolean };
  minutes: number;
  /** catégorie -> nom de la personne qui la reçoit */
  routes: Partial<Record<FieldCategory, string>>;
  settings: { routes: Partial<Record<FieldCategory, string>>; direction: string[]; urgent_minutes: number } | null;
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

/** Un ticket urgent attend encore une prise en charge */
export const waiting = (r: Pick<FieldReport, "urgent" | "status">) => r.urgent && (r.status === "new" || r.status === "seen");

/** Minutes restantes avant l'alerte à la direction ; null si aucun délai ne court */
export function remaining(r: Pick<FieldReport, "urgent" | "status" | "created_at">, minutes: number, now: number) {
  if (!waiting(r)) return null;
  return Math.ceil(minutes - (now - new Date(r.created_at).getTime()) / 60_000);
}

/** Dépôt : les urgents en attente d'abord, puis du moins avancé au plus avancé, du plus ancien au plus récent */
export function sortDesk(a: FieldReport, b: FieldReport) {
  return Number(waiting(b)) - Number(waiting(a)) || FIELD_STEPS.indexOf(a.status) - FIELD_STEPS.indexOf(b.status) || a.created_at.localeCompare(b.created_at);
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Recherche sans accents ni majuscules ; tous les mots doivent être présents */
export function matches(text: string, q: string) {
  const t = plain(text);
  return plain(q).split(/\s+/).every((w) => t.includes(w));
}
export const reportText = (r: FieldReport) => [r.client_name, r.author_name, r.assignee_name, FIELD_CATEGORIES[r.category], ...r.messages.map((m) => m.body)].join(" ");

export const firstWords = (r: FieldReport) => r.messages.find((m) => m.kind === "msg")?.body || "Photo jointe";
