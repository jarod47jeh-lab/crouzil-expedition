import { requireModule } from "@/lib/guard";
import { createClient } from "@/lib/supabase/server";
import { isDate, mondayOf, paris, shift, weekHistory, type HelperWeek } from "@/lib/domain/aides";
import { mergeParams } from "@/lib/domain/worktime";
import { PeriodView, type PeriodPerson } from "./period";
import { HelpersView, type DeskDay, type Person } from "./view";

export const metadata = { title: "Heures des aides-chauffeurs" };

/** Semaines montrées dans les graphiques, celle affichée comprise */
const HISTORY = 8;

export default async function HelpersPage({ searchParams }: { searchParams: Promise<{ semaine?: string; aide?: string; du?: string; au?: string }> }) {
  await requireModule("heures");
  const sp = await searchParams;
  const today = paris(Date.now()).date;
  if (isDate(sp.du) && isDate(sp.au)) {
    // dates inversées ou à venir : on remet dans l'ordre, jusqu'à aujourd'hui
    const [from, to] = [sp.du, sp.au].sort().map((x) => (x > today ? today : x));
    return <Period from={from} to={to} today={today} selected={sp.aide} />;
  }
  const monday = mondayOf(isDate(sp.semaine) && sp.semaine <= today ? sp.semaine : today);
  const sb = await createClient();
  const [people, days, weeks, todo, set, drivers, trucks] = await Promise.all([
    sb.rpc("helper_people"),
    sb.from("helper_days").select("employee_id,date,start_min,end_min,pause_min,pause_from,driver,truck,tour,manual,late,fixes,added_by,version").gte("date", shift(monday, -7 * (HISTORY - 1))).lte("date", shift(monday, 6)).order("date"),
    sb.from("helper_weeks").select("employee_id,monday,signed_at,signature,ask,ask_by,validated_at,validated_by_name").eq("monday", monday),
    // semaines signées des autres périodes, qui attendent une validation
    sb.from("helper_weeks").select("employee_id,monday").not("signed_at", "is", null).is("validated_at", null).neq("monday", monday).order("monday"),
    sb.from("worktime_settings").select("params").eq("id", 1).maybeSingle(),
    // propositions du formulaire : on peut toujours écrire autre chose
    sb.from("employees").select("name,job_title").eq("team", "chauf").eq("active", true).is("deleted_at", null).order("name"),
    sb.from("assets").select("name").eq("kind", "VEH").eq("active", true).is("deleted_at", null).order("name"),
  ]);
  const error = people.error || days.error || weeks.error;
  if (error) throw new Error(error.message);
  const past = (days.data || []) as (DeskDay & { employee_id: string })[];
  const allDays = past.filter((d) => d.date >= monday);
  const allWeeks = (weeks.data || []) as (HelperWeek & { employee_id: string })[];
  const list = ((people.data as Omit<Person, "days" | "week" | "history">[] | null) || [])
    .map((p): Person => ({ ...p, days: allDays.filter((d) => d.employee_id === p.id), week: allWeeks.find((w) => w.employee_id === p.id), history: weekHistory(past.filter((d) => d.employee_id === p.id), monday, HISTORY) }))
    // une personne partie reste visible sur les semaines qu'elle a faites
    .filter((p) => p.current || p.days.length);
  const { pauseFrom, pauseShort, serviceDay } = mergeParams(set.data?.params);
  return <HelpersView people={list} monday={monday} today={today} todo={(todo.data as { employee_id: string; monday: string }[] | null) || []} names={Object.fromEntries(((people.data as Person[] | null) || []).map((p) => [p.id, p.name]))} rule={{ pauseFrom, pauseShort, serviceDay }} selected={sp.aide} history={weekHistory(past, monday, HISTORY)} drivers={((drivers.data as { name: string; job_title: string | null }[] | null) || []).filter((x) => !/aide/i.test(x.job_title || "")).map((x) => x.name)} trucks={((trucks.data as { name: string }[] | null) || []).map((x) => x.name)} />;
}

const PAGE = 1000;
async function Period({ from, to, today, selected }: { from: string; to: string; today: string; selected?: string }) {
  const sb = await createClient();
  // la base renvoie 1000 lignes au plus à la fois
  const readDays = async () => {
    const all: (DeskDay & { employee_id: string })[] = [];
    for (;;) {
      const { data, error } = await sb.from("helper_days").select("employee_id,date,start_min,end_min,pause_min,pause_from,driver,truck,tour,manual,late,fixes,added_by,version").gte("date", from).lte("date", to).order("date").order("employee_id").range(all.length, all.length + PAGE - 1);
      if (error) throw new Error(error.message);
      all.push(...(data as unknown as typeof all));
      if (data.length < PAGE) return all;
    }
  };
  const readWeeks = async () => {
    const all: (HelperWeek & { employee_id: string })[] = [];
    for (;;) {
      const { data, error } = await sb.from("helper_weeks").select("employee_id,monday,signed_at,ask,ask_by,validated_at,validated_by_name").gte("monday", mondayOf(from)).lte("monday", to).order("monday").order("employee_id").range(all.length, all.length + PAGE - 1);
      if (error) throw new Error(error.message);
      all.push(...data.map((w) => ({ ...w, signature: null }) as (typeof all)[number]));
      if (data.length < PAGE) return all;
    }
  };
  const [people, days, weeks, set] = await Promise.all([sb.rpc("helper_people"), readDays(), readWeeks(), sb.from("worktime_settings").select("params").eq("id", 1).maybeSingle()]);
  if (people.error) throw new Error(people.error.message);
  const list = ((people.data as { id: string; name: string; current: boolean }[] | null) || [])
    .map((p): PeriodPerson & { current: boolean } => ({ id: p.id, name: p.name, current: p.current, days: days.filter((d) => d.employee_id === p.id), weeks: weeks.filter((w) => w.employee_id === p.id) }))
    .filter((p) => p.current || p.days.length);
  const { pauseFrom, pauseShort, serviceDay } = mergeParams(set.data?.params);
  return <PeriodView key={from + to} people={list} from={from} to={to} today={today} rule={{ pauseFrom, pauseShort, serviceDay }} selected={selected} />;
}
