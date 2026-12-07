import type { DeliveryError, ErrorResponsible, PersonRole, RespRole } from "@/lib/types";
import { isDriverOrigin, isPickerOrigin } from "./constants";

/** Clé stable d'une ligne du fichier Excel, pour réimporter sans créer de doublons. */
export function errorKeys(rows: { date: string; client_name: string; error_type: string; goods: string; qty: number | string; picker: string; driver: string; other_resp: string; comment: string }[]) {
  const seen: Record<string, number> = {};
  return rows.map((r) => {
    const s = [r.date, r.client_name, r.error_type, r.goods, r.qty, r.picker, r.driver, r.other_resp, (r.comment || "").slice(0, 60)].join("|");
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    const b = `${r.date}_${(h >>> 0).toString(36)}`;
    seen[b] = (seen[b] || 0) + 1;
    return seen[b] > 1 ? `${b}-${seen[b]}` : b;
  });
}

export type Scope = "global" | "prep" | "liv";
export const scopeOf = (e: Pick<DeliveryError, "origin">): Scope[] => ["global", ...(isPickerOrigin(e.origin) ? (["prep"] as Scope[]) : []), ...(isDriverOrigin(e.origin) ? (["liv"] as Scope[]) : [])];

/** Taux de conformité sur les jours où le nombre de livraisons est connu. */
export function conformity(errors: DeliveryError[], volumes: Record<string, number>, inPeriod: (d: string) => boolean) {
  const days = Object.keys(volumes).filter((d) => volumes[d] > 0 && inPeriod(d));
  const deliveries = days.reduce((s, d) => s + volumes[d], 0);
  if (!deliveries) return null;
  const set = new Set(days);
  const e = errors.filter((x) => set.has(x.date));
  const rate = (n: number) => 100 - (n / deliveries) * 100;
  return {
    deliveries,
    days: days.length,
    global: rate(e.length),
    prep: rate(e.filter((x) => isPickerOrigin(x.origin)).length),
    liv: rate(e.filter((x) => isDriverOrigin(x.origin)).length),
    errors: e.length,
  };
}

export const originGroup = (o?: string | null) => (isPickerOrigin(o) ? "Préparation" : isDriverOrigin(o) ? "Livraison" : !o || o === "Inconnu" ? "Inconnu" : "Autre");

// ---------------------------------------------------------------- personnes responsables

/** Rôle de la personne dans l'erreur, dans l'ordre d'affichage */
export const RESP_ROLES: Record<RespRole, { label: string; plural: string; color: string }> = {
  preparateur: { label: "Préparateur", plural: "Préparateurs", color: "#6B4FC8" },
  chauffeur: { label: "Chauffeur", plural: "Chauffeurs", color: "#2F6FDE" },
  televendeur: { label: "Télévendeur", plural: "Télévendeurs", color: "#E8590C" },
  commercial: { label: "Commercial", plural: "Commerciaux", color: "#C26A00" },
  service_commande: { label: "Service Commande", plural: "Service Commande", color: "#1F8A43" },
  client: { label: "Client", plural: "Clients", color: "#9A9093" },
  autre: { label: "Autre", plural: "Autres", color: "#6F6560" },
};
export const RESP_ROLE_KEYS = Object.keys(RESP_ROLES) as RespRole[];
/** Rôles tenus par un intervenant du répertoire (les autres viennent des Collaborateurs) */
export const PERSON_ROLES: PersonRole[] = ["televendeur", "commercial", "service_commande", "client", "autre"];

/** Rôle proposé par défaut selon l'origine choisie */
export const roleOfOrigin = (o?: string | null): RespRole =>
  /pr[ée]parateur|plan de chargement|d[ée]pose palette|film/i.test(o || "")
    ? "preparateur"
    : /livreur/i.test(o || "")
      ? "chauffeur"
      : /t[ée]l[ée]vend/i.test(o || "")
        ? "televendeur"
        : /commercial/i.test(o || "")
          ? "commercial"
          : /web|sms|papier|commande client/i.test(o || "")
            ? "client"
            : "autre";

/** Clé d'une personne : collaborateur, intervenant, ou nom libre normalisé */
export const personKey = (r: Pick<ErrorResponsible, "employee_id" | "person_id" | "name" | "role">) =>
  r.employee_id ? `e:${r.employee_id}` : r.person_id ? `p:${r.person_id}` : `n:${r.role}:${r.name.trim().toLowerCase()}`;

export interface PersonStat {
  key: string;
  name: string;
  roles: RespRole[];
  employeeId: string | null;
  personId: string | null;
  errors: number;
  /** nombre d'erreurs par type */
  byType: Record<string, number>;
  last: string;
}

/** Classement de toutes les personnes responsables sur un ensemble d'erreurs (une erreur compte une fois par personne) */
export function peopleRanking(errors: Pick<DeliveryError, "id" | "date" | "error_type">[], resp: ErrorResponsible[]): PersonStat[] {
  const byErr = new Map(errors.map((e) => [e.id, e]));
  const m = new Map<string, PersonStat & { ids: Set<string> }>();
  for (const r of resp) {
    const e = byErr.get(r.error_id);
    if (!e) continue;
    const k = personKey(r);
    const s = m.get(k) || { key: k, name: r.name, roles: [], employeeId: r.employee_id, personId: r.person_id, errors: 0, byType: {}, last: "", ids: new Set<string>() };
    if (!s.roles.includes(r.role)) s.roles.push(r.role);
    if (!s.ids.has(e.id)) {
      s.ids.add(e.id);
      s.errors++;
      const t = e.error_type || "Non précisé";
      s.byType[t] = (s.byType[t] || 0) + 1;
      if (e.date > s.last) s.last = e.date;
    }
    m.set(k, s);
  }
  return [...m.values()].map(({ ids: _ids, ...s }) => (void _ids, s)).sort((a, b) => b.errors - a.errors || a.name.localeCompare(b.name));
}
