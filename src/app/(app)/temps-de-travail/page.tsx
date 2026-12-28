import { getPerms, refuseSales } from "@/lib/guard";
import { isAdmin } from "@/lib/perms";
import { createClient } from "@/lib/supabase/server";
import { mergeParams, mergeRules } from "@/lib/domain/worktime";
import { monthRange, type ClockDay, type ClockPerson } from "@/lib/domain/pointeuse";
import type { ClockData } from "./pointeuse";
import { WorktimeView, type Template } from "./view";

export const metadata = { title: "Temps de travail" };

/** Relevés de la pointeuse : l'administrateur seulement (la base refuse aussi les autres) */
async function readClockData(asked: string | undefined): Promise<ClockData> {
  const sb = await createClient();
  let month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked || "") ? asked! : "";
  if (!month) {
    const { data } = await sb.from("clock_days").select("date").order("date", { ascending: false }).limit(1);
    month = ((data?.[0]?.date as string | undefined) ?? new Date().toISOString()).slice(0, 7);
  }
  const { from, to } = monthRange(month);
  const people = await sb.from("clock_people").select("badge,name,service,contract").order("name");
  if (people.error) throw new Error(people.error.message);
  const days: ClockDay[] = [];
  // la base rend 1000 lignes au plus à la fois
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("clock_days").select("badge,date,spans,star,worked,counted,corr,balance").gte("date", from).lte("date", to).order("date").order("badge").range(i, i + 999);
    if (error) throw new Error(error.message);
    days.push(...(data as ClockDay[]));
    if (data.length < 1000) break;
  }
  return { month, people: people.data as ClockPerson[], days };
}

/** Ouvert à tout responsable connecté ; seul l'administrateur peut modifier (voir les règles RLS). */
export default async function WorktimePage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  await refuseSales();
  const { mois } = await searchParams;
  const admin = isAdmin(await getPerms());
  const sb = await createClient();
  const [settings, templates, drivers, clock] = await Promise.all([
    sb.from("worktime_settings").select("params,rules,verified_on").eq("id", 1).maybeSingle(),
    sb.from("worktime_templates").select("id,name,kind,data").order("name"),
    // la liste des chauffeurs n'est lisible qu'avec le menu Équipe : sinon, saisie libre
    sb.from("employees").select("id,name").eq("team", "chauf").eq("active", true).is("deleted_at", null).order("name"),
    admin ? readClockData(mois) : null,
  ]);
  return (
    <WorktimeView
      clock={clock}
      openClock={!!mois}
      params={mergeParams(settings.data?.params)}
      rules={mergeRules(settings.data?.rules)}
      verifiedOn={settings.data?.verified_on ?? null}
      templates={(templates.data as Template[] | null) ?? []}
      drivers={(drivers.data as { id: string; name: string }[] | null) ?? []}
    />
  );
}
