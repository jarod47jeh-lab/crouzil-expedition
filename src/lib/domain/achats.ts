/* Demandes d'achat : libellés, montants et budget de l'année. */

export type PurchaseKind = "reparation" | "materiel" | "vehicule" | "tenue" | "travaux" | "autre";
export type PurchaseStatus = "draft" | "pending" | "question" | "approved" | "refused" | "ordered" | "done";

export interface Purchase {
  id: string;
  title: string;
  kind: PurchaseKind;
  reason: string;
  urgency: "Bloquant" | "Urgent" | "Normal";
  amount: number | null;
  needed_by: string | null;
  asset_id: string | null;
  repair_id: string | null;
  status: PurchaseStatus;
  submitted_at: string | null;
  submitted_by: string | null;
  submitted_by_name: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  approved_amount: number | null;
  final_amount: number | null;
  closed_on: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string | null;
  deleted_at?: string | null;
}
export interface Quote {
  id: string;
  request_id: string;
  name: string;
  amount: number;
  delay: string | null;
  note: string | null;
  chosen: boolean;
}
export interface PurchaseFile {
  id: string;
  request_id: string;
  quote_id: string | null;
  path: string;
  name: string;
  mime: string | null;
  size: number | null;
  url?: string;
}
export interface PurchaseEvent {
  id: string;
  kind: "msg" | "event";
  author: string | null;
  author_name: string;
  body: string;
  created_at: string;
}

export const PURCHASE_KINDS: Record<PurchaseKind, string> = {
  reparation: "Réparation",
  materiel: "Matériel",
  vehicule: "Véhicule",
  tenue: "Tenues et équipements",
  travaux: "Travaux",
  autre: "Autre",
};
export const PURCHASE_STATUS: Record<PurchaseStatus, { label: string; tone: "ok" | "warn" | "bad" | "info" | "muted" | "brand" | "violet" }> = {
  draft: { label: "Brouillon", tone: "muted" },
  pending: { label: "En attente d'accord", tone: "warn" },
  question: { label: "Précision demandée", tone: "info" },
  approved: { label: "Acceptée", tone: "ok" },
  refused: { label: "Refusée", tone: "bad" },
  ordered: { label: "Commandée", tone: "brand" },
  done: { label: "Réglée", tone: "muted" },
};
/** Modifiable avant l'envoi, ou quand la direction l'a renvoyée (même règle que purchase_editable dans la base) */
export const isEditable = (s: PurchaseStatus) => s === "draft" || s === "question" || s === "refused";
export const isAccepted = (s: PurchaseStatus) => s === "approved" || s === "ordered" || s === "done";
export const isOpen = (s: PurchaseStatus) => s !== "done" && s !== "refused";

/** Le montant à afficher : réglé, sinon accepté, sinon devis retenu, sinon estimé */
export function shownAmount(p: Purchase, quotes: Quote[] = []): number | null {
  const v = p.status === "done" ? p.final_amount : isAccepted(p.status) ? p.approved_amount : isEditable(p.status) ? (quotes.find((q) => q.request_id === p.id && q.chosen)?.amount ?? p.amount) : p.amount;
  return v == null ? null : Number(v);
}

export interface BudgetLine {
  kind: PurchaseKind;
  asked: number;
  accepted: number;
  spent: number;
}
/** Une demande compte dans l'année de son envoi, de son accord et de son règlement (heure de Paris). */
export const yearOf = (d: string | null) => (d ? Number(d.length === 10 ? d.slice(0, 4) : new Date(d).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 4)) : null);

export function budget(list: Purchase[], year: number): { lines: BudgetLine[]; total: Omit<BudgetLine, "kind"> } {
  const by = new Map<PurchaseKind, BudgetLine>();
  for (const p of list) {
    const l = by.get(p.kind) || { kind: p.kind, asked: 0, accepted: 0, spent: 0 };
    if (p.status !== "draft" && yearOf(p.submitted_at) === year) l.asked += Number(p.amount) || 0;
    if (isAccepted(p.status) && yearOf(p.decided_at) === year) l.accepted += Number(p.approved_amount) || 0;
    if (p.status === "done" && yearOf(p.closed_on) === year) l.spent += Number(p.final_amount) || 0;
    by.set(p.kind, l);
  }
  const lines = [...by.values()].filter((l) => l.asked || l.accepted || l.spent).sort((a, b) => b.accepted - a.accepted || b.asked - a.asked);
  const sum = (k: "asked" | "accepted" | "spent") => lines.reduce((s, l) => s + l[k], 0);
  return { lines, total: { asked: sum("asked"), accepted: sum("accepted"), spent: sum("spent") } };
}

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
};
export const FILE_ACCEPT = Object.keys(TYPES).map((e) => "." + e).join(",");
export const FILE_MAX = 20 * 1024 * 1024;

/** Type du fichier d'après son nom (les téléphones ne le donnent pas toujours), ou la raison du refus */
export function checkFile(f: { name: string; size: number }): { ext: string; mime: string } | { error: string } {
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  if (!TYPES[ext]) return { error: `« ${f.name} » : format non accepté. Joignez un PDF, une photo, un document Word ou Excel.` };
  if (f.size > FILE_MAX) return { error: `« ${f.name} » dépasse 20 Mo.` };
  if (!f.size) return { error: `« ${f.name} » est vide.` };
  return { ext, mime: TYPES[ext] };
}
