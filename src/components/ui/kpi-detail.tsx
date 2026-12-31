"use client";
/* Le détail derrière un chiffre : les lignes qui le composent, filtrables, et de quoi ouvrir chacune. */
import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { usePerms } from "@/components/app/perms-context";
import type { Tone } from "@/lib/domain/constants";
import { MODULES } from "@/lib/perms";
import { cn, norm, plural } from "@/lib/utils";
import { Badge } from "./badge";

export interface DetailRow {
  id: string;
  title: string;
  sub?: string;
  /** Écrit à droite : une durée, un montant, un nombre de jours */
  value?: string;
  /** Poids de la ligne : barre proportionnelle, et total du bas avec `sum` */
  n?: number;
  tag?: { t: string; tone: Tone };
  /** Regroupement proposé en filtre */
  group?: string;
  href?: string;
  onClick?: () => void;
}
export interface KpiDetail {
  /** Comment le chiffre est obtenu */
  note?: string;
  stats?: [label: string, value: string][];
  rows: DetailRow[];
  /** Écriture du total des lignes affichées */
  sum?: (n: number) => string;
  /** Nom d'une ligne : « journée », « erreur » */
  one?: string;
  many?: string;
  empty?: string;
}
const STEP = 60;

export function DetailBody({ detail, onClose }: { detail: () => KpiDetail; onClose: () => void }) {
  const d = detail();
  const perms = usePerms();
  const [group, setGroup] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [max, setMax] = useState(STEP);
  const counts = new Map<string, number>();
  d.rows.forEach((r) => r.group && counts.set(r.group, (counts.get(r.group) || 0) + 1));
  const rows = d.rows.filter((r) => (!group || r.group === group) && norm(`${r.title} ${r.sub || ""} ${r.tag?.t || ""}`).includes(norm(q.trim())));
  const top = Math.max(0, ...d.rows.map((r) => r.n || 0));
  // pas de lien vers un menu que la personne ne peut pas ouvrir
  const open = (href?: string) => {
    const m = href && MODULES.find((x) => href === x.href || href.startsWith(x.href + "/") || href.startsWith(x.href + "?"));
    return href && (!m || perms.read(m.key)) ? href : undefined;
  };
  const line = "flex w-full items-center gap-3 px-6 py-3 text-left";
  return (
    <div className="grid gap-4">
      {d.note && <p className="text-sm text-muted">{d.note}</p>}
      {!!d.stats?.length && (
        <dl className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
          {d.stats.map(([k, v]) => (
            <div key={k} className="tile px-3.5 py-2.5">
              <dt className="text-[13px] text-muted">{k}</dt>
              <dd className="tabular mt-0.5 text-lg leading-tight font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {counts.size > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer le détail">
          {[null, ...counts.keys()].map((g) => (
            <button
              key={g ?? ""}
              type="button"
              aria-pressed={group === g}
              onClick={() => (setGroup(g), setMax(STEP))}
              className={cn("min-h-9 rounded-full border px-3 text-sm font-semibold", group === g ? "border-ink bg-ink text-bg" : "border-line text-muted hover:text-ink")}
            >
              {g ?? "Tout"} <span className="tabular font-medium opacity-70">{g ? counts.get(g) : d.rows.length}</span>
            </button>
          ))}
        </div>
      )}
      {d.rows.length > 8 && (
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => (setQ(e.target.value), setMax(STEP))} placeholder="Rechercher dans le détail" aria-label="Rechercher dans le détail" className="field pl-9" />
        </label>
      )}
      {rows.length ? (
        <>
          <ul className="-mx-6 divide-y divide-line border-y border-line">
            {rows.slice(0, max).map((r) => {
              const href = r.onClick ? undefined : open(r.href);
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold break-words">{r.title}</span>
                      {r.tag && <Badge tone={r.tag.tone}>{r.tag.t}</Badge>}
                    </span>
                    {r.sub && <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted">{r.sub}</span>}
                    {r.n != null && top > 0 && (
                      <span className="mt-2 block h-1 rounded-full bg-(--track)" aria-hidden>
                        <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(0, (r.n / top) * 100)}%` }} />
                      </span>
                    )}
                  </span>
                  {r.value && <span className="tabular shrink-0 text-right font-semibold">{r.value}</span>}
                  {(href || r.onClick) && <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />}
                </>
              );
              return (
                <li key={r.id}>
                  {r.onClick ? (
                    // la fenêtre se ferme d'abord : elle rend le défilement et le focus à la page
                    <button type="button" className={cn(line, "hover:bg-surface-2")} onClick={() => (onClose(), setTimeout(r.onClick!, 0))}>
                      {body}
                    </button>
                  ) : href ? (
                    <Link href={href} onClick={onClose} className={cn(line, "hover:bg-surface-2")}>
                      {body}
                    </Link>
                  ) : (
                    <div className={line}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>{plural(rows.length, d.one || "ligne", d.many)}</span>
            {rows.length > max && (
              <button type="button" className="min-h-9 font-semibold text-ink hover:underline" onClick={() => setMax(max + STEP)}>
                Afficher la suite
              </button>
            )}
            {d.sum && (
              <span>
                Total <b className="tabular text-ink">{d.sum(rows.reduce((s, r) => s + (r.n || 0), 0))}</b>
              </span>
            )}
          </p>
        </>
      ) : (
        <p className="py-6 text-center text-sm text-muted">{d.rows.length ? "Aucune ligne ne correspond." : d.empty || "Rien à afficher."}</p>
      )}
    </div>
  );
}
