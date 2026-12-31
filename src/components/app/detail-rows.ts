import type { DetailRow } from "@/components/ui/kpi-detail";
import { REPAIR_STATUS } from "@/lib/domain/constants";
import { fmtDate, fmtShort, iso, nextWorkDay, parse } from "@/lib/domain/dates";
import type { DeliveryError, Repair } from "@/lib/types";
import { plural } from "@/lib/utils";

/** Une erreur de livraison dans le détail d'un chiffre */
export const errorRow = (e: DeliveryError, x?: Partial<DetailRow>): DetailRow => ({
  id: e.id,
  title: e.client_name,
  sub: [
    fmtDate(e.date),
    e.error_type,
    [e.qty, e.packaging, e.goods].filter(Boolean).join(" "),
    e.picker && `préparé par ${e.picker}`,
    e.driver && `livré par ${e.driver}`,
    e.comment,
  ].filter(Boolean).join(", "),
  group: e.error_type || "Type non renseigné",
  href: e.client_id ? `/clients/${e.client_id}` : undefined,
  ...x,
});

/** Une demande de réparation dans le détail d'un chiffre */
export const repairRow = (r: Repair, x?: Partial<DetailRow>): DetailRow => ({
  id: r.id,
  title: r.label,
  sub: [`Constaté le ${fmtDate(r.observed_on)}`, r.category, r.description].filter(Boolean).join(", "),
  tag: r.immobilized ? { t: "Immobilisé", tone: "bad" } : r.urgency !== "Normal" ? { t: r.urgency, tone: r.urgency === "Bloquant" ? "bad" : "warn" } : undefined,
  group: REPAIR_STATUS[r.status].label,
  href: `/reparations/${r.id}`,
  ...x,
});

/** Jours regroupés en périodes, week-ends et fériés enjambés : « 3 au 7 août » */
export function daySpans(days: string[]) {
  const out: { from: string; to: string; n: number }[] = [];
  for (const d of [...days].sort()) {
    const l = out[out.length - 1];
    if (l && iso(nextWorkDay(parse(l.to))) === d) {
      l.to = d;
      l.n++;
    } else out.push({ from: d, to: d, n: 1 });
  }
  return out;
}
export const spanText = (s: { from: string; to: string }) => (s.from === s.to ? fmtShort(s.from) : `${fmtShort(s.from)} au ${fmtShort(s.to)}`);
export const daysText = (n: number) => plural(n, "jour");
