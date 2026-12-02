"use client";
import { Download, FileSpreadsheet, FileText, FileType2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { loadTeamExport } from "@/lib/actions/exports";
import { buildCongesWorkbook, customPeriod, monthPeriod, yearPeriod, type CongesExportData } from "@/lib/exports/conges";
import { buildTeamWorkbook } from "@/lib/exports/team";
import { buildErrorsWorkbook, type ErrorsExportData } from "@/lib/exports/errors";
import { downloadWorkbook, type ExportKind } from "@/lib/exports/workbook";
import { MONTHS } from "@/lib/domain/dates";
import { downloadCongesPdf } from "@/lib/exports/conges-pdf";

type Format = ExportKind | "pdf";
import { cn } from "@/lib/utils";

function Formats({ busy, onPick, pdf }: { busy: Format | null; onPick: (k: Format) => void; pdf?: boolean }) {
  return (
    <div className={cn("grid gap-2", pdf ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
      {pdf && (
        <button type="button" disabled={!!busy} onClick={() => onPick("pdf")} className="flex items-start gap-3 rounded-2xl border border-line p-3 text-left transition-colors hover:border-brand/50 disabled:opacity-60">
          <FileType2 className="mt-0.5 h-5 w-5 shrink-0 text-bad" />
          <span>
            <span className="block font-semibold">{busy === "pdf" ? "Préparation…" : "PDF paysage"}</span>
            <span className="text-xs text-muted">À lire ou imprimer : indicateurs, planning coloré (un mois par page), demandes, soldes</span>
          </span>
        </button>
      )}
      <button type="button" disabled={!!busy} onClick={() => onPick("xlsx")} className="flex items-start gap-3 rounded-2xl border border-line p-3 text-left transition-colors hover:border-brand/50 disabled:opacity-60">
        <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-ok" />
        <span>
          <span className="block font-semibold">{busy === "xlsx" ? "Préparation…" : "Excel (.xlsx)"}</span>
          <span className="text-xs text-muted">Un onglet par tableau, l&apos;onglet « Indicateurs » en premier</span>
        </span>
      </button>
      <button type="button" disabled={!!busy} onClick={() => onPick("csv")} className="flex items-start gap-3 rounded-2xl border border-line p-3 text-left transition-colors hover:border-brand/50 disabled:opacity-60">
        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-info" />
        <span>
          <span className="block font-semibold">{busy === "csv" ? "Préparation…" : "CSV"}</span>
          <span className="text-xs text-muted">Un seul fichier : indicateurs puis chaque tableau, séparateur « ; »</span>
        </span>
      </button>
    </div>
  );
}

/** Export « Équipes, collaborateurs, tenues et équipements » */
export function TeamExportButton({ label = "Exporter" }: { label?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const year = new Date().getFullYear();
  const go = async (kind: ExportKind) => {
    setBusy(kind);
    try {
      const r = await loadTeamExport(year);
      if (!r.ok) return void toast.error(r.error);
      await downloadWorkbook("equipe-collaborateurs-equipements", buildTeamWorkbook(r.data), kind);
      toast.success("Export prêt", { description: "Le fichier est dans vos téléchargements." });
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export impossible");
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Download className="h-4 w-4" /> {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Exporter l'équipe" subtitle="Collaborateurs, tailles, tenues et équipements, avec les indicateurs">
        <div className="grid gap-4">
          <ul className="grid gap-1 text-sm text-muted">
            <li>• <b className="text-ink">Indicateurs</b> : effectif par équipe, ancienneté, tailles renseignées, CP restants, taux d&apos;équipement par catégorie</li>
            <li>• Collaborateurs (fiche complète et soldes {year}), tailles</li>
            <li>• État des dotations, besoins de commande par taille, historique, catalogue</li>
          </ul>
          <Formats busy={busy} onPick={(k) => k !== "pdf" && go(k)} />
        </div>
      </Dialog>
    </>
  );
}

/** Export « Erreurs de livraison » : période affichée, trimestre, année ou période libre */
export function ErrorsExportButton({ periods, ...data }: Omit<ErrorsExportData, "from" | "to" | "label"> & { periods: { key: string; label: string; from: string; to: string }[] }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Format | null>(null);
  const [mode, setMode] = useState(periods[0]?.key || "libre");
  const [a, setA] = useState(periods[0]?.from || "");
  const [b, setB] = useState(periods[0]?.to || "");
  const go = async (kind: Format) => {
    if (kind === "pdf") return;
    const p = periods.find((x) => x.key === mode);
    const from = p ? p.from : a;
    const to = p ? p.to : b;
    if (!from || !to || from > to) return void toast.error("Choisissez une période valide.");
    const label = p ? p.label : `du ${from.split("-").reverse().join("/")} au ${to.split("-").reverse().join("/")}`;
    setBusy(kind);
    try {
      await downloadWorkbook(`erreurs-livraison-${from}_${to}`, buildErrorsWorkbook({ ...data, from, to, label }), kind);
      toast.success("Export prêt", { description: "Le fichier est dans vos téléchargements." });
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export impossible");
    } finally {
      setBusy(null);
    }
  };
  const opt = (k: string, l: string) => (
    <button key={k} type="button" onClick={() => setMode(k)} aria-pressed={mode === k} className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", mode === k ? "border-brand bg-brand text-brand-ink" : "border-line hover:border-brand/50")}>
      {l}
    </button>
  );
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Download className="h-4 w-4" /> Exporter
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Exporter les erreurs de livraison" subtitle="Excel ou CSV, avec les indicateurs de la période" wide>
        <div className="grid gap-4">
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Période</p>
            <div className="flex flex-wrap gap-1.5">
              {periods.map((p) => opt(p.key, p.label))}
              {opt("libre", "Autre période")}
            </div>
            {mode === "libre" && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                Du <input type="date" value={a} onChange={(e) => setA(e.target.value)} className="field h-9 min-h-0 w-auto" aria-label="Début de la période" />
                au <input type="date" value={b} onChange={(e) => setB(e.target.value)} className="field h-9 min-h-0 w-auto" aria-label="Fin de la période" />
              </div>
            )}
          </div>
          <ul className="grid gap-1 text-sm text-muted">
            <li>• <b className="text-ink">Indicateurs</b> : BL, erreurs, taux global et imputable pour 1000 BL, conformité, coût estimé, limites et hypothèses de coût</li>
            <li>• Par mois et par semaine, répartitions (types, origines, préparateurs, chauffeurs, clients, tournées), coût par type</li>
            <li>• Détail de chaque erreur (imputable, dans le taux, coût estimé, justification) et BL par jour</li>
          </ul>
          <Formats busy={busy} onPick={go} />
        </div>
      </Dialog>
    </>
  );
}

/** Export « Planning et congés » : mois affiché, année ou période libre */
export function CongesExportButton({ year, month, ...data }: Omit<CongesExportData, "from" | "to" | "label"> & { year: number; month: number }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Format | null>(null);
  const [mode, setMode] = useState<"mois" | "annee" | "libre">("mois");
  const [a, setA] = useState(`${year}-${String(month + 1).padStart(2, "0")}-01`);
  const [b, setB] = useState(`${year}-${String(month + 1).padStart(2, "0")}-${new Date(year, month + 1, 0).getDate()}`);
  const go = async (kind: Format) => {
    if (mode === "libre" && (!a || !b || a > b)) return void toast.error("Choisissez une période valide.");
    const p = mode === "mois" ? monthPeriod(year, month) : mode === "annee" ? yearPeriod(year) : customPeriod(a, b);
    setBusy(kind);
    try {
      const slug = mode === "mois" ? `${year}-${String(month + 1).padStart(2, "0")}` : mode === "annee" ? String(year) : `${a}_${b}`;
      const sheets = buildCongesWorkbook({ ...data, ...p });
      if (kind === "pdf") await downloadCongesPdf(`planning-conges-${slug}`, sheets, p.label);
      else await downloadWorkbook(`planning-conges-${slug}`, sheets, kind, false);
      toast.success("Export prêt", { description: "Le fichier est dans vos téléchargements." });
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export impossible");
    } finally {
      setBusy(null);
    }
  };
  const opt = (k: typeof mode, l: string) => (
    <button type="button" onClick={() => setMode(k)} aria-pressed={mode === k} className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", mode === k ? "border-brand bg-brand text-brand-ink" : "border-line hover:border-brand/50")}>
      {l}
    </button>
  );
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Download className="h-4 w-4" /> Exporter
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Exporter le planning et les congés" subtitle="PDF, Excel ou CSV, avec les indicateurs de la période" wide>
        <div className="grid gap-4">
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Période</p>
            <div className="flex flex-wrap gap-1.5">
              {opt("mois", `${MONTHS[month]} ${year}`)}
              {opt("annee", `Année ${year}`)}
              {opt("libre", "Autre période")}
            </div>
            {mode === "libre" && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                Du <input type="date" value={a} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(e) => setA(e.target.value)} className="field h-9 min-h-0 w-auto" aria-label="Début de la période" />
                au <input type="date" value={b} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(e) => setB(e.target.value)} className="field h-9 min-h-0 w-auto" aria-label="Fin de la période" />
              </div>
            )}
          </div>
          <ul className="grid gap-1 text-sm text-muted">
            <li>• <b className="text-ink">Indicateurs</b> : jours d&apos;absence, taux d&apos;absence et d&apos;absentéisme, par équipe, par motif et par mois, pic d&apos;absents, jours au-dessus du seuil, demandes, freelances</li>
            <li>• Planning jour par jour (codes CP, RTT, MAL…), détail des absences, demandes, soldes {year}</li>
          </ul>
          <Formats busy={busy} onPick={go} pdf />
        </div>
      </Dialog>
    </>
  );
}
