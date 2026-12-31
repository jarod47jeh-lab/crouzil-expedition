"use client";
import Link from "next/link";
import { cn } from "@/lib/utils";

/* Petits graphiques de l'accueil. Dessin seul : le chiffre et son libellé sont toujours écrits à côté. */

/** Vignette : libellé, chiffre, étiquette et dessin */
export function Mini({ label, value, of, tag, warn, children }: { label: string; value?: string; of?: string; tag?: string; warn?: boolean; children: React.ReactNode }) {
  return (
    <>
      <p className="truncate text-[13px] text-muted">{label}</p>
      {value != null && (
        <p className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="tabular text-2xl leading-tight font-semibold whitespace-nowrap">
            {value}
            {of && <span className="text-sm text-muted"> {of}</span>}
          </span>
          {tag && <span className={cn("rounded-full px-2 py-px text-xs font-bold whitespace-nowrap", warn ? "bg-brand text-brand-ink" : "bg-(--track)")}>{tag}</span>}
        </p>
      )}
      <div className="mt-auto pt-2">{children}</div>
    </>
  );
}

/** Heures cumulées, jour après jour */
export function Area({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const n = Math.max(1, values.length - 1);
  const pts = values.map((v, i) => `${(i / n) * 160} ${46 - (v / max) * 40}`);
  return (
    <svg viewBox="0 0 160 48" preserveAspectRatio="none" className="h-12 w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id="aire" x2="0" y2="1">
          <stop stopColor="var(--s1)" stopOpacity=".6" />
          <stop offset="1" stopColor="var(--s1)" stopOpacity=".06" />
        </linearGradient>
      </defs>
      <path d={`M0 48L${pts.join("L")}L160 48z`} fill="url(#aire)" />
      <path d={`M${pts.join("L")}`} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Une tige par personne, courte pour les absents */
export function Stems({ on, total }: { on: number; total: number }) {
  const w = 160 / Math.max(total, 1);
  return (
    <svg viewBox="0 0 160 48" className="h-12 w-full" aria-hidden>
      {Array.from({ length: total }, (_, i) => {
        const x = w * (i + 0.5), y = i < on ? 12 : 32;
        return (
          <g key={i} stroke={i < on ? "var(--ink)" : "var(--muted)"} strokeWidth="1.4" opacity={i < on ? 1 : 0.6}>
            <path d={`M${x} 47V${y}`} />
            <circle cx={x} cy={y} r={Math.min(4, w * 0.32)} fill={i < on ? "var(--s1)" : "var(--muted)"} stroke="none" />
          </g>
        );
      })}
    </svg>
  );
}

/** Jalons sur une ligne : aujourd'hui, demain, permanentes */
export function Steps({ items }: { items: [string, number][] }) {
  return (
    <div className="relative grid auto-cols-fr grid-flow-col text-center text-xs text-muted">
      <span className="absolute inset-x-1 top-[34px] h-0.5 rounded-full bg-(--track)" />
      {items.map(([k, n]) => (
        <span key={k} className="grid justify-items-center gap-1">
          <b className="tabular text-sm leading-5 font-semibold text-ink">{n}</b>
          <i className={cn("relative mt-1 h-2.5 w-2.5 rounded-full", n ? "bg-(--s1)" : "bg-muted")} />
          <span>{k}</span>
        </span>
      ))}
    </div>
  );
}

/** Demi-cadran gradué */
export function Ticks({ on, total }: { on: number; total: number }) {
  const n = 25, lit = total ? Math.round((on / total) * n) : 0;
  return (
    <svg viewBox="0 0 160 80" className="mx-auto h-[86px] w-full" aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const a = ((180 + i * 7.5) * Math.PI) / 180;
        const p = (r: number) => `${(80 + r * Math.cos(a)).toFixed(1)} ${(76 + r * Math.sin(a)).toFixed(1)}`;
        return <path key={i} d={`M${p(50)}L${p(68)}`} stroke={i < lit ? "var(--s1)" : "var(--track)"} strokeWidth="4" strokeLinecap="round" />;
      })}
      <text x="80" y="72" textAnchor="middle" fontSize="21" fontWeight="600" fill="var(--ink)">
        {on} / {total}
      </text>
    </svg>
  );
}

const arc = (r: number, to: number) => {
  const p = (d: number) => {
    const a = ((d - 90) * Math.PI) / 180;
    return `${(100 + r * Math.cos(a)).toFixed(1)} ${(96 + r * Math.sin(a)).toFixed(1)}`;
  };
  return `M${p(-135)}A${r} ${r} 0 ${to + 135 > 180 ? 1 : 0} 1 ${p(to)}`;
};
export const RING = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
/** Un anneau par personne, plein à « full » */
export function Rings({ values, full, value, label }: { values: number[]; full: number; value: string; label: string }) {
  const list = values.slice(0, RING.length);
  const w = list.length > 2 ? 9 : 13;
  return (
    <svg viewBox="0 0 200 172" className="w-full" role="img" aria-label={`${value} ${label}`}>
      {list.map((v, i) => {
        const r = 86 - i * (w + 5);
        const k = Math.min(1, v / full);
        return (
          <g key={i} fill="none" strokeWidth={w} strokeLinecap="round">
            <path d={arc(r, 135)} stroke="var(--track)" />
            {k > 0 && <path d={arc(r, -135 + 270 * k)} stroke={RING[i]} />}
          </g>
        );
      })}
      <text x="100" y="101" textAnchor="middle" fontSize={list.length > 3 ? 21 : 25} fontWeight="600" fill="var(--ink)">{value}</text>
    </svg>
  );
}

export interface Col {
  label: string;
  value: number;
  /** Part en attente, posée au-dessus */
  extra?: number;
  on?: boolean;
  text?: string;
  title: string;
  /** Page ouverte par la colonne */
  href?: string;
}
/** Colonnes, chiffre au-dessus. Une limite éventuelle est tracée en pointillés. */
export function Columns({ data, limit, stay }: { data: Col[]; stay?: boolean; limit?: { value: number; label: string } }) {
  const max = Math.max(1, limit?.value || 0, ...data.map((d) => d.value + (d.extra || 0)));
  const h = (v: number) => `${(v / max) * 100}%`;
  return (
    <div>
      <div className="relative mt-7 h-[132px]">
        {limit && (
          <div className="absolute inset-x-0 z-10 border-t border-dashed border-warn" style={{ bottom: h(limit.value) }}>
            <span className="absolute right-0 bottom-0.5 text-xs text-warn">{limit.label}</span>
          </div>
        )}
        <div className="grid h-full auto-cols-fr grid-flow-col gap-1.5 sm:gap-2">
          {data.map((d, i) => (
            <div key={i} title={d.title} className="relative mx-auto h-full w-full max-w-10">
              <div className="absolute inset-x-0 bottom-0 flex flex-col-reverse gap-0.5" style={{ height: h(d.value + (d.extra || 0)) }}>
                {d.value > 0 && <i className="min-h-0 w-full rounded-t-md rounded-b-[3px]" style={{ flex: d.value, background: d.on ? "var(--bar-on)" : "var(--bar)" }} />}
                {!!d.extra && <i className="min-h-0 w-full rounded-t-md rounded-b-[3px] border border-dashed border-muted" style={{ flex: d.extra }} />}
                <b className="tabular absolute inset-x-0 bottom-full pb-0.5 text-center text-xs font-semibold whitespace-nowrap">{d.text ?? (d.value + (d.extra || 0) || "")}</b>
              </div>
              {d.href && <Link href={d.href} scroll={!stay} aria-current={stay && d.on ? "date" : undefined} aria-label={d.title} className="absolute -inset-x-0.5 -top-6 -bottom-1 rounded-lg hover:bg-(--tile)" />}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 grid auto-cols-fr grid-flow-col gap-1.5 border-t border-(--track) pt-1.5 text-center text-xs text-muted sm:gap-2">
        {data.map((d, i) => (
          <span key={i} className="min-w-0 leading-tight">{d.label}</span>
        ))}
      </div>
    </div>
  );
}
