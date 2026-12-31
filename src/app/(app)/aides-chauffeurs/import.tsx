"use client";
import { Download, FileUp, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { importDays, readKnown } from "@/lib/actions/aides";
import { mondayOf } from "@/lib/domain/aides";
import { compareHours, readHours, type Change, type ImportFile } from "@/lib/domain/aides-import";
import { fmtDate } from "@/lib/domain/dates";
import { fmtDur } from "@/lib/domain/worktime";
import { buildHoursTemplate } from "@/lib/exports/aides";
import { downloadWorkbook } from "@/lib/exports/workbook";
import { plural } from "@/lib/utils";

type Preview = ReturnType<typeof compareHours> & { file: string; errors: ImportFile["errors"]; signed: number };
const hours = (r: { start_min: number; end_min: number | null; pause_min: number }) => `${fmtDur(r.start_min)} à ${r.end_min == null ? "…" : fmtDur(r.end_min)}, ${r.pause_min ? `pause ${r.pause_min} min` : "sans pause"}`;
const trip = (r: { driver: string; truck: string | null; tour: string | null }) => [r.driver, r.truck, r.tour && `tournée ${r.tour}`].filter(Boolean).join(", ");

/** Rien n'est enregistré avant la confirmation : le fichier est relu, puis comparé à ce qui existe */
export function ImportDialog({ people, monday, onClose }: { people: { id: string; name: string; current: boolean }[]; monday: string; onClose: () => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();
  const rows: Change[] = data ? [...data.added, ...data.changed].sort((a, b) => a.line - b.line) : [];

  const read = async (f: File) => {
    setBusy(true);
    setData(null);
    setError("");
    try {
      if (f.size > 5e6) throw new Error("Ce fichier est trop gros : 5 Mo au plus.");
      const XLSX = await import("xlsx");
      let sheets: unknown[][][];
      try {
        // un CSV est lu comme du texte : Excel inverserait le jour et le mois
        const wb = /\.csv$/i.test(f.name) ? XLSX.read(await f.text(), { type: "string", raw: true }) : XLSX.read(await f.arrayBuffer());
        sheets = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: true }));
      } catch {
        throw new Error("Fichier illisible. Choisis un fichier Excel ou CSV.");
      }
      const r = readHours(sheets, people, Date.now());
      if (!r.rows.length) return setData({ file: f.name, errors: r.errors, added: [], changed: [], same: 0, signed: 0 });
      const dates = r.rows.map((x) => x.date).sort();
      const known = await readKnown([...new Set(r.rows.map((x) => x.employee))], dates[0], dates[dates.length - 1]).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur. Réessaie." }));
      if (!known.ok) throw new Error(known.error);
      const c = compareHours(r.rows, known.days);
      const touched = new Set([...c.added, ...c.changed].map((x) => x.employee + mondayOf(x.date)));
      setData({ ...c, file: f.name, errors: r.errors, signed: known.signed.filter((w) => touched.has(w.employee_id + w.monday)).length });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fichier illisible.");
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    start(async () => {
      const r = await importDays(rows).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur. Réessaie." }));
      if (!r.ok) return setError(r.error);
      toast.success(`${plural(rows.length, "journée enregistrée", "journées enregistrées")}`);
      onClose();
      // montre une semaine du fichier si celle affichée n'est pas concernée
      const weeks = rows.map((x) => mondayOf(x.date)).sort();
      if (!weeks.includes(monday)) router.push(`/aides-chauffeurs?semaine=${weeks[weeks.length - 1]}`);
    });
  const template = () =>
    downloadWorkbook(`modele-heures-aides-chauffeurs-${monday}`, buildHoursTemplate(people.filter((p) => p.current), monday), "xlsx", false).catch(() => void toast.error("Modèle impossible à préparer"));

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title="Importer des heures"
      subtitle="Un export Excel de cette page, corrigé ou complété, ou le modèle à remplir"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={pending} disabled={!rows.length || busy} onClick={save}>
            {rows.length ? `Enregistrer ${plural(rows.length, "journée")}` : "Enregistrer"}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        <Button variant={data ? "outline" : "primary"} loading={busy} onClick={() => input.current?.click()}>
          <FileUp className="h-4 w-4" /> {data ? "Choisir un autre fichier" : "Choisir un fichier"}
        </Button>
        <Button variant="outline" onClick={template}>
          <Download className="h-4 w-4" /> Télécharger le modèle
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        hidden
        aria-label="Fichier des heures"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void read(f);
        }}
      />
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-bad/10 px-3 py-2.5 text-sm text-bad">
          {error}
        </p>
      )}
      {!data && !error && <p className="mt-4 text-sm text-muted">Tu verras ce qui va changer avant d&apos;enregistrer. Une journée absente du fichier n&apos;est jamais supprimée.</p>}
      {data && (
        <div className="mt-4 grid gap-4 text-sm">
          <div>
            <p className="break-words font-medium">{data.file}</p>
            <p className="mt-0.5 text-muted">
              {plural(data.added.length, "nouvelle journée", "nouvelles journées")}, {plural(data.changed.length, "modifiée")}, {plural(data.same, "déjà identique", "déjà identiques")}
              {data.errors.length > 0 && `, ${plural(data.errors.length, "ligne laissée de côté", "lignes laissées de côté")}`}
            </p>
          </div>
          {data.signed > 0 && (
            <p className="flex gap-2 rounded-xl bg-warn/10 px-3 py-2.5">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              {data.signed === 1 ? "Une semaine déjà signée va changer : il faudra la signer à nouveau, et la valider." : `${data.signed} semaines déjà signées vont changer : il faudra les signer à nouveau, et les valider.`}
            </p>
          )}
          {data.errors.length > 0 && (
            <div className="rounded-xl bg-bad/10 px-3 py-2.5">
              <p className="font-medium text-bad">Lignes laissées de côté</p>
              <ul className="mt-1 max-h-40 overflow-y-auto">
                {data.errors.map((e) => (
                  <li key={e.line}>
                    Ligne {e.line} : {e.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {rows.length > 0 && (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {rows.map((r) => (
                <li key={r.line} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {r.name}, {fmtDate(r.date)}
                    </p>
                    <p>
                      <span className="tabular">{hours(r)}</span>
                      <span className="text-muted">, {trip(r)}</span>
                    </p>
                    {r.before && (
                      <p className="text-muted">
                        Avant : <span className="tabular">{hours(r.before)}</span>, {trip(r.before)}
                      </p>
                    )}
                  </div>
                  <Badge tone={r.before ? "warn" : "ok"}>{r.before ? "Modifiée" : "Nouvelle"}</Badge>
                </li>
              ))}
            </ul>
          )}
          {!rows.length && !data.errors.length && <p className="text-muted">Rien à enregistrer : {data.same ? "ces heures sont déjà dans l'Espace Expédition." : "aucune ligne du fichier n'a d'heures."}</p>}
        </div>
      )}
    </Dialog>
  );
}
