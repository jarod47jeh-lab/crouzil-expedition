/* Ce qu'il y a derrière les chiffres du haut, pour la semaine comme pour une période */
import type { DetailRow, KpiDetail } from "@/components/ui/kpi-detail";
import { dayLong, flagsOf, weekLabel, workOf, type HelperDay, type PauseRule } from "@/lib/domain/aides";
import { fmtDur } from "@/lib/domain/worktime";
import { plural } from "@/lib/utils";

type P = { id: string; name: string; days: HelperDay[] };
/** Ce qui s'ouvre au clic sur une ligne */
export type OpenDay = (person: string, date: string) => Pick<DetailRow, "href" | "onClick">;
const list = (people: P[]) => people.flatMap((p) => p.days.map((d) => ({ p, d }))).sort((a, b) => a.d.date.localeCompare(b.d.date) || a.p.name.localeCompare(b.p.name));
const hours = (d: HelperDay) =>
  [d.end_min == null ? `depuis ${fmtDur(d.start_min)}` : `${fmtDur(d.start_min)} à ${fmtDur(d.end_min)}`, d.pause_min ? `pause ${d.pause_min} min` : "sans pause", d.driver, d.truck, d.tour && `tournée ${d.tour}`].filter(Boolean).join(", ");
const row = (p: P, d: HelperDay, open: OpenDay): DetailRow => ({ id: p.id + d.date, title: dayLong(d.date), sub: `${p.name}, ${hours(d)}`, group: p.name, ...open(p.id, d.date) });

export function hoursDetail(people: P[], open: OpenDay, before?: number): KpiDetail {
  const l = list(people).filter((x) => x.d.end_min != null);
  const all = l.map((x) => workOf(x.d));
  const total = all.reduce((a, b) => a + b, 0);
  return {
    note: "Fin de tournée moins prise en charge et pause. Une journée en cours compte quand elle est terminée.",
    stats: [
      ["Moyenne par jour", fmtDur(Math.round(total / Math.max(1, l.length)))],
      ["Journée la plus longue", fmtDur(Math.max(0, ...all))],
      ...(before == null ? [] : [["Semaine précédente", fmtDur(before)] as [string, string]]),
    ],
    rows: l.map(({ p, d }) => ({ ...row(p, d, open), n: workOf(d), value: fmtDur(workOf(d)) })),
    sum: fmtDur,
    one: "journée terminée",
    many: "journées terminées",
  };
}
export function daysDetail(people: P[], today: string, open: OpenDay): KpiDetail {
  const none = people.filter((p) => !p.days.length).map((p) => p.name);
  return {
    note: none.length ? `Rien de saisi pour ${none.join(", ")}.` : undefined,
    rows: list(people).map(({ p, d }) => ({ ...row(p, d, open), value: d.end_min == null ? undefined : fmtDur(workOf(d)), tag: d.end_min == null ? (d.date < today ? { t: "Fin oubliée", tone: "bad" } : { t: "En tournée", tone: "info" }) : undefined })),
    one: "journée",
  };
}
export function checksDetail(people: P[], today: string, rule: PauseRule, open: OpenDay, asked: DetailRow[] = []): KpiDetail {
  const l = list(people);
  return {
    note: "Ouvrez une journée pour la vérifier et la corriger si besoin.",
    rows: [
      ...l.filter(({ d }) => d.end_min == null && d.date < today).map(({ p, d }): DetailRow => ({ ...row(p, d, open), id: "f" + p.id + d.date, tag: { t: "Fin oubliée", tone: "bad" }, group: "Fin oubliée" })),
      ...asked,
      ...l
        .map((x) => ({ ...x, f: flagsOf(x.d, rule) }))
        .filter((x) => x.f.length)
        .map(({ p, d, f }): DetailRow => ({ ...row(p, d, open), tag: { t: f.join(", "), tone: "warn" }, group: "Pause ou durée", value: fmtDur(workOf(d)) })),
    ],
    one: "point à vérifier",
    many: "points à vérifier",
  };
}
export const weekRow = (p: { id: string; name: string }, monday: string, s: { label: string; tone: NonNullable<DetailRow["tag"]>["tone"] }, days?: HelperDay[]): DetailRow => ({
  id: p.id + monday,
  title: p.name,
  sub: `Semaine ${weekLabel(monday)}${days ? `, ${plural(days.length, "journée")}` : ""}`,
  value: days ? fmtDur(days.reduce((n, d) => n + (d.end_min == null ? 0 : workOf(d)), 0)) : undefined,
  tag: { t: s.label, tone: s.tone },
  group: s.label,
  href: `/aides-chauffeurs?semaine=${monday}&aide=${p.id}`,
});
