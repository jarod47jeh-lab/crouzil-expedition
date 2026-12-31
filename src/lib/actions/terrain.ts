"use server";

import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { flushNotifications } from "@/lib/push";
import { getFieldFeed } from "@/lib/terrain-data";
import type { FieldCategory, FieldFeed } from "@/lib/domain/terrain";
import type { ActionResult } from "./crud";

async function call(fn: string, args: Record<string, unknown>, notify = true): Promise<ActionResult> {
  const sb = await createClient();
  const { error } = await sb.rpc(fn, args);
  if (error) {
    // P0001 : message écrit pour l'utilisateur dans la base ; sinon on ne montre pas le détail technique
    if (error.code === "P0001") return { ok: false, error: error.message };
    // session expirée ou panne passagère : on lève pour que le téléphone garde la remontée et réessaie
    if (!error.code || /^(08|53|57|42501|PGRST[03])/.test(error.code)) throw new Error("Service indisponible");
    console.error(fn, error.code, error.message);
    return { ok: false, error: "Enregistrement refusé." };
  }
  if (notify) after(flushNotifications);
  return { ok: true };
}

export async function loadFeed(): Promise<FieldFeed> {
  return getFieldFeed();
}

export interface NewFieldReport {
  id: string;
  category: FieldCategory;
  client_id: string | null;
  client_name: string;
  urgent: boolean;
  body: string;
  written_at: string;
  /** Prochaine livraison du client, AAAA-MM-JJ ; absente des remontées gardées par une version précédente */
  deliver_on?: string | null;
}
export async function createReport(r: NewFieldReport) {
  return call("field_create", { p_id: r.id, p_category: r.category, p_client_id: r.client_id, p_client_name: r.client_name, p_urgent: r.urgent, p_body: r.body, p_written_at: r.written_at, p_deliver_on: r.deliver_on || null });
}
export async function addReportPhoto(path: string) {
  return call("field_add_photo", { p_path: path }, false);
}
export async function openReport(id: string) {
  return call("field_open", { p_id: id }, false);
}
export async function takeReport(id: string) {
  return call("field_take", { p_id: id });
}
export async function assignReport(id: string, to: string) {
  return call("field_assign", { p_id: id, p_to: to });
}
export async function setDelivery(id: string, on: string | null) {
  return call("field_set_delivery", { p_id: id, p_on: on }, false);
}
export async function replyReport(msg: string, id: string, body: string) {
  return call("field_reply", { p_msg: msg, p_id: id, p_body: body });
}
export async function closeReport(id: string, body: string) {
  return call("field_close", { p_id: id, p_body: body });
}
export async function sendInfo(kind: string, body: string) {
  return call("field_send_info", { p_kind: kind, p_body: body });
}
export async function readNotifications() {
  return call("field_read_all", {}, false);
}
export async function saveFieldSettings(routes: Record<string, string>, direction: string[], minutes: number, managers: string[] | null) {
  return call("field_save_settings", { p_routes: routes, p_direction: direction, p_minutes: Math.round(minutes) || 60, p_managers: managers }, false);
}
export async function subscribePush(endpoint: string, p256dh: string, auth: string) {
  return call("field_subscribe", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth }, false);
}
export async function unsubscribePush(endpoint: string) {
  return call("field_unsubscribe", { p_endpoint: endpoint }, false);
}
