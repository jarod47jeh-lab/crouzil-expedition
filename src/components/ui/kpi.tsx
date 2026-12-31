"use client";
import { animate, motion, useInView, useMotionValue, useTransform } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn, nf } from "@/lib/utils";
import { Dialog } from "./dialog";
import { DetailBody, type KpiDetail } from "./kpi-detail";

export function CountUp({ value, decimals = 0, suffix = "", format }: { value: number; decimals?: number; suffix?: string; format?: (v: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => (format ? format(v) : nf(v, decimals) + suffix));
  useEffect(() => {
    if (!inView) return;
    const c = animate(mv, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [inView, value, mv]);
  return <motion.span ref={ref}>{text}</motion.span>;
}

export function Kpi({
  label,
  value,
  decimals,
  suffix,
  format,
  sub,
  tone = "ink",
  icon,
  href,
  detail,
  atZero = false,
  glass = false,
  index = 0,
  children,
}: {
  label: string;
  value: number | null;
  decimals?: number;
  suffix?: string;
  /** Écriture du chiffre, par exemple une durée */
  format?: (v: number) => string;
  sub?: React.ReactNode;
  tone?: "ink" | "ok" | "warn" | "bad" | "info" | "brand" | "violet";
  icon?: React.ReactNode;
  href?: string;
  /** Les lignes derrière le chiffre, ouvertes au clic */
  detail?: () => KpiDetail;
  /** Le détail a un intérêt même quand le chiffre vaut 0 */
  atZero?: boolean;
  /** Carte du nouveau style : verre, dessin calé en bas */
  glass?: boolean;
  index?: number;
  children?: React.ReactNode;
}) {
  // Un chiffre ne prend de la couleur que s il signale quelque chose à traiter ; le reste reste à l encre.
  const color = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ink";
  void icon; // les cartes de chiffres restent des chiffres : pas de vignette décorative
  const [open, setOpen] = useState(false);
  const opens = !!detail && value != null && (value !== 0 || atZero);
  const body = (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 * index, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={cn("group relative h-full transition-colors", glass ? "glass flex flex-col p-4 sm:p-5" : "overflow-hidden rounded-2xl border border-line bg-surface p-5 shadow-card", (href || opens) && "cursor-pointer hover:border-ink/25")}
    >
      <p className={cn("text-[13px] text-muted", (href || opens) && "pr-6")}>{label}</p>
      {(href || opens) && <ArrowUpRight className="absolute top-4 right-4 h-4 w-4 text-muted transition-colors group-hover:text-ink" aria-hidden />}
      <p className={cn("tabular mt-2 leading-none font-medium", glass ? "text-[26px] sm:text-[34px]" : "text-[32px]", color)}>
        {value == null ? "–" : <CountUp value={value} decimals={decimals} suffix={suffix} format={format} />}
      </p>
      {sub && <div className="mt-2 text-[13px] text-muted">{sub}</div>}
      {glass && children ? <div className="mt-auto pt-3 max-sm:hidden">{children}</div> : children}
      {opens && <button type="button" aria-haspopup="dialog" aria-label={`${label} : voir le détail`} onClick={() => setOpen(true)} className="absolute inset-0 cursor-pointer rounded-2xl focus-visible:outline-offset-[-3px]" />}
    </motion.div>
  );
  return href ? (
    <Link href={href} className="block h-full">
      {body}
    </Link>
  ) : detail ? (
    <>
      {body}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        subtitle={
          <>
            <b className="tabular text-ink">{value == null ? "–" : format ? format(value) : nf(value, decimals || 0) + (suffix || "")}</b>
            {typeof sub === "string" && `, ${sub}`}
          </>
        }
      >
        <DetailBody detail={detail} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  ) : (
    body
  );
}
