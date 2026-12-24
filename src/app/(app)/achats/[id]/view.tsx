"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Check, CircleHelp, FileText, Mail, Paperclip, Pencil, Plus, Send, Trash2, Undo2, X } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { HistoryCardClient } from "@/components/app/history-client";
import { usePerms } from "@/components/app/perms-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EntityForm, useEditor } from "@/components/ui/entity-form";
import { Field, Input, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { advancePurchase, chooseQuote, commentPurchase, decidePurchase, removePurchaseFile, removeQuote, submitPurchase, withdrawPurchase } from "@/lib/actions/achats";
import { trashRows, type ActionResult } from "@/lib/actions/crud";
import { PURCHASE_KINDS, isAccepted, isEditable, shownAmount, type Purchase, type PurchaseEvent, type PurchaseFile, type PurchaseStatus, type Quote } from "@/lib/domain/achats";
import { URGENCY_TONE } from "@/lib/domain/constants";
import { fmtDate, fmtDateTime } from "@/lib/domain/dates";
import type { Asset, AuditEntry, Repair } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import { assetLabel } from "../../reparations/shared";
import { FileButtons, FileDraft, PurchaseForm, StatusBadge, euros, uploadFiles } from "../shared";

const STEPS: { key: PurchaseStatus; label: string }[] = [
  { key: "draft", label: "Brouillon" },
  { key: "pending", label: "Envoyée" },
  { key: "approved", label: "Acceptée" },
  { key: "ordered", label: "Commandée" },
  { key: "done", label: "Réglée" },
];

export function PurchaseDetail({ me, purchase: p, quotes, files, events, approvers, assets, repairs, audit }: {
  me: string; purchase: Purchase; quotes: Quote[]; files: PurchaseFile[]; events: PurchaseEvent[]; approvers: { id: string; name: string; email: string }[]; assets: Asset[]; repairs: Repair[]; audit: AuditEntry[];
}) {
  const router = useRouter();
  const canWrite = usePerms().write("achats");
  const editable = canWrite && isEditable(p.status);
  const approver = approvers.some((a) => a.id === me);
  const own = p.submitted_by === me || p.created_by === me;
  const mustDecide = p.status === "pending" && approver && !own;
  const amount = shownAmount(p, quotes);
  const asset = assets.find((a) => a.id === p.asset_id);
  const repair = repairs.find((r) => r.id === p.repair_id);

  const ed = useEditor<Purchase>();
  const qed = useEditor<Quote>();
  const [quoteFile, setQuoteFile] = useState<File[]>([]);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const [pay, setPay] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const run = (f: () => Promise<ActionResult>, ok: string, then?: () => void) =>
    start(async () => {
      const res = await f();
      if (!res.ok) {
        toast.error(res.error);
        return router.refresh();
      }
      toast.success(ok);
      then?.();
      router.refresh();
    });

  const attach = async (list: File[], quoteId: string | null = null) => {
    if (!list.length) return;
    setUploading(true);
    try {
      const n = await uploadFiles(p.id, list, quoteId);
      if (n) toast.success(plural(n, "pièce jointe ajoutée", "pièces jointes ajoutées"));
    } finally {
      setUploading(false);
      router.refresh();
    }
  };

  const others = approvers.filter((a) => a.id !== p.submitted_by && a.id !== p.created_by);
  const mail = () => {
    const body = `Bonjour,\n\nUne demande d'achat attend votre réponse :\n\n${p.title}\n${PURCHASE_KINDS[p.kind]}, ${euros(amount)} HT${p.needed_by ? `, souhaitée pour le ${fmtDate(p.needed_by)}` : ""}\n\n${p.reason}\n\nLe détail et les pièces jointes :\n${window.location.origin}/achats/${p.id}\n\nCordialement,\n${p.submitted_by_name || ""}`;
    window.location.href = `mailto:${others.map((a) => a.email).join(",")}?subject=${encodeURIComponent(`Demande d'achat : ${p.title}`)}&body=${encodeURIComponent(body)}`;
  };

  const step = STEPS.findIndex((s) => s.key === p.status);
  const loose = files.filter((f) => !f.quote_id);
  const over = Number(String(pay ?? "").replace(",", ".")) - Number(p.approved_amount || 0);
  const cheapest = quotes.length > 1 ? Math.min(...quotes.map((q) => Number(q.amount))) : null;

  return (
    <>
      <Link href="/achats" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Demandes d&apos;achat
      </Link>
      <PageHeader
        title={p.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {PURCHASE_KINDS[p.kind]}
            <StatusBadge s={p.status} />
            {p.urgency !== "Normal" && <Badge tone={URGENCY_TONE[p.urgency]}>{p.urgency}</Badge>}
          </span>
        }
        actions={
          canWrite && (
            <>
              {editable && (
                <>
                  <Button variant="danger" loading={pending} onClick={() => run(() => trashRows("purchase_requests", [p.id]), "Demande mise à la corbeille", () => router.push("/achats"))}>
                    <Trash2 className="h-4 w-4" /> Supprimer
                  </Button>
                  <Button variant="outline" onClick={() => ed.edit(p)}>
                    <Pencil className="h-4 w-4" /> Modifier
                  </Button>
                  <Button loading={pending} onClick={() => run(() => submitPurchase(p.id), "Demande envoyée")}>
                    <Send className="h-4 w-4" /> Envoyer à la direction
                  </Button>
                </>
              )}
              {p.status === "pending" && !mustDecide && (
                <>
                  <Button variant="outline" loading={pending} onClick={() => run(() => withdrawPurchase(p.id), "Demande reprise, vous pouvez la modifier")}>
                    <Undo2 className="h-4 w-4" /> Reprendre
                  </Button>
                  <Button onClick={mail}>
                    <Mail className="h-4 w-4" /> Prévenir par e-mail
                  </Button>
                </>
              )}
              {p.status === "approved" && (
                <Button loading={pending} onClick={() => run(() => advancePurchase(p.id, "ordered"), "Commande notée")}>
                  <Check className="h-4 w-4" /> Commande passée
                </Button>
              )}
              {p.status === "ordered" && (
                <>
                  <Button variant="outline" loading={pending} onClick={() => run(() => advancePurchase(p.id, "approved"), "Étape annulée")}>
                    <Undo2 className="h-4 w-4" /> Annuler l&apos;étape
                  </Button>
                  <Button onClick={() => setPay(String(p.approved_amount ?? ""))}>
                    <Check className="h-4 w-4" /> Réglée
                  </Button>
                </>
              )}
              {p.status === "done" && (
                <Button variant="outline" loading={pending} onClick={() => run(() => advancePurchase(p.id, "ordered"), "Étape annulée")}>
                  <Undo2 className="h-4 w-4" /> Annuler l&apos;étape
                </Button>
              )}
            </>
          )
        }
      />

      {step >= 0 && (
        <Card className="mb-6 overflow-x-auto px-5 py-4">
          <ol className="flex min-w-max items-center" aria-label="Avancement">
            {STEPS.map((s, i) => (
              <li key={s.key} className="flex items-center" aria-current={i === step ? "step" : undefined}>
                <span className={cn("flex items-center gap-2 text-sm font-medium", i === step ? "text-ink" : i < step ? "text-ok" : "text-muted")}>
                  <span className={cn("grid h-6 w-6 place-items-center rounded-full text-xs", i === step ? "bg-brand text-brand-ink" : i < step ? "bg-ok/15" : "bg-surface-2")}>{i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
                  {s.label}
                </span>
                {i < STEPS.length - 1 && <span className={cn("mx-3 h-px w-6 sm:w-10", i < step ? "bg-ok/50" : "bg-line")} />}
              </li>
            ))}
          </ol>
        </Card>
      )}

      {p.decided_at && p.status !== "draft" && p.status !== "pending" && (
        <div className={cn("mb-6 rounded-2xl border px-5 py-4", isAccepted(p.status) ? "border-ok/40 bg-ok/8" : p.status === "refused" ? "border-bad/40 bg-bad/8" : "border-info/40 bg-info/8")}>
          <p className="font-semibold">
            {isAccepted(p.status) ? `Acceptée pour ${euros(p.approved_amount)} HT` : p.status === "refused" ? "Refusée" : "Précision demandée"}
          </p>
          {p.decision_note && <p className="mt-1 whitespace-pre-wrap">{p.decision_note}</p>}
          <p className="mt-1 text-sm text-muted">
            {p.decided_by_name}, {fmtDateTime(p.decided_at)}
            {editable && ". Vous pouvez la modifier et la renvoyer."}
          </p>
        </div>
      )}

      {mustDecide && <Decide p={p} amount={amount} />}
      {p.status === "pending" && !mustDecide && (
        <p className="mb-6 rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-muted">
          {own && approver
            ? "C'est votre demande : une autre personne désignée doit y répondre."
            : `En attente d'une réponse de ${others.map((a) => a.name).join(" ou ") || "la direction"}. L'appli ne prévient pas encore toute seule${canWrite ? " : utilisez « Prévenir par e-mail »." : "."}`}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader title="La demande" />
            <div className="grid gap-4 px-5 pb-5">
              <p className="break-words whitespace-pre-wrap">{p.reason}</p>
              <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                {[
                  [p.status === "done" ? "Montant réglé HT" : "Montant HT", euros(amount)],
                  ["Souhaitée pour le", fmtDate(p.needed_by) || "–"],
                  ["Envoyée par", p.submitted_by_name || "–"],
                  ["Envoyée le", p.submitted_at ? fmtDateTime(p.submitted_at) : "–"],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs font-medium text-muted">{k}</dt>
                    <dd className="mt-0.5 font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              {(repair || asset) && (
                <div className="flex flex-wrap gap-2 text-sm">
                  {repair && (
                    <Link href={`/reparations/${repair.id}`} className="rounded-lg border border-line px-3 py-1.5 font-medium hover:border-ink/30">
                      Réparation : {repair.label}
                    </Link>
                  )}
                  {asset && (
                    <Link href={`/parc/${asset.id}`} className="rounded-lg border border-line px-3 py-1.5 font-medium hover:border-ink/30">
                      {assetLabel(asset)}
                    </Link>
                  )}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Devis"
              subtitle={quotes.length ? "Le devis retenu donne le montant de la demande" : undefined}
              actions={
                editable && (
                  <Button size="sm" variant="outline" onClick={() => { setQuoteFile([]); qed.create(); }}>
                    <Plus className="h-4 w-4" /> Ajouter un devis
                  </Button>
                )
              }
            />
            {quotes.length ? (
              <ul className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
                {quotes.map((q) => (
                  <li key={q.id} className={cn("flex flex-col gap-2 rounded-xl border p-4", q.chosen ? "border-ok bg-ok/6" : "border-line")}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 font-semibold break-words">{q.name}</p>
                      {q.chosen ? <Badge tone="ok">Retenu</Badge> : Number(q.amount) === cheapest && <Badge tone="info">Le moins cher</Badge>}
                    </div>
                    <p className="tabular text-xl font-medium">
                      {euros(q.amount)} <span className="text-sm text-muted">HT</span>
                    </p>
                    {q.delay && <p className="text-sm text-muted">Délai : {q.delay}</p>}
                    {q.note && <p className="text-sm break-words whitespace-pre-wrap">{q.note}</p>}
                    {files.filter((f) => f.quote_id === q.id).map((f) => <Doc key={f.id} f={f} onZoom={setZoom} onRemove={editable ? () => run(() => removePurchaseFile(f.id), "Pièce retirée") : undefined} />)}
                    {editable && (
                      <div className="mt-auto flex flex-wrap items-center gap-1 pt-1">
                        {!q.chosen && (
                          <Button size="sm" loading={pending} onClick={() => run(() => chooseQuote(q.id), `Devis ${q.name} retenu`)}>
                            Retenir
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => { setQuoteFile([]); qed.edit(q); }}>
                          Modifier
                        </Button>
                        <Button size="sm" variant="ghost" disabled={pending} onClick={() => confirm(`Supprimer le devis ${q.name} et son fichier ?`) && run(() => removeQuote(q.id), "Devis supprimé")}>
                          Supprimer
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={<FileText className="h-5 w-5" />} title="Aucun devis">
                {editable ? "Ajoutez-en un ou plusieurs pour les comparer." : undefined}
              </Empty>
            )}
          </Card>

          <Card>
            <CardHeader title="Pièces jointes" subtitle={loose.length ? "Documents et photos" : undefined} actions={(canWrite || approver) && <FileButtons onPick={(f) => attach(f)} busy={uploading} />} />
            {loose.length ? (
              <ul className="grid gap-2 px-5 pb-5 sm:grid-cols-2">
                {loose.map((f) => (
                  <li key={f.id} className="min-w-0">
                    <Doc f={f} onZoom={setZoom} onRemove={editable ? () => run(() => removePurchaseFile(f.id), "Pièce retirée") : undefined} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={<Paperclip className="h-5 w-5" />} title="Aucune pièce jointe" />
            )}
          </Card>
        </div>
        <div className="grid min-w-0 content-start gap-6">
          <Thread id={p.id} events={events} me={me} canTalk={canWrite || approver} />
          <HistoryCardClient entries={audit} />
        </div>
      </div>

      <PurchaseForm open={ed.open} onClose={ed.close} row={ed.row} assets={assets} repairs={repairs} quoted={quotes.some((q) => q.chosen)} />
      <EntityForm
        open={qed.open}
        onClose={qed.close}
        title={qed.row ? "Modifier le devis" : "Ajouter un devis"}
        table="purchase_quotes"
        id={qed.row?.id}
        initial={qed.row ? { ...qed.row } : {}}
        transform={(v) => (qed.row ? { name: v.name, amount: v.amount, delay: v.delay, note: v.note } : { ...v, request_id: p.id })}
        validate={(v) => (Number(v.amount) < 0 ? "Le montant ne peut pas être négatif." : null)}
        fields={[
          { name: "name", label: "Fournisseur", required: true },
          { name: "amount", label: "Montant (€ HT)", type: "number", step: "0.01", required: true },
          { name: "delay", label: "Délai", placeholder: "Ex. 3 semaines", full: true },
          { name: "note", label: "Remarque", type: "textarea", placeholder: "Garantie, livraison, reprise de l'ancien…" },
        ]}
        extra={() => <FileDraft files={quoteFile} setFiles={setQuoteFile} label={qed.row ? "Ajouter un fichier" : "Le devis"} />}
        onSaved={(id) => attach(quoteFile, id)}
      />
      <Dialog
        open={pay != null}
        onClose={() => setPay(null)}
        title="Demande réglée"
        subtitle="Le montant réel sert au suivi du budget"
        footer={
          <>
            <Button variant="outline" onClick={() => setPay(null)}>
              Annuler
            </Button>
            <Button
              loading={pending}
              onClick={() => {
                const n = Number(String(pay).replace(",", "."));
                if (!String(pay).trim() || !Number.isFinite(n) || n < 0) return void toast.error("Indiquez le montant réglé.");
                run(() => advancePurchase(p.id, "done", n), "Demande réglée", () => setPay(null));
              }}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <Field label="Montant réglé (€ HT)" hint="Pensez à joindre la facture dans les pièces jointes">
          <Input type="number" step="0.01" min="0" value={pay ?? ""} onChange={(e) => setPay(e.target.value)} />
        </Field>
        {over > 0 && (
          <p className="mt-3 rounded-xl bg-warn/10 px-3 py-2 text-sm text-warn">
            {euros(over)} de plus que le montant accepté ({euros(p.approved_amount)}). Vérifiez avant d&apos;enregistrer.
          </p>
        )}
      </Dialog>
      <AnimatePresence>
        {zoom && (
          <motion.div className="fixed inset-0 z-50 grid cursor-zoom-out place-items-center bg-black/80 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setZoom(null)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoom} alt="" className="max-h-full max-w-full rounded-xl" />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Doc({ f, onZoom, onRemove }: { f: PurchaseFile; onZoom: (u: string) => void; onRemove?: () => void }) {
  // les photos HEIC ne s'affichent pas dans tous les navigateurs : on les ouvre comme un document
  const photo = /^image\/(jpeg|png|webp)$/.test(f.mime || "");
  const inner = (
    <>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={f.url} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
          <FileText className="h-5 w-5" />
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-left text-sm font-medium">{f.name}</span>
    </>
  );
  return (
    <div className="flex min-w-0 items-center rounded-xl border border-line bg-surface p-1.5">
      {photo ? (
        <button onClick={() => onZoom(f.url || "")} className="flex min-w-0 flex-1 items-center gap-3">
          {inner}
        </button>
      ) : (
        <a href={f.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-3">
          {inner}
        </a>
      )}
      {onRemove && (
        <button onClick={() => confirm(`Retirer « ${f.name} » ?`) && onRemove()} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:text-bad" aria-label={`Retirer ${f.name}`}>
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function Decide({ p, amount }: { p: Purchase; amount: number | null }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const answer = (d: "approved" | "refused" | "question", ok: string) => {
    if (d !== "approved" && !note.trim()) return void toast.error("Expliquez votre réponse en quelques mots.");
    start(async () => {
      const res = await decidePurchase(p.id, d, note, p.submitted_at!);
      if (res.ok) toast.success(ok);
      else toast.error(res.error);
      router.refresh();
    });
  };
  return (
    <Card className="mb-6 border-warn/50 p-5">
      <p className="text-base font-medium">
        {p.submitted_by_name} attend votre réponse pour <span className="tabular">{euros(amount)} HT</span>
      </p>
      <Field label="Votre message" hint="Obligatoire pour refuser ou demander une précision" className="mt-4">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={pending} onClick={() => answer("approved", "Demande acceptée")}>
          <Check className="h-4 w-4" /> Accepter
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => answer("question", "Précision demandée")}>
          <CircleHelp className="h-4 w-4" /> Demander une précision
        </Button>
        <Button variant="danger" disabled={pending} onClick={() => answer("refused", "Demande refusée")}>
          <X className="h-4 w-4" /> Refuser
        </Button>
      </div>
    </Card>
  );
}

function Thread({ id, events, me, canTalk }: { id: string; events: PurchaseEvent[]; me: string; canTalk: boolean }) {
  const router = useRouter();
  const [v, setV] = useState("");
  const [pending, start] = useTransition();
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.trim()) return;
    start(async () => {
      const res = await commentPurchase(id, v);
      if (!res.ok) return void toast.error(res.error);
      setV("");
      router.refresh();
    });
  };
  return (
    <Card>
      <CardHeader title="Échanges" />
      <ul className="grid gap-3 px-5 pb-4">
        {!events.length && <li className="text-sm text-muted">Aucun message</li>}
        {events.map((e) => (
          <li key={e.id} className={cn("min-w-0 text-sm", e.kind === "msg" && "rounded-xl px-3 py-2", e.kind === "msg" && (e.author === me ? "bg-brand/8" : "bg-surface-2"))}>
            <p className={cn("break-words whitespace-pre-wrap", e.kind === "event" && "font-medium")}>{e.body}</p>
            <p className="mt-0.5 text-xs text-muted">
              {e.author_name}, {fmtDateTime(e.created_at)}
            </p>
          </li>
        ))}
      </ul>
      {canTalk && (
        <form onSubmit={send} className="flex items-end gap-2 border-t border-line p-3">
          <Textarea rows={1} aria-label="Votre message" placeholder="Écrire un message" value={v} onChange={(e) => setV(e.target.value)} />
          <Button type="submit" loading={pending} aria-label="Envoyer le message">
            {!pending && <Send className="h-4 w-4" />}
          </Button>
        </form>
      )}
    </Card>
  );
}
