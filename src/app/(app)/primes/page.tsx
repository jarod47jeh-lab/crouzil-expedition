import { requireModule } from "@/lib/guard";
import { createClient } from "@/lib/supabase/server";
import { iso, today } from "@/lib/domain/dates";
import { defaultAssignment, isMonth, mergeBonusConfig, rolesOf, type BonusAssignment, type BonusEntry, type BonusRole } from "@/lib/domain/primes";
import { PrimesView, type BonusPerson } from "./view";

export const metadata = { title: "Primes" };

export default async function PrimesPage({ searchParams }: { searchParams: Promise<{ mois?: string; tab?: string }> }) {
  await requireModule("primes");
  const sp = await searchParams;
  const month = sp.mois && isMonth(sp.mois) ? sp.mois : iso(today()).slice(0, 7);
  const tab = (["ch", "ac", "pr", "reglages"].includes(sp.tab || "") ? sp.tab : "ch") as BonusRole | "reglages";
  const sb = await createClient();
  const [settings, staff, people, entries] = await Promise.all([
    sb.from("bonus_settings").select("config").eq("id", 1).maybeSingle(),
    sb.from("employees").select("id,name,team,job_title").eq("active", true).is("deleted_at", null).order("name"),
    sb.from("bonus_people").select("employee_id,role,extra_role"),
    sb.from("bonus_entries").select("employee_id,role,counts,unjustified_absence").eq("month", month),
  ]);
  const chosen = new Map(((people.data as { employee_id: string; role: BonusAssignment; extra_role: BonusRole | null }[] | null) ?? []).map((p) => [p.employee_id, p]));
  const list: BonusPerson[] = ((staff.data as { id: string; name: string; team: string; job_title: string | null }[] | null) ?? []).map((e) => {
    const c = chosen.get(e.id);
    const role = c?.role ?? defaultAssignment(e);
    const extra = c?.extra_role ?? null;
    return { id: e.id, name: e.name, team: e.team, job_title: e.job_title, role, extra, roles: rolesOf(role, extra), custom: !!c };
  });
  // une saisie par collaborateur et par métier : clé « id:métier »
  const map: Record<string, BonusEntry> = {};
  for (const r of (entries.data as { employee_id: string; role: BonusRole; counts: Record<string, number> | null; unjustified_absence: boolean }[] | null) ?? []) {
    map[`${r.employee_id}:${r.role}`] = { counts: r.counts ?? {}, abs: r.unjustified_absence };
  }
  return <PrimesView key={month} month={month} tab={tab} cfg={mergeBonusConfig(settings.data?.config)} people={list} entries={map} />;
}
