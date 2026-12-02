/* Export « Erreurs de livraison » : indicateurs de la période, mois, semaines, répartitions,
   détail des erreurs (avec coût estimé et justification) et BL par jour. */
import { JUSTIF_CONCLUSIONS } from "@/lib/domain/constants";
import { COST, IMPUTABLE_TARGET, errorCost, isImputable, rangeKpi } from "@/lib/domain/quarter";
import type { DeliveryError, Justification } from "@/lib/types";
import type { Cell, Sheet } from "./workbook";

const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export interface ErrorsExportData {
  errors: DeliveryError[];
  volumes: Record<string, number>;
  justifs: Justification[];
  from: string;
  to: string;
  label: string;
  /** Objectif de conformité des réglages, en % */
  target: number;
}

export function buildErrorsWorkbook({ errors, volumes, justifs, from, to, label, target }: ErrorsExportData): Sheet[] {
  const k = rangeKpi(errors, volumes, from, to);
  const conf = (r: number | null) => (r == null ? null : Math.round((100 - r / 10) * 100) / 100);
  const inRange = errors.filter((e) => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const jOf = new Map(justifs.map((j) => [j.error_id, j]));

  const indicators: Cell[][] = [
    ["Erreurs de livraison", label],
    ["Exporté le", fr(new Date().toISOString().slice(0, 10))],
    [],
    ["Indicateur", "Valeur", "Précision"],
    ["Période du taux", k.window ? `${fr(k.window.from)} au ${fr(k.window.to)}` : "BL non renseignés", "Du premier BL connu à la dernière erreur saisie"],
    ["BL livrés", k.bl, null],
    ["Erreurs dans le taux", k.errors, null],
    ["dont erreur de commande client", k.client, null],
    ["dont cause inconnue", k.unknown, null],
    ["Erreurs imputables", k.imputables, "Hors commande client et inconnu"],
    ["Taux global (pour 1000 BL)", k.rateGlobal, "‰"],
    ["Taux imputable (pour 1000 BL)", k.rateImputable, "‰"],
    ["Objectif imputable proposé (pour 1000 BL)", IMPUTABLE_TARGET, "‰"],
    ["Conformité globale", conf(k.rateGlobal), `% · objectif ${target} %`],
    ["Erreurs hors taux", k.outside, "Sur la période, mais hors des jours où les BL sont connus"],
    ["Erreurs sur la période (toutes)", inRange.length, null],
    ["Justifications recueillies", inRange.filter((e) => jOf.has(e.id)).length, `sur ${inRange.length}`],
    ["Coût estimé (€)", k.cost, "Estimation indicative, pour donner une photographie chiffrée (pas un coût comptable)"],
    [],
    ["Limites"],
    ...k.limits.map((l) => [l]),
    [],
    ["Hypothèses de coût"],
    ["Coût horaire chargé (€)", COST.hourly],
    ["Livraison complémentaire (€)", COST.extraDelivery, COST.extraDeliveryTypes.join(", ")],
    ...Object.entries(COST.minutes).map(([t, m]) => [`Temps de traitement : ${t} (min)`, m]),
    ...Object.entries(COST.unitValue).map(([t, v]) => [`Valeur unitaire : ${t} (€)`, v]),
    [`Valeur unitaire : autre conditionnement (€)`, COST.defaultUnitValue],
    ...Object.entries(COST.lossRate).map(([t, v]) => [`Part de marchandise perdue : ${t}`, v]),
  ];

  // Mois de la période
  const months: Cell[][] = [["Mois", "BL", "Erreurs", "Imputables", "Taux global (‰)", "Taux imputable (‰)", "Conformité (%)", "Coût estimé (€)"]];
  for (let d = new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, 1); ; d.setMonth(d.getMonth() + 1)) {
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (`${m}-01` > to) break;
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const a = `${m}-01` < from ? from : `${m}-01`;
    const b = `${m}-${last}` > to ? to : `${m}-${last}`;
    const x = rangeKpi(errors, volumes, a, b, k.window);
    if (!x.errors && !x.bl) continue;
    months.push([`${MOIS[d.getMonth()]} ${d.getFullYear()}`, x.bl, x.errors, x.imputables, x.rateGlobal, x.rateImputable, conf(x.rateGlobal), x.cost]);
  }

  const weeks: Cell[][] = [["Semaine du", "BL", "Erreurs", "Imputables", "Taux global (‰)", "Taux imputable (‰)"], ...k.weeks.map((w) => [fr(w.week), w.bl, w.errors, w.imputables, w.rateGlobal, w.rateImputable])];

  const share = (v: number) => (k.errors ? Math.round((v / k.errors) * 1000) / 10 : 0);
  const rank = (title: string, rows: { k: string; v: number }[]): Sheet => ({ name: title, rows: [[title, "Erreurs", "Part (%)"], ...rows.map((r) => [r.k, r.v, share(r.v)])], freeze: 1 });

  const detail: Cell[][] = [
    ["Date", "Client", "Tournée", "Type d'erreur", "Origine", "Préparateur", "Chauffeur", "Autre responsable", "Marchandise", "Conditionnement", "Quantité", "Imputable", "Dans le taux", "Coût estimé (€)", "Justification", "Commentaire"],
    ...inRange.map((e) => {
      const j = jOf.get(e.id);
      const inW = !!k.window && e.date >= k.window.from && e.date <= k.window.to;
      return [
        fr(e.date), e.client_name, e.route, e.error_type, e.origin, e.picker, e.driver, e.other_resp, e.goods, e.packaging, e.qty == null ? null : Number(e.qty),
        isImputable(e) ? "Oui" : "Non", inW ? "Oui" : "Non", Math.round(errorCost(e) * 100) / 100,
        j ? JUSTIF_CONCLUSIONS[j.conclusion || ""]?.label || "À instruire" : "À recueillir", e.comment,
      ];
    }),
  ];

  const days = Object.keys(volumes).filter((d) => d >= from && d <= to && volumes[d] > 0).sort();
  const perDay = new Map<string, number>();
  inRange.forEach((e) => perDay.set(e.date, (perDay.get(e.date) || 0) + 1));
  const bl: Cell[][] = [["Date", "BL", "Erreurs", "Dans le taux"], ...days.map((d) => [fr(d), volumes[d], perDay.get(d) || 0, k.window && d >= k.window.from && d <= k.window.to ? "Oui" : "Non"])];

  return [
    { name: "Indicateurs", rows: indicators, widths: [44, 22, 50] },
    { name: "Par mois", rows: months, freeze: 1 },
    { name: "Par semaine", rows: weeks, freeze: 1 },
    rank("Types d'erreurs", k.by.type),
    rank("Origines", k.by.origin),
    rank("Préparateurs", k.by.picker),
    rank("Chauffeurs", k.by.driver),
    rank("Clients", k.by.client),
    rank("Tournées", k.by.route),
    { name: "Coût par type", rows: [["Type d'erreur", "Coût estimé (€)"], ...k.costByType.map((r) => [r.k, r.v])], freeze: 1 },
    { name: "Détail des erreurs", rows: detail, freeze: 1 },
    { name: "BL par jour", rows: bl, freeze: 1 },
  ];
}
