"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkHours, isDate, mondayOf, type Hours, type Trip } from "@/lib/domain/aides";
import { MAX_ROWS, type Change, type Known } from "@/lib/domain/aides-import";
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
export async function validatePaper(employee: string, monday: string, total: number, signed: string): Promise<ActionResult> {
  if (!isDate(signed)) return { ok: false, error: "Indiquez la date de signature." };
  return run("helper_validate_paper", { p_employee: employee, p_monday: monday, p_total: total, p_signed: signed });
}
export const askFix = async (employee: string, monday: string, text: string) => run("helper_ask", { p_employee: employee, p_monday: monday, p_text: text });
export const setAccess = async (employee: string, action: "pin" | "cut" | "restore") => run("helper_access_set", { p_employee: employee, p_action: action });
export async function saveDay(employee: string, date: string, version: number, h: Hours & Trip): Promise<ActionResult> {
  if (!isDate(date)) return { ok: false, error: "Date illisible." };
  const error = checkHours(h, date, Date.now());
  if (error) return { ok: false, error };
  return run("helper_day_save", { p_employee: employee, p_date: date, p_version: version, p_start: h.start_min, p_end: h.end_min, p_pause: h.pause_min, p_driver: h.driver.slice(0, 80), p_truck: h.truck?.slice(0, 80) ?? null, p_tour: h.tour?.slice(0, 20) ?? null });
}
export async function addDay(employee: string, date: string, h: Hours & Trip): Promise<ActionResult> {
  if (!isDate(date)) return { ok: false, error: "Date illisible." };
  const error = checkHours(h, date, Date.now());
  if (error) return { ok: false, error };
  return run("helper_day_add", { p_employee: employee, p_date: date, p_start: h.start_min, p_end: h.end_min, p_pause: h.pause_min, p_driver: h.driver.slice(0, 80), p_truck: h.truck?.slice(0, 80) ?? null, p_tour: h.tour?.slice(0, 20) ?? null });
}
/** Ce qui existe déjà sur la période du fichier, pour le montrer avant d'enregistrer */
export async function readKnown(employees: string[], from: string, to: string): Promise<{ ok: true; days: Known[]; signed: { employee_id: string; monday: string }[] } | { ok: false; error: string }> {
  if (!isDate(from) || !isDate(to) || !employees.length || employees.length > 500) return { ok: false, error: "Fichier illisible." };
  const sb = await createClient();
  const days: Known[] = [];
  // la base rend 1000 lignes au plus à la fois
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("helper_days").select("employee_id,date,start_min,end_min,pause_min,driver,truck,tour,version").in("employee_id", employees).gte("date", from).lte("date", to).order("date").order("employee_id").range(i, i + 999);
    if (error) return { ok: false, error: "Lecture impossible. Rechargez la page et réessayez." };
    days.push(...(data as Known[]));
    if (data.length < 1000) break;
  }
  const { data, error } = await sb.from("helper_weeks").select("employee_id,monday").in("employee_id", employees).gte("monday", mondayOf(from)).lte("monday", to).not("signed_at", "is", null).order("monday");
  if (error) return { ok: false, error: "Lecture impossible. Rechargez la page et réessayez." };
  return { ok: true, days, signed: data as { employee_id: string; monday: string }[] };
}
export async function importDays(rows: Change[]): Promise<ActionResult> {
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "Le fichier est vide." };
  if (rows.length > MAX_ROWS) return { ok: false, error: `Ce fichier est trop gros : ${MAX_ROWS} journées au plus.` };
  const now = Date.now();
  for (const r of rows) {
    const error = isDate(r.date) ? checkHours(r, r.date, now) : "Date illisible.";
    if (error) return { ok: false, error: `Ligne ${r.line} : ${error}` };
  }
  return run("helper_import", { p_rows: rows.map(({ employee, date, version, start_min, end_min, pause_min, driver, truck, tour }) => ({ employee, date, version, start_min, end_min, pause_min, driver, truck, tour })) });
}
export const deleteDay = async (employee: string, date: string, version: number) => run("helper_day_delete", { p_employee: employee, p_date: date, p_version: version });
export async function getHelperLink(employee: string): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const r = await call("helper_link", { p_employee: employee });
  return r.ok ? { ok: true, path: `/h/${r.data}` } : r;
}
