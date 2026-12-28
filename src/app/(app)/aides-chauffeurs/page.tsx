import { requireModule } from "@/lib/guard";
import { createClient } from "@/lib/supabase/server";
import { isDate, mondayOf, paris, shift, type HelperWeek } from "@/lib/domain/aides";
import { mergeParams } from "@/lib/domain/worktime";
import { HelpersView, type DeskDay, type Person } from "./view";

export const metadata = { title: "Heures des aides-chauffeurs" };

export default async function HelpersPage({ searchParams }: { searchParams: Promise<{ semaine?: string; aide?: string }> }) {
  await requireModule("heures");
  const sp = await searchParams;
  const today = paris(Date.now()).date;
  const monday = mondayOf(isDate(sp.semaine) && sp.semaine <= today ? sp.semaine : today);
  const sb = await createClient();
  const [people, days, weeks, todo, set] = await Promise.all([
    sb.rpc("helper_people"),
    sb.from("helper_days").select("employee_id,date,start_min,end_min,pause_min,pause_from,driver,truck,tour,manual,late,fixes,version").gte("date", monday).lte("date", shift(monday, 6)).order("date"),
    sb.from("helper_weeks").select("employee_id,monday,signed_at,signature,ask,ask_by,validated_at,validated_by_name").eq("monday", monday),
    // semaines signées des autres périodes, qui attendent une validation
    sb.from("helper_weeks").select("employee_id,monday").not("signed_at", "is", null).is("validated_at", null).neq("monday", monday).order("monday").limit(20),
    sb.from("worktime_settings").select("params").eq("id", 1).maybeSingle(),
  ]);
  const error = people.error || days.error || weeks.error;
  if (error) throw new Error(error.message);
  const allDays = (days.data || []) as (DeskDay & { employee_id: string })[];
  const allWeeks = (weeks.data || []) as (HelperWeek & { employee_id: string })[];
  const list = ((people.data as Omit<Person, "days" | "week">[] | null) || [])
    .map((p): Person => ({ ...p, days: allDays.filter((d) => d.employee_id === p.id), week: allWeeks.find((w) => w.employee_id === p.id) }))
    // une personne partie reste visible sur les semaines qu'elle a faites
    .filter((p) => p.current || p.days.length);
  const { pauseFrom, pauseShort, serviceDay } = mergeParams(set.data?.params);
  return <HelpersView people={list} monday={monday} today={today} todo={(todo.data as { employee_id: string; monday: string }[] | null) || []} names={Object.fromEntries(((people.data as Person[] | null) || []).map((p) => [p.id, p.name]))} rule={{ pauseFrom, pauseShort, serviceDay }} selected={sp.aide} />;
}
