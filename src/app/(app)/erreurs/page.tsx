import { requireModule } from "@/lib/guard";
import { createClient } from "@/lib/supabase/server";
import { getClients, getEmployees, getErrorPeople, getErrorResponsibles, getErrors, getJustifications, getSettings, getVolumes } from "@/lib/data";
import { ErrorsView } from "./view";

export const metadata = { title: "Erreurs de livraison" };

export default async function ErrorsPage({ searchParams }: { searchParams: Promise<{ tab?: string; p?: string; q?: string }> }) {
  await requireModule("erreurs");
  const sp = await searchParams;
  const tab = ["dash", "trim", "list", "personnes", "import"].includes(sp.tab || "") ? sp.tab! : "dash";
  const sb = await createClient();
  // la liste des collaborateurs n'est lisible qu'avec le menu Équipe : sinon, les noms se saisissent librement
  const [errors, volumes, justifs, settings, clients, resp, people, employees] = await Promise.all([
    getErrors(sb),
    getVolumes(sb),
    getJustifications(sb),
    getSettings(sb),
    getClients(sb),
    getErrorResponsibles(sb),
    getErrorPeople(sb),
    getEmployees(sb, false).catch(() => []),
  ]);
  const last = await sb.from("delivery_errors").select("source,updated_at").not("source", "is", null).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  return (
    <ErrorsView
      tab={tab}
      period={sp.p}
      quarter={/^\d{4}-\d{2}$/.test(sp.q || "") ? sp.q : undefined}
      errors={errors}
      volumes={volumes}
      justifs={justifs}
      settings={settings}
      clients={clients}
      resp={resp}
      people={people}
      employees={employees}
      lastImport={last.data as { source: string; updated_at: string } | null}
    />
  );
}
