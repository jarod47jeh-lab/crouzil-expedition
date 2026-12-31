"use client";
import { ChevronLeft, ChevronRight, Paintbrush, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Button } from "@/components/ui/button";
import { PANEL, ROUND } from "@/components/ui/panel";
import { setDayMarks } from "@/lib/actions/crud";
import { absencesOn } from "@/lib/domain/conges";
import { LEAVE_COLOR, LEAVE_LABEL, LEAVE_TYPES, TEAM_ORDER, TEAMS, teamMax } from "@/lib/domain/constants";
import { DAYS_SHORT, isHoliday, isWorkDay, iso, MONTHS, today } from "@/lib/domain/dates";
import type { Employee, LeaveRequest, LeaveType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CellEditor } from "./cell-editor";
import type { Props } from "./view";

type Cell = { type: LeaveType; pending?: boolean } | null;

export function PlanningTab({ year, month, employees, leaves, marks, calls, settings, onEdit }: Props & { onEdit: (r: LeaveRequest) => void }) {
  const router = useRouter();
  const canEdit = usePerms().write("conges");
  // case ouverte pour modifier ou supprimer la saisie
  const [cell, setCell] = useState<{ emp: Employee; day: string } | null>(null);
  const [brush, setBrush] = useState<string | null>(null);
  const [, start] = useTransition();
  const [optimistic, setOptimistic] = useState<Record<string, string>>({});
  const days = useMemo(() => Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => new Date(year, month, i + 1)), [year, month]);
  const now = iso(today());
  const team = employees.filter((e) => e.active);
  const go = (y: number, m: number) => {
    if (m < 0) [y, m] = [y - 1, 11];
    if (m > 11) [y, m] = [y + 1, 0];
    router.push(`/conges?tab=planning&y=${y}&m=${m}`, { scroll: false });
  };
  // petit écran : le mois en cours s'ouvre sur aujourd'hui
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const th = box.current?.querySelector<HTMLElement>("[data-today]");
    if (box.current) box.current.scrollLeft = th ? th.offsetLeft - 190 : 0;
  }, [year, month]);

  const cells = useMemo(() => {
    const m = new Map<string, Cell[]>();
    employees.forEach((e) => {
      const l = leaves.filter((r) => r.employee_id === e.id), k = marks.filter((x) => x.employee_id === e.id);
      m.set(e.id, days.map((d) => {
        if (e.freelance || !isWorkDay(d)) return null;
        const o = optimistic[`${e.id}|${iso(d)}`];
        if (o) return o === "PRES" || o === "CLEAR" ? null : { type: o as LeaveType, pending: false };
        return absencesOn(d, l, k, true)[0] || null;
      }));
    });
    return m;
  }, [employees, leaves, marks, days, optimistic]);
  const paint = (e: Employee, d: Date) => {
    // sans pinceau, un clic ouvre la case pour la modifier ou la supprimer
    if (!brush) return void setCell({ emp: e, day: iso(d) });
    const k = `${e.id}|${iso(d)}`;
    setOptimistic((o) => ({ ...o, [k]: brush }));
    start(async () => {
      const res = await setDayMarks(e.id, [iso(d)], brush);
      if (!res.ok) toast.error(res.error);
      router.refresh();
    });
  };
  const same = (a: Cell | undefined, b: Cell) => !!a && !!b && a.type === b.type && !a.pending === !b.pending;

  return (
    <div className="grid gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="glass flex items-center gap-1 !rounded-full p-1">
          <button type="button" className={ROUND} onClick={() => go(year, month - 1)} aria-label="Mois précédent">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <p className="min-w-36 text-center text-[15px] font-semibold">
            {MONTHS[month]} {year}
          </p>
          <button type="button" className={ROUND} onClick={() => go(year, month + 1)} aria-label="Mois suivant">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {(year !== today().getFullYear() || month !== today().getMonth()) && (
          <Button variant="ghost" onClick={() => go(today().getFullYear(), today().getMonth())}>
            Ce mois-ci
          </Button>
        )}
      </div>

      <section className={PANEL}>
        <div className="-mx-4 mb-3 flex items-center gap-x-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
          {canEdit && (
            <span className="mr-2 inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold">
              <Paintbrush className="h-4 w-4" aria-hidden /> Saisie rapide
            </span>
          )}
          {[...(canEdit ? [["PRES", "Présent", ""] as const] : []), ...LEAVE_TYPES.map((t) => [t.k, t.label, t.color] as const)].map(([k, l, c]) => {
            const inside = (
              <>
                <i aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={c ? { background: c } : { border: "1.5px solid var(--muted)" }} />
                {l}
              </>
            );
            const look = "inline-flex min-h-9 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-full px-2.5 text-[13px]";
            return canEdit ? (
              <button key={k} type="button" aria-pressed={brush === k} onClick={() => setBrush((b) => (b === k ? null : k))} className={cn(look, "press", brush === k ? "bg-(--on) font-semibold text-(--on-ink)" : "hover:bg-(--track)")}>
                {inside}
              </button>
            ) : (
              <span key={k} className={look}>
                {inside}
              </span>
            );
          })}
          {brush && (
            <Button size="sm" variant="ghost" onClick={() => setBrush(null)}>
              <X className="h-3.5 w-3.5" /> Arrêter
            </Button>
          )}
        </div>
        <p className="mb-3 text-[13px] text-muted" aria-live="polite">
          {brush
            ? `Cliquez sur les cases pour appliquer « ${brush === "PRES" ? "Présent" : LEAVE_LABEL[brush as LeaveType]} ». La saisie jour par jour remplace les demandes validées ce jour-là.`
            : `Cliquez sur une case pour voir${canEdit ? ", modifier ou supprimer" : ""} la saisie de ce jour. Hachuré : demande en attente.`}
        </p>
        <div ref={box} className="relative -mx-4 max-h-[calc(100dvh-13rem)] min-h-[320px] overflow-auto overscroll-contain rounded-b-[1.2rem] bg-(--solid) max-sm:-mb-4 sm:-mx-5 sm:-mb-5">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-30 min-w-[122px] border-b border-line bg-(--solid) px-3 py-2 text-left text-[13px] font-medium text-muted sm:min-w-[180px] sm:px-5">Collaborateur</th>
                {days.map((d) => {
                  const on = iso(d) === now;
                  return (
                    <th key={d.getDate()} data-today={on || undefined} title={isHoliday(d) ? "Jour férié" : undefined} className={cn("sticky top-0 z-20 min-w-[32px] border-b border-line bg-(--solid) py-1.5 text-center font-semibold", !isWorkDay(d) && "text-muted")}>
                      <span className="block text-[11px] font-medium text-muted">{DAYS_SHORT[d.getDay()]}</span>
                      <span className={cn("tabular mx-auto grid h-6 w-6 place-items-center rounded-full", on && "bg-brand text-brand-ink")}>{d.getDate()}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {TEAM_ORDER.map((g) => {
              const rows = team.filter((e) => e.team === g);
              if (!rows.length) return null;
              const max = teamMax(g, settings);
              return (
                <tbody key={g}>
                  <tr>
                    <th scope="rowgroup" className="sticky left-0 z-10 bg-(--solid) px-3 pt-5 pb-1.5 text-left text-[13px] font-semibold whitespace-nowrap sm:px-5">
                      {TEAMS[g]}
                    </th>
                    <td colSpan={days.length} />
                  </tr>
                  {rows.map((e) => {
                    const line = cells.get(e.id) || [];
                    return (
                      <tr key={e.id} className="group">
                        <th scope="row" className="sticky left-0 z-10 max-w-[122px] truncate border-t border-line/60 bg-(--solid) px-3 py-1 text-left text-[13px] font-medium group-hover:bg-surface-2 sm:max-w-[220px] sm:px-5">
                          <Link href={`/equipe/${e.id}`} className="hover:text-brand">
                            {e.name}
                          </Link>
                          {e.freelance && <span className="ml-1 text-[11px] text-muted">freelance</span>}
                        </th>
                        {days.map((d, i) => {
                          const base = "h-9 border-t border-line/60";
                          if (!isWorkDay(d)) return <td key={i} className={cn(base, "bg-surface-2/60")} title={isHoliday(d) ? "Jour férié" : undefined} />;
                          if (e.freelance) {
                            const on = calls.some((c) => c.employee_id === e.id && c.date === iso(d) && c.triggered);
                            return (
                              <td key={i} className={cn(base, "px-0.5 text-center")}>
                                {on && <span className="block rounded-md bg-ok/20 py-1 text-[11px] font-semibold text-ok">Déc</span>}
                              </td>
                            );
                          }
                          const c = line[i];
                          const before = same(line[i - 1], c), after = same(line[i + 1], c);
                          const what = c ? `${LEAVE_LABEL[c.type]}${c.pending ? " (en attente)" : ""}` : "Présent";
                          return (
                            // les jours d'une même absence se touchent : on lit une barre, pas des cases
                            <td key={i} className={cn(base, "py-1", !before && "pl-0.5", !after && "pr-0.5")}>
                              <button
                                type="button"
                                onClick={() => paint(e, d)}
                                title={what}
                                aria-label={`${e.name}, ${d.getDate()} ${MONTHS[month].toLowerCase()} : ${what}`}
                                className={cn("block h-7 w-full text-[11px] font-semibold focus-visible:relative focus-visible:z-10", brush ? "cursor-crosshair" : "cursor-pointer", c ? "hover:brightness-110" : "hover:bg-(--track)", !before && "rounded-l-lg", !after && "rounded-r-lg")}
                                style={
                                  c
                                    ? c.pending
                                      ? { background: `repeating-linear-gradient(45deg, color-mix(in srgb, ${LEAVE_COLOR[c.type]} 38%, transparent) 0 4px, color-mix(in srgb, ${LEAVE_COLOR[c.type]} 14%, transparent) 4px 8px)` }
                                      : { background: LEAVE_COLOR[c.type], color: "white" }
                                    : undefined
                                }
                              >
                                {c && !before ? c.type : ""}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr>
                    <th scope="row" className="sticky left-0 z-10 border-t border-line/60 bg-(--solid) px-3 py-1.5 text-left text-xs font-medium text-muted sm:px-5">{max != null ? `Absents (seuil ${max})` : "Absents"}</th>
                    {days.map((d, i) => {
                      if (!isWorkDay(d)) return <td key={i} className="border-t border-line/60 bg-surface-2/60" />;
                      const n = rows.filter((e) => cells.get(e.id)?.[i] && !cells.get(e.id)![i]!.pending).length;
                      const over = max != null && n > max;
                      return (
                        <td key={i} className="border-t border-line/60 text-center">
                          <span className={cn("tabular mx-auto grid h-6 w-6 place-items-center rounded-full text-xs font-semibold", over ? "bg-bad/15 text-bad" : n ? "bg-(--track)" : "font-normal text-muted")}>{n}</span>
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              );
            })}
            <tbody aria-hidden>
              <tr>
                <td className="h-4" />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <CellEditor emp={cell?.emp || null} day={cell?.day || null} onClose={() => setCell(null)} leaves={leaves} marks={marks} canEdit={canEdit} onEditRequest={onEdit} />
    </div>
  );
}
