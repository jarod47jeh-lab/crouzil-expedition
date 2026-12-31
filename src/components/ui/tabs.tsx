"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export function Tabs({ tabs, active, id = "tabs" }: { tabs: { key: string; label: string; href: string; count?: number }[]; active: string; id?: string }) {
  // petit écran : l'onglet ouvert est amené dans la partie visible de la barre
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = box.current, on = el?.querySelector<HTMLElement>("[aria-current]");
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [active]);
  return (
    <nav ref={box} aria-label="Onglets" className="glass relative mb-3.5 flex w-fit max-w-full gap-0.5 overflow-x-auto !rounded-full p-1 [scrollbar-width:none]">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          scroll={false}
          aria-current={active === t.key ? "page" : undefined}
          className={cn("relative flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors", active === t.key ? "text-(--on-ink)" : "hover:bg-(--track)")}
        >
          {active === t.key && (
            <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-(--on)" transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} />
          )}
          <span className="relative inline-flex items-center gap-2">
            {t.label}
            {t.count != null && t.count > 0 && (
              <span className="tabular grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[11px] leading-none font-bold text-brand-ink">{t.count}</span>
            )}
          </span>
        </Link>
      ))}
    </nav>
  );
}
