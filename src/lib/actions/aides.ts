"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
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
export async function getHelperLink(employee: string): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const r = await call("helper_link", { p_employee: employee });
  return r.ok ? { ok: true, path: `/h/${r.data}` } : r;
}
