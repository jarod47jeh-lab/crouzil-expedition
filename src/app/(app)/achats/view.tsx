"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, ShoppingCart, UserCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CanWrite, usePerms } from "@/components/app/perms-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { useEditor, useOpenOnNew } from "@/components/ui/entity-form";
import { Kpi } from "@/components/ui/kpi";
import type { KpiDetail } from "@/components/ui/kpi-detail";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs } from "@/components/ui/tabs";
import { saveApprovers } from "@/lib/actions/achats";
import { PURCHASE_KINDS, PURCHASE_STATUS, budget, isAccepted, isOpen, shownAmount, yearOf, type Purchase, type Quote } from "@/lib/domain/achats";
import { URGENCIES, URGENCY_TONE } from "@/lib/domain/constants";
import { fmtDate } from "@/lib/domain/dates";
import type { Asset, Repair } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import { PurchaseForm, StatusBadge, euros, openCount, uploadFiles, type PurchaseLink } from "./shared";

interface Person {
  id: string;
  name: string;
}

export function PurchasesView({ tab, year, me, purchases, quotes, approvers, assets, repairs, people, link }: {
  tab: "list" | "budget"; year: number; me: string; purchases: Purchase[]; quotes: Quote[]; approvers: string[]; assets: Asset[]; repairs: Repair[]; people: Person[]; link: PurchaseLink;
}) {
  const router = useRouter();
  const admin = usePerms().admin;
  const ed = useEditor<Purchase>();
  const [files, setFiles] = useState<File[]>([]);
  const [from, setFrom] = useState<PurchaseLink | null>(null);
  const [who, setWho] = useState(false);
  const create = (l: PurchaseLink | null) => {
    setFrom(l);
    setFiles([]);
    ed.create();
  };
  useOpenOnNew(() => create(link));

  const names = people.filter((p) => approvers.includes(p.id));
  const mine = purchases.filter((p) => p.status === "pending" && approvers.includes(me) && p.submitted_by !== me && p.created_by !== me);

  const saved = async (id: string) => {
    if (files.length) {
      const t = toast.loading(`Envoi de ${plural(files.length, "pièce jointe", "pièces jointes")}…`);
      const n = await uploadFiles(id, files);
      toast.dismiss(t);
      if (n) toast.success(plural(n, "pièce jointe ajoutée", "pièces jointes ajoutées"));
    }
    router.push(`/achats/${id}`);
  };

  return (
    <>
      <PageHeader
        title="Demandes d'achat"
        icon={<ShoppingCart className="h-6 w-6" />}
        subtitle="Devis, réparations et matériel : la demande, l'accord de la direction, puis le règlement"
        actions={
          <>
            {admin && (
              <Button variant="outline" onClick={() => setWho(true)}>
                <UserCheck className="h-4 w-4" /> Qui donne l&apos;accord
              </Button>
            )}
            <CanWrite module="achats">
              <Button onClick={() => create(null)}>
                <Plus className="h-4 w-4" /> Nouvelle demande
              </Button>
            </CanWrite>
          </>
        }
      />
      {!names.length && (
        <div className="mb-6 rounded-2xl border border-warn/40 bg-warn/8 px-5 py-4 text-sm">
          <b>Personne n&apos;est désigné pour donner l&apos;accord.</b>{" "}
          {admin ? "Choisissez les personnes de la direction avec « Qui donne l'accord »." : "Un administrateur doit choisir les personnes de la direction."} En attendant, vous pouvez préparer des brouillons, mais pas les envoyer.
        </div>
      )}
      <Tabs
        id="achats-tabs"
        active={tab}
        tabs={[
          { key: "list", label: "Demandes", href: "/achats", count: openCount(purchases) },
          { key: "budget", label: "Budget", href: "/achats?tab=budget" },
        ]}
      />
      {tab === "budget" ? <Budget purchases={purchases} year={year} /> : <List purchases={purchases} quotes={quotes} mine={mine} />}
      <PurchaseForm open={ed.open} onClose={ed.close} row={null} assets={assets} repairs={repairs} link={from} files={files} setFiles={setFiles} onSaved={saved} />
      {admin && <Approvers open={who} onClose={() => setWho(false)} people={people} value={approvers} />}
    </>
  );
}

function List({ purchases, quotes, mine }: { purchases: Purchase[]; quotes: Quote[]; mine: Purchase[] }) {
  return (
    <div className="grid gap-6">
      {mine.length > 0 && (
        <Card className="border-warn/50">
          <CardHeader title="En attente de votre réponse" subtitle={plural(mine.length, "demande")} />
          <ul className="divide-y divide-line border-t border-line">
            {mine.map((p) => (
              <li key={p.id}>
                <Link href={`/achats/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-surface-2/50">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate font-semibold">{p.title}</span>
                    <span className="text-xs text-muted">
                      {PURCHASE_KINDS[p.kind]}, par {p.submitted_by_name}
                    </span>
                  </span>
                  {p.urgency !== "Normal" && <Badge tone={URGENCY_TONE[p.urgency]}>{p.urgency}</Badge>}
                  <b className="tabular">{euros(shownAmount(p))} HT</b>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <DataTable
        rows={purchases}
        table="purchase_requests"
        exportName="demandes-achat"
        empty="Aucune demande d'achat pour le moment"
        rowHref={(p) => `/achats/${p.id}`}
        searchText={(p) => `${p.title} ${p.reason} ${PURCHASE_KINDS[p.kind]} ${quotes.filter((q) => q.request_id === p.id).map((q) => q.name).join(" ")}`}
        initialSort={{ key: "date", dir: "desc" }}
        filters={[
          { key: "st", label: "Statut", options: [["open", "Non terminées"], ...Object.entries(PURCHASE_STATUS).map(([k, v]) => [k, v.label] as [string, string])], value: (p) => [p.status, ...(isOpen(p.status) ? ["open"] : [])] },
          { key: "kind", label: "Type", options: Object.entries(PURCHASE_KINDS), value: (p) => p.kind },
        ]}
        columns={[
          { key: "title", header: "Demande", sort: (p) => p.title, cell: (p) => <b>{p.title}</b> },
          { key: "kind", header: "Type", sort: (p) => PURCHASE_KINDS[p.kind], cell: (p) => PURCHASE_KINDS[p.kind], exportValue: (p) => PURCHASE_KINDS[p.kind], hideOnMobile: true },
          { key: "urg", header: "Urgence", sort: (p) => URGENCIES.indexOf(p.urgency), exportValue: (p) => p.urgency, cell: (p) => <Badge tone={URGENCY_TONE[p.urgency]}>{p.urgency}</Badge>, hideOnMobile: true },
          { key: "date", header: "Créée le", sort: (p) => p.created_at, exportValue: (p) => new Date(p.created_at).toLocaleDateString("fr-FR"), cell: (p) => <span className="tabular">{new Date(p.created_at).toLocaleDateString("fr-FR")}</span>, hideOnMobile: true },
          { key: "need", header: "Souhaitée pour", sort: (p) => p.needed_by || "9999", exportValue: (p) => fmtDate(p.needed_by), cell: (p) => <span className="tabular">{fmtDate(p.needed_by) || "–"}</span>, hideOnMobile: true },
          { key: "st", header: "Statut", sort: (p) => Object.keys(PURCHASE_STATUS).indexOf(p.status), exportValue: (p) => PURCHASE_STATUS[p.status].label, cell: (p) => <StatusBadge s={p.status} /> },
          { key: "amount", header: "Montant HT", className: "text-right", sort: (p) => shownAmount(p, quotes) || 0, exportValue: (p) => shownAmount(p, quotes), cell: (p) => <span className="tabular">{euros(shownAmount(p, quotes))}</span> },
        ]}
      />
    </div>
  );
}

function Budget({ purchases, year }: { purchases: Purchase[]; year: number }) {
  const { lines, total } = budget(purchases, year);
  const now = new Date().getFullYear();
  const years = [...new Set([now, year, ...purchases.flatMap((p) => [yearOf(p.submitted_at), yearOf(p.decided_at), yearOf(p.closed_on)])])].filter((y): y is number => !!y).sort((a, b) => b - a);
  const list = (f: (p: Purchase) => boolean, amount: (p: Purchase) => number | null): KpiDetail => ({
    rows: purchases
      .filter((p) => f(p) && Number(amount(p)))
      .sort((a, b) => Number(amount(b)) - Number(amount(a)))
      .map((p) => ({ id: p.id, title: p.title, sub: p.reason, n: Number(amount(p)), value: euros(amount(p)), tag: { t: PURCHASE_STATUS[p.status].label, tone: PURCHASE_STATUS[p.status].tone }, group: PURCHASE_KINDS[p.kind], href: `/achats/${p.id}` })),
    one: "demande",
    sum: euros,
  });
  const max = Math.max(1, ...lines.map((l) => Math.max(l.asked, l.accepted, l.spent)));
  return (
    <div className="grid gap-6">
      {years.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {years.map((y) => (
            <Link key={y} href={`/achats?tab=budget&an=${y}`} scroll={false} className={cn("tabular rounded-lg border px-3 py-1.5 text-sm font-medium", y === year ? "border-ink bg-ink text-bg" : "border-line bg-surface text-muted hover:text-ink")}>
              {y}
            </Link>
          ))}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi index={0} label={`Demandé en ${year}`} value={total.asked} suffix=" €" sub="demandes envoyées, HT" detail={() => (list((p) => p.status !== "draft" && yearOf(p.submitted_at) === year, (p) => p.amount))} />
        <Kpi index={1} label="Accepté" value={total.accepted} suffix=" €" sub="accords donnés dans l'année, HT" detail={() => (list((p) => isAccepted(p.status) && yearOf(p.decided_at) === year, (p) => p.approved_amount))} />
        <Kpi index={2} label="Dépensé" value={total.spent} suffix=" €" sub="montants réglés, HT" detail={() => (list((p) => p.status === "done" && yearOf(p.closed_on) === year, (p) => p.final_amount))} />
      </div>
      <Card>
        <CardHeader title="Par type d'achat" subtitle={`Montants HT, ${year}`} />
        {lines.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {lines.map((l) => (
              <li key={l.kind} className="grid gap-2 px-5 py-4">
                <p className="font-semibold">{PURCHASE_KINDS[l.kind]}</p>
                {([["Demandé", l.asked, "bg-muted/50"], ["Accepté", l.accepted, "bg-ok"], ["Dépensé", l.spent, "bg-brand"]] as const).map(([k, v, c]) => (
                  <div key={k} className="grid grid-cols-[72px_minmax(0,1fr)_110px] items-center gap-3 text-sm">
                    <span className="text-muted">{k}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-surface-2">
                      <span className={cn("block h-full rounded-full", c)} style={{ width: `${(v / max) * 100}%` }} />
                    </span>
                    <span className="tabular text-right">{euros(v)}</span>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title={`Aucune demande envoyée en ${year}`} />
        )}
      </Card>
    </div>
  );
}

function Approvers({ open, onClose, people, value }: { open: boolean; onClose: () => void; people: Person[]; value: string[] }) {
  const router = useRouter();
  const [sel, setSel] = useState<string[] | null>(null);
  const [pending, start] = useTransition();
  const cur = sel ?? value;
  const close = () => {
    setSel(null);
    onClose();
  };
  const save = () =>
    start(async () => {
      const res = await saveApprovers(cur);
      if (!res.ok) return void toast.error(res.error);
      toast.success("Réglage enregistré");
      close();
      router.refresh();
    });
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Qui donne l'accord"
      subtitle="Une seule réponse suffit. Personne ne peut accepter sa propre demande."
      footer={
        <>
          <Button variant="outline" onClick={close}>
            Annuler
          </Button>
          <Button onClick={save} loading={pending}>
            Enregistrer
          </Button>
        </>
      }
    >
      <ul className="grid gap-1">
        {people.map((p) => (
          <li key={p.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 hover:bg-surface-2">
              <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={cur.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id))} />
              <span className="font-medium">{p.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">Il manque quelqu&apos;un ? Invitez-le dans Utilisateurs et droits, avec le menu Demandes d&apos;achat. Le rôle Lecteur suffit pour donner un accord.</p>
    </Dialog>
  );
}
