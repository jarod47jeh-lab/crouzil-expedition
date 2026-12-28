/* Pointeuse interprétée : indicateurs du mois, semaines, journées, et liste à vérifier. */
import { dayName, weekLabel } from "@/lib/domain/aides";
import { fmtDate } from "@/lib/domain/dates";
import { codeLabel, spanText, type ClockRow } from "@/lib/domain/pointeuse";
import { fmtDur } from "@/lib/domain/worktime";
import type { Cell, Sheet } from "./workbook";

/** Heures en centièmes, comme les attend la paie : 7h45 -> 7,75 */
const dec = (m: number) => Math.round((m / 60) * 100) / 100;

export function buildClockWorkbook(rows: ClockRow[], month: string): Sheet[] {
  const head: Cell[][] = [
    ["Pointeuse, " + month],
    ["Heures en centièmes. Travail : heures pointées, repas déduit. Écart et heures sup : semaines complètes qui se terminent dans le mois."],
    [],
    ["Matricule", "Nom", "Service", "Contrat (h)", "Jours pointés", "Travail", "Comptabilisées par la pointeuse", "Écart au contrat", "Heures sup indicatives", "Solde Timy", "Badges manquants", "Autres points à vérifier"],
    ...rows.map((r): Cell[] => {
      const lost = r.toCheck.flatMap((d) => d.notes).filter((n) => n.label === "Badge manquant").length;
      return [r.person.badge, r.person.name, r.person.service, r.person.contract, r.present, dec(r.work), dec(r.counted), r.gap == null ? null : dec(r.gap), dec(r.overtime), r.balance, lost, r.toCheck.flatMap((d) => d.notes).length - lost];
    }),
  ];
  const weeks: Cell[][] = [
    ["Matricule", "Nom", "Semaine", "Complète", "Travail", "Comptabilisées", "Contrat (h)", "Écart au contrat", "Heures sup indicatives"],
    ...rows.flatMap((r) => r.weeks.map((w): Cell[] => [r.person.badge, r.person.name, weekLabel(w.monday, 6), w.complete ? "oui" : "non", dec(w.work), dec(w.counted), r.person.contract, w.gap == null ? null : dec(w.gap), w.overtime == null ? null : dec(w.overtime)])),
  ];
  const days: Cell[][] = [
    ["Matricule", "Nom", "Jour", "Date", "Badges", "Heures pointées", "Pause (min)", "Travail", "Comptabilisées", "Corrections Timy", "À vérifier"],
    ...rows.flatMap((r) =>
      r.weeks
        .flatMap((w) => w.days)
        .filter((d) => d.spans.length || d.corr.length)
        .map((d): Cell[] => [r.person.badge, r.person.name, dayName(d.date), fmtDate(d.date), spanText(d), d.worked, d.pause, dec(d.work), d.counted, d.corr.map((c) => `${codeLabel(c.code)} ${String(c.h).replace(".", ",")}`).join(" ; "), d.notes.map((n) => n.label).join(", ")]),
    ),
  ];
  const check: Cell[][] = [
    ["Nom", "Jour", "Date", "Badges", "Durée", "Point à vérifier", "Détail"],
    ...rows.flatMap((r) => r.toCheck.flatMap((d) => d.notes.map((n): Cell[] => [r.person.name, dayName(d.date), fmtDate(d.date), spanText(d), fmtDur(d.work), n.label, n.detail]))),
  ];
  return [
    { name: "Indicateurs", rows: head, widths: [11, 26, 14, 12, 13, 10, 30, 17, 22, 11, 17, 22] },
    { name: "Par semaine", rows: weeks, freeze: 1 },
    { name: "Détail par jour", rows: days, freeze: 1 },
    { name: "À vérifier", rows: check, freeze: 1 },
  ];
}
