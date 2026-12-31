"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "@base-ui/react/menu";
import { motion } from "motion/react";
import { LogOut, Moon, Search, Sun, UserRound } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/actions/auth";
import { ADMIN, HOME_TABS, SPACES, isActive, spaceOf, type Badge, type NavItem, type Space } from "./nav";
import { Logo } from "./logo";
import { CommandPalette } from "./command-palette";
import { usePerms } from "./perms-context";
import { MENU_ITEM, MENU_POPUP, QuickCreate } from "./quick-create";

type Badges = Record<Badge, number>;
const SLIDE = { duration: 0.22, ease: [0.22, 1, 0.36, 1] } as const;

export function Shell({ children, user, badges }: { children: React.ReactNode; user: { name: string; email: string }; badges: Badges }) {
  const path = usePathname();
  const perms = usePerms();
  const allowed = (list: NavItem[]) => list.filter((i) => !i.module || (i.module === "admin" ? perms.admin : perms.read(i.module)));
  const spaces = SPACES.map((s) => ({ ...s, items: allowed(s.items) })).filter((s) => s.items.length);
  const current = spaceOf(path);
  const home = path === "/";
  const tabs = home ? allowed(HOME_TABS) : current?.key === "admin" ? allowed(ADMIN.items) : spaces.find((s) => s.key === current?.key)?.items || [];
  const [cmd, setCmd] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmd((v) => !v);
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  return (
    <div className="relative min-h-dvh">
      <div className={cn("depot-bg", !home && "soft")} aria-hidden />
      <a href="#contenu" className="sr-only z-50 rounded-lg bg-brand px-4 py-2 text-brand-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Aller au contenu
      </a>

      <header className="top-veil sticky top-0 z-30">
        <div className="flex h-[76px] items-center gap-2 px-3 sm:gap-2.5 sm:px-4 lg:h-[88px]">
          <Link href="/" className="flex shrink-0 items-center gap-3 rounded-xl" aria-label="Espace Expédition, accueil">
            <Logo className="h-11 w-11" />
            <span className="hidden text-[17px] font-semibold min-[1800px]:inline">Espace Expédition</span>
          </Link>
          <Tabs items={tabs} path={path} badges={badges} fit className="tabs-fit glass mx-auto hidden min-w-0 lg:flex" />
          <button
            onClick={() => setCmd(true)}
            aria-label="Rechercher"
            title="Rechercher (Ctrl K)"
            className="glass press flex h-12 min-w-0 flex-1 items-center gap-2.5 !rounded-full px-4 text-sm text-muted hover:text-ink lg:w-12 lg:flex-none lg:justify-center lg:px-0 min-[1800px]:w-52 min-[1800px]:justify-start min-[1800px]:px-4"
          >
            <Search className="h-5 w-5 shrink-0" />
            <span className="truncate lg:hidden min-[1800px]:inline">Rechercher</span>
          </button>
          <QuickCreate />
          <AccountMenu user={user} path={path} />
        </div>
        {tabs.length > 1 && <Tabs items={tabs} path={path} badges={badges} className="px-3 pb-2 lg:hidden" />}
      </header>

      <SpaceNav spaces={spaces} current={current?.key} badges={badges} />

      <main id="contenu" className={cn("px-3 pt-2 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-4 lg:pb-6 lg:pl-[122px]", !home && "lg:pt-4 lg:pr-6")}>
        {/* sur l'accueil, pas de fondu d'ensemble : il couperait l'effet de verre des panneaux */}
        <motion.div key={path} className={cn(!home && "mx-auto max-w-[1360px]")} initial={home ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SLIDE, duration: 0.3 }}>
          {children}
        </motion.div>
      </main>
      <CommandPalette open={cmd} onClose={() => setCmd(false)} />
    </div>
  );
}

/** Pages de l'espace courant */
function Tabs({ items, path, badges, className, fit }: { items: NavItem[]; path: string; badges: Badges; className?: string; fit?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  // tous les onglets doivent se voir : sans la place, on retire les icônes, puis on resserre
  const size = items.map((i) => i.href + (i.badge ? badges[i.badge] : "")).join();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!fit || !el?.parentElement) return;
    const adjust = () => {
      delete el.dataset.fit;
      for (const level of ["1", "2"]) {
        if (el.scrollWidth <= el.clientWidth) return;
        el.dataset.fit = level;
      }
    };
    adjust();
    const o = new ResizeObserver(adjust);
    o.observe(el.parentElement);
    void document.fonts.ready.then(adjust);
    return () => o.disconnect();
  }, [fit, size]);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>("[aria-current]");
    // garde l'onglet ouvert visible quand la rangée défile, sans bouger la page
    if (el && ref.current) ref.current.scrollLeft = el.offsetLeft - (ref.current.clientWidth - el.offsetWidth) / 2;
  }, [path]);
  if (!items.length) return null;
  return (
    <nav ref={ref} aria-label="Pages" className={cn("relative flex gap-0.5 overflow-x-auto !rounded-full p-[5px] [scrollbar-width:none]", className)}>
      {items.map((i) => {
        const on = isActive(path, i.href);
        const n = i.badge ? badges[i.badge] : 0;
        return (
          <Link
            key={i.href}
            href={i.href}
            title={i.label}
            aria-current={on ? "page" : undefined}
            className={cn("flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors lg:h-[42px]", on ? "bg-(--on) text-(--on-ink)" : "hover:bg-(--track)")}
          >
            <i.icon className="hidden h-[18px] w-[18px] shrink-0 lg:block" strokeWidth={1.75} />
            {i.tab || i.label}
            <Count n={n} />
          </Link>
        );
      })}
    </nav>
  );
}

/** Les cinq espaces : colonne d'icônes à gauche sur ordinateur, barre en bas sur téléphone */
function SpaceNav({ spaces, current, badges }: { spaces: Space[]; current?: string; badges: Badges }) {
  return (
    <nav
      aria-label="Espaces"
      className="glass fixed inset-x-2.5 bottom-[calc(0.6rem+env(safe-area-inset-bottom))] z-40 grid auto-cols-fr grid-flow-col gap-0.5 !rounded-[30px] p-1.5 lg:inset-x-auto lg:top-1/2 lg:bottom-auto lg:left-4 lg:-translate-y-1/2 lg:grid-flow-row lg:gap-1 lg:!rounded-[38px]"
    >
      {spaces.map((s) => {
        const on = current === s.key;
        const n = s.items.reduce((t, i) => t + (i.badge ? badges[i.badge] : 0), 0);
        return (
          <Link
            key={s.key}
            href={s.items[0].href}
            aria-current={on ? "true" : undefined}
            className={cn("relative grid h-14 min-w-0 content-center justify-items-center gap-1 rounded-3xl text-[11.5px] font-semibold transition-colors lg:h-[66px] lg:w-[74px] lg:rounded-[30px] lg:text-xs", on ? "text-(--on-ink)" : "hover:bg-(--track)")}
          >
            {on && <motion.span layoutId="space-on" className="absolute inset-0 rounded-[inherit] bg-(--on)" transition={SLIDE} />}
            <s.icon className="relative h-5 w-5" strokeWidth={1.75} />
            <span className="relative max-w-full truncate">{s.short}</span>
            <Count n={n} className="absolute top-1 left-[calc(50%+6px)]" />
          </Link>
        );
      })}
    </nav>
  );
}

function Count({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={cn("tabular grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[11px] leading-none font-bold text-brand-ink", className)}>
      {n}
      <span className="sr-only"> à traiter</span>
    </span>
  );
}

/** Compte, thème, administration et déconnexion */
function AccountMenu({ user, path }: { user: { name: string; email: string }; path: string }) {
  const perms = usePerms();
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const theme = () => {
    const d = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", d);
    try {
      localStorage.setItem("theme", d ? "dark" : "light");
    } catch {}
    setDark(d);
  };
  return (
    <Menu.Root>
      <Menu.Trigger aria-label="Mon compte et réglages" className="press grid h-12 w-12 shrink-0 place-items-center rounded-full bg-(--on) text-base font-bold text-(--on-ink)">
        {(user.name || user.email).charAt(0).toUpperCase()}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={8} align="end" collisionPadding={12} className="z-50">
          <Menu.Popup className={MENU_POPUP}>
            <div className="px-3 pt-2 pb-2.5">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p className="truncate text-xs text-muted">{user.email}</p>
            </div>
            <Menu.LinkItem closeOnClick render={<Link href="/compte" />} className={MENU_ITEM}>
              <UserRound className="h-[18px] w-[18px] text-muted" /> Mon compte
            </Menu.LinkItem>
            <Menu.Item closeOnClick={false} onClick={theme} className={MENU_ITEM}>
              {dark ? <Sun className="h-[18px] w-[18px] text-muted" /> : <Moon className="h-[18px] w-[18px] text-muted" />} {dark ? "Passer en clair" : "Passer en sombre"}
            </Menu.Item>
            {perms.admin && (
              <Menu.Group className="mt-1.5 border-t border-line pt-1.5">
                <Menu.GroupLabel className="px-3 py-1.5 text-xs text-muted">Administration</Menu.GroupLabel>
                {ADMIN.items.map((i) => (
                  <Menu.LinkItem key={i.href} closeOnClick render={<Link href={i.href} />} aria-current={isActive(path, i.href) ? "page" : undefined} className={cn(MENU_ITEM, "aria-[current]:text-brand")}>
                    <i.icon className="h-[18px] w-[18px] text-muted" /> {i.label}
                  </Menu.LinkItem>
                ))}
              </Menu.Group>
            )}
            <div className="mt-1.5 border-t border-line pt-1.5">
              <Menu.Item onClick={() => void signOut()} className={MENU_ITEM}>
                <LogOut className="h-[18px] w-[18px] text-muted" /> Se déconnecter
              </Menu.Item>
            </div>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
