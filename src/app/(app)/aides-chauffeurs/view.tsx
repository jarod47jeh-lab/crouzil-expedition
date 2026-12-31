"use client";
import { Check, ChevronLeft, ChevronRight, Copy, FileSpreadsheet, FileText, FileUp, KeyRound, Link2Off, MessageSquareWarning, Pencil, Plus, Smartphone, Trash2, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/card";
import { Dialog, DialogCancel } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Kpi } from "@/components/ui/kpi";
import { PageHeader } from "@/components/ui/page-header";
import { addDay, askFix, deleteDay, getHelperLink, saveDay, setAccess, validateWeek } from "@/lib/actions/aides";
import type { ActionResult } from "@/lib/actions/crud";
import type { Tone } from "@/lib/domain/constants";
import { badField, checkHours, dayLong, dayName, fixText, flagsOf, mondayOf, onPaper, shift, SIGN_FROM, weekLabel, weekState, weekTotal, workOf, type HelperDay, type HelperWeek, type PauseRule } from "@/lib/domain/aides";
import { fmtDur } from "@/lib/domain/worktime";
import { buildHelpersWorkbook, downloadHelperPdf } from "@/lib/exports/aides";
import { downloadWorkbook } from "@/lib/exports/workbook";
import { canWrite } from "@/lib/perms";
import { cn, plural } from "@/lib/utils";
import { Area, Rings, Stems, Steps } from "../home-charts";
import { Axis, colorOf, DayBar, PANEL, PanelHead, PersonStats, scaleOf, TeamCharts, type Scale, type WeekHours } from "./charts";
import { checksDetail, daysDetail, hoursDetail, weekRow } from "./details";
import { ImportDialog } from "./import";
import { PeriodPicker } from "./picker";

export type DeskDay = HelperDay & { version: number };
export interface Person {
  id: string;
  name: string;
  current: boolean;
  /** Un lien a déjà été créé */
  link: boolean;
  active: boolean;
  /** L'aide a choisi son code */
  pin: boolean;
  /** Son téléphone accepte le rappel du vendredi */
  push: boolean;
  seen: string | null;
  days: DeskDay[];
  week?: HelperWeek;
  history: WeekHours[];
}
/** Journée à créer : personne et date proposées */
type NewDay = { employee: string; date: string };
export const STATE: Record<ReturnType<typeof weekState>, { label: string; tone: Tone }> = {
  ok: { label: "Validée", tone: "ok" },
  ask: { label: "Correction demandée", tone: "bad" },
  todo: { label: "À valider", tone: "warn" },
  open: { label: "Pas encore signée", tone: "muted" },
  none: { label: "Rien de saisi", tone: "muted" },
};
const when = (s: string) => new Date(s).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
/** Garde la personne choisie dans l'adresse, sans recharger la page */
export const keepPerson = (id: string) => {
  const u = new URL(location.href);
  u.searchParams.set("aide", id);
  window.history.replaceState(null, "", u);
};
export const sum = (d: HelperDay[]) => d.reduce((n, x) => n + (x.end_min == null ? 0 : workOf(x)), 0);
/** Remarques sur une journée, dans l'ordre d'importance */
export function marks(d: HelperDay, today: string, rule: PauseRule): { t: string; tone: Tone }[] {
  return [
    ...(d.end_min == null ? [d.date < today ? { t: "Fin oubliée", tone: "bad" as Tone } : { t: d.pause_from != null ? "En pause" : "En tournée", tone: "info" as Tone }] : []),
    ...flagsOf(d, rule).map((t) => ({ t, tone: "warn" as Tone })),
    ...(d.fixes.length ? [{ t: "Corrigée", tone: "violet" as Tone }] : d.manual && !d.added_by ? [{ t: "Saisie à la main", tone: "violet" as Tone }] : []),
    ...(d.added_by ? [{ t: "Ajoutée au bureau", tone: "violet" as Tone }] : []),
    ...(d.late ? [{ t: "Reçue plus tard", tone: "muted" as Tone }] : []),
  ];
}

export function HelpersView({ people, monday, today, todo, names, rule, selected, history, drivers, trucks }: { people: Person[]; monday: string; today: string; todo: { employee_id: string; monday: string }[]; names: Record<string, string>; rule: PauseRule; selected?: string; history: WeekHours[]; drivers: string[]; trucks: string[] }) {
  const write = canWrite(usePerms(), "heures");
  const [sel, setSel] = useState(selected);
  // un lien « à valider » ouvre directement la bonne personne
  useEffect(() => setSel(selected), [selected, monday]);
  const pick = (id: string) => {
    setSel(id);
    keepPerson(id);
  };
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState<NewDay | null>(null);
  const [load, setLoad] = useState(false);
  const p = people.find((x) => x.id === sel) || people[0];
  const current = mondayOf(today);
  const who = p ? `&aide=${p.id}` : "";
  const all = Array.from({ length: 7 }, (_, i) => shift(monday, i));
  const cols = all.filter((x, i) => i < 5 || people.some((q) => q.days.some((d) => d.date === x)));
  const last = cols.length > 5 ? all.indexOf(cols[cols.length - 1]) : 4;
  const everyDay = people.flatMap((x) => x.days);
  const worked = people.filter((x) => x.days.length);
  const done = everyDay.filter((d) => d.end_min != null);
  const total = sum(everyDay);
  const before = history[history.length - 2]?.min ?? 0;
  const forgotten = everyDay.filter((d) => d.end_min == null && d.date < today).length;
  const flagged = everyDay.filter((d) => flagsOf(d, rule).length).length;
  const asked = people.filter((x) => weekState(x.week, x.days) === "ask").length;
  const waiting = people.filter((x) => weekState(x.week, x.days) === "todo").length + todo.length;
  const validated = people.filter((x) => x.week?.validated_at).length;
  const toCheck = [forgotten && plural(forgotten, "fin oubliée", "fins oubliées"), flagged && `${flagged} pour la pause ou la durée`, asked && plural(asked, "correction demandée", "corrections demandées")].filter(Boolean).join(", ");
  // jour proposé : aujourd'hui sur la semaine en cours, sinon le premier jour sans saisie
  const suggest = (q: Person): NewDay => ({ employee: q.id, date: monday === current && !q.days.some((d) => d.date === today) ? today : all.find((x) => x <= today && !q.days.some((d) => d.date === x)) || (monday === current ? today : monday) });
  // une ligne du détail ouvre la journée : la bonne personne, puis sa semaine à l'écran
  const openDay = (id: string) => ({
    onClick: () => {
      pick(id);
      requestAnimationFrame(() => document.getElementById("semaine-aide")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    },
  });
  const nav = "press grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-(--track)";
  const scale = scaleOf(everyDay);
  const states = people.map((x) => weekState(x.week, x.days));
  const count = (s: (typeof states)[number]) => states.filter((x) => x === s).length;
  // heures cumulées, jour après jour, jusqu'à aujourd'hui
  const climb = [0, ...cols.filter((x) => x <= today).map((x) => sum(everyDay.filter((d) => d.date <= x)))];
  const excel = async () => {
    setBusy(true);
    try {
      await downloadWorkbook(`heures-aides-chauffeurs-${monday}`, buildHelpersWorkbook(people, monday, rule), "xlsx", false);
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
        subtitle="Saisies sur leur téléphone, signées en fin de semaine, puis validées ici"
        actions={
          <>
            {write && people.length > 0 && (
              <Button variant="outline" onClick={() => setLoad(true)}>
                <FileUp className="h-4 w-4" /> Importer
              </Button>
            )}
            <Button variant="outline" loading={busy} disabled={!everyDay.length} onClick={excel}>
              <FileSpreadsheet className="h-4 w-4" /> Exporter en Excel
            </Button>
            {write && p && (
              <Button onClick={() => setAdd(suggest(p))}>
                <Plus className="h-4 w-4" /> Ajouter une journée
              </Button>
            )}
          </>
        }
      />

      {todo.length > 0 && (
        <section className={cn(PANEL, "mb-3.5 !border-warn/50")}>
          <p className="text-sm font-semibold">
            {todo.length === 1 ? "Une autre semaine attend" : `${todo.length} autres semaines attendent`} une validation
          </p>
          <ul className="mt-1 flex flex-wrap gap-x-5 text-sm">
            {todo.slice(0, 20).map((x) => (
              <li key={x.employee_id + x.monday}>
                <Link className="inline-flex min-h-9 items-center text-brand hover:underline" href={`/aides-chauffeurs?semaine=${x.monday}&aide=${x.employee_id}`}>
                  {names[x.employee_id] || "Aide-chauffeur"}, {weekLabel(x.monday)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <div className="glass flex max-w-full items-center gap-1 !rounded-full p-1">
        <Link className={nav} href={`/aides-chauffeurs?semaine=${shift(monday, -7)}${who}`} aria-label="Semaine précédente">
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <p className={cn("min-w-0 py-1 pl-1 text-[15px] font-semibold", monday < current ? "pr-1" : "pr-4")}>Semaine {weekLabel(monday, last)}</p>
        {monday < current && (
            <Link className={nav} href={`/aides-chauffeurs?semaine=${shift(monday, 7)}${who}`} aria-label="Semaine suivante">
              <ChevronRight className="h-4 w-4" />
            </Link>
        )}
        </div>
        {monday < current && (
            <Link className="inline-flex min-h-10 items-center px-2 text-sm text-brand hover:underline" href={`/aides-chauffeurs${p ? `?aide=${p.id}` : ""}`}>
              Cette semaine
            </Link>
        )}
        <PeriodPicker today={today} aide={p?.id} />
      </div>

      {!p ? (
        <section className={PANEL}>
          <Empty icon={<UsersRound className="h-5 w-5" />} title="Aucun aide-chauffeur">
            Les collaborateurs actifs dont le poste est « Aide-chauffeur » apparaissent ici.
          </Empty>
        </section>
      ) : (
        <>
          <div className="mb-3.5 grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
            <Kpi glass index={0} label="Heures de la semaine" value={total} format={fmtDur} sub={`${fmtDur(before)} la semaine précédente`} detail={() => hoursDetail(people, openDay, before)}>
              <Area values={climb} />
            </Kpi>
            <Kpi glass index={1} label="Journées saisies" value={everyDay.length} sub={done.length ? `${worked.length} sur ${people.length} aides, ${fmtDur(total / done.length)} par jour en moyenne` : `${worked.length} sur ${people.length} aides`} detail={() => daysDetail(people, today, openDay)}>
              <Stems on={worked.length} total={people.length} />
            </Kpi>
            <Kpi glass index={2} label="Semaines à valider" value={waiting} tone={waiting ? "warn" : "ink"} sub={todo.length ? `dont ${todo.length} sur une autre période` : worked.length ? `${validated} sur ${worked.length} validées pour la semaine affichée` : "aucune en attente"} detail={() => ({
                rows: [
                  ...todo.map((x) => weekRow({ id: x.employee_id, name: names[x.employee_id] || "Aide-chauffeur" }, x.monday, STATE.todo)),
                  ...[...people].sort((a, b) => +(weekState(b.week, b.days) === "todo") - +(weekState(a.week, a.days) === "todo")).map((x) => ({ ...weekRow(x, monday, STATE[weekState(x.week, x.days)], x.days), href: undefined, ...openDay(x.id) })),
                ],
                one: "semaine",
              })} atZero>
              <Steps items={[["À signer", count("open") + count("ask")], ["À valider", count("todo")], ["Validées", count("ok")]]} />
            </Kpi>
            <Kpi glass index={3} label="Points à vérifier" value={forgotten + flagged + asked} tone={forgotten + asked ? "bad" : flagged ? "warn" : "ink"} sub={toCheck || "rien à signaler cette semaine"} detail={() =>
                checksDetail(people, today, rule, openDay, people.filter((x) => weekState(x.week, x.days) === "ask").map((x) => ({ id: "a" + x.id, title: x.name, sub: x.week?.ask || undefined, tag: { t: STATE.ask.label, tone: STATE.ask.tone }, group: STATE.ask.label, ...openDay(x.id) })))
              }>
              <Steps items={[["Fins", forgotten], ["Pauses", flagged], ["Demandes", asked]]} />
            </Kpi>
          </div>
          <section className={PANEL}>
            <PanelHead title="La semaine de l'équipe" note="Une ligne ouvre la semaine de la personne, juste en dessous" />
            <div className="grid items-center gap-6 xl:grid-cols-[180px_minmax(0,1fr)]">
              <div className="hidden xl:block">
                <Rings values={people.map((x) => sum(x.days))} full={35 * 60} value={fmtDur(total)} label="au total cette semaine" />
                <p className="text-center text-xs text-muted">Plein à 35 h</p>
              </div>
              <div className="hidden overflow-x-auto lg:block">
                <table style={{ minWidth: 250 + cols.length * 116 }} className="w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1.5 text-sm">
                  <thead>
                    <tr className="text-left text-[13px] text-muted">
                      <th className="w-[180px] px-3 font-medium xl:w-[210px]">Aide-chauffeur</th>
                      {cols.map((x) => (
                        <th key={x} className={cn("px-1 text-center font-medium whitespace-nowrap", x === today && "font-bold text-ink")}>
                          {dayName(x)} {Number(x.slice(8))}
                        </th>
                      ))}
                      <th className="w-[76px] px-3 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((q, i) => {
                      const s = STATE[states[i]];
                      const on = q.id === p.id;
                      return (
                        <tr key={q.id} onClick={() => pick(q.id)} className={cn("group cursor-pointer", on ? "[&>td]:bg-(--track)" : "hover:[&>td]:bg-(--tile)")}>
                          <td className="rounded-l-2xl py-2 pr-2 pl-3">
                            <button type="button" aria-pressed={on} className="flex items-center gap-2 text-left font-semibold">
                              <i aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(i) }} />
                              {q.name}
                            </button>
                            <Badge tone={s.tone} className="mt-1">
                              {s.label}
                            </Badge>
                          </td>
                          {cols.map((x) => {
                            const d = q.days.find((y) => y.date === x);
                            return (
                              // hauteur fictive : la case remplit alors toute la ligne
                              <td key={x} className="h-px px-[3px] py-2">
                                {d ? (
                                  <div className="tile flex h-full min-h-16 flex-col justify-center px-1 py-2 text-center">
                                    <p className="tabular text-[15px] leading-tight font-semibold">{d.end_min == null ? "–" : fmtDur(workOf(d))}</p>
                                    <p className="tabular text-xs whitespace-nowrap text-muted">{d.end_min == null ? `depuis ${fmtDur(d.start_min)}` : `${fmtDur(d.start_min)} à ${fmtDur(d.end_min)}`}</p>
                                    <DayBar d={d} scale={scale} color={colorOf(i)} className="mx-1.5 mt-1.5 h-[5px]" />
                                    <Marks list={marks(d, today, rule)} className="justify-center" />
                                  </div>
                                ) : (
                                  <div className="grid h-full min-h-16 place-items-center rounded-[0.95rem] border border-dashed border-(--track) text-muted">{x <= today && "–"}</div>
                                )}
                              </td>
                            );
                          })}
                          <td className="tabular rounded-r-2xl py-2 pr-3 pl-2 text-right text-base font-semibold">{fmtDur(sum(q.days))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="-mx-2 grid gap-1.5 md:grid-cols-2 lg:hidden">
                {people.map((q, i) => {
                  const s = STATE[states[i]];
                  return (
                    <li key={q.id}>
                      <button type="button" aria-pressed={q.id === p.id} onClick={() => pick(q.id)} className={cn("block w-full rounded-2xl px-3 py-3 text-left", q.id === p.id ? "bg-(--track)" : "bg-(--tile)")}>
                        <span className="flex items-center gap-2">
                          <i aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(i) }} />
                          <span className="min-w-0 flex-1 truncate font-semibold">{q.name}</span>
                          <span className="tabular text-base font-semibold">{fmtDur(sum(q.days))}</span>
                        </span>
                        <span className="mt-2.5 grid auto-cols-fr grid-flow-col gap-1.5" aria-hidden>
                          {cols.map((x) => {
                            const d = q.days.find((y) => y.date === x);
                            return (
                              <span key={x} className="grid gap-1 text-center text-xs text-muted">
                                {dayName(x).slice(0, 3)}
                                {d ? <DayBar d={d} scale={scale} color={colorOf(i)} /> : <span className="h-1.5 rounded-full border border-dashed border-(--track)" />}
                              </span>
                            );
                          })}
                        </span>
                        <Badge tone={s.tone} className="mt-2.5">
                          {s.label}
                        </Badge>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
          <div id="semaine-aide" className="mt-3.5 grid scroll-mt-24 items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <Detail key={p.id + monday} p={p} scale={scale} color={colorOf(people.indexOf(p))} monday={monday} last={last} today={today} rule={rule} write={write} onAdd={(date) => setAdd({ employee: p.id, date })} drivers={drivers} trucks={trucks} />
            <div className="grid gap-3.5">
              <PersonStats key={"s" + p.id} id={p.id} name={p.name} days={p.days} history={p.history} />
              {write && <Access key={p.id} p={p} />}
            </div>
          </div>
          <TeamCharts history={history} people={people} selected={p.id} onPick={(id) => openDay(id).onClick()} />
        </>
      )}
      {add && <DayDialog key={add.employee + add.date} people={people} employee={add.employee} date={add.date} today={today} drivers={drivers} trucks={trucks} onClose={() => setAdd(null)} onSaved={pick} />}
      {load && <ImportDialog people={people} monday={monday} onClose={() => setLoad(false)} />}
    </>
  );
}

export const Marks = ({ list, className }: { list: { t: string; tone: Tone }[]; className?: string }) =>
  list.length ? (
    <div className={cn("mt-1.5 flex flex-wrap gap-1", className)}>
      {list.map((m) => (
        <Badge key={m.t} tone={m.tone}>
          {m.t}
        </Badge>
      ))}
    </div>
  ) : null;

function useAction() {
  const [pending, start] = useTransition();
  const run = (f: () => Promise<ActionResult>, ok: string, then?: () => void) =>
    start(async () => {
      const r = await f().catch((): ActionResult => ({ ok: false, error: "Pas de réponse du serveur. Réessayez." }));
      if (!r.ok) return void toast.error(r.error);
      toast.success(ok);
      then?.();
    });
  return { pending, run };
}

/** Une journée : le jour, la barre horaire, la durée et ses actions */
const ROW = "grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 sm:grid-cols-[92px_minmax(0,1fr)_84px]";
const ICON = "press grid h-10 w-10 place-items-center rounded-full hover:bg-(--track)";

function Detail({ p, scale, color, monday, last, today, rule, write, onAdd, drivers, trucks }: { p: Person; scale: Scale; color: string; monday: string; last: number; today: string; rule: PauseRule; write: boolean; onAdd: (date: string) => void; drivers: string[]; trucks: string[] }) {
  const { pending, run } = useAction();
  const [ask, setAsk] = useState(false);
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState(false);
  const [edit, setEdit] = useState<DeskDay | null>(null);
  const [drop, setDrop] = useState<DeskDay | null>(null);
  // ceux qui gèrent les heures voient aussi les jours passés sans saisie, pour les compléter
  const rows = Array.from({ length: 7 }, (_, i) => shift(monday, i)).flatMap((date, i): { date: string; d?: DeskDay }[] => {
    const d = p.days.find((x) => x.date === date);
    return d ? [{ date, d }] : write && i < 5 && date <= today ? [{ date }] : [];
  });
  const w = p.week;
  const state = weekState(w, p.days);
  const total = weekTotal(p.days);
  const print = async () => {
    setPdf(true);
    try {
      await downloadHelperPdf(p, monday, last);
      toast.success("Fiche prête", { description: "Le fichier est dans vos téléchargements." });
    } catch {
      toast.error("Fiche impossible à préparer");
    } finally {
      setPdf(false);
    }
  };
  return (
    <section className={PANEL}>
      <PanelHead title={p.name} note={`Semaine ${weekLabel(monday, last)}`}>
        <div className="flex items-center gap-3">
          <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
          <p className="tabular text-2xl leading-none font-semibold">{fmtDur(sum(p.days))}</p>
        </div>
      </PanelHead>
      {rows.length ? (
        <>
          {p.days.length > 0 && (
            <div className={cn("hidden sm:grid", ROW)}>
              <span />
              <Axis scale={scale} />
            </div>
          )}
          <ul>
            {rows.map(({ date, d }) => (
              <li key={date} className={cn("grid border-t border-(--track) py-3 text-sm", ROW, !d && "items-center py-1.5")}>
                <p className="font-semibold max-sm:self-center">
                  {dayName(date)} {Number(date.slice(8))}
                </p>
                {d ? (
                  <div className="min-w-0 max-sm:order-last max-sm:col-span-full">
                    <DayBar d={d} scale={scale} color={color} className="mt-[5px] mb-2 h-2.5" />
                    <p>
                      <span className="tabular font-medium">
                        {d.end_min == null ? `Depuis ${fmtDur(d.start_min)}` : `${fmtDur(d.start_min)} à ${fmtDur(d.end_min)}`}
                      </span>
                      <span className="text-muted">{d.pause_min ? `, pause ${d.pause_min} min` : d.end_min == null ? "" : ", sans pause"}</span>
                    </p>
                    <p className="break-words text-muted">{[d.driver, d.truck, d.tour && `tournée ${d.tour}`].filter(Boolean).join(", ")}</p>
                    {d.added_by && <p className="text-violet">Ajoutée par {d.added_by}</p>}
                    {d.fixes.map((f, i) => (
                      <p key={i} className="text-violet">
                        {fixText(f)}
                      </p>
                    ))}
                    <Marks list={marks(d, today, rule)} />
                  </div>
                ) : (
                  <p className="text-muted max-sm:hidden">Rien de saisi</p>
                )}
                <div className="flex items-center justify-end gap-1 sm:flex-col sm:items-end sm:justify-start">
                  {d ? (
                    <>
                      <p className="tabular text-base leading-tight font-semibold">{d.end_min == null ? "–" : fmtDur(workOf(d))}</p>
                      {write && (
                        <div className="-mr-2 flex">
                          <button type="button" className={ICON} onClick={() => setEdit(d)} title="Modifier" aria-label={`Modifier ${dayLong(d.date)}`}>
                            <Pencil className="h-4 w-4" />
                            <span className="sr-only">Modifier</span>
                          </button>
                          <button type="button" className={cn(ICON, "text-bad")} onClick={() => setDrop(d)} title="Supprimer" aria-label={`Supprimer ${dayLong(d.date)}`}>
                            <Trash2 className="h-4 w-4" />
                            <span className="sr-only">Supprimer</span>
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" className="-mr-2" onClick={() => onAdd(date)} aria-label={`Ajouter ${dayLong(date)}`}>
                      <Plus className="h-3.5 w-3.5" /> Ajouter
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="border-t border-(--track) pt-4 text-sm text-muted">Aucune heure saisie cette semaine.</p>
      )}
      <div className="mt-4 grid gap-4">
        {w?.ask && (
          <div className="rounded-xl bg-bad/10 px-4 py-3 text-sm">
            <p className="font-medium text-bad">Correction demandée{w.ask_by ? ` par ${w.ask_by}` : ""}</p>
            <p className="mt-0.5 break-words">{w.ask}</p>
          </div>
        )}
        {w?.validated_at && !w.signed_at && (
          <p className="text-sm text-muted">
            Validée par {w.validated_by_name} le {when(w.validated_at)}, sans signature de l&apos;aide
          </p>
        )}
        {w?.signed_at && (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {w.signature && <img src={w.signature} alt={`Signature de ${p.name}`} className="h-16 rounded-lg border border-line bg-white px-2" />}
            <div className="text-muted">
              <p>{onPaper(w) ? `Signée sur la fiche papier le ${new Date(w.signed_at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" })}` : `Signée le ${when(w.signed_at)}`}</p>
              {w.validated_at && (
                <p>
                  Validée par {w.validated_by_name} le {when(w.validated_at)}
                </p>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {write && state === "todo" && (
            <Button loading={pending} onClick={() => total != null && run(() => validateWeek(p.id, monday, total), "Semaine validée")}>
              <Check className="h-4 w-4" /> Valider la semaine
            </Button>
          )}
          {write && p.current && p.link && p.active && monday >= SIGN_FROM && (
            <Button variant="outline" disabled={pending} onClick={() => setAsk(true)}>
              <MessageSquareWarning className="h-4 w-4" /> Demander une correction
            </Button>
          )}
          <Button variant="outline" loading={pdf} disabled={!p.days.length} onClick={print}>
            <FileText className="h-4 w-4" /> Fiche PDF pour la paie
          </Button>
        </div>
        {write && state === "open" && <p className="text-sm text-muted">Vous pourrez valider quand la semaine sera signée.</p>}
      </div>
      {edit && <DayDialog key={edit.date} people={[p]} employee={p.id} date={edit.date} d={edit} today={today} drivers={drivers} trucks={trucks} onClose={() => setEdit(null)} />}
      <Dialog
        open={!!drop}
        onClose={() => setDrop(null)}
        title="Supprimer cette journée ?"
        subtitle={drop ? `${p.name}, ${dayLong(drop.date)}` : ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDrop(null)}>
              Annuler
            </Button>
            <Button variant="danger" loading={pending} onClick={() => drop && run(() => deleteDay(p.id, drop.date, drop.version), "Journée supprimée", () => setDrop(null))}>
              Supprimer la journée
            </Button>
          </>
        }
      >
        <p className="text-sm">
          Ses heures disparaîtront de ton écran, du téléphone et des exports. {w?.signed_at && monday >= SIGN_FROM && "La semaine est déjà signée : il faudra la signer à nouveau."}
        </p>
      </Dialog>
      <Dialog
        open={ask}
        dirty={!!text.trim()}
        onClose={() => (setAsk(false), setText(""))}
        title="Demander une correction"
        subtitle={`${p.name}, semaine ${weekLabel(monday, last)}`}
        footer={
          <>
            <DialogCancel />
            <Button loading={pending} disabled={!text.trim()} onClick={() => run(() => askFix(p.id, monday, text), "Demande envoyée", () => (setAsk(false), setText("")))}>
              Envoyer la demande
            </Button>
          </>
        }
      >
        <Field label="Que faut-il corriger ?" hint={`Le message s'affichera en haut de son application, à la prochaine ouverture. ${w?.signed_at ? "Il faudra signer à nouveau la semaine." : ""}`}>
          <Textarea name="ask" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Exemple : vérifie ta pause de mardi" autoFocus />
        </Field>
      </Dialog>
    </section>
  );
}

const toInput = (m: number | null) => (m == null ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
const fromInput = (s: string) => (/^\d{2}:\d{2}/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)) : null);

/** Crée une journée, ou modifie d si elle est donnée */
function DayDialog({ people, employee, date, d, today, drivers, trucks, onClose, onSaved }: { people: Person[]; employee: string; date: string; d?: DeskDay; today: string; drivers: string[]; trucks: string[]; onClose: () => void; onSaved?: (employee: string) => void }) {
  const { pending, run } = useAction();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const formId = useId();
  const [first] = useState({ employee, date, start: toInput(d?.start_min ?? null), end: toInput(d?.end_min ?? null), pause: d ? String(d.pause_min) : "", driver: d?.driver || "", truck: d?.truck || "", tour: d?.tour || "" });
  const [v, setV] = useState(first);
  const p = people.find((x) => x.id === v.employee) || people[0];
  const signed = p.week?.signed_at && p.week.monday >= SIGN_FROM && mondayOf(v.date || date) === mondayOf(date);
  const [error, setError] = useState<{ f: string; t: string } | null>(null);
  /** Message sous le champ concerné, qui reçoit le focus */
  const refuse = (f: keyof typeof v, t: string) => {
    setError({ f, t });
    (form.current?.elements.namedItem(f) as HTMLElement | null)?.focus();
  };
  const says = (k: keyof typeof v) => (error?.f === k ? error.t : undefined);
  const bind = (k: keyof typeof v) => ({ name: k, value: v[k], "aria-invalid": error?.f === k || undefined, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  const save = () => {
    if (pending) return;
    if (!v.date) return refuse("date", "Indique la date.");
    if (v.date > today) return refuse("date", "Cette journée n'est pas encore arrivée.");
    if (!d && p.days.some((x) => x.date === v.date)) return refuse("date", `${p.name} a déjà des heures ce jour-là. Ferme cette fenêtre et utilise « Modifier ».`);
    const start_min = fromInput(v.start), end_min = fromInput(v.end);
    if (start_min == null || end_min == null) return refuse(start_min == null ? "start" : "end", "Indique les deux heures.");
    if (!/^\d{1,3}$/.test(v.pause.trim())) return refuse("pause", "Indique la pause en minutes, 0 s'il n'y en a pas.");
    if (!v.driver.trim()) return refuse("driver", "Indique le chauffeur.");
    const h = { start_min, end_min, pause_min: Number(v.pause) };
    const err = checkHours(h, v.date, Date.now());
    if (err) return refuse(badField(h), err);
    setError(null);
    const full = { ...h, driver: v.driver.trim(), truck: v.truck.trim() || null, tour: v.tour.trim() || null };
    if (d) return run(() => saveDay(p.id, d.date, d.version, full), "Journée modifiée", onClose);
    run(() => addDay(p.id, v.date, full), "Journée ajoutée", () => {
      onClose();
      onSaved?.(p.id);
      // la journée peut tomber dans une autre semaine que celle affichée
      if (mondayOf(v.date) !== mondayOf(date)) router.push(`/aides-chauffeurs?semaine=${mondayOf(v.date)}&aide=${p.id}`);
    });
  };
  return (
    <Dialog
      open
      dirty={JSON.stringify(v) !== JSON.stringify(first)}
      onClose={onClose}
      title={d ? "Modifier la journée" : "Ajouter une journée"}
      subtitle={d ? `${p.name}, ${dayLong(d.date)}` : "Pour des heures qui n'ont pas été saisies sur le téléphone"}
      footer={
        <>
          <DialogCancel />
          <Button type="submit" form={formId} loading={pending}>
            {d ? "Enregistrer" : "Ajouter la journée"}
          </Button>
        </>
      }
    >
      <form
        ref={form}
        id={formId}
        noValidate
        onChange={() => setError(null)}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {!d && (
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <Field label="Aide-chauffeur">
              <Select options={people.map((x): [string, string] => [x.id, x.name])} {...bind("employee")} />
            </Field>
            <Field label="Date" error={says("date")}>
              <Input type="date" max={today} className="tabular" {...bind("date")} />
            </Field>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Prise en charge" error={says("start")}>
            <Input type="time" className="tabular" {...bind("start")} />
          </Field>
          <Field label="Fin de tournée" error={says("end")}>
            <Input type="time" className="tabular" {...bind("end")} />
          </Field>
          <Field label="Pause, en minutes" error={says("pause")}>
            <Input inputMode="numeric" className="tabular" {...bind("pause")} />
          </Field>
          <Field label="Chauffeur" error={says("driver")}>
            <Input maxLength={80} list="helper-drivers" autoComplete="off" {...bind("driver")} />
          </Field>
          <Field label="Camion">
            <Input maxLength={80} list="helper-trucks" autoComplete="off" {...bind("truck")} />
          </Field>
          <Field label="N° de tournée">
            <Input maxLength={20} {...bind("tour")} />
          </Field>
        </div>
        <datalist id="helper-drivers">
          {drivers.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <datalist id="helper-trucks">
          {trucks.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <p className="mt-4 text-sm text-muted">
          {d ? "L'heure d'origine et ton nom restent visibles, ici et sur son téléphone." : "Ton nom s'affichera ici à côté de la journée."} {signed && "La semaine est déjà signée : il faudra la signer à nouveau."}
        </p>
      </form>
    </Dialog>
  );
}

function Access({ p }: { p: Person }) {
  const { pending, run } = useAction();
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const cut = p.link && !p.active;
  const copy = async () => {
    setBusy(true);
    const r = await getHelperLink(p.id).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur. Réessayez." }));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    const text = `Bonjour, voici ton lien personnel pour noter tes heures : ${location.origin}${r.path}\n${p.pin ? "Ouvre-le et tape ton code à 4 chiffres." : "À la première ouverture, tu choisiras un code à 4 chiffres."} Ce lien est à toi, ne le partage pas.`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Message copié", { description: "Collez-le dans un SMS ou WhatsApp." });
    } catch {
      // copie refusée par le navigateur : on montre le lien
      setShown(location.origin + r.path);
    }
  };
  return (
    <section className={PANEL}>
      <PanelHead title={`Accès de ${p.name}`} note={cut ? "Coupé : son lien ne s'ouvre plus" : !p.current ? "Ne fait plus partie des aides-chauffeurs : son lien ne s'ouvre plus" : !p.link ? "Aucun lien envoyé pour l'instant" : p.pin ? "Lien actif, code choisi" : "Lien créé, code pas encore choisi"} />
      <div className="grid gap-2">
        {p.seen && <p className="mb-1 text-[13px] text-muted">Dernière ouverture le {when(p.seen)}</p>}
        {p.pin && p.current && !cut && <p className={cn("mb-1 text-[13px]", p.push ? "text-muted" : "text-warn")}>{p.push ? "Rappel du vendredi activé sur son téléphone" : "Rappel du vendredi pas encore activé sur son téléphone"}</p>}
        {p.current && !cut && (
          <Button variant="outline" loading={busy} onClick={copy}>
            <Copy className="h-4 w-4" /> Copier le message avec son lien
          </Button>
        )}
        {shown && <Input readOnly value={shown} onFocus={(e) => e.target.select()} aria-label="Lien personnel" />}
        {p.pin && !cut && (
          <Button variant="outline" disabled={pending} onClick={() => confirm(`Réinitialiser le code de ${p.name} ? Un nouveau code sera à choisir à la prochaine ouverture du lien.`) && run(() => setAccess(p.id, "pin"), "Code réinitialisé")}>
            <KeyRound className="h-4 w-4" /> Réinitialiser son code
          </Button>
        )}
        {p.link && !cut && (
          <Button variant="danger" disabled={pending} onClick={() => confirm(`Couper l'accès de ${p.name} ? Son lien ne s'ouvrira plus. Ses heures déjà envoyées sont conservées.`) && run(() => setAccess(p.id, "cut"), "Accès coupé")}>
            <Link2Off className="h-4 w-4" /> Couper son accès
          </Button>
        )}
        {cut && (
          <Button variant="outline" loading={pending} onClick={() => run(() => setAccess(p.id, "restore"), "Accès rétabli : envoyez-lui son nouveau lien")}>
            Rétablir avec un nouveau lien
          </Button>
        )}
      </div>
    </section>
  );
}
