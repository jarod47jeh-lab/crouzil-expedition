import { notFound } from "next/navigation";
import { requireModule } from "@/lib/guard";
import { createClient } from "@/lib/supabase/server";
import { getApprovers, getAssets, getAudit, getMembers, getRepairs } from "@/lib/data";
import type { Purchase, PurchaseEvent, PurchaseFile, Quote } from "@/lib/domain/achats";
import { PurchaseDetail } from "./view";

export const metadata = { title: "Demande d'achat" };

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireModule("achats");
  const { id } = await params;
  const sb = await createClient();
  const { data } = await sb.from("purchase_requests").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!data) notFound();
  const [quotes, files, events, approvers, assets, repairs, members, audit] = await Promise.all([
    sb.from("purchase_quotes").select("*").eq("request_id", id).order("amount"),
    sb.from("purchase_files").select("id,request_id,quote_id,path,name,mime,size").eq("request_id", id).order("created_at"),
    sb.from("purchase_events").select("id,kind,author,author_name,body,created_at").eq("request_id", id).order("created_at"),
    getApprovers(sb),
    getAssets(sb),
    getRepairs(sb),
    getMembers(sb),
    getAudit(sb, { table: "purchase_requests", rowId: id, limit: 30 }),
  ]);
  const list = (files.data || []) as PurchaseFile[];
  const signed = list.length ? await sb.storage.from("purchase-files").createSignedUrls(list.map((f) => f.path), 3600) : { data: [] };
  const urls = new Map((signed.data || []).map((s) => [s.path, s.signedUrl]));
  return (
    <PurchaseDetail
      me={me.id}
      purchase={data as Purchase}
      quotes={(quotes.data || []) as Quote[]}
      files={list.map((f) => ({ ...f, url: urls.get(f.path) || "" }))}
      events={(events.data || []) as PurchaseEvent[]}
      approvers={members.filter((m) => m.active && approvers.includes(m.id)).map((m) => ({ id: m.id, name: m.full_name || m.email, email: m.email }))}
      assets={assets}
      repairs={repairs}
      audit={audit}
    />
  );
}
