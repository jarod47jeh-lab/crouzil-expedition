/* Heures des aides-chauffeurs : classeur de la semaine, et fiche PDF qui reprend la feuille papier. */
import { dayName, fixText, flagsOf, mondayOf, onPaper, rangeLabel, shift, weekLabel, weekState, workOf, type HelperDay, type HelperWeek, type PauseRule } from "@/lib/domain/aides";
import { COLUMNS } from "@/lib/domain/aides-import";
import { fmtDate } from "@/lib/domain/dates";
import { fmtDur } from "@/lib/domain/worktime";
import type { Cell, Sheet } from "./workbook";

interface Row {
  name: string;
  days: HelperDay[];
  week?: HelperWeek;
}
const LABEL = { ok: "Validée", ask: "Correction demandée", todo: "Signée, à valider", open: "Pas encore signée", none: "Rien de saisi" };
/** Heures en centièmes, comme les attend la paie : 7h45 -> 7,75 */
const dec = (m: number) => Math.round((m / 60) * 100) / 100;
const day = (iso: string) => fmtDate(iso);
const local = (at: string) => new Date(at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
const total = (d: HelperDay[]) => d.reduce((n, x) => n + (x.end_min == null ? 0 : workOf(x)), 0);

export function buildHelpersWorkbook(people: Row[], monday: string, rule: PauseRule): Sheet[] {
  const all = people.flatMap((p) => p.days);
  const head: Cell[][] = [
    ["Heures des aides-chauffeurs"],
    ["Semaine", weekLabel(monday, 6)],
    [],
    ["Aide-chauffeur", "Jours travaillés", "Heures (h et min)", "Heures (centièmes)", "Pauses (min)", "Journées non terminées", "Journées corrigées ou saisies à la main", "État", "Signée le", "Validée le", "Validée par"],
    ...people.map((p): Cell[] => [
      p.name,
      p.days.length,
      fmtDur(total(p.days)),
      dec(total(p.days)),
      p.days.reduce((n, d) => n + d.pause_min, 0),
      p.days.filter((d) => d.end_min == null).length,
      p.days.filter((d) => d.manual || d.fixes.length).length,
      LABEL[weekState(p.week, p.days)],
      p.week?.signed_at ? local(p.week.signed_at) + (onPaper(p.week) ? " (papier)" : "") : "",
      p.week?.validated_at ? local(p.week.validated_at) : "",
      p.week?.validated_by_name,
    ]),
    ["TOTAL", all.length, fmtDur(total(all)), dec(total(all))],
  ];
  return [{ name: "Indicateurs", rows: head, widths: [26, 16, 18, 18, 13, 22, 38, 20, 20, 12, 22] }, detail(people, rule)];
}

function detail(people: Row[], rule: PauseRule): Sheet {
  const rows: Cell[][] = [
    ["Aide-chauffeur", "Jour", "Date", "N° tournée", "Camion", "Chauffeur", "Prise en charge", "Fin de tournée", "Pause (min)", "Heures (h et min)", "Heures (centièmes)", "À vérifier", "Corrections"],
    ...people.flatMap((p) =>
      p.days.map((d): Cell[] => [
        p.name,
        dayName(d.date),
        day(d.date),
        d.tour,
        d.truck,
        d.driver,
        fmtDur(d.start_min),
        d.end_min == null ? "" : fmtDur(d.end_min),
        d.pause_min,
        d.end_min == null ? "" : fmtDur(workOf(d)),
        d.end_min == null ? null : dec(workOf(d)),
        d.end_min == null ? "Journée non terminée" : flagsOf(d, rule).join(", "),
        [d.added_by ? `Ajoutée par ${d.added_by}` : d.manual ? "Saisie à la main" : "", ...d.fixes.map(fixText)].filter(Boolean).join(" ; "),
      ]),
    ),
  ];
  return { name: "Détail par jour", rows, freeze: 1 };
}

/** Classeur d'une période libre : totaux par aide, puis chaque journée */
export function buildPeriodWorkbook(people: { name: string; days: HelperDay[]; weeks: HelperWeek[] }[], from: string, to: string, rule: PauseRule): Sheet[] {
  const all = people.flatMap((p) => p.days);
  const head: Cell[][] = [
    ["Heures des aides-chauffeurs"],
    ["Période", rangeLabel(from, to)],
    [],
    ["Aide-chauffeur", "Jours travaillés", "Heures (h et min)", "Heures (centièmes)", "Pauses (min)", "Journées non terminées", "Semaines travaillées", "Semaines validées"],
    ...people.map((p): Cell[] => {
      const weeks = new Set(p.days.map((d) => mondayOf(d.date)));
      return [p.name, p.days.length, fmtDur(total(p.days)), dec(total(p.days)), p.days.reduce((n, d) => n + d.pause_min, 0), p.days.filter((d) => d.end_min == null).length, weeks.size, p.weeks.filter((w) => w.validated_at && weeks.has(w.monday)).length];
    }),
    ["TOTAL", all.length, fmtDur(total(all)), dec(total(all))],
  ];
  return [{ name: "Indicateurs", rows: head, widths: [26, 16, 18, 18, 13, 22, 20, 18] }, detail(people, rule)];
}

/** Modèle d'import : une ligne par aide et par jour, il ne reste que les heures à remplir */
export function buildHoursTemplate(people: { name: string }[], monday: string): Sheet[] {
  const days = Array.from({ length: 5 }, (_, i) => shift(monday, i));
  return [
    { name: "Détail par jour", rows: [["Jour", ...COLUMNS], ...people.flatMap((p) => days.map((x): Cell[] => [dayName(x), p.name, day(x), "", "", "", "", "", ""]))], widths: [12, 26, 12, 12, 16, 22, 16, 16, 12], freeze: 1 },
    { name: "Mode d'emploi", rows: [["Une ligne par aide-chauffeur et par jour. Une ligne sans heures est ignorée."], ["Heures : 5h45 ou 5:45. Pause : en minutes, 0 s'il n'y en a pas."], ["Le chauffeur est obligatoire. Le camion et le n° de tournée sont facultatifs."]], widths: [90] },
  ];
}

type RGB = [number, number, number];
const BRAND: RGB = [206, 0, 19], INK: RGB = [35, 29, 26], MUTED: RGB = [113, 102, 95], LINE: RGB = [227, 218, 209], SOFT: RGB = [246, 242, 237];

export async function buildHelperPdf(p: Row, monday: string, last: number) {
  const { jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12;
  const put = (s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: RGB; width?: number } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(o.size ?? 10);
    doc.setTextColor(...(o.color ?? INK));
    doc.text(o.width ? doc.splitTextToSize(s, o.width) : s, x, y);
  };
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 3, "F");
  put("CROUZIL BOISSONS · ESPACE EXPÉDITION", M, 10, { size: 8, bold: true, color: BRAND });
  put("Fiche de présence hebdomadaire, aide-chauffeur en tournée", M, 20, { size: 15, bold: true });
  put(p.name, M, 29, { size: 12, bold: true });
  put(`Semaine ${weekLabel(monday, last)}`, M, 35, { color: MUTED });

  const body = Array.from({ length: last + 1 }, (_, i) => shift(monday, i)).map((x) => {
    const d = p.days.find((y) => y.date === x);
    const done = d?.end_min != null;
    return [dayName(x), day(x), d?.tour ?? "", d?.truck ?? "", d?.driver ?? "", d ? fmtDur(d.start_min) : "", done ? fmtDur(d!.end_min!) : "", done ? (d!.pause_min ? `${d!.pause_min} min` : "aucune") : "", done ? fmtDur(workOf(d!)) : d ? "non terminée" : ""];
  });
  autoTable(doc, {
    theme: "grid",
    startY: 41,
    margin: { left: M, right: M },
    styles: { font: "helvetica", fontSize: 9.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.2 },
    headStyles: { fillColor: INK, textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: SOFT, textColor: INK, fontStyle: "bold" },
    head: [["Jour", "Date", "N° tournée", "Camion", "Chauffeur titulaire", "Prise en charge", "Fin de tournée", "Pause", "Heures"]],
    body,
    foot: [[{ content: "Total de la semaine, pauses déduites", colSpan: 8 }, fmtDur(total(p.days))]],
  });
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  const fixes = p.days.flatMap((d) => [...(d.manual ? [`${dayName(d.date)} : saisie à la main`] : []), ...d.fixes.map((f) => `${dayName(d.date)} : ${fixText(f)}`)]);
  if (fixes.length) {
    // 6 lignes au plus : la fiche tient sur une page, le détail complet est dans l'export Excel
    const text = doc.splitTextToSize("Corrections : " + fixes.join(" ; "), W - 2 * M).slice(0, 6) as string[];
    put(text.join("\n"), M, y, { size: 8.5, color: MUTED });
    y += text.length * 4 + 3;
  }
  put("Je soussigné(e), aide-chauffeur nommé(e) ci-dessus, atteste avoir été présent(e) sur les tournées mentionnées dans le tableau ci-dessus, aux dates et horaires indiqués, sous la responsabilité du chauffeur titulaire de chaque tournée.", M, y, { size: 9, width: W - 2 * M });
  y = Math.min(y + 13, H - 50);
  const half = (W - 2 * M - 8) / 2, x2 = M + half + 8;
  doc.setDrawColor(...LINE);
  doc.roundedRect(M, y, half, 38, 2, 2);
  doc.roundedRect(x2, y, half, 38, 2, 2);
  put("L'aide-chauffeur", M + 4, y + 7, { bold: true });
  put("Responsable d'expédition", x2 + 4, y + 7, { bold: true });
  const w = p.week;
  if (w?.signed_at && w.signature) {
    put(`${p.name}, signé sur téléphone le ${local(w.signed_at)}`, M + 4, y + 13, { size: 9, color: MUTED });
    const im = doc.getImageProperties(w.signature);
    const k = Math.min((half - 8) / im.width, 20 / im.height);
    doc.addImage(w.signature, "PNG", M + 4, y + 15.5, im.width * k, im.height * k);
  } else if (w?.signed_at) put(`${p.name}, signé sur la fiche papier le ${local(w.signed_at)}`, M + 4, y + 13, { size: 9, color: MUTED, width: half - 8 });
  else put("Pas encore signé", M + 4, y + 13, { size: 9, color: MUTED });
  put(w?.validated_at ? `${w.validated_by_name}, validé dans l'Espace Expédition le ${local(w.validated_at)}` : "Pas encore validé", x2 + 4, y + 13, { size: 9, color: MUTED, width: half - 8 });
  return doc;
}
export async function downloadHelperPdf(p: Row, monday: string, last: number) {
  (await buildHelperPdf(p, monday, last)).save(`fiche-heures-${p.name.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}-${monday}.pdf`);
}
