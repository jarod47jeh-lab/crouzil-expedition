"use client";
import Link from "next/link";
import { Menu } from "@base-ui/react/menu";
import { CalendarPlus, Camera, ListPlus, Megaphone, NotebookPen, Plus, ShoppingCart, Wrench } from "lucide-react";
import { usePerms } from "./perms-context";

/** Menu « Nouveau » : créer vite depuis n'importe quelle page */
export function useQuickItems() {
  const p = usePerms();
  return [
    { href: "/signaler", label: "Signaler avec une photo", sub: "Pneu, casse, choc… depuis le téléphone", icon: Camera, ok: p.write("reparations") },
    { href: "/remontees?new=1", label: "Remontée livraison", sub: "Consigne d'un client ou d'un commercial", icon: Megaphone, ok: p.contribute },
    { href: "/taches?new=1", label: "Tâche", sub: "Dans la to do list", icon: ListPlus, ok: p.write("taches") },
    { href: "/conges?new=1", label: "Demande de congé", sub: "Pour un collaborateur", icon: CalendarPlus, ok: p.write("conges") },
    { href: "/reparations?new=1", label: "Réparation", sub: "Sans photo, depuis le bureau", icon: Wrench, ok: p.write("reparations") },
    { href: "/achats?new=1", label: "Demande d'achat", sub: "Avec devis, documents et photos", icon: ShoppingCart, ok: p.write("achats") },
    { href: "/journal?new=1", label: "Note de journal", sub: "Événement, incident, remarque", icon: NotebookPen, ok: p.write("journal") },
  ].filter((i) => i.ok);
}

export const MENU_POPUP = "menu-pop max-h-[var(--available-height)] w-[300px] overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-pop outline-none";
export const MENU_ITEM = "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold outline-none select-none data-highlighted:bg-surface-2";

/** Bouton « Nouveau » de l'en-tête : rond sur téléphone, avec son nom sur grand écran */
export function QuickCreate() {
  const items = useQuickItems();
  if (!items.length) return null;
  return (
    <Menu.Root>
      <Menu.Trigger aria-label="Nouveau" className="press inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-full bg-brand text-sm font-semibold text-brand-ink shadow-pop hover:brightness-110 xl:px-5">
        <Plus className="h-5 w-5" /> <span className="hidden xl:inline">Nouveau</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={8} align="end" collisionPadding={12} className="z-50">
          <Menu.Popup className={MENU_POPUP}>
            {items.map((i) => (
              <Menu.LinkItem key={i.href} closeOnClick render={<Link href={i.href} />} className={MENU_ITEM}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
                  <i.icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0">
                  <span className="block">{i.label}</span>
                  <span className="block truncate text-xs font-normal text-muted">{i.sub}</span>
                </span>
              </Menu.LinkItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
