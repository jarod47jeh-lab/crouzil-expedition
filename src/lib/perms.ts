export type Role = "admin" | "editor" | "contributor" | "reader" | "sales";
export type ModuleKey = "conges" | "reparations" | "erreurs" | "remontees" | "journal" | "taches" | "equipe" | "parc" | "clients" | "primes" | "terrain" | "achats" | "heures";

export const ROLES: Record<Role, { label: string; help: string }> = {
  admin: { label: "Administrateur", help: "Tout, y compris utilisateurs, réglages, historique complet et corbeille" },
  editor: { label: "Éditeur", help: "Crée, modifie et supprime dans ses menus" },
  contributor: { label: "Contributeur", help: "Ajoute des remontées livraison, consulte le reste de ses menus" },
  reader: { label: "Lecteur", help: "Consulte seulement" },
  sales: { label: "Commercial", help: "Remontées terrain uniquement : envoie, suit et répond. Ne voit rien d'autre de l'appli" },
};

export const MODULES: { key: ModuleKey; label: string; href: string }[] = [
  { key: "terrain", label: "Remontées terrain", href: "/terrain" },
  { key: "remontees", label: "Remontées livraison", href: "/remontees" },
  { key: "conges", label: "Présences et congés", href: "/conges" },
  { key: "reparations", label: "Réparations", href: "/reparations" },
  { key: "erreurs", label: "Erreurs de livraison", href: "/erreurs" },
  { key: "journal", label: "Journal de bord", href: "/journal" },
  { key: "taches", label: "To do list", href: "/taches" },
  { key: "achats", label: "Demandes d'achat", href: "/achats" },
  { key: "equipe", label: "Équipe", href: "/equipe" },
  { key: "parc", label: "Parc et matériel", href: "/parc" },
  { key: "clients", label: "Clients", href: "/clients" },
  { key: "heures", label: "Heures aides-chauffeurs", href: "/aides-chauffeurs" },
  { key: "primes", label: "Primes", href: "/primes" },
];

export const ADMIN_PATHS = ["/historique", "/corbeille", "/utilisateurs", "/reglages"];

/** Table de la base -> menu qui la gouverne (écriture) */
export const TABLE_MODULE: Record<string, ModuleKey | "any"> = {
  employees: "equipe",
  leave_requests: "conges",
  assets: "parc",
  repairs: "reparations",
  clients: "clients",
  delivery_errors: "erreurs",
  error_people: "erreurs",
  error_responsibles: "erreurs",
  journal_entries: "journal",
  delivery_notes: "remontees",
  tasks: "taches",
  equipment_items: "equipe",
  equipment_issues: "equipe",
  qualification_types: "equipe",
  qualifications: "equipe",
  announcements: "any",
  bonus_people: "primes",
  bonus_entries: "primes",
  purchase_requests: "achats",
  purchase_quotes: "achats",
};

export interface Perms {
  role: Role;
  modules: ModuleKey[] | null;
}

export const isAdmin = (p: Perms) => p.role === "admin";
export const isSales = (p: Perms) => p.role === "sales";
export const canRead = (p: Perms, m: ModuleKey) => (isSales(p) ? m === "terrain" : p.role === "admin" || p.modules == null || p.modules.includes(m));
export const canWrite = (p: Perms, m: ModuleKey | "any") =>
  (p.role === "admin" || p.role === "editor") && (m === "any" || canRead(p, m));
export const canContribute = (p: Perms) => canRead(p, "remontees") && p.role !== "reader";
