"use client";
import { Avatar } from "@/components/ui/avatar";
import { CanWrite, usePerms } from "@/components/app/perms-context";
import Link from "next/link";
import { motion } from "motion/react";
import { CalendarCheck2, CalendarClock, ChevronLeft, ChevronRight, ListTodo, Megaphone, Pencil, Plus, Radio, ShoppingCart, Smartphone, Trash2, Truck, Warehouse, Wrench, type LucideIcon } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/card";
import { EntityForm, useEditor } from "@/components/ui/entity-form";
import { buildVehicles } from "@/components/depot/summary";
import { decideLeave, restoreRow, trashRows } from "@/lib/actions/crud";
import { mondayOf, onPaper, shift, weekHistory, weekLabel, weekState, weekTotal, workOf, type HelperDay, type HelperWeek } from "@/lib/domain/aides";
import { ANNOUNCEMENT_KINDS, LEAVE_LABEL, REPAIR_OPEN, TEAM_ORDER, TEAMS } from "@/lib/domain/constants";
import { absencesOn } from "@/lib/domain/conges";
import { addDays, daysBetween, fmtDay, fmtLong, fmtShort, iso, isHoliday, isWorkDay, nextWorkDay, parse, today, weekStart } from "@/lib/domain/dates";
import { conformity } from "@/lib/domain/errors";
import { bucketOf, forDashboard } from "@/lib/domain/notes";
import { fmtDur } from "@/lib/domain/worktime";
import type { DeliveryNote, Announcement, Asset, DayMark, DeliveryError, Employee, LeaveRequest, Repair, Settings, Task } from "@/lib/types";
import { cn, nf, plural } from "@/lib/utils";
import { Area, Columns, Mini, RING, Rings, Stems, Steps, Ticks } from "./home-charts";
import { nextDue } from "./parc/fields";

type By<T> = T & { employee_id: string };
export interface HomeHours {
  people: { id: string; name: string; current: boolean }[];
  days: By<HelperDay>[];
  /** Semaine en cours */
  weeks: By<HelperWeek>[];
  /** Semaines signées qui attendent une validation, toutes périodes */
  todo: { employee_id: string; monday: string }[];
}
interface Props {
  employees: Employee[];
  leaves: LeaveRequest[];
  marks: DayMark[];
  repairs: Repair[];
  errors: DeliveryError[];
  volumes: Record<string, number>;
  settings: Settings;
  announcements: Announcement[];
  assets: Asset[];
  notes: DeliveryNote[];
  tasks: Task[];
  hours: HomeHours | null;
  /** Demandes d'achat et remontées terrain qui attendent cette personne */
  purchases: number;
  field: number;
}

type Todo = { key: string; icon: LucideIcon; urgent?: boolean; kind: string; title: string; sub: string; href: string; cta: string; leave?: LeaveRequest };
const PANEL = "glass min-w-0 p-4 sm:p-5";

export function HomeView(p: Props) {
  const router = useRouter();
  const perms = usePerms();
  const ann = useEditor<Announcement>();
  const t = today();
  const ti = iso(t);
  const wd = isWorkDay(t) ? t : nextWorkDay(t);
  const fixed = p.employees.filter((e) => !e.freelance);
  const absToday = absencesOn(wd, p.leaves, p.marks).filter((a) => fixed.some((e) => e.id === a.employee_id));
  const absent = new Set(absToday.map((a) => a.employee_id));
  const name = (id: string) => p.employees.find((e) => e.id === id)?.name || "?";
  const target = Number(p.settings.conformity_target);
  const confM = conformity(p.errors, p.volumes, (d) => d.startsWith(ti.slice(0, 7)));
  const dash = forDashboard(p.notes);
  const openTasks = p.tasks.filter((x) => !x.done);
  const lateTasks = openTasks.filter((x) => x.due_date && x.due_date <= ti);
  const vehicles = useMemo(() => buildVehicles(p.assets, p.repairs, ti), [p.assets, p.repairs, ti]);
  const vOk = vehicles.filter((v) => v.state !== "bad").length;

  const teams = TEAM_ORDER.map((g) => {
    const all = fixed.filter((e) => e.team === g);
    return { key: g, label: TEAMS[g], present: all.filter((e) => !absent.has(e.id)).length, total: all.length, out: all.filter((e) => absent.has(e.id)) };
  }).filter((x) => x.total);

  const present = teams.reduce((n, x) => n + x.present, 0), total = teams.reduce((n, x) => n + x.total, 0);

  /* À décider : tout ce qui attend une réponse, le plus urgent d'abord. Les consignes de livraison ont leur propre carte. */
  const todos: Todo[] = [];
  if (perms.read("reparations"))
    p.repairs
      .filter((r) => REPAIR_OPEN.includes(r.status) && (r.immobilized || r.urgency === "Bloquant"))
      .forEach((r) => todos.push({ key: "r" + r.id, icon: Wrench, urgent: true, kind: r.immobilized ? "Immobilisé" : "Bloquant", title: r.label, sub: r.description || "Réparation en cours", href: `/reparations/${r.id}`, cta: "Voir" }));
  if (perms.read("conges"))
    p.leaves
      .filter((l) => l.status === "pending" && !l.deleted_at)
      .sort((a, b) => a.start_date.localeCompare(b.start_date))
      .forEach((l) => {
        let max = 0;
        for (let d = parse(l.start_date); iso(d) <= l.end_date; d = addDays(d, 1))
          if (isWorkDay(d)) max = Math.max(max, absencesOn(d, p.leaves, p.marks).filter((a) => a.employee_id !== l.employee_id && fixed.some((e) => e.id === a.employee_id)).length);
        const dates = l.start_date === l.end_date ? `Le ${fmtShort(l.start_date)}` : `Du ${fmtShort(l.start_date)} au ${fmtShort(l.end_date)}`;
        todos.push({ key: "l" + l.id, icon: CalendarCheck2, kind: LEAVE_LABEL[l.type], title: name(l.employee_id), sub: `${dates}, ${max ? `déjà ${plural(max, "absent")} ces jours-là` : "personne d'autre absent"}`, href: "/conges?tab=demandes", cta: perms.write("conges") ? "Valider" : "Voir", leave: perms.write("conges") ? l : undefined });
      });
  const helper = (id: string) => p.hours?.people.find((x) => x.id === id)?.name || "?";
  if (perms.write("heures"))
    p.hours?.todo.forEach((w) => {
      const sum = weekTotal(p.hours!.days.filter((d) => d.employee_id === w.employee_id && mondayOf(d.date) === w.monday));
      todos.push({ key: "h" + w.employee_id + w.monday, icon: Smartphone, kind: "Heures signées", title: helper(w.employee_id), sub: `Semaine ${weekLabel(w.monday)}${sum != null ? `, ${fmtDur(sum)}` : ""}`, href: `/aides-chauffeurs?semaine=${w.monday}&aide=${w.employee_id}`, cta: "Vérifier" });
    });
  if (p.purchases) todos.push({ key: "achats", icon: ShoppingCart, kind: "Achats", title: plural(p.purchases, "demande d'achat", "demandes d'achat"), sub: "En attente de votre réponse", href: "/achats", cta: "Voir" });
  if (p.field) todos.push({ key: "terrain", icon: Radio, kind: "Commerciaux", title: plural(p.field, "remontée terrain", "remontées terrain"), sub: "En attente d'une réponse du dépôt", href: "/terrain", cta: "Répondre" });
  if (perms.read("taches"))
    lateTasks.forEach((x) => todos.push({ key: "t" + x.id, icon: ListTodo, urgent: x.due_date! < ti, kind: x.due_date! < ti ? "Tâche en retard" : "Tâche du jour", title: x.title, sub: x.section, href: "/taches", cta: "Ouvrir" }));
  if (perms.read("parc"))
    p.assets
      .map((a) => ({ a, n: nextDue(a) }))
      .filter((x) => x.n && -daysBetween(x.n.d) <= 21)
      .forEach(({ a, n }) => todos.push({ key: "a" + a.id, icon: CalendarClock, urgent: daysBetween(n!.d) > 0, kind: n!.k, title: `${a.name}${a.ref ? " · " + a.ref : ""}`, sub: daysBetween(n!.d) > 0 ? `Dépassé depuis le ${fmtShort(n!.d)}` : `Le ${fmtShort(n!.d)}`, href: `/parc/${a.id}`, cta: "Planifier" }));
  todos.sort((a, b) => +!!b.urgent - +!!a.urgent);

  const absences = useMemo(() => {
    let d = wd;
    return Array.from({ length: 10 }, () => {
      const day = d;
      const a = absencesOn(day, p.leaves, p.marks, true).filter((x) => fixed.some((e) => e.id === x.employee_id));
      d = nextWorkDay(d);
      const wait = a.filter((x) => x.pending).length;
      return { label: String(day.getDate()), value: a.length - wait, extra: wait, on: iso(day) === ti, title: `${fmtDay(day)} : ${plural(a.length - wait, "absent")}${wait ? `, ${wait} en attente` : ""}` };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ti, p.leaves, p.marks, p.employees]);
  const errorsByWeek = useMemo(() => {
    const w0 = weekStart(t);
    return Array.from({ length: 8 }, (_, i) => {
      const s = addDays(w0, -7 * (7 - i)), from = iso(s), to = iso(addDays(s, 6));
      const n = p.errors.filter((x) => x.date >= from && x.date <= to).length;
      return { label: fmtShort(from), value: n, text: String(n), on: i === 7, title: `Semaine du ${fmtShort(from)} : ${plural(n, "erreur")}` };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.errors, ti]);

  const announcements = p.announcements
    .filter((a) => !a.expires_on || a.expires_on >= ti)
    .sort((a, b) => ["prio", "attn", "new", "info"].indexOf(a.kind) - ["prio", "attn", "new", "info"].indexOf(b.kind));
  const removeAnn = async (a: Announcement) => {
    const r = await trashRows("announcements", [a.id]);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Message retiré", { action: { label: "Annuler", onClick: async () => { await restoreRow("announcements", a.id); router.refresh(); } } });
    router.refresh();
  };


  /* Heures des aides : semaine en cours */
  const monday = mondayOf(ti);
  const h = p.hours;
  const weekDays = h?.days.filter((d) => d.date >= monday) || [];
  const helpers = (h?.people || []).filter((x) => x.current || weekDays.some((d) => d.employee_id === x.id));
  const dates = Array.from({ length: weekDays.some((d) => d.date === shift(monday, 6)) ? 7 : weekDays.some((d) => d.date === shift(monday, 5)) ? 6 : 5 }, (_, i) => shift(monday, i));
  const done = (l: HelperDay[]) => l.reduce((n, d) => n + (d.end_min == null ? 0 : workOf(d)), 0);
  const worked = dates.filter((d) => weekDays.some((x) => x.date === d));

  const bucket = (...b: string[]) => dash.filter((n) => b.includes(bucketOf(n))).length;
  const noteTodo = dash.filter((n) => n.status === "todo").length;
  const minis = [
    h && {
      href: "/aides-chauffeurs",
      body: (
        <Mini label="Heures des aides" value={fmtDur(done(weekDays))} tag={worked.length ? plural(worked.length, "jour") : undefined}>
          <Area values={[0, ...dates.filter((d) => d <= ti).map((d) => done(weekDays.filter((x) => x.date <= d)))]} />
        </Mini>
      ),
    },
    perms.read("conges") && {
      href: "/conges",
      body: (
        <Mini label={iso(wd) === ti ? "Présents" : `Présents ${fmtDay(wd)}`} value={String(present)} of={`sur ${total}`}>
          <Stems on={present} total={total} />
        </Mini>
      ),
    },
    perms.read("remontees") && {
      href: "/remontees",
      body: (
        <Mini label="Livraisons sensibles" value={String(dash.length)} tag={noteTodo ? `${noteTodo} à traiter` : undefined} warn>
          <Steps items={[["Auj.", bucket("late", "today")], ["Demain", bucket("tomorrow")], ["Autres", bucket("permanent", "nodate")]]} />
        </Mini>
      ),
    },
    perms.read("parc") && {
      href: "/parc",
      body: (
        <Mini label="Véhicules disponibles">
          <Ticks on={vOk} total={vehicles.length} />
        </Mini>
      ),
    },
  ].filter((x) => !!x);
  const quais = dash.filter((n) => n.kind !== "recuperation" && n.level === "attention" && n.status === "todo").length;
  const summary = [todos.length ? `${plural(todos.length, "point")} à décider` : "Rien à décider", perms.read("remontees") && plural(dash.length, "livraison sensible", "livraisons sensibles")].filter(Boolean).join(", ");

  return (
    <>
      <div className="grid gap-3.5 lg:min-h-[max(calc(100dvh-112px),640px)] lg:grid-cols-[minmax(330px,392px)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(90px,1fr)_auto] xl:grid-cols-[minmax(330px,392px)_minmax(0,1.9fr)_minmax(270px,1fr)]">
        <div className="px-1.5 pt-1 pb-1 lg:col-span-full">
          <h1 className="text-[28px] leading-tight sm:text-[34px]">{fmtLong(new Date())}</h1>
          <p className="mt-0.5 text-[15px] font-medium">{summary}</p>
        </div>

        <div className="grid content-start gap-3.5 lg:row-span-2 lg:row-start-2">
          <Decide todos={todos} />
          {minis.length > 0 && (
            <section className={cn(PANEL, "grid grid-cols-2 gap-2.5")} aria-label="En un coup d'œil">
              {minis.map((m) => (
                <Link key={m.href} href={m.href} className="tile flex min-h-[132px] min-w-0 flex-col p-3 transition-colors hover:bg-(--track)">
                  {m.body}
                </Link>
              ))}
            </section>
          )}
        </div>

        {/* la vue du dépôt reste dégagée ici */}
        <div className="hidden items-end justify-between gap-3 lg:flex xl:col-span-2">
          {perms.read("remontees") && (
            <Link href="/remontees" className="glass flex h-10 items-center gap-2 !rounded-full px-4 text-sm font-semibold">
              <i className={cn("h-2 w-2 rounded-full", quais ? "bg-warn" : "bg-ok")} />
              {quais ? `Quais : ${plural(quais, "consigne")} à traiter` : "Quais : aucune consigne en attente"}
            </Link>
          )}
          {perms.read("parc") && (
            <div className="ml-auto flex gap-2">
              <Link href="/depot" className="glass flex h-10 items-center gap-2 !rounded-full px-4 text-sm font-semibold"><Warehouse className="h-4 w-4" /> Plan du dépôt</Link>
              <Link href="/parc" className="glass hidden h-10 items-center gap-2 !rounded-full px-4 text-sm font-semibold 2xl:flex"><Truck className="h-4 w-4" /> Véhicules</Link>
            </div>
          )}
        </div>

        <div className="grid items-end gap-3.5 lg:col-start-2 xl:col-span-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(270px,1fr)] xl:items-stretch">
          {h && (
            <section className={cn(PANEL, "@container", !perms.read("remontees") && "xl:col-span-2")}>
              <Head title="Heures des aides-chauffeurs" href="/aides-chauffeurs" link="Ouvrir la semaine" />
              {helpers.length ? (
                <div className="grid items-center gap-4 @lg:grid-cols-[112px_minmax(0,1fr)] @2xl:grid-cols-[150px_minmax(0,1fr)] @2xl:gap-6">
                  <div className="hidden @lg:block">
                    <Rings values={helpers.map((x) => done(weekDays.filter((d) => d.employee_id === x.id)))} full={35 * 60} value={fmtDur(done(weekDays))} label="au total cette semaine" />
                    <p className="text-center text-xs text-muted">Plein à 35 h</p>
                  </div>
                  <Week people={helpers} days={weekDays} weeks={h.weeks} dates={dates} today={ti} />
                </div>
              ) : (
                <p className="text-sm text-muted">Aucun aide-chauffeur enregistré.</p>
              )}
            </section>
          )}
          {perms.read("remontees") && (
            <section className={cn(PANEL, "flex flex-col", !h && "xl:col-span-2")}>
              <Head title="Livraisons sensibles" href="/remontees" link="Tout voir" />
              {dash.length ? (
                <ul className="-mr-2 max-h-[252px] overflow-y-auto pr-2" tabIndex={0} aria-label="Livraisons sensibles">
                  {dash.map((n) => (
                    <li key={n.id} className="border-t border-(--track) first:border-t-0">
                      <Link href="/remontees" className="flex items-center gap-3 rounded-lg py-2.5 hover:bg-(--tile)">
                        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold", n.level === "attention" ? "bg-brand text-brand-ink" : "bg-(--track)")}>{initials(n.client_name || n.route)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{n.client_name || n.route || "Consigne"}</span>
                          <span className="block truncate text-[13px] text-muted">{n.body}</span>
                        </span>
                        <span className="shrink-0 text-right text-[13px] font-semibold">
                          {WHEN[bucketOf(n)]}
                          {n.status === "todo" && <span className="block text-xs text-warn">À traiter</span>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Aucune consigne pour aujourd&apos;hui ni demain.</p>
              )}
            </section>
          )}
        </div>
      </div>

      <div className="mt-3.5 grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {h && (
          <section className={PANEL}>
            <Head title="Heures par semaine" note="8 semaines, tous les aides" />
            <Columns data={weekHistory(h.days, monday, 8).map((w) => ({ label: fmtShort(w.monday), value: w.min, text: w.min ? `${Math.round(w.min / 60)} h` : "0", on: w.monday === monday, title: `Semaine ${weekLabel(w.monday)} : ${fmtDur(w.min)}` }))} />
          </section>
        )}
        {perms.read("conges") && (
          <section className={PANEL}>
            <Head title="Absences à venir" note="10 jours ouvrés, en pointillés : en attente" />
            <Columns data={absences} limit={{ value: p.settings.max_abs, label: `seuil ${p.settings.max_abs}` }} />
          </section>
        )}
        {perms.read("erreurs") && (
          <section className={PANEL}>
            <Head title="Erreurs de livraison" href="/erreurs" link={confM ? `${nf(confM.global, 1)} % ce mois, objectif ${nf(target)} %` : "Volumes du mois à saisir"} />
            <Columns data={errorsByWeek} />
          </section>
        )}
        {perms.read("conges") && (
          <section className={PANEL}>
            <Head title="Qui est là" href="/conges" link={iso(wd) === ti ? "Planning" : fmtDay(wd)} />
            <div className="grid gap-3 ">
              {teams.map((x) => (
                <div key={x.key}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{x.label}</span>
                    <span className={cn("tabular font-semibold", x.present < x.total ? "text-warn" : "text-ok")}>
                      {x.present}/{x.total}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <motion.div className={cn("h-full rounded-full", x.present < x.total ? "bg-warn" : "bg-ok")} initial={{ width: 0 }} animate={{ width: `${(x.present / x.total) * 100}%` }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {fixed
                      .filter((e) => e.team === x.key)
                      .map((e) => (
                        <Link key={e.id} href={`/equipe/${e.id}`} title={`${e.name}${absent.has(e.id) ? " · absent" : ""}`}>
                          <Avatar e={e} size={28} dim={absent.has(e.id)} />
                        </Link>
                      ))}
                  </div>
                  {x.out.length > 0 && <p className="mt-1 truncate text-xs text-muted">{x.out.length > 1 ? "Absents" : "Absent"} : {x.out.map((e) => e.name).join(", ")}</p>} </div> ))} {!teams.length && <p className="text-sm text-muted">Aucun collaborateur enregistré.</p>}
            </div>
          </section>
        )}
        {perms.read("taches") && (
          <section className={PANEL}>
            <Head title="Tâches" href="/taches" link={plural(openTasks.length, "ouverte")} />
            <ul className="grid">
              {openTasks
                .slice()
                .sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"))
                .slice(0, 5)
                .map((x) => (
                  <li key={x.id} className="flex items-start gap-2.5 border-t border-line py-2 first:border-t-0">
                    <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 border-line" />
                    <Link href="/taches" className="min-w-0 flex-1 hover:text-brand">
                      <span className="block text-sm leading-snug">{x.title}</span>
                      <span className={cn("text-xs", x.due_date && x.due_date <= ti ? "font-semibold text-bad" : "text-muted")}>{x.due_date ? fmtShort(x.due_date) : x.section}</span>
                    </Link>
                  </li>
                ))}
              {!openTasks.length && <p className="py-2 text-sm text-ok">Tout est fait.</p>}
            </ul>
          </section>
        )}
        <section className={PANEL}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[17px]">À la une</h2>
            <CanWrite module="any">
              <Button size="sm" variant="secondary" onClick={ann.create}>
                <Plus className="h-3.5 w-3.5" /> Ajouter
              </Button>
            </CanWrite>
          </div>
          {announcements.length ? (
            <ul className="grid gap-2 ">
              {announcements.map((a) => {
                const k = ANNOUNCEMENT_KINDS[a.kind];
                return (
                  <li key={a.id} className="group flex items-start gap-2.5 border-t border-line pt-2 first:border-t-0 first:pt-0">
                    <Badge tone={k.tone}>{k.label}</Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{a.body}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {a.tool || "Général"}
                        {a.expires_on && ` · jusqu'au ${fmtShort(a.expires_on)}`}
                      </p>
                    </div>
                    {perms.write("any") && (
                      <div className="flex gap-0.5 opacity-60 group-hover:opacity-100">
                        <button onClick={() => ann.edit(a)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-surface-2" aria-label="Modifier le message">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => removeAnn(a)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-surface-2 hover:text-bad" aria-label="Retirer le message">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty icon={<Megaphone className="h-5 w-5" />} title="Aucun message">Publiez une priorité pour l&apos;équipe.</Empty>
          )}
        </section>
      </div>

      <EntityForm
        open={ann.open}
        onClose={ann.close}
        title={ann.row ? "Modifier le message" : "Nouveau message à la une"}
        table="announcements"
        id={ann.row?.id}
        initial={ann.row ? { ...ann.row } : { kind: "prio", tool: "", body: "" }}
        fields={[
          { name: "kind", label: "Type", type: "select", required: true, options: Object.entries(ANNOUNCEMENT_KINDS).map(([k, v]) => [k, v.label]) },
          { name: "tool", label: "Concerne", type: "select", options: ["Livraison", "Récupération", "Présences et congés", "Réparations", "Erreurs de livraison", "Journal de bord"] },
          { name: "body", label: "Message", type: "textarea", required: true },
          { name: "expires_on", label: "Afficher jusqu'au (facultatif)", type: "date" },
        ]}
      />
    </>
  );
}

const WHEN: Record<ReturnType<typeof bucketOf>, string> = { late: "En retard", today: "Auj.", tomorrow: "Demain", week: "", later: "", nodate: "Sans date", permanent: "Toujours" };
const initials = (s: string | null) =>
  (s || "?")
    .split(/[\s'’-]+/)
    .filter((w) => w.length > 2)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

function Head({ title, href, link, note }: { title: string; href?: string; link?: string; note?: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 className="text-[17px]">{title}</h2>
      {href && <Link href={href} className="rounded py-1 text-[13px] font-semibold text-muted hover:text-ink">{link}</Link>}
      {note && <span className="text-[13px] text-muted">{note}</span>}
    </div>
  );
}

/** Une décision à la fois, avec la liste complète à la demande */
function Decide({ todos }: { todos: Todo[] }) {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [all, setAll] = useState(false);
  const [busy, start] = useTransition();
  const n = todos.length;
  const i = Math.min(at, Math.max(0, n - 1));
  const x = todos[i];
  const approve = (l: LeaveRequest, who: string) =>
    start(async () => {
      const r = await decideLeave(l.id, "approved");
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Demande de ${who} validée`, {
        action: {
          label: "Annuler",
          onClick: async () => {
            const back = await decideLeave(l.id, "pending");
            if (!back.ok) toast.error(back.error);
            router.refresh();
          },
        },
      });
      router.refresh();
    });
  const action = (y: Todo, small?: boolean) => {
    const c = cn("press inline-flex shrink-0 items-center justify-center rounded-xl font-semibold whitespace-nowrap", small ? "h-9 px-3 text-[13px] bg-(--track)" : "h-11 px-5 text-sm bg-brand text-brand-ink hover:brightness-110");
    return y.leave ? (
      <button disabled={busy} onClick={() => approve(y.leave!, y.title)} className={cn(c, "disabled:opacity-60")} aria-label={`${y.cta} : ${y.kind}, ${y.title}`}>{y.cta}</button>
    ) : (
      <Link href={y.href} className={c} aria-label={`${y.cta} : ${y.kind}, ${y.title}`}>{y.cta}</Link>
    );
  };
  return (
    <section className={PANEL} aria-label="À décider">
      {!x ? (
        <>
          <h2 className="text-[17px]">Tout est décidé</h2>
          <p className="mt-1 text-sm text-muted">Rien n&apos;attend de réponse.</p>
        </>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[17px]">À décider <span className="tabular text-sm font-medium text-muted">{all ? n : `${i + 1} sur ${n}`}</span></h2>
            {n > 1 && <button onClick={() => setAll((v) => !v)} aria-expanded={all} className="rounded py-1 text-[13px] font-semibold text-muted hover:text-ink">{all ? "Une par une" : "Voir la liste"}</button>}
          </div>
          {all ? (
            <ul className="-mr-2 max-h-[320px] overflow-y-auto pr-2">
              {todos.map((y) => (
                <li key={y.key} className="flex items-center gap-3 border-t border-(--track) py-2.5 first:border-t-0">
                  <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", y.urgent ? "bg-brand text-brand-ink" : "bg-(--track)")}><y.icon className="h-[18px] w-[18px]" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{y.title}</span>
                    <span className="block text-[13px] text-muted">{y.kind}. {y.sub}</span>
                  </span>
                  {action(y, true)}
                </li>
              ))}
            </ul>
          ) : (
            <>
              <div className="flex items-start gap-3" aria-live="polite">
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", x.urgent ? "bg-brand text-brand-ink" : "bg-(--track)")}><x.icon className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-[13px]", x.urgent ? "font-semibold text-brand" : "text-muted")}>{x.kind}</p>
                  <p className="line-clamp-2 text-lg leading-snug font-semibold">{x.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted">{x.sub}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                {action(x)}
                {x.leave && <Link href={x.href} className="press inline-flex h-11 items-center rounded-xl bg-(--track) px-4 text-sm font-semibold">Voir la demande</Link>}
                {n > 1 && (
                  <div className="ml-auto flex gap-1.5">
                    <button onClick={() => setAt((i - 1 + n) % n)} aria-label="Décision précédente" className="press grid h-11 w-11 place-items-center rounded-full bg-(--track)"><ChevronLeft className="h-5 w-5" /></button>
                    <button onClick={() => setAt((i + 1) % n)} aria-label="Décision suivante" className="press grid h-11 w-11 place-items-center rounded-full bg-(--track)"><ChevronRight className="h-5 w-5" /></button>
                  </div>
                )}
              </div>
              {n > 1 && (
                <div className="mt-3.5 grid auto-cols-fr grid-flow-col gap-1.5" aria-hidden>
                  {todos.slice(0, 20).map((y, j) => (
                    <i key={y.key} onClick={() => setAt(j)} className={cn("h-3 cursor-pointer rounded-[5px]", j === Math.min(i, 19) ? "bg-(image:--bar-on)" : "bg-(--track)")} />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** « Lucas Martin » : « Lucas M. » */
const shortName = (s: string) => s.trim().split(/\s+/).map((w, i) => (i ? w[0].toUpperCase() + "." : w)).join(" ");
const COLS = "[grid-template-columns:repeat(var(--n),minmax(0,1fr))] @md:[grid-template-columns:86px_repeat(var(--n),minmax(0,1fr))_48px]";
const STATE = { ok: ["Validée", "text-ok"], ask: ["À corriger", "text-bad"], todo: ["Signée", "text-warn"], open: ["À signer", "text-muted"], none: ["Rien de saisi", "text-muted"] } as const;
/** La semaine, une ligne par aide : durée du jour et place dans la journée */
function Week({ people, days, weeks, dates, today: ti }: { people: HomeHours["people"]; days: By<HelperDay>[]; weeks: By<HelperWeek>[]; dates: string[]; today: string }) {
  const from = Math.min(300, ...days.map((d) => d.start_min)), to = Math.max(900, ...days.map((d) => d.end_min ?? 0));
  const pc = (m: number) => ((m - from) / (to - from)) * 100;
  return (
    <div className="grid gap-2.5">
      <div className={cn("grid gap-1.5 text-center text-xs whitespace-nowrap text-muted", COLS)} style={{ "--n": dates.length } as React.CSSProperties}>
        <span className="hidden @md:block" />
        {dates.map((d) => <span key={d} className={cn(d === ti && "font-bold text-ink")}>{fmtDay(parse(d)).split(" ").slice(0, 2).join(" ")}</span>)}
        <span className="hidden text-right @md:block">Total</span>
      </div>
      {people.map((x, i) => {
        const mine = days.filter((d) => d.employee_id === x.id);
        const w = weeks.find((y) => y.employee_id === x.id);
        const st = STATE[weekState(w, mine)];
        const total = fmtDur(mine.reduce((n, d) => n + (d.end_min == null ? 0 : workOf(d)), 0));
        return (
          <div key={x.id} className={cn("grid items-center gap-1.5", COLS)} style={{ "--n": dates.length } as React.CSSProperties}>
            <Link href={`/aides-chauffeurs?aide=${x.id}`} className="col-span-full flex min-w-0 items-baseline justify-between gap-2 rounded hover:underline @md:col-span-1 @md:block">
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                {i < RING.length && <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: RING[i] }} />}
                <span className="truncate" title={x.name}>{shortName(x.name)}</span>
              </span>
              <span className={cn("block text-xs font-semibold", st[1])}>{st[0]}{onPaper(w) && !w?.validated_at ? " (papier)" : ""}<span className="tabular text-ink @md:hidden"> · {total}</span></span>
            </Link>
            {dates.map((k) => {
              const d = mine.find((y) => y.date === k);
              const off = isHoliday(parse(k));
              if (!d) return <span key={k} className="grid h-12 place-items-center rounded-xl border border-dashed border-(--track) text-xs text-muted">{off ? "férié" : k > ti ? "" : "–"}</span>;
              const end = d.end_min ?? Math.min(to, d.start_min + 60);
              return (
                <span key={k} title={`${fmtDay(parse(k))} : ${fmtDur(d.start_min)} à ${d.end_min == null ? "…" : fmtDur(d.end_min)}, avec ${d.driver}`} className="tile grid h-12 content-between px-1 py-2 text-center">
                  <span className={cn("tabular leading-none font-semibold whitespace-nowrap", d.end_min == null ? "text-[11px]" : "text-[13px]")}>{d.end_min == null ? (k < ti ? "à finir" : "en cours") : fmtDur(workOf(d))}</span>
                  <span className="relative block h-[5px] overflow-hidden rounded-full bg-(--track)">
                    <i className={cn("absolute inset-y-0 rounded-full", d.end_min == null && "opacity-60")} style={{ left: `${pc(d.start_min)}%`, right: `${100 - pc(end)}%`, background: i < RING.length ? RING[i] : "var(--muted)" }} />
                  </span>
                </span>
              );
            })}
            <span className="tabular hidden text-right text-sm font-bold @md:block">{total}</span>
          </div>
        );
      })}
    </div>
  );
}
