"use client";
import { Check, ChevronLeft, ChevronRight, Copy, FileSpreadsheet, FileText, KeyRound, Link2Off, MessageSquareWarning, Smartphone, UsersRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { askFix, getHelperLink, setAccess, validateWeek } from "@/lib/actions/aides";
import type { ActionResult } from "@/lib/actions/crud";
import type { Tone } from "@/lib/domain/constants";
import { dayName, fixText, flagsOf, mondayOf, shift, weekLabel, weekState, weekTotal, workOf, type HelperDay, type HelperWeek, type PauseRule } from "@/lib/domain/aides";
import { fmtDur } from "@/lib/domain/worktime";
import { buildHelpersWorkbook, downloadHelperPdf } from "@/lib/exports/aides";
import { downloadWorkbook } from "@/lib/exports/workbook";
import { canWrite } from "@/lib/perms";
import { cn } from "@/lib/utils";

export interface Person {
  id: string;
  name: string;
  current: boolean;
  /** Un lien a déjà été créé */
  link: boolean;
  active: boolean;
  /** L'aide a choisi son code */
  pin: boolean;
  seen: string | null;
  days: HelperDay[];
  week?: HelperWeek;
}
export const STATE: Record<ReturnType<typeof weekState>, { label: string; tone: Tone }> = {
  ok: { label: "Validée", tone: "ok" },
  ask: { label: "Correction demandée", tone: "bad" },
  todo: { label: "À valider", tone: "warn" },
  open: { label: "Pas encore signée", tone: "muted" },
  none: { label: "Rien de saisi", tone: "muted" },
};
const when = (s: string) => new Date(s).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const sum = (d: HelperDay[]) => d.reduce((n, x) => n + (x.end_min == null ? 0 : workOf(x)), 0);
/** Remarques sur une journée, dans l'ordre d'importance */
function marks(d: HelperDay, today: string, rule: PauseRule): { t: string; tone: Tone }[] {
  return [
    ...(d.end_min == null ? [d.date < today ? { t: "Fin oubliée", tone: "bad" as Tone } : { t: d.pause_from != null ? "En pause" : "En tournée", tone: "info" as Tone }] : []),
    ...flagsOf(d, rule).map((t) => ({ t, tone: "warn" as Tone })),
    ...(d.fixes.length ? [{ t: "Corrigée", tone: "violet" as Tone }] : d.manual ? [{ t: "Saisie à la main", tone: "violet" as Tone }] : []),
    ...(d.late ? [{ t: "Reçue plus tard", tone: "muted" as Tone }] : []),
  ];
}

export function HelpersView({ people, monday, today, todo, names, rule, selected }: { people: Person[]; monday: string; today: string; todo: { employee_id: string; monday: string }[]; names: Record<string, string>; rule: PauseRule; selected?: string }) {
  const write = canWrite(usePerms(), "heures");
  const [sel, setSel] = useState(selected);
  // un lien « à valider » ouvre directement la bonne personne
  useEffect(() => setSel(selected), [selected, monday]);
  const [busy, setBusy] = useState(false);
  const p = people.find((x) => x.id === sel) || people[0];
  const current = mondayOf(today);
  const all = Array.from({ length: 7 }, (_, i) => shift(monday, i));
  const cols = all.filter((x, i) => i < 5 || people.some((q) => q.days.some((d) => d.date === x)));
  const last = cols.length > 5 ? all.indexOf(cols[cols.length - 1]) : 4;
  const nav = "press grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-surface hover:bg-surface-2";
  const excel = async () => {
    setBusy(true);
    try {
      await downloadWorkbook(`heures-aides-chauffeurs-${monday}`, buildHelpersWorkbook(people, monday, rule), "xlsx", false);
      toast.success("Export prêt", { description: "Le fichier est dans vos téléchargements." });
    } catch {
      toast.error("Export impossible");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Heures des aides-chauffeurs"
        icon={<Smartphone />}
        subtitle="Saisies sur leur téléphone, signées en fin de semaine, puis validées ici"
        actions={
          <Button variant="outline" loading={busy} disabled={!people.some((x) => x.days.length)} onClick={excel}>
            <FileSpreadsheet className="h-4 w-4" /> Exporter en Excel
          </Button>
        }
      />

      {todo.length > 0 && (
        <Card className="mb-4 border-warn/40 bg-warn/8 px-5 py-3.5">
          <p className="text-sm font-medium">
            {todo.length === 1 ? "Une autre semaine attend" : `${todo.length} autres semaines attendent`} une validation
          </p>
          <ul className="mt-1 flex flex-wrap gap-x-5 text-sm">
            {todo.map((x) => (
              <li key={x.employee_id + x.monday}>
                <Link className="inline-flex min-h-9 items-center text-brand hover:underline" href={`/aides-chauffeurs?semaine=${x.monday}&aide=${x.employee_id}`}>
                  {names[x.employee_id] || "Aide-chauffeur"}, {weekLabel(x.monday)}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link className={nav} href={`/aides-chauffeurs?semaine=${shift(monday, -7)}`} aria-label="Semaine précédente">
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <p className="min-w-0 px-1 font-medium">Semaine {weekLabel(monday, last)}</p>
        {monday < current && (
          <>
            <Link className={nav} href={`/aides-chauffeurs?semaine=${shift(monday, 7)}`} aria-label="Semaine suivante">
              <ChevronRight className="h-4 w-4" />
            </Link>
            <Link className="inline-flex min-h-10 items-center px-2 text-sm text-brand hover:underline" href="/aides-chauffeurs">
              Cette semaine
            </Link>
          </>
        )}
      </div>

      {!p ? (
        <Card>
          <Empty icon={<UsersRound className="h-5 w-5" />} title="Aucun aide-chauffeur">
            Les collaborateurs actifs dont le poste est « Aide-chauffeur » apparaissent ici.
          </Empty>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface-2/50 text-left text-[13px] text-muted">
                    <th className="px-4 py-2.5 font-medium">Aide-chauffeur</th>
                    {cols.map((x) => (
                      <th key={x} className="px-3 py-2.5 font-medium whitespace-nowrap">
                        {dayName(x)} {Number(x.slice(8))}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-right font-medium">Total</th>
                    <th className="px-4 py-2.5 font-medium">Semaine</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((q) => {
                    const s = STATE[weekState(q.week, q.days)];
                    return (
                      <tr key={q.id} onClick={() => setSel(q.id)} className={cn("cursor-pointer border-b border-line align-top last:border-0", q.id === p.id ? "bg-brand/5" : "hover:bg-surface-2/50")}>
                        <td className="px-4 py-3">
                          <button type="button" aria-pressed={q.id === p.id} className="text-left font-medium">
                            {q.name}
                          </button>
                        </td>
                        {cols.map((x) => {
                          const d = q.days.find((y) => y.date === x);
                          return (
                            <td key={x} className="px-3 py-3">
                              {d ? (
                                <>
                                  <p className="tabular font-medium">{d.end_min == null ? "–" : fmtDur(workOf(d))}</p>
                                  <p className="tabular text-xs whitespace-nowrap text-muted">{d.end_min == null ? `depuis ${fmtDur(d.start_min)}` : `${fmtDur(d.start_min)} à ${fmtDur(d.end_min)}`}</p>
                                  <Marks list={marks(d, today, rule)} />
                                </>
                              ) : (
                                <span className="text-muted">–</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="tabular px-3 py-3 text-right font-medium">{fmtDur(sum(q.days))}</td>
                        <td className="px-4 py-3">
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {people.map((q) => {
                const s = STATE[weekState(q.week, q.days)];
                return (
                  <li key={q.id}>
                    <button type="button" aria-pressed={q.id === p.id} onClick={() => setSel(q.id)} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left", q.id === p.id && "bg-brand/5")}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{q.name}</span>
                        <Badge tone={s.tone} className="mt-1">
                          {s.label}
                        </Badge>
                      </span>
                      <span className="tabular font-medium">{fmtDur(sum(q.days))}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Detail key={p.id + monday} p={p} monday={monday} last={last} today={today} rule={rule} write={write} />
            {write && <Access key={p.id} p={p} />}
          </div>
        </>
      )}
    </>
  );
}

const Marks = ({ list }: { list: { t: string; tone: Tone }[] }) =>
  list.length ? (
    <div className="mt-1 flex flex-wrap gap-1">
      {list.map((m) => (
        <Badge key={m.t} tone={m.tone}>
          {m.t}
        </Badge>
      ))}
    </div>
  ) : null;

function useAction() {
  const [pending, start] = useTransition();
  const run = (f: () => Promise<ActionResult>, ok: string, then?: () => void) =>
    start(async () => {
      const r = await f().catch((): ActionResult => ({ ok: false, error: "Pas de réponse du serveur. Réessayez." }));
      if (!r.ok) return void toast.error(r.error);
      toast.success(ok);
      then?.();
    });
  return { pending, run };
}

function Detail({ p, monday, last, today, rule, write }: { p: Person; monday: string; last: number; today: string; rule: PauseRule; write: boolean }) {
  const { pending, run } = useAction();
  const [ask, setAsk] = useState(false);
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState(false);
  const w = p.week;
  const state = weekState(w, p.days);
  const total = weekTotal(p.days);
  const print = async () => {
    setPdf(true);
    try {
      await downloadHelperPdf(p, monday, last);
      toast.success("Fiche prête", { description: "Le fichier est dans vos téléchargements." });
    } catch {
      toast.error("Fiche impossible à préparer");
    } finally {
      setPdf(false);
    }
  };
  return (
    <Card>
      <CardHeader title={p.name} subtitle={`Semaine ${weekLabel(monday, last)}`} actions={<Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>} />
      {p.days.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {p.days.map((d) => (
            <li key={d.date} className="flex flex-wrap items-start gap-x-6 gap-y-1 px-5 py-3 text-sm">
              <div className="w-28 shrink-0 font-medium">
                {dayName(d.date)} {Number(d.date.slice(8))}
              </div>
              <div className="min-w-44 flex-1">
                <p>
                  <span className="tabular">
                    {fmtDur(d.start_min)}
                    {d.end_min != null && ` à ${fmtDur(d.end_min)}`}
                  </span>
                  <span className="text-muted">, {d.pause_min ? `pause ${d.pause_min} min` : "sans pause"}</span>
                </p>
                <p className="break-words text-muted">{[d.driver, d.truck, d.tour && `tournée ${d.tour}`].filter(Boolean).join(", ")}</p>
                {d.fixes.map((f, i) => (
                  <p key={i} className="text-violet">
                    {fixText(f)}
                  </p>
                ))}
                <Marks list={marks(d, today, rule)} />
              </div>
              <div className="tabular font-medium">{d.end_min == null ? "–" : fmtDur(workOf(d))}</div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-y border-line px-5 py-6 text-sm text-muted">Aucune heure saisie cette semaine.</p>
      )}
      <div className="grid gap-4 px-5 py-4">
        {w?.ask && (
          <div className="rounded-xl bg-bad/10 px-4 py-3 text-sm">
            <p className="font-medium text-bad">Correction demandée{w.ask_by ? ` par ${w.ask_by}` : ""}</p>
            <p className="mt-0.5 break-words">{w.ask}</p>
          </div>
        )}
        {w?.signature && w.signed_at && (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={w.signature} alt={`Signature de ${p.name}`} className="h-16 rounded-lg border border-line bg-white px-2" />
            <div className="text-muted">
              <p>Signée le {when(w.signed_at)}</p>
              {w.validated_at && (
                <p>
                  Validée par {w.validated_by_name} le {when(w.validated_at)}
                </p>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {write && state === "todo" && (
            <Button loading={pending} onClick={() => total != null && run(() => validateWeek(p.id, monday, total), "Semaine validée")}>
              <Check className="h-4 w-4" /> Valider la semaine
            </Button>
          )}
          {write && p.current && p.link && p.active && (
            <Button variant="outline" disabled={pending} onClick={() => setAsk(true)}>
              <MessageSquareWarning className="h-4 w-4" /> Demander une correction
            </Button>
          )}
          <Button variant="outline" loading={pdf} disabled={!p.days.length} onClick={print}>
            <FileText className="h-4 w-4" /> Fiche PDF pour la paie
          </Button>
        </div>
        {write && state === "open" && <p className="text-sm text-muted">Vous pourrez valider quand la semaine sera signée.</p>}
      </div>
      <Dialog
        open={ask}
        onClose={() => setAsk(false)}
        title="Demander une correction"
        subtitle={`${p.name}, semaine ${weekLabel(monday, last)}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(false)}>
              Annuler
            </Button>
            <Button loading={pending} disabled={!text.trim()} onClick={() => run(() => askFix(p.id, monday, text), "Demande envoyée", () => (setAsk(false), setText("")))}>
              Envoyer la demande
            </Button>
          </>
        }
      >
        <Field label="Que faut-il corriger ?" hint={`Le message s'affichera en haut de son application, à la prochaine ouverture. ${w?.signed_at ? "Il faudra signer à nouveau la semaine." : ""}`}>
          <Textarea name="ask" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Exemple : vérifie ta pause de mardi" autoFocus />
        </Field>
      </Dialog>
    </Card>
  );
}

function Access({ p }: { p: Person }) {
  const { pending, run } = useAction();
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const cut = p.link && !p.active;
  const copy = async () => {
    setBusy(true);
    const r = await getHelperLink(p.id).catch(() => ({ ok: false as const, error: "Pas de réponse du serveur. Réessayez." }));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    const text = `Bonjour, voici ton lien personnel pour noter tes heures : ${location.origin}${r.path}\n${p.pin ? "Ouvre-le et tape ton code à 4 chiffres." : "À la première ouverture, tu choisiras un code à 4 chiffres."} Ce lien est à toi, ne le partage pas.`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Message copié", { description: "Collez-le dans un SMS ou WhatsApp." });
    } catch {
      // copie refusée par le navigateur : on montre le lien
      setShown(location.origin + r.path);
    }
  };
  return (
    <Card>
      <CardHeader title={`Accès de ${p.name}`} subtitle={cut ? "Coupé : son lien ne s'ouvre plus" : !p.current ? "Ne fait plus partie des aides-chauffeurs : son lien ne s'ouvre plus" : !p.link ? "Aucun lien envoyé pour l'instant" : p.pin ? "Lien actif, code choisi" : "Lien créé, code pas encore choisi"} />
      <div className="grid gap-2 px-5 pb-5">
        {p.seen && <p className="mb-1 text-[13px] text-muted">Dernière ouverture le {when(p.seen)}</p>}
        {p.current && !cut && (
          <Button variant="outline" loading={busy} onClick={copy}>
            <Copy className="h-4 w-4" /> Copier le message avec son lien
          </Button>
        )}
        {shown && <Input readOnly value={shown} onFocus={(e) => e.target.select()} aria-label="Lien personnel" />}
        {p.pin && !cut && (
          <Button variant="outline" disabled={pending} onClick={() => confirm(`Réinitialiser le code de ${p.name} ? Un nouveau code sera à choisir à la prochaine ouverture du lien.`) && run(() => setAccess(p.id, "pin"), "Code réinitialisé")}>
            <KeyRound className="h-4 w-4" /> Réinitialiser son code
          </Button>
        )}
        {p.link && !cut && (
          <Button variant="danger" disabled={pending} onClick={() => confirm(`Couper l'accès de ${p.name} ? Son lien ne s'ouvrira plus. Ses heures déjà envoyées sont conservées.`) && run(() => setAccess(p.id, "cut"), "Accès coupé")}>
            <Link2Off className="h-4 w-4" /> Couper son accès
          </Button>
        )}
        {cut && (
          <Button variant="outline" loading={pending} onClick={() => run(() => setAccess(p.id, "restore"), "Accès rétabli : envoyez-lui son nouveau lien")}>
            Rétablir avec un nouveau lien
          </Button>
        )}
      </div>
    </Card>
  );
}
