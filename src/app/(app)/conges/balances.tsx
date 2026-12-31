"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { daySpans, daysText, spanText } from "@/components/app/detail-rows";
import { Bars } from "@/components/charts/charts";
import { DataTable } from "@/components/ui/data-table";
import { Kpi } from "@/components/ui/kpi";
import type { DetailRow } from "@/components/ui/kpi-detail";
import { Level, PANEL, PanelHead, ROUND } from "@/components/ui/panel";
import { absencesOn, balances } from "@/lib/domain/conges";
import { LEAVE_TYPES, TEAMS } from "@/lib/domain/constants";
import { addDays, isWorkDay, iso, MONTHS, today } from "@/lib/domain/dates";
import type { LeaveType } from "@/lib/types";
import { nf } from "@/lib/utils";
import { Area, Steps } from "../home-charts";
import { Person } from "./requests";
import type { Props } from "./view";

export function BalancesTab({ year, employees, leaves, marks }: Props) {
  const router = useRouter();
  const team = employees.filter((e) => !e.freelance && e.active);
  const rows = useMemo(() => team.map((e) => ({ ...e, b: balances(e, year, leaves, marks) })), [team, year, leaves, marks]);

  const { monthly, byType, total, days } = useMemo(() => {
    const monthly = MONTHS.map((m) => ({ m: m.slice(0, 3), ...Object.fromEntries(LEAVE_TYPES.map((t) => [t.k, 0])) })) as Record<string, number | string>[];
    const byType: Record<string, number> = {};
    let total = 0;
    const days: { e: string; t: LeaveType; d: string }[] = [];
    for (let d = new Date(year, 0, 1); d.getFullYear() === year; d = addDays(d, 1)) {
      if (!isWorkDay(d)) continue;
      for (const a of absencesOn(d, leaves, marks)) {
        if (!team.some((e) => e.id === a.employee_id)) continue;
        monthly[d.getMonth()][a.type] = (monthly[d.getMonth()][a.type] as number) + 1;
        byType[a.type] = (byType[a.type] || 0) + 1;
        total++;
        days.push({ e: a.employee_id, t: a.type, d: iso(d) });
      }
    }
    return { monthly, byType, total, days };
  }, [year, leaves, marks, team]);

  const workDaysYear = useMemo(() => {
    let n = 0;
    for (let d = new Date(year, 0, 1); d.getFullYear() === year && d <= today(); d = addDays(d, 1)) if (isWorkDay(d)) n++;
    return n;
  }, [year]);
  const unplanned = (byType.MAL || 0) + (byType.AUI || 0) + (byType.ABS || 0);
  const rate = workDaysYear && team.length ? (unplanned / (workDaysYear * team.length)) * 100 : 0;
  const used = LEAVE_TYPES.filter((t) => byType[t.k]);
  // une ligne par personne et par motif, avec les périodes
  const absences = (ok: (t: LeaveType) => boolean) =>
    team
      .flatMap((e) => used.filter((t) => ok(t.k)).map((t) => ({ e, t, l: days.filter((x) => x.e === e.id && x.t === t.k).map((x) => x.d) })))
      .filter((x) => x.l.length)
      .sort((a, b) => b.l.length - a.l.length)
      .map(({ e, t, l }): DetailRow => ({ id: e.id + t.k, title: e.name, sub: `${t.label} : ${daySpans(l).map(spanText).join(", ")}`, n: l.length, value: daysText(l.length), group: t.label, href: `/equipe/${e.id}?y=${year}` }));
  const cpLeft = rows.reduce((s, r) => s + r.b.cpLeft, 0);
  const acquired = rows.reduce((s, r) => s + r.b.cpLeft + r.b.cpTaken, 0);
  // jours d'absence cumulés, mois après mois
  const climb = monthly.reduce<number[]>((l, m) => [...l, l[l.length - 1] + LEAVE_TYPES.reduce((n, t) => n + (m[t.k] as number), 0)], [0]);
  const isUnplanned = (t: LeaveType) => t === "MAL" || t === "AUI" || t === "ABS";

  return (
    <div className="grid gap-3.5">
      <div className="glass flex w-fit items-center gap-1 !rounded-full p-1">
        <button type="button" className={ROUND} onClick={() => router.push(`/conges?tab=soldes&y=${year - 1}`, { scroll: false })} aria-label="Année précédente">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p className="tabular px-3 text-[15px] font-semibold">{year}</p>
        <button type="button" className={ROUND} onClick={() => router.push(`/conges?tab=soldes&y=${year + 1}`, { scroll: false })} aria-label="Année suivante">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
        <Kpi glass index={0} label="Jours d'absence" value={total} sub="jours ouvrés, tous motifs" detail={() => ({ note: `Jours ouvrés de ${year}, congés validés à venir compris.`, rows: absences(() => true), sum: daysText })}>
          <Area values={climb} />
        </Kpi>
        <Kpi glass index={1} label="CP restants (équipe)" value={cpLeft} decimals={1} sub={`${nf(acquired, 1)} acquis, ${nf(acquired - cpLeft, 1)} pris`} detail={() => ({ note: "Acquis de l'année et report, moins les congés payés validés.", rows: [...rows].sort((a, b) => b.b.cpLeft - a.b.cpLeft).map((r) => ({ id: r.id, title: r.name, sub: `${nf(r.b.cpAcq, 1)} acquis, ${nf(r.b.cpTaken, 1)} pris`, n: r.b.cpLeft, value: nf(r.b.cpLeft, 1), group: TEAMS[r.team], href: `/equipe/${r.id}?y=${year}` })), one: "personne", sum: (n) => nf(n, 1) })} atZero>
          <Level value={acquired - cpLeft} max={acquired} />
        </Kpi>
        <Kpi glass index={2} label="Absences non planifiées" value={unplanned} tone={unplanned ? "warn" : "ok"} sub="maladie, absent, injustifiée" detail={() => ({ rows: absences(isUnplanned), sum: daysText })}>
          <Steps items={[["Maladie", byType.MAL || 0], ["Absent", byType.ABS || 0], ["Injustifiée", byType.AUI || 0]]} />
        </Kpi>
        <Kpi glass index={3} label="Taux d'absentéisme" value={rate} decimals={1} suffix=" %" tone={rate > 5 ? "bad" : "ok"} sub="non planifié, depuis janvier. Repère à 5 %" detail={() => ({ note: "Jours non planifiés, divisés par les jours ouvrés depuis janvier multipliés par l'effectif.", stats: [["Jours non planifiés", nf(unplanned)], ["Jours ouvrés", nf(workDaysYear)], ["Effectif", nf(team.length)]], rows: absences(isUnplanned), sum: daysText })}>
          <Level value={rate} max={10} mark={5} />
        </Kpi>
      </div>
      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className={PANEL}>
          <PanelHead title="Jours d'absence par mois" note="Par motif, en jours ouvrés" />
          {used.length ? <Bars data={monthly} x="m" stacked series={used.map((t) => ({ key: t.k, label: t.label, color: t.color }))} height={280} /> : <p className="text-sm text-muted">Aucune absence en {year}.</p>}
        </section>
        <section className={PANEL}>
          <PanelHead title="Répartition par motif" note={`${daysText(total)} au total`} />
          <ul className="grid gap-3.5">
            {[...used]
              .sort((a, b) => byType[b.k] - byType[a.k])
              .map((t) => (
                <li key={t.k}>
                  <p className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{t.label}</span>
                    <span className="tabular text-muted">
                      {nf((byType[t.k] / total) * 100)} % <b className="ml-1.5 font-semibold text-ink">{byType[t.k]}</b>
                    </span>
                  </p>
                  <Level value={byType[t.k]} max={Math.max(...used.map((x) => byType[x.k]))} color={t.color} />
                </li>
              ))}
          </ul>
        </section>
      </div>
      <DataTable
        rows={rows}
        exportName={`soldes-${year}`}
        rowHref={(r) => `/equipe/${r.id}?y=${year}`}
        searchText={(r) => r.name}
        initialSort={{ key: "name", dir: "asc" }}
        filters={[{ key: "team", label: "Équipe", options: Object.entries(TEAMS), value: (r) => r.team }]}
        columns={[
          { key: "name", header: "Collaborateur", sort: (r) => r.name, cell: (r) => <Person e={r} /> },
          { key: "acq", header: "CP acquis", className: "text-right", sort: (r) => r.b.cpAcq, cell: (r) => nf(r.b.cpAcq, 1) },
          { key: "taken", header: "CP pris", className: "text-right", sort: (r) => r.b.cpTaken, cell: (r) => nf(r.b.cpTaken, 1) },
          { key: "left", header: "CP restants", className: "text-right", sort: (r) => r.b.cpLeft, cell: (r) => <b className={r.b.cpLeft < 0 ? "text-bad" : r.b.cpLeft > 15 ? "text-warn" : "text-ok"}>{nf(r.b.cpLeft, 1)}</b> },
          { key: "rtt", header: "RTT restants", className: "text-right", sort: (r) => r.b.rttLeft, cell: (r) => nf(r.b.rttLeft, 1) },
          { key: "rec", header: "Récup.", className: "text-right", sort: (r) => r.b.recLeft, cell: (r) => nf(r.b.recLeft, 1) },
          { key: "mal", header: "Maladie", className: "text-right", hideOnMobile: true, sort: (r) => r.b.taken.MAL || 0, cell: (r) => r.b.taken.MAL || "–" },
        ]}
      />
    </div>
  );
}
