/* Primes mensuelles du dépôt (chauffeurs-livreurs, aides-chauffeurs, préparateurs).
   Repris de l'outil « Primes du dépôt » (version du 14/12/2026) :
   - chacun démarre le mois à 100 pts ; chaque remarque retire des points (ou en ajoute pour un critère « bonus »)
   - la prime va du montant minimum au seuil jusqu'au montant maximum à 100 pts, de façon linéaire
   - sous le seuil ou avec une absence injustifiée : 0 €
   - bonus équipe ajouté à chaque personne primée quand une part suffisante du métier atteint le score demandé
   Tests : node --test src/lib/domain/primes.test.ts */

export type BonusRole = "ch" | "ac" | "pr";
export const BONUS_ROLES: BonusRole[] = ["ch", "ac", "pr"];
/** Métier pour les primes, ou « none » : non concerné */
export type BonusAssignment = BonusRole | "none";

export interface Criterion {
  id: string;
  name: string;
  hint: string;
  max: number;
  step: number;
  kind: "malus" | "bonus";
}
export interface RoleConfig {
  label: string;
  primeMax: number;
  primeMin: number;
  crit: Criterion[];
}
export interface BonusConfig {
  /** Score minimum pour toucher une prime */
  seuil: number;
  /** Bonus équipe en euros */
  bonus: number;
  /** Part du métier (%) qui doit atteindre teamScore pour débloquer le bonus équipe */
  teamPct: number;
  teamScore: number;
  roles: Record<BonusRole, RoleConfig>;
}
export interface BonusEntry {
  counts: Record<string, number>;
  abs: boolean;
}

export const DEFAULT_BONUS_CONFIG: BonusConfig = {
  seuil: 60,
  bonus: 20,
  teamPct: 80,
  teamScore: 80,
  roles: {
    ch: {
      label: "Chauffeurs-livreurs",
      primeMax: 140,
      primeMin: 70,
      crit: [
        { id: "cond", name: "Conduite", hint: "Excès de vitesse, plainte, conduite dangereuse", max: 30, step: 10, kind: "malus" },
        { id: "veh", name: "Soin du véhicule", hint: "Propreté, plein, choc signalé", max: 15, step: 5, kind: "malus" },
        { id: "rep", name: "Reprises bien renseignées", hint: "Vides, fûts, casiers : quantité ou info fausse", max: 20, step: 5, kind: "malus" },
        { id: "dep", name: "Départ rapide", hint: "Pas parti 15 min après la fin du chargement", max: 15, step: 5, kind: "malus" },
        { id: "ret", name: "Ponctualité", hint: "Retards à la prise de poste", max: 20, step: 5, kind: "malus" },
      ],
    },
    ac: {
      label: "Aides-chauffeurs",
      primeMax: 100,
      primeMin: 50,
      crit: [
        { id: "aret", name: "Ponctualité", hint: "Retards au point de rendez-vous", max: 30, step: 10, kind: "malus" },
        { id: "acas", name: "Soin de la marchandise", hint: "Casse ou marchandise abîmée à la livraison", max: 25, step: 10, kind: "malus" },
        { id: "acli", name: "Relation client", hint: "Plainte ou remarque d'un client", max: 25, step: 10, kind: "malus" },
        { id: "aepi", name: "Tenue et EPI", hint: "Gilet, chaussures de sécurité, gants non portés", max: 20, step: 5, kind: "malus" },
      ],
    },
    pr: {
      label: "Préparateurs",
      primeMax: 100,
      primeMin: 50,
      crit: [
        { id: "err", name: "Zéro erreur de préparation", hint: "Mauvaise référence, quantité, oubli", max: 30, step: 10, kind: "malus" },
        { id: "pal", name: "Palette équilibrée et sécurisée", hint: "Lourd en haut, débord, instable", max: 20, step: 5, kind: "malus" },
        { id: "fifo", name: "Rotation des dates (FIFO)", hint: "Date mal tournée ou trop courte", max: 20, step: 10, kind: "malus" },
        { id: "film", name: "Filmage de la palette", hint: "Pas assez de tours, film pas bloqué", max: 15, step: 5, kind: "malus" },
        { id: "ten", name: "Tenue du dépôt et du picking", hint: "Allées, cartons non aplatis, déchets", max: 15, step: 5, kind: "malus" },
      ],
    },
  },
};

const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const num = (v: unknown, d: number, max = 100000) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : d);
const str = (v: unknown, d: string, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : d);

/** Réglages enregistrés (ou rien) complétés par les valeurs de départ ; ne garde que des valeurs saines. */
export function mergeBonusConfig(raw: unknown): BonusConfig {
  const d = clone(DEFAULT_BONUS_CONFIG);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<Record<keyof BonusConfig, unknown>>;
  const out: BonusConfig = {
    seuil: num(r.seuil, d.seuil, 99),
    bonus: num(r.bonus, d.bonus),
    teamPct: num(r.teamPct, d.teamPct, 100),
    teamScore: num(r.teamScore, d.teamScore, 100),
    roles: d.roles,
  };
  const roles = (r.roles && typeof r.roles === "object" ? r.roles : {}) as Partial<Record<BonusRole, Partial<RoleConfig>>>;
  for (const k of BONUS_ROLES) {
    const v = roles[k];
    if (!v) continue;
    const base = d.roles[k];
    const crit = Array.isArray(v.crit)
      ? v.crit
          .filter((c): c is Criterion => !!c && typeof c === "object" && typeof (c as Criterion).id === "string")
          .slice(0, 20)
          .map((c) => ({
            id: str(c.id, "c", 40),
            name: str(c.name, "Critère"),
            hint: typeof c.hint === "string" ? c.hint.slice(0, 200) : "",
            max: num(c.max, 0, 100),
            step: num(c.step, 0, 100),
            kind: c.kind === "bonus" ? ("bonus" as const) : ("malus" as const),
          }))
      : base.crit;
    out.roles[k] = { label: base.label, primeMax: num(v.primeMax, base.primeMax), primeMin: num(v.primeMin, base.primeMin), crit };
  }
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Points obtenus sur un critère pour n remarques (ou n fois pour un critère bonus) */
export function critPts(c: Criterion, n = 0) {
  return c.kind === "bonus" ? Math.min(c.max, c.step * n) : Math.max(0, c.max - c.step * n);
}
export function scoreOf(cfg: BonusConfig, role: BonusRole, e: BonusEntry) {
  return r1(cfg.roles[role].crit.reduce((s, c) => s + critPts(c, e.counts[c.id] || 0), 0));
}
/** Prime individuelle en euros (arrondie à l'euro) */
export function primeOf(cfg: BonusConfig, role: BonusRole, score: number, abs: boolean) {
  const R = cfg.roles[role];
  if (abs || score < cfg.seuil) return 0;
  const t = (Math.min(score, 100) - cfg.seuil) / Math.max(1, 100 - cfg.seuil);
  return Math.round(R.primeMin + t * (R.primeMax - R.primeMin));
}

export type Tier = "or" | "argent" | "bronze" | "zero" | "lock";
export const TIER_LABEL: Record<Tier, string> = { or: "Or", argent: "Argent", bronze: "Bronze", zero: "Sous le seuil", lock: "Bloquée" };
export function tierOf(cfg: BonusConfig, score: number, abs: boolean): Tier {
  if (abs) return "lock";
  if (score >= 95) return "or";
  if (score >= cfg.teamScore) return "argent";
  if (score >= cfg.seuil) return "bronze";
  return "zero";
}

export const emptyEntry = (): BonusEntry => ({ counts: {}, abs: false });

export interface BonusRow<P> {
  person: P;
  entry: BonusEntry;
  score: number;
  /** prime individuelle */
  ind: number;
  /** bonus équipe */
  bon: number;
  total: number;
}
export interface RoleStats<P> {
  rows: BonusRow<P>[];
  /** personnes au score du bonus équipe (hors absence) */
  qualified: number;
  teamOk: boolean;
  /** nombre de personnes à atteindre pour le bonus équipe */
  need: number;
  total: number;
  primed: number;
  avg: number;
}
export function roleStats<P extends { id: string }>(cfg: BonusConfig, role: BonusRole, people: P[], entries: Record<string, BonusEntry>): RoleStats<P> {
  const rows: BonusRow<P>[] = people.map((person) => {
    const entry = entries[person.id] || emptyEntry();
    const score = scoreOf(cfg, role, entry);
    const ind = primeOf(cfg, role, score, entry.abs);
    return { person, entry, score, ind, bon: 0, total: ind };
  });
  const qualified = rows.filter((r) => !r.entry.abs && r.score >= cfg.teamScore).length;
  const teamOk = rows.length > 0 && (qualified / rows.length) * 100 >= cfg.teamPct;
  for (const r of rows) {
    r.bon = teamOk && r.ind > 0 ? cfg.bonus : 0;
    r.total = r.ind + r.bon;
  }
  return {
    rows,
    qualified,
    teamOk,
    need: Math.ceil((rows.length * cfg.teamPct) / 100),
    total: rows.reduce((s, r) => s + r.total, 0),
    primed: rows.filter((r) => r.total > 0).length,
    avg: rows.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : 0,
  };
}

/** Les deux gains les plus rapides : une remarque de moins (ou une fois de plus pour un bonus) */
export function nextGains(cfg: BonusConfig, role: BonusRole, e: BonusEntry) {
  if (e.abs) return [];
  const base = primeOf(cfg, role, scoreOf(cfg, role, e), false);
  const out: { d: number; txt: string }[] = [];
  for (const c of cfg.roles[role].crit) {
    const n = e.counts[c.id] || 0;
    const tryWith = (m: number) => primeOf(cfg, role, scoreOf(cfg, role, { ...e, counts: { ...e.counts, [c.id]: m } }), false) - base;
    if (c.kind === "malus" && n > 0) {
      const d = tryWith(n - 1);
      if (d > 0) out.push({ d, txt: `1 remarque de moins en ${c.name}` });
    }
    if (c.kind === "bonus" && critPts(c, n) < c.max) {
      const d = tryWith(n + 1);
      if (d > 0) out.push({ d, txt: `1 fois de plus en ${c.name}` });
    }
  }
  return out.sort((a, b) => b.d - a.d).slice(0, 2);
}

/** Métier par défaut d'après la fiche collaborateur : préparateurs, aides-chauffeurs (intitulé « aide… »), chauffeurs. */
export function defaultAssignment(e: { team: string; job_title: string | null }): BonusAssignment {
  if (e.team === "prep") return "pr";
  if (e.team === "chauf") return /aide/i.test(e.job_title || "") ? "ac" : "ch";
  return "none";
}

/** Métiers dans lesquels la personne est notée : le principal (sauf « none »), puis le deuxième s'il est différent.
    Avec deux métiers, elle a une saisie et une prime dans chacun. */
export function rolesOf(primary: BonusAssignment, extra: BonusRole | null | undefined): BonusRole[] {
  const out: BonusRole[] = [];
  if (primary !== "none") out.push(primary);
  if (extra && !out.includes(extra)) out.push(extra);
  return out;
}

/** Nettoie les compteurs reçus : seulement des critères connus, entiers de 0 à 50. */
export function cleanCounts(cfg: BonusConfig, role: BonusRole, counts: Record<string, unknown>) {
  const out: Record<string, number> = {};
  for (const c of cfg.roles[role].crit) {
    const v = counts[c.id];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[c.id] = Math.min(50, Math.round(v));
  }
  return out;
}

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export function shiftMonth(m: string, d: number) {
  let [y, mo] = m.split("-").map(Number);
  mo += d;
  while (mo < 1) {
    mo += 12;
    y--;
  }
  while (mo > 12) {
    mo -= 12;
    y++;
  }
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/** Récapitulatif à coller dans un mail ou un SMS */
export function recapText<P extends { name: string }>(cfg: BonusConfig, role: BonusRole, monthLabel: string, st: RoleStats<P>) {
  const lines = [`Primes ${cfg.roles[role].label} - ${monthLabel}`, "Nom ; Score ; Prime ; Bonus équipe ; Total"];
  for (const r of st.rows) lines.push([r.person.name, `${r.score} pts${r.entry.abs ? " (absence)" : ""}`, `${r.ind} €`, `${r.bon} €`, `${r.total} €`].join(" ; "));
  lines.push(`Total : ${st.total} €`);
  return lines.join("\n");
}
