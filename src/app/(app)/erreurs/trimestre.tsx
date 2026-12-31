"use client";
import { Copy } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { Bars, RankBars } from "@/components/charts/charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Kpi } from "@/components/ui/kpi";
import type { DetailRow, KpiDetail } from "@/components/ui/kpi-detail";
import { errorRow } from "@/components/app/detail-rows";
import { MONTHS, fmtDate } from "@/lib/domain/dates";
import { IMPUTABLE_TARGET, errorCost, quarterKpi, quarterRange } from "@/lib/domain/quarter";
import type { DeliveryError } from "@/lib/types";
import { nf, plural } from "@/lib/utils";

const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export const quarterLabel = (start: string) => {
  const end = quarterRange(start).to.slice(0, 7);
  return `${MONTHS[Number(start.slice(5)) - 1]} → ${monthLabel(end).toLowerCase()}`;
};
const shift = (m: string, n: number) => {
  const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Mois de départ proposés : chaque mois où il y a des données, plus le trimestre en cours. */
export function quarterStarts(months: string[], now = new Date()) {
  const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const latest = [cur, ...months].sort().at(-1)!;
  const set = new Set([shift(latest, -2), ...months]);
  return { starts: [...set].sort().reverse(), def: shift(latest, -2) };
}

const pm = (v: number | null) => (v == null ? "–" : `${nf(v, 1)} ‰`);

export function Trimester({ errors, volumes, start, onEdit }: { errors: DeliveryError[]; volumes: Record<string, number>; start: string; onEdit?: (e: DeliveryError) => void }) {
  const k = useMemo(() => quarterKpi(errors, volumes, start), [errors, volumes, start]);
  const label = quarterLabel(start);
  const over = k.rateImputable != null && k.rateImputable > IMPUTABLE_TARGET;
  const weeks = k.weeks.map((w) => ({ w: fmtDate(w.week).slice(0, 5), Global: w.rateGlobal ?? 0, Imputable: w.rateImputable ?? 0 }));
  const top = (rows: { k: string; v: number }[], n = 8) => rows.slice(0, n).map((r) => ({ k: r.k.length > 28 ? r.k.slice(0, 27) + "…" : r.k, v: r.v }));

  // les mêmes erreurs que celles comptées dans le taux
  const rows = errors.filter((e) => k.window && e.date >= k.window.from && e.date <= k.window.to).sort((a, b) => b.date.localeCompare(a.date));
  const line = (e: DeliveryError, x?: Partial<DetailRow>) => errorRow(e, { onClick: onEdit && (() => onEdit(e)), ...x });
  const byWeek = (f: "rateGlobal" | "rateImputable", n: "errors" | "imputables"): KpiDetail => ({
    note: `${nf(k[n])} erreurs divisées par ${nf(k.bl)} BL, multipliées par 1000. Voici le taux semaine par semaine.`,
    rows: k.weeks.map((w) => ({ id: w.week, title: `Semaine du ${fmtDate(w.week)}`, sub: `${plural(w[n], "erreur")} sur ${nf(w.bl)} BL`, n: w[f] ?? 0, value: pm(w[f]) })),
    one: "semaine",
  });

  const summary = () =>
    [
      `KPI erreurs de livraison, ${label}`,
      k.window ? `Période du taux : ${fmtDate(k.window.from)} au ${fmtDate(k.window.to)}, ${nf(k.bl)} BL` : "Période du taux : BL non renseignés",
      `Erreurs : ${k.errors} (dont ${k.client} commande client, ${k.unknown} sans cause)`,
      `Taux global : ${pm(k.rateGlobal)} BL`,
      `Taux imputable : ${pm(k.rateImputable)} BL (objectif proposé ${IMPUTABLE_TARGET} ‰)`,
      `Principales causes : ${k.by.type.slice(0, 3).map((t) => `${t.k} (${t.v})`).join(", ")}`,
      `Origine n°1 : ${k.by.origin[0] ? `${k.by.origin[0].k} (${k.by.origin[0].v} sur ${k.errors})` : "–"}`,
      `Coût estimé : ${nf(k.cost)} € (estimation indicative, pour donner un ordre de grandeur)`,
      ...k.limits.map((l) => `Limite : ${l}`),
    ].join("\n");

  if (!k.errors && !k.bl)
    return <Empty title={`Aucune donnée pour ${label.toLowerCase()}`}>Importez le fichier des KPI ou l&apos;Excel de suivi dans « Import et volumes ».</Empty>;

  return (
    <div className="grid gap-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-medium">{label}</h2>
            <p className="mt-1 text-sm text-muted">
              {k.window ? (
                <>
                  Taux calculé du {fmtDate(k.window.from)} au {fmtDate(k.window.to)} sur <b className="text-ink">{nf(k.bl)} BL</b>. Premier trimestre suivi : il sert de base de comparaison.
                </>
              ) : (
                "Le nombre de BL n'est pas connu sur cette période : pas de taux."
              )}
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              navigator.clipboard.writeText(summary()).then(
                () => toast.success("Synthèse copiée, prête à coller dans un mail"),
                () => toast.error("Copie impossible"),
              )
            }
          >
            <Copy className="h-4 w-4" /> Copier la synthèse
          </Button>
        </div>
        {k.limits.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {k.limits.map((l) => (
              <li key={l}>
                <Badge tone="warn">{l}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi index={0} label="Taux global, pour 1000 BL" value={k.rateGlobal} decimals={1} suffix=" ‰" sub={`${k.errors} erreurs sur ${nf(k.bl)} BL`} detail={() => (byWeek("rateGlobal", "errors"))} />
        <Kpi
          index={1}
          label="Taux imputable, pour 1000 BL"
          value={k.rateImputable}
          decimals={1}
          suffix=" ‰"
          tone={over ? "bad" : "ink"}
          sub={`${k.imputables} erreurs · objectif proposé ${IMPUTABLE_TARGET} ‰`}
          detail={() => byWeek("rateImputable", "imputables")}
        />
        <Kpi index={2} label="Erreurs dans le taux" value={k.errors} sub={`dont ${k.client} commande client, ${k.unknown} sans cause${k.outside ? ` · ${k.outside} hors taux` : ""}`} detail={() => ({ rows: rows.map((e) => line(e)), one: "erreur" })} />
        <Kpi index={3} label="Coût estimé" value={k.cost} suffix=" €" sub="estimation indicative" detail={() => ({ note: "Estimation indicative : main-d'œuvre, livraison complémentaire et marchandise perdue.", rows: rows.map((e) => ({ c: errorCost(e), e })).sort((a, b) => b.c - a.c).map(({ c, e }) => line(e, { n: c, value: `${nf(c)} €` })), one: "erreur", sum: (n) => `${nf(n)} €` })} />
      </div>

      <Card>
        <CardHeader title="Taux par semaine" subtitle={`Pour 1000 BL · ligne rouge : objectif imputable ${IMPUTABLE_TARGET} ‰`} />
        <div className="px-3 pb-4">
          {weeks.length ? (
            <Bars
              data={weeks}
              x="w"
              refLine={{ y: IMPUTABLE_TARGET, label: `objectif ${IMPUTABLE_TARGET} ‰` }}
              series={[
                { key: "Global", label: "Global ‰", color: "#9A9093" },
                { key: "Imputable", label: "Imputable ‰", color: "var(--brand)" },
              ]}
            />
          ) : (
            <Empty title="Pas de semaine couverte" />
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        {(
          [
            ["Types d'erreurs", k.by.type, "#E8590C", ""],
            ["Origine", k.by.origin, "#6B4FC8", ""],
            ["Coût estimé par type", k.costByType, "#CE0013", " €"],
            ["Par préparateur", k.by.picker, "#6B4FC8", ""],
            ["Par chauffeur", k.by.driver, "#2F6FDE", ""],
            ["Tournées les plus touchées", k.by.route, "#0E9AA7", ""],
          ] as const
        ).map(([t, d, c, u]) => (
          <Card key={t}>
            <CardHeader title={t} />
            <div className="px-5 pb-5">{d.length ? <RankBars data={top(d)} color={c} unit={u} /> : <Empty title="Aucune donnée" />}</div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Clients avec plusieurs erreurs" subtitle="À suivre en priorité dans la relation client" />
        <div className="px-5 pb-5">
          {k.by.client.filter((c) => c.v > 1).length ? (
            <RankBars data={top(k.by.client.filter((c) => c.v > 1), 12)} color="#CE0013" />
          ) : (
            <Empty title="Aucun client avec plus d'une erreur" />
          )}
        </div>
      </Card>

      <p className="text-xs text-muted">
        Taux imputable : hors « Erreur de commande client » et « Inconnu ». Coût estimé : main-d&apos;œuvre au temps moyen par type (15 €/h), livraison complémentaire
        de 25 € pour un manquant ou un mauvais article, marchandise perdue selon le conditionnement. C&apos;est une estimation indicative, pour donner une photographie chiffrée : ce n&apos;est pas un coût comptable.
      </p>
    </div>
  );
}
