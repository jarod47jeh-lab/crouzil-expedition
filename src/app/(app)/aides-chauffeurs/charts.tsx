"use client";
import { Bars, RankBars } from "@/components/charts/charts";
import { Card, CardHeader } from "@/components/ui/card";
import { workOf, type HelperDay } from "@/lib/domain/aides";
import { fmtShort } from "@/lib/domain/dates";
import { fmtDur } from "@/lib/domain/worktime";

export interface WeekHours {
  monday: string;
  min: number;
}
const COLOR = "var(--info)";
const hours = (v: number) => fmtDur(v * 60);
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);

function WeekBars({ history, height }: { history: WeekHours[]; height: number }) {
  return (
    <>
      <div aria-hidden>
        <Bars data={history.map((w) => ({ s: fmtShort(w.monday), h: w.min / 60 }))} x="s" series={[{ key: "h", label: "Heures", color: COLOR }]} height={height} format={hours} />
      </div>
      <ul className="sr-only">
        {history.map((w) => (
          <li key={w.monday}>
            Semaine du {fmtShort(w.monday)} : {fmtDur(w.min)}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Repères d'une personne : sa semaine en moyennes, et ses huit dernières semaines */
export function PersonStats({ name, days, history }: { name: string; days: HelperDay[]; history: WeekHours[] }) {
  const done = days.filter((d) => d.end_min != null);
  const weeks = history.filter((w) => w.min > 0);
  const facts: [string, number | null, (n: number) => string][] = [
    ["Prise en charge moyenne", mean(days.map((d) => d.start_min)), fmtDur],
    ["Durée moyenne d'une journée", mean(done.map((d) => workOf(d))), fmtDur],
    ["Pause moyenne", mean(done.map((d) => d.pause_min)), (n) => `${Math.round(n)} min`],
    ["Moyenne par semaine travaillée", mean(weeks.map((w) => w.min)), fmtDur],
  ];
  return (
    <Card>
      <CardHeader title={`Repères de ${name}`} subtitle="Cette semaine, et les 8 dernières semaines" />
      <dl className="grid gap-2 px-5 pb-4 text-sm">
        {facts.map(([label, v, say]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">{label}</dt>
            <dd className="tabular font-medium">{v == null ? "–" : say(v)}</dd>
          </div>
        ))}
      </dl>
      <div className="px-3 pb-4">{weeks.length ? <WeekBars history={history} height={170} /> : <p className="px-2 text-sm text-muted">Aucune heure sur les 8 dernières semaines.</p>}</div>
    </Card>
  );
}

export function TeamCharts({ history, people, week }: { history: WeekHours[]; people: { name: string; min: number }[]; week: string }) {
  const ranked = people.filter((p) => p.min > 0).sort((a, b) => b.min - a.min);
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Heures de l'équipe par semaine" subtitle="8 dernières semaines, pauses déduites" />
        <div className="px-3 pb-4">{history.some((w) => w.min) ? <WeekBars history={history} height={220} /> : <p className="px-2 pb-2 text-sm text-muted">Aucune heure sur cette période.</p>}</div>
      </Card>
      <Card>
        <CardHeader title="Répartition par aide-chauffeur" subtitle={`Semaine ${week}`} />
        <div className="px-5 pb-5">{ranked.length ? <RankBars data={ranked.map((p) => ({ k: p.name, v: p.min }))} color={COLOR} format={fmtDur} /> : <p className="text-sm text-muted">Aucune heure terminée cette semaine.</p>}</div>
      </Card>
    </div>
  );
}
