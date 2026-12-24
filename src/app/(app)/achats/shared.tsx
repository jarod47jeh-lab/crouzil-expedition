"use client";
import Link from "next/link";
import { Camera, FileText, Paperclip, Plus, ShoppingCart, X } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EntityForm } from "@/components/ui/entity-form";
import { addPurchaseFile } from "@/lib/actions/achats";
import { FILE_ACCEPT, PURCHASE_KINDS, PURCHASE_STATUS, checkFile, isOpen, shownAmount, type Purchase, type PurchaseStatus } from "@/lib/domain/achats";
import { REPAIR_OPEN, URGENCIES } from "@/lib/domain/constants";
import { fmtDate } from "@/lib/domain/dates";
import { compressImage } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import type { Asset, Repair } from "@/lib/types";
import { nf } from "@/lib/utils";
import { assetLabel } from "../reparations/shared";

export const euros = (n: number | null | undefined) => (n == null ? "–" : `${nf(Number(n), 2)} €`);

export function StatusBadge({ s }: { s: PurchaseStatus }) {
  return (
    <Badge tone={PURCHASE_STATUS[s].tone} dot>
      {PURCHASE_STATUS[s].label}
    </Badge>
  );
}

/** Envoie les fichiers un par un ; renvoie le nombre de fichiers bien enregistrés */
export async function uploadFiles(requestId: string, files: File[], quoteId: string | null = null): Promise<number> {
  const sb = createClient();
  let ok = 0;
  for (const f of files) {
    const c = checkFile(f);
    if ("error" in c) {
      toast.error(c.error);
      continue;
    }
    const photo = ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(c.ext);
    // une photo de téléphone est réduite ; un format que le navigateur ne sait pas lire part tel quel
    const blob = photo ? await compressImage(new File([f], f.name, { type: c.mime }), 2200) : f;
    const small = photo && blob.type === "image/jpeg";
    const mime = small ? "image/jpeg" : c.mime;
    const path = `${requestId}/${crypto.randomUUID()}.${small ? "jpg" : c.ext}`;
    const { error } = await sb.storage.from("purchase-files").upload(path, blob, { contentType: mime });
    if (error) {
      toast.error(`« ${f.name} » n'a pas pu être envoyé. Vérifiez la connexion, puis réessayez.`);
      continue;
    }
    const res = await addPurchaseFile({ request_id: requestId, quote_id: quoteId, path, name: f.name, mime, size: blob.size });
    if (res.ok) ok++;
    else toast.error(res.error);
  }
  return ok;
}

export function FileButtons({ onPick, busy, size = "sm", multiple = true }: { onPick: (f: File[]) => void; busy?: boolean; size?: "sm" | "md"; multiple?: boolean }) {
  const docs = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const take = (e: React.ChangeEvent<HTMLInputElement>) => {
    onPick(Array.from(e.target.files || []));
    e.target.value = "";
  };
  return (
    <div className="flex flex-wrap gap-2">
      <input ref={docs} type="file" accept={FILE_ACCEPT} multiple={multiple} hidden onChange={take} aria-label="Joindre des fichiers" />
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={take} aria-label="Prendre une photo" />
      <Button type="button" variant="outline" size={size} onClick={() => docs.current?.click()} loading={busy}>
        {!busy && <Paperclip className="h-4 w-4" />} Joindre un fichier
      </Button>
      <Button type="button" variant="outline" size={size} onClick={() => cam.current?.click()} disabled={busy}>
        <Camera className="h-4 w-4" /> Photo
      </Button>
    </div>
  );
}

/** Choix des pièces dans un formulaire, avant l'enregistrement */
export function FileDraft({ files, setFiles, label, multiple = true }: { files: File[]; setFiles: (f: File[]) => void; label: string; multiple?: boolean }) {
  const pick = (list: File[]) => {
    const good = list.filter((f) => {
      const c = checkFile(f);
      if ("error" in c) toast.error(c.error);
      return !("error" in c);
    });
    if (good.length) setFiles(multiple ? [...files, ...good] : good.slice(0, 1));
  };
  return (
    <div className="grid gap-2">
      <p className="text-[13px] font-semibold text-ink/85">{label}</p>
      <FileButtons onPick={pick} multiple={multiple} />
      {files.length > 0 && (
        <ul className="grid gap-1.5">
          {files.map((f, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-1.5 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <button type="button" onClick={() => setFiles(files.filter((_, k) => k !== i))} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:text-bad" aria-label={`Retirer ${f.name}`}>
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">PDF, photo, Word ou Excel, 20 Mo au plus par fichier.</p>
    </div>
  );
}

export interface PurchaseLink {
  repair: Repair | null;
  asset: Asset | null;
}

export function PurchaseForm({
  open,
  onClose,
  row,
  assets,
  repairs,
  link,
  quoted,
  files,
  setFiles,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  row: Purchase | null;
  assets: Asset[];
  repairs: Repair[];
  link?: PurchaseLink | null;
  /** Un devis est retenu : c'est lui qui donne le montant */
  quoted?: boolean;
  files?: File[];
  setFiles?: (f: File[]) => void;
  onSaved?: (id: string) => void;
}) {
  const r = link?.repair;
  const a = link?.asset || (r && assets.find((x) => x.id === r.asset_id)) || null;
  const initial: Record<string, unknown> = row
    ? { ...row }
    : {
        title: r ? `Réparation ${r.label}`.slice(0, 160) : "",
        kind: r ? "reparation" : a ? (a.kind === "VEH" ? "vehicule" : "materiel") : "materiel",
        urgency: r?.urgency || "Normal",
        reason: r?.description || "",
        amount: r?.cost ?? "",
        asset_id: a?.id || "",
        repair_id: r?.id || "",
      };
  return (
    <EntityForm
      open={open}
      onClose={onClose}
      onSaved={onSaved}
      title={row ? "Modifier la demande" : "Nouvelle demande d'achat"}
      table="purchase_requests"
      id={row?.id}
      initial={initial}
      transform={(v) => ({ ...v, asset_id: v.asset_id || repairs.find((x) => x.id === v.repair_id)?.asset_id || null })}
      validate={(v) => (Number(String(v.amount ?? "").replace(",", ".")) < 0 ? "Le montant ne peut pas être négatif." : null)}
      fields={[
        { name: "title", label: "Objet de la demande", required: true, full: true, placeholder: "Ex. Remplacer le transpalette du quai 2" },
        { name: "kind", label: "Type", type: "select", required: true, options: Object.entries(PURCHASE_KINDS) },
        { name: "urgency", label: "Urgence", type: "select", required: true, options: URGENCIES },
        { name: "reason", label: "Pourquoi cette demande ?", type: "textarea", required: true, placeholder: "Le besoin, et ce qui se passe si on ne fait rien" },
        { name: "amount", label: "Montant estimé (€ HT)", type: "number", step: "0.01", when: () => !quoted, hint: "Facultatif si vous ajoutez des devis ensuite" },
        { name: "needed_by", label: "Souhaité pour le", type: "date" },
        { name: "repair_id", label: "Réparation liée", type: "select", full: true, options: repairs.filter((x) => REPAIR_OPEN.includes(x.status) || x.id === row?.repair_id || x.id === r?.id).map((x) => [x.id, `${x.label} · ${x.category} du ${fmtDate(x.observed_on)}`]) },
        { name: "asset_id", label: "Véhicule ou matériel lié", type: "select", full: true, options: assets.filter((x) => x.active || x.id === row?.asset_id || x.id === a?.id).map((x) => [x.id, assetLabel(x)]) },
      ]}
      extra={files && setFiles ? () => <FileDraft files={files} setFiles={setFiles} label="Devis, documents et photos" /> : undefined}
    />
  );
}

/** Demandes liées, sur la fiche d'une réparation ou d'un véhicule */
export function LinkedPurchases({ list, query }: { list: Purchase[]; query: string }) {
  const p = usePerms();
  if (!p.read("achats")) return null;
  const can = p.write("achats");
  if (!can && !list.length) return null;
  return (
    <Card>
      <CardHeader
        title="Demandes d'achat"
        actions={
          can && (
            <Link href={`/achats?new=1&${query}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand">
              <Plus className="h-4 w-4" /> Nouvelle
            </Link>
          )
        }
      />
      {list.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {list.map((x) => (
            <li key={x.id}>
              <Link href={`/achats/${x.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{x.title}</span>
                  <span className="tabular text-xs text-muted">{euros(shownAmount(x))} HT</span>
                </span>
                <StatusBadge s={x.status} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-5 pb-5 text-sm text-muted">
          <ShoppingCart className="h-4 w-4" /> Aucune demande liée
        </p>
      )}
    </Card>
  );
}

export const openCount = (list: Purchase[]) => list.filter((x) => isOpen(x.status)).length;
