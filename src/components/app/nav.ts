import type { ModuleKey } from "@/lib/perms";
import {
  Megaphone, Radio, LayoutDashboard, CalendarCheck2, Wrench, PackageX, NotebookPen, Users, Truck, Building2, History, Trash2, ShieldCheck, Settings2,
  Forklift, ListTodo, ShoppingCart, Sun, Warehouse, UsersRound, CheckSquare, HardHat, Award, Timer, BadgeEuro, Smartphone, type LucideIcon,
} from "lucide-react";

export type Badge = "leaves" | "repairs" | "notes" | "tasks" | "field" | "purchases" | "hours";
export interface NavItem {
  href: string;
  label: string;
  /** Nom court, pour les onglets du haut */
  tab?: string;
  icon: LucideIcon;
  badge?: Badge;
  module?: ModuleKey | "admin";
}
export interface Space {
  key: string;
  title: string;
  /** Nom court pour la barre d'onglets du téléphone */
  short: string;
  icon: LucideIcon;
  items: NavItem[];
}

/** Espaces métier : l'appli est organisée par usage, pas par table. */
export const SPACES: Space[] = [
  { key: "jour", title: "Accueil", short: "Accueil", icon: Sun, items: [{ href: "/", label: "Accueil", icon: LayoutDashboard }] },
  {
    key: "livraisons",
    title: "Livraisons",
    short: "Livraisons",
    icon: Truck,
    items: [
      { href: "/terrain", label: "Remontées terrain", icon: Radio, badge: "field", module: "terrain" },
      { href: "/remontees", label: "Remontées clients", icon: Megaphone, badge: "notes", module: "remontees" },
      { href: "/erreurs", label: "Erreurs et conformité", tab: "Erreurs", icon: PackageX, module: "erreurs" },
      { href: "/clients", label: "Clients", icon: Building2, module: "clients" },
    ],
  },
  {
    key: "actions",
    title: "Actions",
    short: "Actions",
    icon: CheckSquare,
    items: [
      { href: "/taches", label: "Tâches", icon: ListTodo, badge: "tasks", module: "taches" },
      { href: "/achats", label: "Demandes d'achat", tab: "Achats", icon: ShoppingCart, badge: "purchases", module: "achats" },
      { href: "/journal", label: "Journal de bord", tab: "Journal", icon: NotebookPen, module: "journal" },
    ],
  },
  {
    key: "parc",
    title: "Parc",
    short: "Parc",
    icon: Forklift,
    items: [
      { href: "/parc", label: "Véhicules et matériel", tab: "Véhicules", icon: Truck, module: "parc" },
      { href: "/reparations", label: "Réparations", icon: Wrench, badge: "repairs", module: "reparations" },
      // vue 3D pour le plaisir des yeux : en dernier, et sans lien vers d'autres pages
      { href: "/depot", label: "Vue 3D du dépôt", tab: "Vue 3D", icon: Warehouse, module: "parc" },
    ],
  },
  {
    key: "equipes",
    title: "Équipes",
    short: "Équipes",
    icon: UsersRound,
    items: [
      { href: "/conges", label: "Planning et congés", tab: "Congés", icon: CalendarCheck2, badge: "leaves", module: "conges" },
      { href: "/equipe", label: "Collaborateurs", icon: Users, module: "equipe" },
      { href: "/equipements", label: "Tenues et équipements", tab: "Tenues", icon: HardHat, module: "equipe" },
      { href: "/qualifications", label: "Qualifications et formations", tab: "Qualifications", icon: Award, module: "equipe" },
      // ouvert à tous en lecture ; seul l administrateur modifie (règles RLS)
      { href: "/temps-de-travail", label: "Temps de travail", icon: Timer },
      { href: "/aides-chauffeurs", label: "Heures aides-chauffeurs", tab: "Heures aides", icon: Smartphone, badge: "hours", module: "heures" },
      { href: "/primes", label: "Primes", icon: BadgeEuro, module: "primes" },
    ],
  },
];

export const ADMIN: Space = {
  key: "admin",
  title: "Administration",
  short: "Admin",
  icon: ShieldCheck,
  items: [
    { module: "admin", href: "/utilisateurs", label: "Utilisateurs et droits", icon: ShieldCheck },
    { module: "admin", href: "/reglages", label: "Réglages", icon: Settings2 },
    { module: "admin", href: "/historique", label: "Historique", icon: History },
    { module: "admin", href: "/corbeille", label: "Corbeille", icon: Trash2 },
  ],
};

/** Raccourcis proposés à côté de l'accueil */
const SHORTCUTS = ["/aides-chauffeurs", "/conges", "/terrain", "/taches"];
export const HOME_TABS: NavItem[] = [SPACES[0].items[0], ...SHORTCUTS.map((h) => SPACES.flatMap((s) => s.items).find((i) => i.href === h)!)];

/** Ancien format, utilisé par la recherche */
export const NAV = [...SPACES, ADMIN].map((s) => ({ title: s.title, items: s.items }));

export const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
export const spaceOf = (path: string) => [...SPACES, ADMIN].find((s) => s.items.some((i) => isActive(path, i.href)));
