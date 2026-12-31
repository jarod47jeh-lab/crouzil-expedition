"use client";
/* Heures entre deux dates au choix : consultation et export. Les corrections se font dans la semaine. */
import { ChevronLeft, FileSpreadsheet, Smartphone, UsersRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/card";
import { Kpi } from "@/components/ui/kpi";
import { PageHeader } from "@/components/ui/page-header";
import { dayName, fixText, flagsOf, mondayOf, rangeLabel, weekLabel, weekState, workOf, type HelperWeek, type PauseRule } from "@/lib/domain/aides";
import { fmtDur } from "@/lib/domain/worktime";
import { buildPeriodWorkbook } from "@/lib/exports/aides";
import { downloadWorkbook } from "@/lib/exports/workbook";
import { cn, plural } from "@/lib/utils";
import { Axis, DayBar, PANEL, PanelHead, scaleOf } from "./charts";
import { checksDetail, daysDetail, hoursDetail, weekRow } from "./details";
import { PeriodPicker } from "./picker";
import { keepPerson, Marks, marks, STATE, sum, type DeskDay } from "./view";

export interface PeriodPerson {
  id: string;
  name: string;
  days: DeskDay[];
  weeks: HelperWeek[];
}

export function PeriodView({ people, from, to, today, rule, selected }: { people: PeriodPerson[]; from: string; to: string; today: string; rule: PauseRule; selected?: string }) {
  const [sel, setSel] = useState(selected);
  const pick = (id: string) => {
    setSel(id);
    keepPerson(id);
  };
  const [busy, setBusy] = useState(false);
  const p = people.find((x) => x.id === sel) || people[0];
  const all = people.flatMap((x) => x.days);
  const done = all.filter((d) => d.end_min != null).length;
  const worked = people.filter((x) => x.days.length).length;
  const forgotten = all.filter((d) => d.end_min == null && d.date < today).length;
  const flagged = all.filter((d) => flagsOf(d, rule).length).length;
  const weeksOf = (q: PeriodPerson) => [...new Set(q.days.map((d) => mondayOf(d.date)))];
  const stateOf = (q: PeriodPerson, m: string) => weekState(q.weeks.find((w) => w.monday === m), q.days.filter((d) => mondayOf(d.date) === m));
  const weeks = people.flatMap((q) => weeksOf(q).map((m) => stateOf(q, m)));
  const ok = weeks.filter((s) => s === "ok").length;
  const label = rangeLabel(from, to);
  const scale = scaleOf(p?.days || []);
  const openDay = (id: string, date: string) => ({ href: `/aides-chauffeurs?semaine=${mondayOf(date)}&aide=${id}` });
  const excel = async () => {
    setBusy(true);
    try {
      await downloadWorkbook(`heures-aides-chauffeurs-${from}-au-${to}`, buildPeriodWorkbook(people, from, to, rule), "xlsx", false);
      toast.success("Export prêt", { description: "Le fichier est dans vos téléchargements." });
    } catch {
      toast.error("Export impossible");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Heures des aides-chauffeurs"
        icon={<Smartphone />}
        subtitle="Consultation sur la période de votre choix"
        actions={
          <Button variant="outline" loading={busy} disabled={!all.length} onClick={excel}>
            <FileSpreadsheet className="h-4 w-4" /> Exporter en Excel
          </Button>
        }
      />
      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <p className="glass min-w-0 !rounded-full px-4 py-2.5 text-[15px] font-semibold">Période {label}</p>
        <Link className="inline-flex min-h-10 items-center gap-1 px-2 text-sm text-brand hover:underline" href={`/aides-chauffeurs${p ? `?aide=${p.id}` : ""}`}>
          <ChevronLeft className="h-4 w-4" /> Vue par semaine
        </Link>
        <PeriodPicker today={today} from={from} to={to} aide={p?.id} />
      </div>
      {!p ? (
        <section className={PANEL}>
          <Empty icon={<UsersRound className="h-5 w-5" />} title="Aucun aide-chauffeur">
            Aucun aide-chauffeur n&apos;a d&apos;heures sur cette période.
          </Empty>
        </section>
      ) : (
        <>
          <div className="mb-3.5 grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
            <Kpi glass index={0} label="Heures de la période" value={sum(all)} format={fmtDur} sub={done ? `${fmtDur(Math.round(sum(all) / done))} par jour en moyenne` : "aucune journée terminée"} detail={() => (hoursDetail(people, openDay))} />
            <Kpi glass index={1} label="Journées saisies" value={all.length} sub={`${worked} sur ${people.length} aides`} detail={() => (daysDetail(people, today, openDay))} />
            <Kpi glass index={2} label="Semaines validées" value={ok} sub={`sur ${plural(weeks.length, "semaine travaillée", "semaines travaillées")}`} detail={() => ({ rows: people.flatMap((q) => weeksOf(q).map((m) => weekRow(q, m, STATE[stateOf(q, m)], q.days.filter((d) => mondayOf(d.date) === m)))), one: "semaine" })} atZero />
            <Kpi glass index={3} label="Points à vérifier" value={forgotten + flagged} tone={forgotten ? "bad" : flagged ? "warn" : "ink"} sub={[forgotten && plural(forgotten, "fin oubliée", "fins oubliées"), flagged && `${flagged} pour la pause ou la durée`].filter(Boolean).join(", ") || "rien à signaler"} detail={() => (checksDetail(people, today, rule, openDay))} />
          </div>
          <section className={PANEL}>
            <PanelHead title="L'équipe sur la période" note="Une ligne ouvre les journées de la personne, juste en dessous" />
            <div className="-mx-2 overflow-x-auto">
            <table className="w-full border-separate border-spacing-x-0 border-spacing-y-1 text-sm">
              <thead>
                <tr className="text-left text-[13px] text-muted">
                  <th className="px-4 py-2.5 font-medium">Aide-chauffeur</th>
                  <th className="px-3 py-2.5 text-right font-medium">Jours</th>
                  <th className="hidden px-3 py-2.5 text-right font-medium md:table-cell">Moyenne par jour</th>
                  <th className="hidden px-3 py-2.5 text-right font-medium md:table-cell">Pauses</th>
                  <th className="hidden px-3 py-2.5 text-right font-medium md:table-cell">Semaines validées</th>
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {people.map((q) => {
                  const n = q.days.filter((d) => d.end_min != null).length;
                  const w = weeksOf(q);
                  return (
                    <tr key={q.id} onClick={() => pick(q.id)} className={cn("cursor-pointer", q.id === p.id ? "[&>td]:bg-(--track)" : "hover:[&>td]:bg-(--tile)")}>
                      <td className="rounded-l-2xl px-4 py-3">
                        <button type="button" aria-pressed={q.id === p.id} className="text-left font-semibold">
                          {q.name}
                        </button>
                      </td>
                      <td className="tabular px-3 py-3 text-right">{q.days.length}</td>
                      <td className="tabular hidden px-3 py-3 text-right md:table-cell">{n ? fmtDur(Math.round(sum(q.days) / n)) : "–"}</td>
                      <td className="tabular hidden px-3 py-3 text-right md:table-cell">{fmtDur(q.days.reduce((s, d) => s + d.pause_min, 0))}</td>
                      <td className="tabular hidden px-3 py-3 text-right md:table-cell">{w.length ? `${w.filter((m) => stateOf(q, m) === "ok").length} sur ${w.length}` : "–"}</td>
                      <td className="tabular rounded-r-2xl px-4 py-3 text-right text-base font-semibold">{fmtDur(sum(q.days))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </section>
          <section className={cn(PANEL, "mt-3.5")}>
            <PanelHead title={p.name} note={`${plural(p.days.length, "journée", "journées")}, ${fmtDur(sum(p.days))} ${label}`} />
            {!p.days.length && <p className="border-t border-(--track) pt-4 text-sm text-muted">Aucune heure saisie sur cette période.</p>}
            {weeksOf(p)
              .reverse()
              .map((m, i) => {
                const days = p.days.filter((d) => mondayOf(d.date) === m);
                const s = STATE[stateOf(p, m)];
                return (
                  <section key={m} className="mt-3 first-of-type:mt-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-(--tile) px-4 py-1.5 text-sm">
                      <Link className="inline-flex min-h-9 items-center font-medium text-brand hover:underline" href={`/aides-chauffeurs?semaine=${m}&aide=${p.id}`}>
                        Semaine {weekLabel(m)}
                      </Link>
                      <Badge tone={s.tone}>{s.label}</Badge>
                      <span className="tabular ml-auto font-medium">{fmtDur(sum(days))}</span>
                    </div>
                    <div className={cn("mt-3 hidden grid-cols-[92px_minmax(0,1fr)_84px] gap-x-4 px-4", !i && "sm:grid")}>
                      <span />
                      <Axis scale={scale} />
                    </div>
                    <ul>
                      {days.map((d) => (
                        <li key={d.date} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b border-(--track) px-4 py-2.5 text-sm last:border-b-0 sm:grid-cols-[92px_minmax(0,1fr)_84px]">
                          <p className="font-semibold">
                            {dayName(d.date)} {Number(d.date.slice(8))}
                          </p>
                          <div className="min-w-0 max-sm:order-last max-sm:col-span-full">
                            <DayBar d={d} scale={scale} color="var(--s1)" className="mt-[5px] mb-2 h-2" />
                            <p>
                              <span className="tabular">
                                {fmtDur(d.start_min)}
                                {d.end_min != null && ` à ${fmtDur(d.end_min)}`}
                              </span>
                              <span className="text-muted">
                                , {d.pause_min ? `pause ${d.pause_min} min` : "sans pause"}, {[d.driver, d.truck, d.tour && `tournée ${d.tour}`].filter(Boolean).join(", ")}
                              </span>
                            </p>
                            {d.fixes.map((f, i) => (
                              <p key={i} className="text-violet">
                                {fixText(f)}
                              </p>
                            ))}
                            <Marks list={marks(d, today, rule)} />
                          </div>
                          <p className="tabular text-right font-semibold">{d.end_min == null ? "–" : fmtDur(workOf(d))}</p>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
          </section>
        </>
      )}
    </>
  );
}
