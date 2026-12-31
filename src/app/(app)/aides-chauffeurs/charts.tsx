"use client";
import { workOf, type HelperDay } from "@/lib/domain/aides";
import { fmtShort } from "@/lib/domain/dates";
import { fmtDur } from "@/lib/domain/worktime";
import { cn } from "@/lib/utils";
import { Columns, RING } from "../home-charts";

export const PANEL = "glass min-w-0 p-4 sm:p-5";
export interface WeekHours {
  monday: string;
  min: number;
}
/** Couleur d'une personne : la même partout, dans l'ordre de la liste */
export const colorOf = (i: number) => RING[i] ?? "var(--muted)";
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);

export function PanelHead({ title, note, children }: { title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-[17px] leading-tight">{title}</h2>
        {note && <p className="mt-1 text-[13px] text-muted">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** Heures du jour montrées par les barres, à l'heure ronde, communes à toute la semaine */
export type Scale = [number, number];
export const scaleOf = (days: HelperDay[]): Scale => [Math.floor(Math.min(300, ...days.map((d) => d.start_min)) / 60) * 60, Math.ceil(Math.max(900, ...days.map((d) => d.end_min ?? d.start_min + 60)) / 60) * 60];
const pc = (m: number, [a, b]: Scale) => ((m - a) / (b - a)) * 100;

/** De la prise en charge à la fin de tournée. Dessin seul : les heures sont écrites à côté. */
export function DayBar({ d, scale, color, className }: { d: HelperDay; scale: Scale; color: string; className?: string }) {
  const open = d.end_min == null;
  return (
    <span aria-hidden className={cn("relative block h-1.5 overflow-hidden rounded-full bg-(--track)", className)}>
      <i className={cn("absolute inset-y-0 rounded-full", open && "opacity-50")} style={{ left: `${pc(d.start_min, scale)}%`, right: `${100 - pc(d.end_min ?? d.start_min + 60, scale)}%`, background: color }} />
    </span>
  );
}

export function Axis({ scale }: { scale: Scale }) {
  const [a, b] = scale;
  const step = b - a > 720 ? 240 : 120;
  const ticks = Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
  return (
    <span aria-hidden className="tabular relative block h-4 text-xs text-muted">
      {ticks.map((t) => (
        <span key={t} className={cn("absolute", t === a ? "" : t === b ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${pc(t, scale)}%` }}>
          {t / 60}h
        </span>
      ))}
    </span>
  );
}

/** Huit semaines en colonnes ; chacune ouvre sa semaine */
function WeekColumns({ history, aide }: { history: WeekHours[]; aide: string }) {
  const last = history[history.length - 1]?.monday;
  return (
    <Columns
      data={history.map((w) => ({
        label: fmtShort(w.monday),
        value: w.min,
        text: w.min ? `${Math.round(w.min / 60)} h` : "0",
        on: w.monday === last,
        title: `Semaine du ${fmtShort(w.monday)} : ${fmtDur(w.min)}`,
        href: `/aides-chauffeurs?semaine=${w.monday}&aide=${aide}`,
      }))}
    />
  );
}

/** Repères d'une personne : sa semaine en moyennes, et ses huit dernières semaines */
export function PersonStats({ id, name, days, history }: { id: string; name: string; days: HelperDay[]; history: WeekHours[] }) {
  const done = days.filter((d) => d.end_min != null);
  const weeks = history.filter((w) => w.min > 0);
  const facts: [string, number | null, (n: number) => string][] = [
    ["Prise en charge", mean(days.map((d) => d.start_min)), fmtDur],
    ["Journée", mean(done.map((d) => workOf(d))), fmtDur],
    ["Pause", mean(done.map((d) => d.pause_min)), (n) => `${Math.round(n)} min`],
    ["Semaine travaillée", mean(weeks.map((w) => w.min)), fmtDur],
  ];
  return (
    <section className={PANEL}>
      <PanelHead title={`Repères de ${name}`} note="Moyennes de la semaine, et 8 dernières semaines" />
      <dl className="grid grid-cols-2 gap-2">
        {facts.map(([label, v, say]) => (
          <div key={label} className="tile flex flex-col-reverse justify-end px-3 py-2.5">
            <dd className="tabular text-xl leading-tight font-semibold">{v == null ? "–" : say(v)}</dd>
            <dt className="text-[13px] text-muted">{label}</dt>
          </div>
        ))}
      </dl>
      {weeks.length ? <WeekColumns history={history} aide={id} /> : <p className="mt-4 text-sm text-muted">Aucune heure sur les 8 dernières semaines.</p>}
    </section>
  );
}

export function TeamCharts({ history, people, selected, onPick }: { history: WeekHours[]; people: { id: string; name: string; history: WeekHours[] }[]; selected: string; onPick: (id: string) => void }) {
  const ranked = people
    .map((p, i) => ({ ...p, color: colorOf(i), min: p.history.reduce((n, w) => n + w.min, 0), weeks: p.history.filter((w) => w.min).length }))
    .filter((p) => p.min > 0)
    .sort((a, b) => b.min - a.min);
  return (
    <div className="mt-3.5 grid gap-3.5 lg:grid-cols-2">
      <section className={PANEL}>
        <PanelHead title="Heures de l'équipe par semaine" note="8 semaines, pauses déduites. Une colonne ouvre sa semaine." />
        {history.some((w) => w.min) ? <WeekColumns history={history} aide={selected} /> : <p className="text-sm text-muted">Aucune heure sur cette période.</p>}
      </section>
      <section className={PANEL}>
        <PanelHead title="Répartition par aide-chauffeur" note="Total des 8 mêmes semaines" />
        {ranked.length ? (
          <ul className="-mx-2 grid gap-1">
            {ranked.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onPick(p.id)} className="block w-full rounded-xl px-2 py-2 text-left hover:bg-(--tile)">
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-semibold">{p.name}</span>
                    <span className="tabular shrink-0 text-muted">
                      {p.weeks} sem. <b className="ml-1.5 font-semibold text-ink">{fmtDur(p.min)}</b>
                    </span>
                  </span>
                  <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-(--track)">
                    <i className="block h-full rounded-full" style={{ width: `${(p.min / ranked[0].min) * 100}%`, background: p.color }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Aucune heure terminée sur ces semaines.</p>
        )}
      </section>
    </div>
  );
}
