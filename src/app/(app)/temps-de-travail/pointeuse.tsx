"use client";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileUp, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { deleteClockMonth, importClock } from "@/lib/actions/worktime";
import { dayName, weekLabel } from "@/lib/domain/aides";
import { fmtDate } from "@/lib/domain/dates";
import { codeLabel, readClock, readMonth, signed, spanText, type ClockDay, type ClockFile, type ClockPerson, type ClockRow } from "@/lib/domain/pointeuse";
import { fmtDur, type WorkParams } from "@/lib/domain/worktime";
import { buildClockWorkbook } from "@/lib/exports/pointeuse";
import { downloadWorkbook } from "@/lib/exports/workbook";
import { cn } from "@/lib/utils";

export interface ClockData {
  month: string;
  people: ClockPerson[];
  days: ClockDay[];
}
const monthLabel = (ym: string) => new Date(ym + "-15T12:00:00Z").toLocaleDateString("fr-FR", { timeZone: "UTC", month: "long", year: "numeric" });
const move = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const missing = (r: ClockRow) => r.toCheck.filter((d) => d.notes.some((n) => n.level === "bad")).length;
const others = (r: ClockRow) => r.toCheck.filter((d) => d.notes.some((n) => n.level === "warn")).length;

export function ClockMode({ data, P }: { data: ClockData; P: WorkParams }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<(ClockFile & { name: string }) | null>(null);
  const [sel, setSel] = useState<string>();
  const [drop, setDrop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();
  const rows = useMemo(() => readMonth(data.people, data.days, data.month, P), [data, P]);
  const row = rows.find((r) => r.person.badge === sel) || rows[0];
  const nav = "press grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-surface hover:bg-surface-2";

  const read = async (f: File) => {
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer());
      const r = readClock(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }));
      setFile({ ...r, name: f.name });
    } catch (e) {
      setFile(null);
      toast.error("Fichier refusé", { description: e instanceof Error && /[éà]|Ligne|fichier/.test(e.message) ? e.message : "Choisis l'export Excel de la pointeuse Timy." });
    }
  };
  const save = () =>
    file &&
    start(async () => {
      const r = await importClock(file.people, file.days).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur. Réessaie." }));
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Pointeuse importée : ${count(file.people.length, "personne", "personnes")}`);
      setFile(null);
      router.push(`/temps-de-travail?mois=${file.to.slice(0, 7)}`);
      router.refresh();
    });
  const remove = () =>
    start(async () => {
      const r = await deleteClockMonth(data.month).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur. Réessaie." }));
      if (!r.ok) return void toast.error(r.error);
      toast.success("Relevés du mois supprimés");
      setDrop(false);
      router.refresh();
    });
  const excel = async () => {
    setBusy(true);
    try {
      await downloadWorkbook(`pointeuse-${data.month}`, buildClockWorkbook(rows, monthLabel(data.month)), "xlsx", false);
      toast.success("Export prêt", { description: "Le fichier est dans tes téléchargements." });
    } catch {
      toast.error("Export impossible");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link className={nav} href={`/temps-de-travail?mois=${move(data.month, -1)}`} aria-label="Mois précédent">
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <p className="min-w-36 px-1 text-center font-medium first-letter:uppercase">{monthLabel(data.month)}</p>
        <Link className={nav} href={`/temps-de-travail?mois=${move(data.month, 1)}`} aria-label="Mois suivant">
          <ChevronRight className="h-4 w-4" />
        </Link>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button onClick={() => input.current?.click()}>
            <FileUp className="h-4 w-4" /> Importer la pointeuse
          </Button>
          <Button variant="outline" loading={busy} disabled={!rows.length} onClick={excel}>
            <FileSpreadsheet className="h-4 w-4" /> Exporter en Excel
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.xls"
          hidden
          aria-label="Export Excel de la pointeuse"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
      </div>

      {file && (
        <Card className="mb-4 px-5 py-4">
          <p className="break-words font-medium">{file.name}</p>
          <p className="mt-1 text-sm text-muted">
            {count(file.people.length, "personne", "personnes")}, du {fmtDate(file.from)} au {fmtDate(file.to)}. Un jour déjà importé est remplacé, jamais doublé.
          </p>
          {file.mismatch.length > 0 && (
            <p role="alert" className="mt-3 flex gap-2 rounded-xl bg-warn/10 px-3 py-2.5 text-sm">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              Le total du fichier ne correspond pas à la somme des jours pour {file.mismatch.join(", ")}. Vérifie l&apos;export avant de l&apos;enregistrer.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={save} loading={pending}>
              Enregistrer l&apos;import
            </Button>
            <Button variant="ghost" onClick={() => setFile(null)}>
              Annuler
            </Button>
          </div>
        </Card>
      )}

      {!row ? (
        <Card>
          <Empty icon={<FileSpreadsheet className="h-5 w-5" />} title="Aucun relevé pour ce mois">
            Dans Timy, exporte le relevé de pointage en Excel, puis importe le fichier ici.
          </Empty>
        </Card>
      ) : (
        <div className="grid gap-4">
          <Card className="overflow-hidden">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface-2/50 text-left text-[13px] text-muted">
                    <th className="px-4 py-2.5 font-medium">Chauffeur</th>
                    <th className="px-3 py-2.5 text-right font-medium">Contrat</th>
                    <th className="px-3 py-2.5 text-right font-medium">Jours pointés</th>
                    <th className="px-3 py-2.5 text-right font-medium">Travail</th>
                    <th className="px-3 py-2.5 text-right font-medium">Écart au contrat</th>
                    <th className="px-3 py-2.5 text-right font-medium">Au-delà de {fmtDur(P.overtimeWeek).replace("h00", " h")}</th>
                    <th className="px-4 py-2.5 font-medium">À vérifier</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.person.badge} onClick={() => setSel(r.person.badge)} className={cn("cursor-pointer border-b border-line last:border-0", r === row ? "bg-brand/5" : "hover:bg-surface-2/50")}>
                      <td className="px-4 py-2.5">
                        <button type="button" aria-pressed={r === row} className="text-left font-medium">
                          {r.person.name}
                        </button>
                      </td>
                      <td className="tabular px-3 py-2.5 text-right">{r.person.contract == null ? "–" : `${String(r.person.contract).replace(".", ",")} h`}</td>
                      <td className="tabular px-3 py-2.5 text-right">{r.present}</td>
                      <td className="tabular px-3 py-2.5 text-right font-medium">{fmtDur(r.work)}</td>
                      <td className="tabular px-3 py-2.5 text-right">{r.gap == null ? "–" : signed(r.gap)}</td>
                      <td className="tabular px-3 py-2.5 text-right">{r.overtime ? fmtDur(r.overtime) : "–"}</td>
                      <td className="px-4 py-2.5">
                        <Checks r={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.person.badge}>
                  <button type="button" aria-pressed={r === row} onClick={() => setSel(r.person.badge)} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left", r === row && "bg-brand/5")}>
                    <span className="min-w-0 flex-1">
                      <span className="mb-1 block truncate font-medium">{r.person.name}</span>
                      <Checks r={r} />
                    </span>
                    <span className="tabular font-medium">{fmtDur(r.work)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Detail row={row} />
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <p className="max-w-2xl">Travail : heures pointées, repas déduit. L&apos;écart au contrat et les heures au-delà de {fmtDur(P.overtimeWeek).replace("h00", " h")} portent sur les semaines complètes qui se terminent dans le mois.</p>
            <Button variant="danger" onClick={() => setDrop(true)}>
              <Trash2 className="h-4 w-4" /> Supprimer les relevés du mois
            </Button>
          </div>
        </div>
      )}
      <Dialog
        open={drop}
        onClose={() => setDrop(false)}
        title="Supprimer les relevés du mois ?"
        subtitle={monthLabel(data.month)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDrop(false)}>
              Annuler
            </Button>
            <Button variant="danger" loading={pending} onClick={remove}>
              Supprimer les relevés
            </Button>
          </>
        }
      >
        <p className="text-sm">Les journées de {count(rows.length, "personne", "personnes")} disparaîtront de l&apos;Espace Expédition. Tu pourras les remettre en important à nouveau le fichier de la pointeuse.</p>
      </Dialog>
    </>
  );
}

function Checks({ r }: { r: ClockRow }) {
  const a = missing(r), b = others(r);
  return (
    <span className="flex flex-wrap gap-1">
      {a > 0 && <Badge tone="bad">{count(a, "jour à corriger", "jours à corriger")}</Badge>}
      {b > 0 && <Badge tone="warn">{count(b, "pause ou repos", "pauses ou repos")}</Badge>}
      {!a && !b && <Badge tone="ok">Rien à signaler</Badge>}
    </span>
  );
}

function Detail({ row }: { row: ClockRow }) {
  const p = row.person;
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={p.name}
        subtitle={[`Matricule ${p.badge}`, p.contract != null && `contrat ${String(p.contract).replace(".", ",")} h`, row.balance != null && `solde Timy en fin de période ${signed(Math.round(row.balance * 60))}`].filter(Boolean).join(", ")}
      />
      {row.weeks.map((w) => (
        <section key={w.monday} className="border-t border-line">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 bg-surface-2/50 px-5 py-2.5 text-sm">
            <h3 className="font-medium">Semaine {weekLabel(w.monday, 6)}</h3>
            <p className="tabular text-muted">
              {fmtDur(w.work)} de travail
              {w.complete ? (
                <>
                  {w.gap != null && `, ${signed(w.gap)} par rapport au contrat`}
                  {!!w.overtime && `, ${fmtDur(w.overtime)} au-delà du seuil`}
                </>
              ) : (
                ", semaine incomplète dans les relevés"
              )}
            </p>
          </div>
          <ul className="divide-y divide-line">
            {w.days
              // un samedi ou un dimanche sans rien n'apprend rien
              .filter((d) => d.spans.length || d.corr.length || !/^(sam|dim)/i.test(dayName(d.date)))
              .map((d) => (
                <li key={d.date} className="flex flex-wrap items-start gap-x-6 gap-y-1 px-5 py-2.5 text-sm">
                  <div className="w-28 shrink-0 font-medium">
                    {dayName(d.date)} {Number(d.date.slice(8))}
                  </div>
                  <div className="min-w-44 flex-1">
                    <p>
                      {d.spans.length ? <span className="tabular">{spanText(d)}</span> : !d.corr.length && <span className="text-muted">Aucun badge</span>}
                      {d.corr.length > 0 && (
                        <span className="text-muted">
                          {d.spans.length > 0 && ", "}
                          {d.corr.map((c) => `${codeLabel(c.code)} ${fmtDur(Math.abs(c.h) * 60)}`).join(", ")}
                        </span>
                      )}
                      {d.star && <span className="text-muted">, heure marquée * dans Timy</span>}
                    </p>
                    {d.notes.map((n) => (
                      <p key={n.label} className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Badge tone={n.level}>{n.label}</Badge>
                        <span className="text-muted">{n.detail}</span>
                      </p>
                    ))}
                  </div>
                  <div className="tabular font-medium">{d.spans.length ? fmtDur(d.work) : "–"}</div>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </Card>
  );
}
