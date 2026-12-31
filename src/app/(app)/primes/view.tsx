"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeEuro, ChevronLeft, ChevronRight, ClipboardCopy, Minus, Plus, RotateCcw, Trash2, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Badge, ColorBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch } from "@/components/ui/form";
import { Kpi } from "@/components/ui/kpi";
import type { DetailRow } from "@/components/ui/kpi-detail";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs } from "@/components/ui/tabs";
import { saveBonusEntry, saveBonusRole, saveBonusSettings } from "@/lib/actions/primes";
import { MONTHS } from "@/lib/domain/dates";
import { TEAMS } from "@/lib/domain/constants";
import {
  BONUS_ROLES,
  DEFAULT_BONUS_CONFIG,
  critPts,
  nextGains,
  recapText,
  roleStats,
  shiftMonth,
  TIER_LABEL,
  tierOf,
  type BonusAssignment,
  type BonusConfig,
  type BonusEntry,
  type BonusRole,
  type BonusRow,
  type Tier,
} from "@/lib/domain/primes";
import { cn, nf } from "@/lib/utils";

export interface BonusPerson {
  id: string;
  name: string;
  team: string;
  job_title: string | null;
  /** métier principal pour les primes */
  role: BonusAssignment;
  /** deuxième métier, noté et primé à part */
  extra: BonusRole | null;
  /** métiers dans lesquels la personne est notée */
  roles: BonusRole[];
  /** métier choisi à la main (sinon déduit de la fiche) */
  custom: boolean;
}
type Tab = BonusRole | "reglages";
/** saisies du mois, clé « id:métier » */
type Entries = Record<string, BonusEntry>;

const eur = (n: number) => `${nf(Math.round(n))} €`;
const monthLabel = (m: string) => `${MONTHS[+m.slice(5) - 1].toLowerCase()} ${m.slice(0, 4)}`;
const ROLE_ONE: Record<BonusRole, string> = { ch: "chauffeur-livreur", ac: "aide-chauffeur", pr: "préparateur" };
const TIER_COLOR: Partial<Record<Tier, string>> = { or: "#b8901f", argent: "#7d8794", bronze: "#b06a3b" };

function TierBadge({ tier }: { tier: Tier }) {
  if (tier === "lock") return <Badge tone="bad">{TIER_LABEL.lock}</Badge>;
  if (tier === "zero") return <Badge>{TIER_LABEL.zero}</Badge>;
  return <ColorBadge color={TIER_COLOR[tier]!}>{TIER_LABEL[tier]}</ColorBadge>;
}

export function PrimesView({ month, tab, cfg, people, entries }: { month: string; tab: Tab; cfg: BonusConfig; people: BonusPerson[]; entries: Entries }) {
  const perms = usePerms();
  const canEdit = perms.write("primes");
  const href = (t: Tab, m = month) => `/primes?mois=${m}&tab=${t}`;
  return (
    <>
      <PageHeader
        title="Primes"
        icon={<BadgeEuro />}
        subtitle="Prime mensuelle des chauffeurs-livreurs, aides-chauffeurs et préparateurs : remarques du mois, score sur 100 et bonus équipe"
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-card">
            <Link href={href(tab, shiftMonth(month, -1))} scroll={false} aria-label="Mois précédent" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <span className="min-w-[128px] text-center text-sm font-medium capitalize">{monthLabel(month)}</span>
            <Link href={href(tab, shiftMonth(month, 1))} scroll={false} aria-label="Mois suivant" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        }
      />
      <Tabs
        id="primes-tabs"
        active={tab}
        tabs={[
          ...BONUS_ROLES.map((r) => ({ key: r, label: cfg.roles[r].label, href: href(r), count: people.filter((p) => p.roles.includes(r)).length })),
          { key: "reglages", label: "Réglages", href: href("reglages") },
        ]}
      />
      {tab === "reglages" ? (
        <Settings cfg={cfg} people={people} canEdit={canEdit} admin={perms.admin} />
      ) : (
        <RoleBoard key={tab} month={month} role={tab} cfg={cfg} people={people.filter((p) => p.roles.includes(tab))} entries={entries} canEdit={canEdit} />
      )}
    </>
  );
}

/* ---------- Un métier : chiffres clés, liste de l'équipe, fiche ---------- */
function RoleBoard({ month, role, cfg, people, entries, canEdit }: { month: string; role: BonusRole; cfg: BonusConfig; people: BonusPerson[]; entries: Entries; canEdit: boolean }) {
  // saisies du mois tenues localement pour que les + et − répondent tout de suite
  const [local, setLocal] = useState<Record<string, BonusEntry>>(() => {
    const o: Record<string, BonusEntry> = {};
    for (const p of people) {
      // chaque métier a sa propre saisie (et sa propre prime)
      const e = entries[`${p.id}:${role}`];
      if (e) o[p.id] = { counts: e.counts, abs: e.abs };
    }
    return o;
  });
  const [sel, setSel] = useState<string | null>(people[0]?.id ?? null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<string, BonusEntry>>({});
  const detailRef = useRef<HTMLDivElement>(null);
  const flush = (pid: string) => {
    const next = pending.current[pid];
    delete pending.current[pid];
    clearTimeout(timers.current[pid]);
    if (!next) return;
    saveBonusEntry(month, pid, role, next.counts, next.abs).then((r) => {
      if (!r.ok) toast.error(r.error);
    });
  };
  // en changeant d'onglet ou de mois, les dernières saisies partent tout de suite
  useEffect(() => {
    const p = pending.current;
    return () => Object.keys(p).forEach(flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const st = useMemo(() => roleStats(cfg, role, people, local), [cfg, role, people, local]);
  const row = st.rows.find((r) => r.person.id === sel) ?? st.rows[0];

  const update = (pid: string, next: BonusEntry) => {
    setLocal((o) => ({ ...o, [pid]: next }));
    pending.current[pid] = next;
    clearTimeout(timers.current[pid]);
    timers.current[pid] = setTimeout(() => flush(pid), 450);
  };
  const bump = (r: BonusRow<BonusPerson>, cid: string, d: number) => {
    const n = Math.max(0, (r.entry.counts[cid] || 0) + d);
    update(r.person.id, { ...r.entry, counts: { ...r.entry.counts, [cid]: n } });
  };
  const line = (r: BonusRow<BonusPerson>, x: Partial<DetailRow>): DetailRow => ({
    id: r.person.id,
    title: r.person.name,
    sub: r.entry.abs ? "Absent sur le mois" : `${r.score} pts, prime ${eur(r.ind)}${r.bon ? `, bonus équipe ${eur(r.bon)}` : ""}`,
    onClick: () => {
      setSel(r.person.id);
      detailRef.current?.scrollIntoView({ block: "start" });
    },
    ...x,
  });
  const ranked = [...st.rows].sort((a, b) => b.total - a.total || b.score - a.score);
  const copy = () => {
    const txt = recapText(cfg, role, monthLabel(month), st);
    navigator.clipboard.writeText(txt).then(
      () => toast.success("Récapitulatif copié : collez-le dans un mail ou un SMS."),
      () => toast.error("Copie impossible sur cet appareil."),
    );
  };

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi index={0} label="Total à verser" value={st.total} suffix=" €" sub={`${cfg.roles[role].label}, ${monthLabel(month)}`} detail={() => ({ rows: ranked.filter((r) => r.total).map((r) => line(r, { n: r.total, value: eur(r.total) })), one: "personne", sum: eur })} />
        <Kpi index={1} label="Personnes primées" value={st.primed} suffix={` / ${st.rows.length}`} sub={`score de ${cfg.seuil} pts ou plus`} detail={() => ({ rows: ranked.map((r) => line(r, { group: r.total ? "Primées" : "Sans prime", value: eur(r.total) })), one: "personne" })} atZero={st.rows.length > 0} />
        <Kpi index={2} label="Bonus équipe" value={st.qualified} suffix={` / ${st.rows.length}`} tone={st.rows.length && !st.teamOk ? "warn" : "ink"} sub={st.teamOk ? `Atteint : +${cfg.bonus} € à chaque personne primée` : `${st.need} à ${cfg.teamScore} pts nécessaires`} detail={() => ({ note: `Il faut ${st.need} personnes à ${cfg.teamScore} pts ou plus pour déclencher le bonus.`, rows: ranked.map((r) => line(r, { n: r.score, value: `${r.score} pts`, group: !r.entry.abs && r.score >= cfg.teamScore ? "Au niveau" : "En dessous" })), one: "personne" })} atZero={st.rows.length > 0} />
        <Kpi index={3} label="Score moyen" value={st.avg} suffix=" pts" sub="sur 100" detail={() => ({ rows: [...st.rows].sort((a, b) => b.score - a.score).map((r) => line(r, { n: r.score, value: `${r.score} pts` })), one: "personne" })} />
      </div>
      {!st.rows.length ? (
        <Card>
          <Empty icon={<Users className="h-5 w-5" />} title={`Aucun ${ROLE_ONE[role]}`}>
            Le métier de chacun pour les primes se règle dans l&apos;onglet Réglages. Il est déduit au départ de la fiche collaborateur (équipe et intitulé de poste).
          </Empty>
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[5fr_7fr]">
          <Card className="p-2">
            {st.rows.map((r) => {
              const on = r.person.id === row?.person.id;
              return (
                <button
                  key={r.person.id}
                  type="button"
                  aria-current={on}
                  onClick={() => {
                    setSel(r.person.id);
                    if (window.innerWidth < 1024) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className={cn("grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2.5 text-left transition-colors", on ? "border-brand/50 bg-surface-2" : "border-transparent hover:bg-surface-2")}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{r.person.name}</span>
                    {r.person.roles.length > 1 && <Badge tone="info">2 métiers</Badge>}
                    <TierBadge tier={tierOf(cfg, r.score, r.entry.abs)} />
                  </span>
                  <span className="tabular font-medium">{eur(r.total)}</span>
                  <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${Math.min(100, r.score)}%` }} />
                  </span>
                </button>
              );
            })}
            <div className="mt-2 border-t border-line p-2">
              <Button variant="outline" size="sm" onClick={copy}>
                <ClipboardCopy className="h-4 w-4" /> Copier le récapitulatif du mois
              </Button>
            </div>
          </Card>
          <div ref={detailRef} className="scroll-mt-20">
            {row && <Detail key={row.person.id} cfg={cfg} role={role} r={row} rows={st.rows} canEdit={canEdit} onBump={bump} onAbs={(v) => update(row.person.id, { ...row.entry, abs: v })} />}
          </div>
        </div>
      )}
    </>
  );
}

function Detail({ cfg, role, r, rows, canEdit, onBump, onAbs }: { cfg: BonusConfig; role: BonusRole; r: BonusRow<BonusPerson>; rows: BonusRow<BonusPerson>[]; canEdit: boolean; onBump: (r: BonusRow<BonusPerson>, cid: string, d: number) => void; onAbs: (v: boolean) => void }) {
  const gains = nextGains(cfg, role, r.entry);
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-medium">{r.person.name}</h2>
        <TierBadge tier={tierOf(cfg, r.score, r.entry.abs)} />
        <span className="text-sm text-muted">{nf(r.score, 1)} pts sur 100</span>
      </div>
      {r.person.roles.length > 1 && (
        <p className="mt-1 text-[13px] text-muted">
          Aussi noté comme {r.person.roles.filter((x) => x !== role).map((x) => ROLE_ONE[x]).join(", ")} : remarques et prime séparées, dans l&apos;autre onglet.
        </p>
      )}
      <p className="tabular mt-2 text-[56px] leading-none font-medium text-brand">
        {nf(r.total)}
        <span className="ml-1 text-2xl">€</span>
      </p>
      <p className="mt-1 text-sm text-muted">
        Prime individuelle {eur(r.ind)} + bonus équipe {eur(r.bon)}
      </p>
      {r.entry.abs && <p className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm font-medium text-bg">Absence injustifiée ce mois-ci : pas de prime.</p>}
      <Curve cfg={cfg} role={role} rows={rows} sel={r} />
      {!r.entry.abs && (
        <p className="mb-2 rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm">
          {gains.length
            ? gains.map((g, i) => (
                <span key={g.txt}>
                  {i > 0 && " · "}
                  {g.txt} = <b className="text-brand">+{g.d} €</b>
                </span>
              ))
            : r.score >= 100
              ? "Score parfait, prime maximale."
              : "Aucun gain rapide possible ce mois-ci."}
        </p>
      )}
      {cfg.roles[role].crit.map((c) => {
        const n = r.entry.counts[c.id] || 0;
        const pts = critPts(c, n);
        return (
          <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-line py-3">
            <div>
              <p className="font-medium">{c.name}</p>
              <p className="text-[13px] text-muted">
                {c.hint ? `${c.hint} · ` : ""}
                {c.kind === "bonus" ? "+" : "−"}
                {nf(c.step, 1)} pts par {c.kind === "bonus" ? "fois" : "remarque"}
              </p>
            </div>
            <div className="row-span-2 flex items-center gap-1.5">
              <Button variant="secondary" size="icon" aria-label={`Moins : ${c.name}`} disabled={!canEdit || n === 0} onClick={() => onBump(r, c.id, -1)}>
                <Minus className="h-4 w-4" />
              </Button>
              <output className="tabular w-8 text-center text-lg font-medium">{n}</output>
              <Button variant="secondary" size="icon" aria-label={`Plus : ${c.name}`} disabled={!canEdit} onClick={() => onBump(r, c.id, 1)}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-28 overflow-hidden rounded-full bg-line">
                <span className="block h-full bg-brand" style={{ width: `${c.max ? (pts / c.max) * 100 : 0}%` }} />
              </span>
              <span className="text-[13px] text-muted">
                <b className="text-ink">{nf(pts, 1)}</b> / {nf(c.max, 1)} pts
              </span>
            </div>
          </div>
        );
      })}
      <div className="border-t border-line pt-3">
        {canEdit ? <Switch checked={r.entry.abs} onChange={onAbs} label="Absence injustifiée ce mois-ci" /> : <p className="text-sm font-medium">Absence injustifiée : {r.entry.abs ? "oui" : "non"}</p>}
        <p className="mt-1 text-[13px] text-muted">Panne de réveil comprise. Maladie, congés et accident du travail ne comptent pas.</p>
      </div>
    </Card>
  );
}

/** Courbe de prime selon le score, avec l'équipe placée dessus */
function Curve({ cfg, role, rows, sel }: { cfg: BonusConfig; role: BonusRole; rows: BonusRow<BonusPerson>[]; sel: BonusRow<BonusPerson> }) {
  const W = 600, H = 190, pl = 44, pr = 12, pt = 16, pb = 26;
  const { primeMax: mx, primeMin: mn } = cfg.roles[role];
  const ymax = Math.max(10, mx + cfg.bonus);
  const X = (v: number) => pl + (v / 100) * (W - pl - pr);
  const Y = (v: number) => pt + (1 - v / ymax) * (H - pt - pb);
  const ticks = [0, cfg.seuil, cfg.teamScore, 100].filter((v, i, a) => a.indexOf(v) === i);
  const sx = X(Math.min(100, sel.score)), sy = Y(sel.ind);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="my-4 h-auto w-full" role="img" aria-label={`Courbe de prime selon le score : ${eur(mn)} à ${cfg.seuil} pts, ${eur(mx)} à 100 pts`}>
      {[0, mn, mx].map((v) => (
        <g key={v}>
          <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--line)" />
          <text x={pl - 6} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{v} €</text>
        </g>
      ))}
      {ticks.map((v) => (
        <text key={v} x={X(v)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{v}</text>
      ))}
      <path d={`M${X(cfg.seuil)},${Y(0)} L${X(cfg.seuil)},${Y(mn)} L${X(100)},${Y(mx)} L${X(100)},${Y(0)}Z`} fill="var(--brand)" opacity=".08" />
      <path d={`M${X(0)},${Y(0)} L${X(cfg.seuil)},${Y(0)} L${X(cfg.seuil)},${Y(mn)} L${X(100)},${Y(mx)}`} fill="none" stroke="var(--brand)" strokeWidth="3" strokeLinejoin="round" />
      {rows
        .filter((r) => r !== sel)
        .map((r) => (
          <circle key={r.person.id} cx={X(Math.min(100, r.score))} cy={Y(r.ind)} r="5" fill="var(--surface)" stroke="var(--muted)" strokeWidth="2" />
        ))}
      <line x1={sx} x2={sx} y1={sy} y2={Y(0)} stroke="var(--brand)" strokeDasharray="3 3" />
      <circle cx={sx} cy={sy} r="8" fill="var(--brand)" stroke="var(--surface)" strokeWidth="3" />
      <text x={W - pr} y={pt - 4} textAnchor="end" fontSize="11" fill="var(--muted)">prime selon le score</text>
    </svg>
  );
}

/* ---------- Réglages : montants et critères (administrateur), métier de chacun ---------- */
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

function Settings({ cfg, people, canEdit, admin }: { cfg: BonusConfig; people: BonusPerson[]; canEdit: boolean; admin: boolean }) {
  const router = useRouter();
  const [d, setD] = useState<BonusConfig>(() => clone(cfg));
  const [reset, setReset] = useState(false);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(d) !== JSON.stringify(cfg);
  const numIn = (v: number, on: (n: number) => void, label: string, step = 1) => (
    <Input type="number" min={0} step={step} value={v} disabled={!admin} aria-label={label} onChange={(e) => on(Math.max(0, +e.target.value || 0))} />
  );
  const setRole = (r: BonusRole, fn: (x: BonusConfig["roles"][BonusRole]) => void) =>
    setD((o) => {
      const n = clone(o);
      fn(n.roles[r]);
      return n;
    });
  const save = (next: BonusConfig | null) =>
    start(async () => {
      const r = await saveBonusSettings(next);
      if (!r.ok) return void toast.error(r.error);
      toast.success(next ? "Réglages des primes enregistrés" : "Réglages de départ remis");
      if (!next) setD(clone(DEFAULT_BONUS_CONFIG));
      router.refresh();
    });
  const assign = (p: BonusPerson, role: BonusAssignment, extra: BonusRole | null) =>
    start(async () => {
      const r = await saveBonusRole(p.id, role, extra && extra !== role ? extra : null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${p.name} : métier enregistré`);
      router.refresh();
    });

  return (
    <div className="grid gap-4">
      <Card className="p-5">
        <CardHeader className="p-0 pb-4" title="Montants" subtitle={admin ? "Seul l'administrateur modifie les montants et les critères." : "Consultation seule : seul l'administrateur modifie ces réglages."} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Score minimum pour une prime">{numIn(d.seuil, (n) => setD({ ...d, seuil: Math.min(99, n) }), "Score minimum")}</Field>
          <Field label="Bonus équipe (€)">{numIn(d.bonus, (n) => setD({ ...d, bonus: n }), "Bonus équipe")}</Field>
          <Field label="Part du métier à atteindre (%)">{numIn(d.teamPct, (n) => setD({ ...d, teamPct: Math.min(100, n) }), "Part du métier")}</Field>
          <Field label="Score à atteindre pour le bonus">{numIn(d.teamScore, (n) => setD({ ...d, teamScore: Math.min(100, n) }), "Score du bonus")}</Field>
        </div>
        <p className="mt-4 rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-muted">
          Tout le monde démarre le mois à 100 pts, au palier Or, avec la prime maximale de son métier. Chaque remarque retire des points et la prime baisse petit à petit, jusqu&apos;au montant minimum à {d.seuil} pts. Sous {d.seuil} pts ou avec une absence injustifiée : 0 €. Le bonus équipe s&apos;ajoute quand {d.teamPct} % du métier a au moins {d.teamScore} pts.
        </p>
      </Card>

      {BONUS_ROLES.map((role) => {
        const R = d.roles[role];
        const total = R.crit.reduce((s, c) => s + (+c.max || 0), 0);
        return (
          <Card key={role} className="p-5">
            <CardHeader className="p-0 pb-4" title={R.label} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Prime à 100 pts, palier Or (€ brut)">{numIn(R.primeMax, (n) => setRole(role, (x) => (x.primeMax = n)), "Prime maximale")}</Field>
              <Field label={`Prime à ${d.seuil} pts (€ brut)`}>{numIn(R.primeMin, (n) => setRole(role, (x) => (x.primeMin = n)), "Prime minimale")}</Field>
            </div>
            <div className="mt-4 hidden grid-cols-[minmax(0,2.4fr)_repeat(3,minmax(0,1fr))_36px] gap-2 text-[12px] text-muted sm:grid">
              <span>Critère</span>
              <span>Points max</span>
              <span>Points par fois</span>
              <span>Type</span>
              <span />
            </div>
            {R.crit.map((c, i) => (
              <div key={c.id} className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] gap-2 sm:grid-cols-[minmax(0,2.4fr)_repeat(3,minmax(0,1fr))_36px]">
                <Input className="col-span-3 sm:col-span-1" value={c.name} disabled={!admin} aria-label="Nom du critère" onChange={(e) => setRole(role, (x) => (x.crit[i].name = e.target.value))} />
                {numIn(c.max, (n) => setRole(role, (x) => (x.crit[i].max = n)), "Points max")}
                {numIn(c.step, (n) => setRole(role, (x) => (x.crit[i].step = n)), "Points par fois", 0.5)}
                <Select
                  value={c.kind}
                  disabled={!admin}
                  aria-label="Type"
                  options={[
                    ["malus", "Retire"],
                    ["bonus", "Ajoute"],
                  ]}
                  onChange={(e) => setRole(role, (x) => (x.crit[i].kind = e.target.value === "bonus" ? "bonus" : "malus"))}
                />
                <Button variant="ghost" size="icon" aria-label="Supprimer le critère" disabled={!admin} onClick={() => setRole(role, (x) => void x.crit.splice(i, 1))}>
                  <Trash2 className="h-4 w-4 text-bad" />
                </Button>
              </div>
            ))}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className={cn("text-sm", total === 100 ? "text-muted" : "text-warn")}>
                Total des points max : <b>{total}</b> (doit faire 100)
              </p>
              {admin && (
                <Button variant="outline" size="sm" onClick={() => setRole(role, (x) => void x.crit.push({ id: "c" + Date.now().toString(36), name: "Nouveau critère", hint: "", max: 10, step: 5, kind: "malus" }))}>
                  <Plus className="h-4 w-4" /> Ajouter un critère
                </Button>
              )}
            </div>
          </Card>
        );
      })}

      {admin && (
        <div className="flex flex-wrap gap-2">
          <Button loading={pending} disabled={!dirty} onClick={() => save(d)}>
            Enregistrer les réglages
          </Button>
          <Button variant="outline" onClick={() => setReset(true)}>
            <RotateCcw className="h-4 w-4" /> Revenir aux réglages de départ
          </Button>
        </div>
      )}

      <Card className="overflow-hidden">
        <CardHeader title="Métier de chacun pour les primes" subtitle="Déduit au départ de la fiche collaborateur : équipe Préparateurs, intitulé « aide… » pour les aides-chauffeurs, sinon chauffeur-livreur. Avec un 2e métier, la personne est notée dans les deux onglets et touche les deux primes." />
        <div className="divide-y divide-line">
          {people.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-medium">{p.name}</p>
                <p className="text-[13px] text-muted">
                  {TEAMS[p.team as keyof typeof TEAMS] ?? p.team}
                  {p.job_title ? ` · ${p.job_title}` : ""}
                  {p.custom ? " · choisi à la main" : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Select
                  className="w-48"
                  value={p.role}
                  disabled={!canEdit || pending}
                  aria-label={`Métier de ${p.name}`}
                  options={[["ch", "Chauffeur-livreur"], ["ac", "Aide-chauffeur"], ["pr", "Préparateur"], ["none", "Non concerné"]]}
                  onChange={(e) => assign(p, e.target.value as BonusAssignment, p.extra)}
                />
                <Select
                  className="w-48"
                  value={p.extra ?? ""}
                  disabled={!canEdit || pending}
                  aria-label={`Deuxième métier de ${p.name}`}
                  options={[["", "Pas de 2e métier"], ...([["ch", "+ Chauffeur-livreur"], ["ac", "+ Aide-chauffeur"], ["pr", "+ Préparateur"]] as [string, string][]).filter(([v]) => v !== p.role)]}
                  onChange={(e) => assign(p, p.role, (e.target.value || null) as BonusRole | null)}
                />
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Dialog
        open={reset}
        onClose={() => setReset(false)}
        title="Revenir aux réglages de départ ?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReset(false)}>Annuler</Button>
            <Button
              onClick={() => {
                setReset(false);
                save(null);
              }}
            >
              Oui, remettre
            </Button>
          </>
        }
      >
        <p className="text-sm">Les critères et les montants reviennent à ceux de départ. Les remarques déjà saisies restent.</p>
      </Dialog>
    </div>
  );
}
