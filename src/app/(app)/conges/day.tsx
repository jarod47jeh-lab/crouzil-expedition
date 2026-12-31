"use client";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PANEL, PanelHead, ROUND } from "@/components/ui/panel";
import { setDayMarks, setFreelanceCall } from "@/lib/actions/crud";
import { absencePeriods, absencesOn, type AbsencePeriod } from "@/lib/domain/conges";
import { LEAVE_COLOR, LEAVE_LABEL, LEAVE_TYPES, TEAM_ORDER, TEAMS, teamMax } from "@/lib/domain/constants";
import { addDays, DAYS_SHORT, fmtLong, fmtShort, isHoliday, isWorkDay, iso, nextWorkDay, parse, prevWorkDay, today } from "@/lib/domain/dates";
import type { Employee } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import { Columns } from "../home-charts";
import type { Props } from "./view";

const span = (p: AbsencePeriod) => (p.from === p.to ? fmtShort(p.from) : `${fmtShort(p.from)} → ${fmtShort(p.to)}`);

export function DayTab({ day, employees, leaves, marks, calls, settings }: Props) {
  const router = useRouter();
  const canEdit = usePerms().write("conges");
  const [busy, start] = useTransition();
  const d = parse(day);
  const team = employees.filter((e) => e.active);
  const abs = useMemo(() => absencesOn(parse(day), leaves, marks, true), [day, leaves, marks]);
  const absOf = (id: string) => abs.find((a) => a.employee_id === id);
  const out = (e: Employee) => !!absOf(e.id) && !absOf(e.id)!.pending;
  const to = (x: Date) => `/conges?tab=jour&d=${iso(x)}`;
  const go = (x: Date) => router.push(to(x), { scroll: false });

  const setMark = (emp: string, type: string) =>
    start(async () => {
      const res = await setDayMarks(emp, [day], type);
      if (!res.ok) toast.error(res.error);
      else toast.success("Planning mis à jour");
      router.refresh();
    });
  const toggleCall = (emp: string, on: boolean) =>
    start(async () => {
      const res = await setFreelanceCall(emp, day, on);
      if (!res.ok) toast.error(res.error);
      router.refresh();
    });

  // service choisi, gardé d'une visite à l'autre
  const [svc, setSvc] = useState("all");
  useEffect(() => {
    try {
      setSvc(localStorage.getItem("conges-service") || "all");
    } catch {}
  }, []);
  const choose = (v: string) => {
    setSvc(v);
    try {
      localStorage.setItem("conges-service", v);
    } catch {}
  };
  const stats = TEAM_ORDER.map((g) => {
    const fixed = team.filter((e) => e.team === g && !e.freelance);
    return { g, fixed, nAbs: fixed.filter(out).length, max: teamMax(g, settings) };
  }).filter((x) => x.fixed.length || team.some((e) => e.team === x.g));
  const chosen = stats.find((x) => x.g === svc);
  const groups = chosen ? [chosen] : stats;
  const shown = groups.flatMap((x) => x.fixed);
  const missing = shown.filter((e) => absOf(e.id));
  const periods = useMemo(() => new Map(employees.filter((e) => e.active).map((e) => [e.id, absencePeriods(e.id, parse(day), leaves, marks, 150)])), [employees, day, leaves, marks]);
  const nowOf = (e: Employee) => periods.get(e.id)?.find((p) => p.from <= day && day <= p.to);
  const until = (e: Employee) => {
    const p = nowOf(e);
    return !p ? "" : p.to === day ? ", ce jour seulement" : `, jusqu'au ${fmtShort(p.to)} inclus`;
  };

  // deux semaines à partir du lundi du jour affiché : les colonnes servent aussi à changer de jour
  const fortnight = useMemo(() => {
    const ids = new Set(shown.map((e) => e.id));
    let x = addDays(parse(day), -((parse(day).getDay() + 6) % 7));
    if (!isWorkDay(x)) x = nextWorkDay(x);
    return Array.from({ length: 10 }, () => {
      const at = x;
      x = nextWorkDay(x);
      const a = absencesOn(at, leaves, marks, true).filter((y) => ids.has(y.employee_id));
      const wait = a.filter((y) => y.pending).length;
      const n = a.length - wait;
      return { label: `${DAYS_SHORT[at.getDay()]} ${at.getDate()}`, value: n, extra: wait, text: String(a.length), on: iso(at) === day, title: `${fmtLong(at)} : ${plural(n, "absent")}${wait ? `, ${wait} en attente` : ""}`, href: `/conges?tab=jour&d=${iso(at)}` };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, svc, employees, leaves, marks]);

  return (
    <div className="grid gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="glass flex max-w-full items-center gap-1 !rounded-full p-1">
          <button type="button" className={ROUND} onClick={() => go(prevWorkDay(d))} aria-label="Jour précédent">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <p className="min-w-0 px-1 text-[15px] font-semibold sm:min-w-56 sm:text-center">{fmtLong(d)}</p>
          <button type="button" className={ROUND} onClick={() => go(nextWorkDay(d))} aria-label="Jour suivant">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {!isWorkDay(d) && <Badge tone="warn">{isHoliday(d) ? "Jour férié" : "Week-end"}</Badge>}
        <div className="flex items-center gap-2 sm:ml-auto">
          {day !== iso(today()) && (
            <Button variant="ghost" onClick={() => go(isWorkDay(today()) ? today() : nextWorkDay(today()))}>
              Aujourd&apos;hui
            </Button>
          )}
          <input type="date" value={day} onChange={(e) => e.target.value && go(parse(e.target.value))} className="field w-38" aria-label="Jour affiché" />
        </div>
      </div>

      {/* Tous les services d'un coup d'œil ; un clic n'affiche que celui-là */}
      <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr))] sm:gap-3.5 sm:[grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
        {stats.map((x) => {
          const on = svc === x.g;
          const n = x.fixed.length - x.nAbs;
          const over = x.max != null && x.nAbs > x.max;
          return (
            <button key={x.g} type="button" onClick={() => choose(on ? "all" : x.g)} aria-pressed={on} className={cn("glass flex min-w-0 flex-col p-4 text-left transition-colors sm:p-5", on && "!border-brand ring-1 ring-brand")}>
              <span className="text-[13px] text-muted">{TEAMS[x.g]}</span>
              <span className="tabular mt-1 text-[26px] leading-tight font-medium sm:text-[34px]">
                {n}
                <span className="text-sm text-muted"> sur {x.fixed.length}</span>
              </span>
              <span className={cn("mt-1 text-[13px]", over ? "font-semibold text-bad" : "text-muted")}>{over ? `${x.nAbs} absents, seuil ${x.max}` : x.nAbs ? plural(x.nAbs, "absent") : "au complet"}</span>
              <span className="mt-auto flex pt-3 max-sm:hidden">
                {x.fixed.slice(0, 9).map((e, i) => (
                  <Avatar key={e.id} e={e} size={28} dim={out(e)} className={cn("ring-2 ring-surface", i && "-ml-2")} />
                ))}
                {x.fixed.length > 9 && <span className="-ml-2 grid h-7 w-7 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold ring-2 ring-surface">+{x.fixed.length - 9}</span>}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-3.5 lg:grid-cols-2">
        <section className={PANEL}>
          <PanelHead title="Qui manque" note={chosen ? TEAMS[chosen.g] : "Tous les services"}>
            <p className="tabular text-2xl leading-none font-semibold">{missing.filter(out).length}</p>
          </PanelHead>
          {missing.length ? (
            <ul className="sm:-mr-2 sm:max-h-[212px] sm:overflow-y-auto sm:pr-2" tabIndex={0} aria-label="Personnes absentes">
              {missing.map((e) => {
                const a = absOf(e.id)!;
                return (
                  <li key={e.id} className="flex items-center gap-3 border-t border-(--track) py-2 first:border-t-0 first:pt-0">
                    <Avatar e={e} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{e.name}</span>
                      <span className="block text-[13px] text-muted">
                        {LEAVE_LABEL[a.type]}
                        {until(e)}
                      </span>
                    </span>
                    {a.pending ? <Badge tone="warn">En attente</Badge> : <Dot type={a.type} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">Personne : tout le monde est là.</p>
          )}
        </section>
        <section className={PANEL}>
          <PanelHead title="Absences sur deux semaines" note="Une colonne ouvre son jour. En pointillés : demandes en attente." />
          <Columns stay data={fortnight} limit={chosen?.max != null ? { value: chosen.max, label: `seuil ${chosen.max}` } : undefined} />
        </section>
      </div>

      {groups.map(({ g, fixed, nAbs, max }) => {
        const free = team.filter((e) => e.team === g && e.freelance);
        return (
          <section key={g} className={PANEL}>
            <PanelHead title={TEAMS[g]} note={`${plural(fixed.length - nAbs, "présent")} sur ${fixed.length}`}>
              {max != null && nAbs > max ? (
                <Badge tone="bad">
                  <AlertTriangle className="h-3.5 w-3.5" /> {nAbs} absents, seuil {max}
                </Badge>
              ) : (
                <Badge tone={nAbs ? "warn" : "ok"}>{plural(nAbs, "absent")}</Badge>
              )}
            </PanelHead>
            <ul className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr))]">
              {fixed.map((e) => {
                const a = absOf(e.id);
                const next = (periods.get(e.id) || []).filter((p) => p.from > day).slice(0, 3);
                return (
                  <li key={e.id} className="tile px-3 py-2.5" style={a ? { borderColor: `color-mix(in srgb, ${LEAVE_COLOR[a.type]} 65%, transparent)`, borderStyle: a.pending ? "dashed" : "solid" } : undefined}>
                    <div className="flex items-center gap-3">
                      <Avatar e={e} size={38} dim={out(e)} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/equipe/${e.id}`} className="block truncate text-sm font-semibold hover:text-brand">
                          {e.name}
                        </Link>
                        <p className={cn("text-[13px]", !a ? "text-muted" : a.pending ? "text-warn" : "text-ink")}>
                          {a ? (
                            <>
                              {a.pending && "Demande en attente : "}
                              {LEAVE_LABEL[a.type]}
                              {until(e)}
                            </>
                          ) : (
                            "Présent"
                          )}
                        </p>
                      </div>
                      {canEdit && (
                        // la liste native est posée sur le crayon : même usage au clavier et sur téléphone
                        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-(--track) hover:text-ink has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-brand">
                          <Pencil className="h-4 w-4" aria-hidden />
                          <select disabled={busy} title="Modifier" aria-label={`Statut de ${e.name}`} value="" onChange={(ev) => ev.target.value && setMark(e.id, ev.target.value)} className="absolute inset-0 cursor-pointer bg-surface text-sm text-ink opacity-0">
                            <option value="">Modifier…</option>
                            <option value="PRES">Présent</option>
                            {LEAVE_TYPES.map((t) => (
                              <option key={t.k} value={t.k}>
                                {t.label}
                              </option>
                            ))}
                            <option value="CLEAR">Annuler la saisie du jour</option>
                          </select>
                        </span>
                      )}
                    </div>
                    {next.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Absences à venir">
                        {next.map((p) => (
                          <li key={p.from} className="inline-flex items-center gap-1.5" title={`${LEAVE_LABEL[p.type]}${p.pending ? " (en attente)" : ""}`}>
                            <i aria-hidden className="h-2 w-2 rounded-full" style={p.pending ? { border: `1.5px solid ${LEAVE_COLOR[p.type]}` } : { background: LEAVE_COLOR[p.type] }} />
                            {p.type} {span(p)}
                            {p.pending && " ?"}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
              {free.map((e) => {
                const on = calls.some((c) => c.employee_id === e.id && c.date === day && c.triggered);
                return (
                  <li key={e.id} className="tile flex items-center gap-3 px-3 py-2.5">
                    <Avatar e={e} size={38} dim={!on} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{e.name}</span>
                      <span className="block text-[13px] text-muted">Freelance</span>
                    </span>
                    <Button size="sm" variant={on ? "primary" : "outline"} aria-pressed={on} disabled={busy || !canEdit} onClick={() => toggleCall(e.id, !on)}>
                      {on ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Déclenché
                        </>
                      ) : (
                        "Pas déclenché"
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="text-[13px] text-muted">Sous chaque nom : les absences déjà connues sur les 5 prochains mois. Un « ? » signale une demande pas encore validée.</p>
    </div>
  );
}

function Dot({ type }: { type: keyof typeof LEAVE_COLOR }) {
  return <i aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: LEAVE_COLOR[type] }} />;
}
