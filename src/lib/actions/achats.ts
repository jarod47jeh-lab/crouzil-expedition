"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "./crud";

function done(): ActionResult {
  for (const p of ["/achats", "/reparations", "/parc"]) revalidatePath(p, "layout");
  revalidatePath("/historique");
  return { ok: true };
}

async function call(fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const sb = await createClient();
  const { error } = await sb.rpc(fn, args);
  if (!error) return done();
  // P0001 : message écrit pour l'utilisateur dans la base
  if (error.code === "P0001") return { ok: false, error: error.message };
  console.error(fn, error.code, error.message);
  return { ok: false, error: "Enregistrement refusé. Rechargez la page et réessayez." };
}

export const submitPurchase = async (id: string) => call("purchase_submit", { p_id: id });
export const withdrawPurchase = async (id: string) => call("purchase_withdraw", { p_id: id });
export const chooseQuote = async (id: string) => call("purchase_choose_quote", { p_quote: id });
export const commentPurchase = async (id: string, body: string) => call("purchase_comment", { p_id: id, p_body: body });
export const saveApprovers = async (ids: string[]) => call("purchase_save_approvers", { p_ids: ids });
export const decidePurchase = async (id: string, decision: "approved" | "refused" | "question", note: string, seen: string) =>
  call("purchase_decide", { p_id: id, p_decision: decision, p_note: note, p_seen: seen });
export const advancePurchase = async (id: string, to: "approved" | "ordered" | "done", amount: number | null = null) =>
  call("purchase_advance", { p_id: id, p_to: to, p_amount: amount });

const REFUS = "Cette demande est déjà envoyée, ou votre rôle ne permet pas de la modifier.";

export async function addPurchaseFile(f: { request_id: string; quote_id: string | null; path: string; name: string; mime: string; size: number }): Promise<ActionResult> {
  const sb = await createClient();
  const { error } = await sb
    .from("purchase_files")
    .insert({ request_id: f.request_id, quote_id: f.quote_id, path: f.path, name: f.name.slice(0, 200), mime: f.mime, size: f.size });
  return error ? { ok: false, error: REFUS } : done();
}

export async function removePurchaseFile(id: string): Promise<ActionResult> {
  const sb = await createClient();
  const { data, error } = await sb.from("purchase_files").delete().eq("id", id).select("path");
  if (error || !data?.length) return { ok: false, error: REFUS };
  await sb.storage.from("purchase-files").remove(data.map((x) => x.path as string));
  return done();
}

export async function removeQuote(id: string): Promise<ActionResult> {
  const sb = await createClient();
  const { data: files } = await sb.from("purchase_files").select("path").eq("quote_id", id);
  const { data, error } = await sb.from("purchase_quotes").delete().eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, error: REFUS };
  if (files?.length) await sb.storage.from("purchase-files").remove(files.map((x) => x.path as string));
  return done();
}
