/* KPI d'erreurs de livraison sur un trimestre (3 mois), pour 1000 bons de livraison (BL).
   Reprend la méthode du fichier kpi_erreurs_livraison_T4_2026.json :
   - le taux ne porte que sur la fenêtre « couverte » : du premier jour où le nombre de BL est connu
     jusqu'à la dernière erreur saisie (au-delà, des BL sans erreur saisie feraient baisser le taux à tort) ;
   - taux imputable : hors « Erreur de commande client » et « Inconnu » (sans cause) ;
   - coût : estimation indicative, une photographie chiffrée (main-d'œuvre, livraison complémentaire, marchandise perdue).
   Sans dépendance : testable avec node --test src/lib/domain/quarter.test.ts */

export interface QuarterError {
  date: string;
  client_name: string;
  route?: string | null;
  driver?: string | null;
  goods?: string | null;
  qty?: number | null;
  packaging?: string | null;
  error_type?: string | null;
  origin?: string | null;
  picker?: string | null;
}

/** Objectif proposé de taux imputable, pour 1000 BL (première référence : ce trimestre). */
export const IMPUTABLE_TARGET = 15;
/** Types qui ne relèvent pas du dépôt : comptés dans le taux global, pas dans le taux imputable. */
export const NON_IMPUTABLE_TYPES = ["Erreur de commande client", "Inconnu"];

/** Hypothèses de coût : estimation indicative, pas un coût comptable. */
export const COST = {
  hourly: 15, // coût horaire, € (validé : 15 €/h)
  extraDelivery: 25, // livraison complémentaire, €
  extraDeliveryTypes: ["Manquant", "Erreur produit (mauvais article)"],
  minutes: {
    Manquant: 45,
    "Erreur produit (mauvais article)": 60,
    "Produit en trop": 30,
    Casse: 30,
    "DLUO / périmé": 45,
    "Marchandise défectueuse": 30,
    Inconnu: 20,
    "Livraison non conforme": 30,
    Chargement: 20,
    "Pas de reprise vide": 20,
    "Erreur de commande client": 20,
    Autre: 20,
  } as Record<string, number>,
  defaultMinutes: 20,
  unitValue: { Bouteilles: 5, Pack: 8, Carton: 30, Caisse: 12, "Fût 30L": 90, "Fût 20L": 60, "Fût 10L": 35, "CO2 10KG": 40, Palette: 300 } as Record<string, number>,
  defaultUnitValue: 10,
  /** Part de la marchandise perdue selon le type (1 = tout, 0,1 = 10 %). */
  lossRate: { Casse: 1, "DLUO / périmé": 1, "Marchandise défectueuse": 1, Inconnu: 1, "Erreur produit (mauvais article)": 0.1, "Produit en trop": 0.1 } as Record<string, number>,
};

export function errorCost(e: QuarterError) {
  const t = e.error_type || "";
  const labour = ((COST.minutes[t] ?? COST.defaultMinutes) / 60) * COST.hourly;
  const extra = COST.extraDeliveryTypes.includes(t) ? COST.extraDelivery : 0;
  const goods = (Number(e.qty) || 0) * (COST.unitValue[e.packaging || ""] ?? COST.defaultUnitValue) * (COST.lossRate[t] || 0);
  return labour + extra + goods;
}

export const isImputable = (e: Pick<QuarterError, "error_type">) => !NON_IMPUTABLE_TYPES.includes(e.error_type || "");
/** Taux pour 1000 BL, arrondi au dixième. */
export const per1000 = (n: number, bl: number) => (bl > 0 ? Math.round((n / bl) * 10000) / 10 : null);

// --- dates (locales, sans fuseau)
const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const mondayOf = (s: string) => {
  const d = dateOf(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoOf(d);
};
/** Bornes d'un trimestre de 3 mois commençant au mois « AAAA-MM ». */
export function quarterRange(startMonth: string) {
  const [y, m] = startMonth.split("-").map(Number);
  return { from: `${startMonth}-01`, to: isoOf(new Date(y, m + 2, 0)) };
}

function countBy<T>(rows: T[], f: (r: T) => string | null | undefined) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = (f(r) || "").trim();
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => ({ k, v }));
}

export interface QuarterKpi {
  from: string;
  to: string;
  /** Fenêtre du taux (null si aucun BL connu). */
  window: { from: string; to: string } | null;
  bl: number;
  errors: number;
  imputables: number;
  client: number;
  unknown: number;
  rateGlobal: number | null;
  rateImputable: number | null;
  /** Erreurs du trimestre hors fenêtre (avant le premier BL connu ou après la dernière saisie). */
  outside: number;
  /** Jours avec BL mais après la dernière erreur saisie. */
  uncoveredDays: string[];
  lastError: string | null;
  weeks: { week: string; bl: number; errors: number; imputables: number; rateGlobal: number | null; rateImputable: number | null }[];
  by: Record<"type" | "origin" | "picker" | "driver" | "client" | "route", { k: string; v: number }[]>;
  cost: number;
  costByType: { k: string; v: number }[];
  limits: string[];
}

export function quarterKpi(all: QuarterError[], volumes: Record<string, number>, startMonth: string): QuarterKpi {
  const { from, to } = quarterRange(startMonth);
  return rangeKpi(all, volumes, from, to);
}

/** Mêmes KPI sur une période libre (bornes incluses, « AAAA-MM-JJ »).
    `within` impose la fenêtre couverte d'une période plus large (un mois dans un trimestre, par exemple) :
    sans elle, un mois s'arrêterait à sa propre dernière erreur et perdrait ses derniers BL. */
export function rangeKpi(all: QuarterError[], volumes: Record<string, number>, from: string, to: string, within?: { from: string; to: string } | null): QuarterKpi {
  const inQ = (d: string) => d >= from && d <= to;
  const errs = all.filter((e) => inQ(e.date));
  const blDays = Object.keys(volumes).filter((d) => inQ(d) && volumes[d] > 0).sort();
  const lastError = errs.reduce<string | null>((m, e) => (!m || e.date > m ? e.date : m), null);

  const clip = within && { from: within.from > from ? within.from : from, to: within.to < to ? within.to : to };
  const window =
    within !== undefined
      ? clip && clip.from <= clip.to ? clip : null
      : blDays.length && lastError && lastError >= blDays[0] ? { from: blDays[0], to: lastError } : null;
  const inW = (d: string) => !!window && d >= window.from && d <= window.to;
  const rows = errs.filter((e) => inW(e.date));
  const days = blDays.filter(inW);
  const bl = days.reduce((s, d) => s + volumes[d], 0);
  const imp = rows.filter(isImputable);

  const wk = new Map<string, { bl: number; errors: number; imputables: number }>();
  const get = (w: string) => wk.get(w) || (wk.set(w, { bl: 0, errors: 0, imputables: 0 }), wk.get(w)!);
  days.forEach((d) => (get(mondayOf(d)).bl += volumes[d]));
  rows.forEach((e) => {
    const w = get(mondayOf(e.date));
    w.errors++;
    if (isImputable(e)) w.imputables++;
  });
  const weeks = [...wk.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, w]) => ({ week, ...w, rateGlobal: per1000(w.errors, w.bl), rateImputable: per1000(w.imputables, w.bl) }));

  const costMap = new Map<string, number>();
  rows.forEach((e) => costMap.set(e.error_type || "Autre", (costMap.get(e.error_type || "Autre") || 0) + errorCost(e)));
  const cost = Math.round([...costMap.values()].reduce((s, v) => s + v, 0));

  const fr = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
  const before = window ? errs.filter((e) => e.date < window.from) : errs;
  const uncoveredDays = window ? blDays.filter((d) => d > window.to) : [];
  const limits: string[] = [];
  if (!window) limits.push(blDays.length ? "Aucune erreur saisie sur les jours où les BL sont connus" : "Nombre de BL inconnu sur le trimestre : saisissez-le dans « Import et volumes »");
  else {
    if (window.to < to) limits.push(`Aucune erreur saisie après le ${fr(window.to)} : le taux s'arrête à cette date`);
    if (before.length) limits.push(`Pas de BL avant le ${fr(window.from)} : ${before.length} erreur${before.length > 1 ? "s" : ""} hors taux`);
  }
  limits.push("Coût : estimation indicative, pour donner une photographie chiffrée");

  return {
    from,
    to,
    window,
    bl,
    errors: rows.length,
    imputables: imp.length,
    client: rows.filter((e) => e.error_type === "Erreur de commande client").length,
    unknown: rows.filter((e) => e.error_type === "Inconnu").length,
    rateGlobal: per1000(rows.length, bl),
    rateImputable: per1000(imp.length, bl),
    outside: errs.length - rows.length,
    uncoveredDays,
    lastError,
    weeks,
    by: {
      type: countBy(rows, (e) => e.error_type),
      origin: countBy(rows, (e) => e.origin || "Non renseigné"),
      picker: countBy(rows, (e) => e.picker),
      driver: countBy(rows, (e) => e.driver),
      client: countBy(rows, (e) => e.client_name),
      route: countBy(rows, (e) => e.route),
    },
    cost,
    costByType: [...costMap.entries()].map(([k, v]) => ({ k, v: Math.round(v) })).sort((a, b) => b.v - a.v),
    limits,
  };
}

// --- Fichier JSON « kpi_erreurs_livraison » (export de l'ancien artefact)
export interface KpiFile {
  meta?: { titre?: string };
  bl_par_jour?: { date: string; bl: number }[];
  erreurs?: { date: string; type?: string; origine?: string; preparateur?: string; chauffeur?: string; client?: string; tournee?: string; qte?: number; marchandise?: string; conditionnement?: string; commentaire?: string }[];
}

/** Lit le fichier JSON des KPI : lignes d'erreurs au format de la table et BL par jour. */
export function parseKpiFile(f: KpiFile) {
  if (!f || !Array.isArray(f.erreurs) || !Array.isArray(f.bl_par_jour)) throw new Error("Fichier inattendu : il doit contenir « erreurs » et « bl_par_jour ».");
  const s = (x: unknown) => (x == null ? "" : String(x).trim());
  const ok = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const rows = f.erreurs.filter((e) => ok(e.date)).map((e) => ({
    date: e.date,
    client_name: s(e.client),
    route: s(e.tournee),
    driver: s(e.chauffeur),
    goods: s(e.marchandise),
    qty: Number(e.qte) || 0,
    packaging: s(e.conditionnement),
    error_type: s(e.type),
    origin: s(e.origine),
    picker: s(e.preparateur),
    other_resp: "",
    comment: s(e.commentaire),
  }));
  const volumes: Record<string, number> = {};
  for (const d of f.bl_par_jour) if (ok(d.date) && Number(d.bl) > 0) volumes[d.date] = Math.round(Number(d.bl));
  return { rows, volumes, title: s(f.meta?.titre) };
}

/** Signature d'une erreur pour repérer celles déjà en base, quelle que soit leur clé d'import. */
export const errorSignature = (e: Pick<QuarterError, "date" | "client_name" | "error_type" | "qty" | "picker" | "driver">) =>
  [e.date, e.client_name, e.error_type, Number(e.qty) || 0, e.picker, e.driver].map((x) => String(x ?? "").trim().toUpperCase()).join("|");
