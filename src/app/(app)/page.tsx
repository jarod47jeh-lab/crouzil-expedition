import { createClient } from "@/lib/supabase/server";
import { getAnnouncements, getAssets, getEmployees, getErrors, getLeaves, getMarks, getNotes, getRepairs, getSettings, getTasks, getVolumes } from "@/lib/data";
import { mondayOf, paris, shift } from "@/lib/domain/aides";
import { addDays, iso, today } from "@/lib/domain/dates";
import { Suspense } from "react";
import { RefusedToast } from "@/components/app/refused-toast";
import { refuseSales } from "@/lib/guard";
import { canRead } from "@/lib/perms";
import { HomeView, type HomeHours } from "./home";

export const metadata = { title: "Accueil" };

type SB = Awaited<ReturnType<typeof createClient>>;
/** Heures des aides : 8 semaines pour les graphiques, signatures de la semaine et validations en attente */
async function getHours(sb: SB): Promise<HomeHours> {
  const monday = mondayOf(paris(Date.now()).date);
  const [people, days, weeks, todo] = await Promise.all([
    sb.rpc("helper_people"),
    sb.from("helper_days").select("employee_id,date,start_min,end_min,pause_min,pause_from,driver,truck,tour,manual,late,fixes").gte("date", shift(monday, -49)).lte("date", shift(monday, 6)).order("date"),
    sb.from("helper_weeks").select("employee_id,monday,signed_at,signature,ask,ask_by,validated_at,validated_by_name").eq("monday", monday),
    sb.from("helper_weeks").select("employee_id,monday").not("signed_at", "is", null).is("validated_at", null).order("monday"),
  ]);
  const error = people.error || days.error || weeks.error || todo.error;
  if (error) throw new Error(error.message);
  return { people: people.data || [], days: days.data || [], weeks: weeks.data || [], todo: todo.data || [] } as HomeHours;
}

export default async function Home() {
  const perms = await refuseSales();
  const sb = await createClient();
  const t = today();
  const from = iso(addDays(t, -30));
  // congés sans date de fin : une demande lointaine attend aussi une réponse
  const [employees, leaves, marks, repairs, errors, volumes, settings, announcements, assets, notes, tasks, hours, purchases, field] = await Promise.all([
    getEmployees(sb, false),
    getLeaves(sb, from),
    getMarks(sb, from),
    getRepairs(sb),
    getErrors(sb),
    getVolumes(sb),
    getSettings(sb),
    getAnnouncements(sb),
    getAssets(sb),
    getNotes(sb),
    getTasks(sb),
    canRead(perms, "heures") ? getHours(sb) : null,
    sb.rpc("purchase_badge"),
    sb.rpc("field_badge"),
  ]);
  return (
    <>
      <Suspense>
        <RefusedToast />
      </Suspense>
      <HomeView
        employees={employees}
        leaves={leaves}
        marks={marks}
        repairs={repairs}
        errors={errors.filter((e) => e.date >= iso(addDays(t, -400)))}
        volumes={volumes}
        settings={settings}
        announcements={announcements}
        assets={assets}
        notes={notes}
        tasks={tasks}
        hours={hours}
        purchases={(purchases.data as number) || 0}
        field={(field.data as number) || 0}
      />
    </>
  );
}
