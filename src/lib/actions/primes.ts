"use server";
/* Primes : saisies du mois (éditeur du menu Primes) et réglages (administrateur).
   Le contrôle est fait ici pour un message clair, et surtout dans la base
   (règles RLS de bonus_entries, bonus_people et bonus_settings). */
import { revalidatePath } from "next/cache";
import { getPerms } from "@/lib/guard";
import { canWrite, isAdmin } from "@/lib/perms";
import { createClient } from "@/lib/supabase/server";
import { BONUS_ROLES, cleanCounts, isMonth, mergeBonusConfig, type BonusAssignment, type BonusConfig, type BonusRole } from "@/lib/domain/primes";

type Result = { ok: true } | { ok: false; error: string };
const REFUS = "Vous n'avez pas le droit de modifier les primes.";
const REFUS_ADMIN = "Seul l'administrateur peut modifier les montants et les critères des primes.";
const fr = (msg: string, refus = REFUS) => (/row-level security|permission denied/i.test(msg) ? refus : msg);

async function writer(): Promise<Result | null> {
  const p = await getPerms();
  return canWrite(p, "primes") ? null : { ok: false, error: REFUS };
}

async function config(sb: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await sb.from("bonus_settings").select("config").eq("id", 1).maybeSingle();
  return mergeBonusConfig(data?.config);
}

export async function saveBonusEntry(month: string, employeeId: string, role: BonusRole, counts: Record<string, unknown>, abs: boolean): Promise<Result> {
  const refused = await writer();
  if (refused) return refused;
  if (!isMonth(month)) return { ok: false, error: "Mois invalide." };
  if (!BONUS_ROLES.includes(role)) return { ok: false, error: "Métier inconnu." };
  const sb = await createClient();
  const cfg = await config(sb);
  const { error } = await sb
    .from("bonus_entries")
    .upsert({ month, employee_id: employeeId, role, counts: cleanCounts(cfg, role, counts || {}), unjustified_absence: !!abs }, { onConflict: "month,employee_id,role" });
  if (error) return { ok: false, error: fr(error.message) };
  revalidatePath("/primes");
  return { ok: true };
}

/** Métier principal (ou « none ») et deuxième métier facultatif, noté et primé à part */
export async function saveBonusRole(employeeId: string, role: BonusAssignment, extra: BonusRole | null): Promise<Result> {
  const refused = await writer();
  if (refused) return refused;
  if (![...BONUS_ROLES, "none"].includes(role)) return { ok: false, error: "Métier inconnu." };
  if (extra !== null && !BONUS_ROLES.includes(extra)) return { ok: false, error: "Deuxième métier inconnu." };
  const sb = await createClient();
  const { error } = await sb
    .from("bonus_people")
    .upsert({ employee_id: employeeId, role, extra_role: extra && extra !== role ? extra : null }, { onConflict: "employee_id" });
  if (error) return { ok: false, error: fr(error.message) };
  revalidatePath("/primes");
  return { ok: true };
}

export async function saveBonusSettings(next: BonusConfig | null): Promise<Result> {
  const p = await getPerms();
  if (!isAdmin(p)) return { ok: false, error: REFUS_ADMIN };
  const sb = await createClient();
  // null = revenir aux réglages de départ
  const { error } = await sb.from("bonus_settings").upsert({ id: 1, config: next ? mergeBonusConfig(next) : {} });
  if (error) return { ok: false, error: fr(error.message, REFUS_ADMIN) };
  revalidatePath("/primes");
  return { ok: true };
}
