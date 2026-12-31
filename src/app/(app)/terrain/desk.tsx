"use client";
import { Check, ChevronLeft, Megaphone, Plus, Radio, Send, Settings2, Smartphone } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { assignReport, closeReport, openReport, replyReport, saveFieldSettings, sendInfo, setDelivery, takeReport } from "@/lib/actions/terrain";
import { deliverySoon, FIELD_CATEGORIES, FIELD_CATEGORY_KEYS, INFO_KINDS, matches, parisDay, reportText, sortDesk, when, type FieldCategory, type FieldFeed, type FieldReport } from "@/lib/domain/terrain";
import { cn } from "@/lib/utils";
import { sendNow } from "@/lib/terrain-queue";
import { Categories, NewReport, SalesView } from "./sales";
import { PushCard, ReportCard, Scene, Steps, Tags, Thread, useFeed, useView } from "./shared";

type Filter = "open" | "me" | "soon" | "late" | "done";
const QUICK = ["Je regarde et je reviens vers toi", "Livré demain matin", "Peux-tu envoyer une photo ?"];

/** Écran du dépôt : file des remontées à gauche, ticket ouvert à droite */
export function DeskView({ initial }: { initial: FieldFeed }) {
  const { feed, now, act, busy, reload } = useFeed(initial);
  const { get, go } = useView();
  const [f, setF] = useState<Filter>("open");
  const [q, setQ] = useState("");
  const [dlg, setDlg] = useState<"info" | "settings" | null>(null);
  const [max, setMax] = useState(40);
  const me = feed.me;

  const groups = useMemo(() => {
    const open = feed.reports.filter((r) => r.status !== "done").sort(sortDesk(now));
    return {
      open,
      me: open.filter((r) => r.assignee === me.id),
      soon: open.filter((r) => deliverySoon(r, now)),
      late: open.filter((r) => r.escalated_at),
      done: feed.reports.filter((r) => r.status === "done").sort((a, b) => b.created_at.localeCompare(a.created_at)),
    };
  }, [feed.reports, me.id, now]);
  const list = groups[f].filter((r) => matches(reportText(r), q));
  const rid = get("r");
  const r = feed.reports.find((x) => x.id === rid);

  const fresh = !!r && ((r.status === "new" && me.staff && (!r.assignee || r.assignee === me.id)) || feed.notifications.some((n) => n.report_id === r.id && !n.read));
  useEffect(() => {
    if (fresh && rid) void openReport(rid).then(reload, () => {});
  }, [fresh, rid, reload]);

  if (get("vue") === "nouvelle" && me.staff) {
    const cat = get("n") as FieldCategory | null;
    return (
      <>
        <Button variant="outline" className="mb-4" onClick={() => go({})}>
          <ChevronLeft className="h-4 w-4" /> Retour aux remontées
        </Button>
        <div className="mx-auto flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-bg">
          {cat && FIELD_CATEGORIES[cat] ? (
            <NewReport
              key={cat}
              cat={cat}
              feed={feed}
              now={now}
              failed="Pas de réseau. Votre texte est gardé, réessayez."
              onBack={() => go({ vue: "nouvelle" })}
              onOpen={(id) => go({ r: id })}
              onSend={async (q) => {
                const x = await sendNow(q);
                if (!x.ok) return x.error;
                toast.success("Remontée envoyée");
                await reload();
                go({ r: q.id }, true);
              }}
            />
          ) : (
            <div className="p-4 pb-0">
              <h1 className="mb-3 text-[19px] font-semibold">Nouvelle remontée</h1>
              <Categories onPick={(k) => go({ vue: "nouvelle", n: k })} />
            </div>
          )}
        </div>
      </>
    );
  }

  if (get("vue") === "commercial" && me.staff)
    return (
      <>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => go({})}>
            <ChevronLeft className="h-4 w-4" /> Retour au dépôt
          </Button>
          <p className="text-sm text-muted">L&apos;écran des commerciaux. Une remontée envoyée d&apos;ici est bien réelle.</p>
        </div>
        <PreviewSales feed={feed} />
      </>
    );

  return (
    <>
      <PageHeader
        title="Remontées terrain"
        icon={<Radio className="h-6 w-6" />}
        subtitle="Ce que les commerciaux signalent chez les clients"
        actions={
          <>
            {me.manager && (
              <Button variant="outline" onClick={() => setDlg("settings")}>
                <Settings2 className="h-4 w-4" /> Réglages
              </Button>
            )}
            {me.staff && (
              <>
                {me.manager && (
                  <Button variant="outline" onClick={() => go({ vue: "commercial" })}>
                    <Smartphone className="h-4 w-4" /> Voir l&apos;appli des commerciaux
                  </Button>
                )}
                <Button variant="outline" onClick={() => setDlg("info")}>
                  <Megaphone className="h-4 w-4" /> Info à tous
                </Button>
                <Button onClick={() => go({ vue: "nouvelle" })}>
                  <Plus className="h-4 w-4" /> Nouvelle remontée
                </Button>
              </>
            )}
          </>
        }
      />
      <PushCard />
      {me.manager && FIELD_CATEGORY_KEYS.some((k) => !feed.routes[k]) && (
        <p className="mb-4 rounded-xl border border-warn/30 bg-warn/10 p-3 text-sm">
          Certaines catégories n&apos;ont pas de responsable : elles arrivent à tous les administrateurs.{" "}
          <button className="font-semibold underline" onClick={() => setDlg("settings")}>
            Choisir qui reçoit quoi
          </button>
        </p>
      )}
      <div className={cn("mb-4 flex flex-wrap items-center gap-2", r && "hidden lg:flex")}>
        {(
          [
            ["open", "À traiter"],
            ["me", "Pour moi"],
            ["soon", "Livraison proche"],
            ["late", "Délai dépassé"],
            ["done", "Résolues"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            onClick={() => (setF(k), setMax(40))}
            aria-pressed={f === k}
            className={cn("h-10 rounded-lg border px-3.5 text-sm font-medium", f === k ? "border-ink bg-ink text-bg" : "border-line bg-surface hover:border-ink/30")}
          >
            {l} {k !== "done" && <span className="tabular">{groups[k].length}</span>}
          </button>
        ))}
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, mot, commercial" aria-label="Chercher une remontée" className="sm:!w-64" />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className={cn("grid gap-2", r && "hidden lg:grid")}>
          {list.slice(0, max).map((x) => (
            <ReportCard key={x.id} r={x} minutes={feed.minutes} now={now} on={x.id === rid} onClick={() => go({ r: x.id }, !!rid)} />
          ))}
          {!list.length && (
            <Card>
              <Empty title={q ? "Aucune remontée ne correspond" : f === "done" ? "Rien de résolu pour l'instant" : "Rien à traiter ici"} />
            </Card>
          )}
          {list.length > max && (
            <Button variant="outline" onClick={() => setMax(max + 40)}>
              Voir la suite
            </Button>
          )}
        </div>
        <div className={cn("lg:sticky lg:top-24", !r && "hidden lg:block")}>
          {r ? (
            <Detail key={r.id} r={r} feed={feed} now={now} busy={busy} act={act} onBack={() => go({}, true)} />
          ) : (
            <Card>
              <Empty title="Choisissez une remontée dans la liste" />
            </Card>
          )}
        </div>
      </div>
      {dlg === "info" && <InfoDialog feed={feed} now={now} busy={busy} onClose={() => setDlg(null)} onSend={async (k, b) => (await act(() => sendInfo(k, b), "Info envoyée aux commerciaux")) && setDlg(null)} />}
      {dlg === "settings" && feed.settings && (
        <SettingsDialog feed={feed} busy={busy} onClose={() => setDlg(null)} onSave={async (a, b, c, d) => (await act(() => saveFieldSettings(a, b, c, d), "Réglages enregistrés")) && setDlg(null)} />
      )}
    </>
  );
}

function PreviewSales({ feed }: { feed: FieldFeed }) {
  // l'adresse porte déjà la vue de l'aperçu : on le monte une fois, avec les données du moment
  const [first] = useState(feed);
  return <SalesView initial={first} embedded />;
}

function Detail({ r, feed, now, busy, act, onBack }: { r: FieldReport; feed: FieldFeed; now: number; busy: boolean; act: ReturnType<typeof useFeed>["act"]; onBack: () => void }) {
  const [text, setText] = useState("");
  const [closing, setClosing] = useState(false);
  const [done, setDone] = useState("");
  const id = useRef("");
  const send = async (body: string) => {
    if (!body.trim() || busy) return;
    id.current ||= crypto.randomUUID();
    if (await act(() => replyReport(id.current, r.id, body))) {
      id.current = "";
      setText("");
    }
  };
  const live = r.status !== "done" && feed.me.staff;
  const late = Date.parse(r.created_at) - Date.parse(r.written_at) > 120_000;
  return (
    <Card className="p-5">
      <Button variant="outline" className="mb-4 lg:hidden" onClick={onBack}>
        <ChevronLeft className="h-4 w-4" /> Toutes les remontées
      </Button>
      <div className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold break-words">{r.client_name}</h2>
          <p className="text-sm text-muted">
            {FIELD_CATEGORIES[r.category]}, par {r.author_name}, {when(r.created_at, now)}
            {late && ` (écrit hors réseau, ${when(r.written_at, now)})`}
          </p>
        </div>
        <Scene c={r.category} className="h-12 w-[70px] shrink-0 rounded-lg" />
      </div>
      <Tags r={r} minutes={feed.minutes} now={now} />
      <Steps r={r} />
      {live && (
        <div className="mb-4 grid items-end gap-3 sm:grid-cols-2">
          <Field label="Suivi par">
            <Select
              value={r.assignee || ""}
              disabled={busy}
              placeholder={r.assignee ? undefined : "Personne pour l'instant"}
              options={feed.staff.map((s) => [s.id, s.name] as [string, string])}
              onChange={(e) => e.target.value && void act(() => assignReport(r.id, e.target.value), "Remontée transmise")}
            />
          </Field>
          {r.status === "doing" ? (
            <Button className="justify-center" disabled={busy} onClick={() => setClosing(true)}>
              <Check className="h-4 w-4" /> Clore
            </Button>
          ) : (
            <Button className="justify-center" loading={busy} onClick={() => void act(() => takeReport(r.id))}>
              Prendre en charge
            </Button>
          )}
          {r.category !== "con" && (
            <Field label="Prochaine livraison du client" className="sm:col-span-2" hint="Rappel le dernier jour travaillé avant, si ce n'est pas résolu.">
              <Input key={r.deliver_on} type="date" min={parisDay(now)} defaultValue={r.deliver_on || ""} disabled={busy} onBlur={(e) => e.target.validity.valid && e.target.value !== (r.deliver_on || "") && void act(() => setDelivery(r.id, e.target.value || null), "Date enregistrée")} />
            </Field>
          )}
        </div>
      )}
      <Thread r={r} me={feed.me.id} now={now} />
      {live && (
        <>
          <div className="mt-4 mb-2 flex flex-wrap gap-2">
            {QUICK.map((x) => (
              <Button key={x} size="sm" variant="outline" disabled={busy} onClick={() => setText(x)}>
                {x}
              </Button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
          >
            <Input value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder={`Répondre à ${r.author_name}`} aria-label="Répondre" />
            <Button type="submit" size="icon" className="!h-10 !w-10 shrink-0" disabled={busy || !text.trim()} aria-label="Envoyer la réponse">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </>
      )}
      <Dialog
        open={closing}
        onClose={() => setClosing(false)}
        title="Clore la remontée"
        subtitle={`${r.author_name} recevra ce message.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              Annuler
            </Button>
            <Button loading={busy} disabled={!done.trim()} onClick={async () => (await act(() => closeReport(r.id, done), "Remontée close")) && setClosing(false)}>
              Clore
            </Button>
          </>
        }
      >
        <Field label="Qu'est-ce qui a été fait ?">
          <Textarea autoFocus maxLength={1500} value={done} onChange={(e) => setDone(e.target.value)} placeholder="Exemple : fûts ajoutés à la tournée de demain" />
        </Field>
      </Dialog>
    </Card>
  );
}

function InfoDialog({ feed, now, busy, onClose, onSend }: { feed: FieldFeed; now: number; busy: boolean; onClose: () => void; onSend: (kind: string, body: string) => void }) {
  const [kind, setKind] = useState<string>(INFO_KINDS[0]);
  const [body, setBody] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title="Info à tous les commerciaux"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={busy} disabled={!body.trim()} onClick={() => onSend(kind, body)}>
            Envoyer
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Sujet">
          <Select value={kind} options={[...INFO_KINDS]} onChange={(e) => setKind(e.target.value)} />
        </Field>
        <Field label="Message">
          <Textarea autoFocus maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Produit ou tournée, jusqu'à quand, quoi proposer" />
        </Field>
        {feed.infos.length > 0 && (
          <div className="grid gap-2 text-sm">
            <p className="font-semibold">Dernières infos</p>
            {feed.infos.slice(0, 5).map((i) => (
              <p key={i.id} className="break-words">
                <b className="font-semibold">{i.kind}</b>, {when(i.created_at, now)} : {i.body}{" "}
                <span className="text-muted">
                  Lue par {i.read} sur {i.sent}.
                </span>
              </p>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function SettingsDialog({ feed, busy, onClose, onSave }: { feed: FieldFeed; busy: boolean; onClose: () => void; onSave: (routes: Record<string, string>, direction: string[], minutes: number, managers: string[] | null) => void }) {
  const s = feed.settings!;
  const [routes, setRoutes] = useState<Record<string, string>>({ ...s.routes });
  const [dir, setDir] = useState<string[]>(s.direction);
  const [mgr, setMgr] = useState<string[]>(s.managers);
  const [min, setMin] = useState(String(s.urgent_minutes));
  const n = Number(min);
  const valid = Number.isInteger(n) && n >= 5 && n <= 1440;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Réglages des remontées terrain"
      subtitle="Seuls les administrateurs et les éditeurs ayant ce menu peuvent recevoir des remontées."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={busy} disabled={!valid} onClick={() => onSave(routes, dir, n, feed.me.admin ? mgr : null)}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">Qui reçoit quoi</legend>
          {FIELD_CATEGORY_KEYS.map((k) => (
            <Field key={k} label={FIELD_CATEGORIES[k]}>
              <Select value={routes[k] || ""} placeholder="Tous les administrateurs" options={feed.staff.map((x) => [x.id, x.name] as [string, string])} onChange={(e) => setRoutes({ ...routes, [k]: e.target.value })} />
            </Field>
          ))}
        </fieldset>
        <Field label="Délai de prise en charge d'un urgent (minutes)" hint={valid ? undefined : "Entre 5 et 1440 minutes"}>
          <Input type="number" min={5} max={1440} value={min} onChange={(e) => setMin(e.target.value)} />
        </Field>
        <fieldset>
          <legend className="mb-2 font-semibold">Direction : prévenue si ce délai est dépassé, ou avant une livraison</legend>
          <People list={feed.staff} value={dir} onChange={setDir} />
        </fieldset>
        {feed.me.admin && (
          <fieldset>
            <legend className="mb-2 font-semibold">Peuvent aussi modifier ces réglages</legend>
            <People list={feed.staff.filter((x) => x.id !== feed.me.id)} value={mgr} onChange={setMgr} />
          </fieldset>
        )}
      </div>
    </Dialog>
  );
}

function People({ list, value, onChange }: { list: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {list.map((x) => (
        <label key={x.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={value.includes(x.id)} onChange={() => onChange(value.includes(x.id) ? value.filter((y) => y !== x.id) : [...value, x.id])} />
          {x.name}
        </label>
      ))}
    </div>
  );
}
