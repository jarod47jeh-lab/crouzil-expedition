"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkHours, isDate, type Hours, type Trip } from "@/lib/domain/aides";
import type { ActionResult } from "./crud";

async function call(fn: string, args: Record<string, unknown>): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const sb = await createClient();
  const { data, error } = await sb.rpc(fn, args);
  if (!error) {
    revalidatePath("/aides-chauffeurs", "layout");
    return { ok: true, data };
  }
  // P0001 : message écrit pour l'utilisateur dans la base
  if (error.code === "P0001") return { ok: false, error: error.message };
  console.error(fn, error.code, error.message);
  return { ok: false, error: "Enregistrement refusé. Rechargez la page et réessayez." };
}
const run = async (fn: string, args: Record<string, unknown>): Promise<ActionResult> => {
  const r = await call(fn, args);
  return r.ok ? { ok: true } : r;
};

export const validateWeek = async (employee: string, monday: string, total: number) => run("helper_validate", { p_employee: employee, p_monday: monday, p_total: total });
export const askFix = async (employee: string, monday: string, text: string) => run("helper_ask", { p_employee: employee, p_monday: monday, p_text: text });
export const setAccess = async (employee: string, action: "pin" | "cut" | "restore") => run("helper_access_set", { p_employee: employee, p_action: action });
export async function saveDay(employee: string, date: string, version: number, h: Hours & Trip): Promise<ActionResult> {
  if (!isDate(date)) return { ok: false, error: "Date illisible." };
  const error = checkHours(h, date, Date.now());
  if (error) return { ok: false, error };
  return run("helper_day_save", { p_employee: employee, p_date: date, p_version: version, p_start: h.start_min, p_end: h.end_min, p_pause: h.pause_min, p_driver: h.driver.slice(0, 80), p_truck: h.truck?.slice(0, 80) ?? null, p_tour: h.tour?.slice(0, 20) ?? null });
}
export const deleteDay = async (employee: string, date: string, version: number) => run("helper_day_delete", { p_employee: employee, p_date: date, p_version: version });
export async function getHelperLink(employee: string): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const r = await call("helper_link", { p_employee: employee });
  return r.ok ? { ok: true, path: `/h/${r.data}` } : r;
}
