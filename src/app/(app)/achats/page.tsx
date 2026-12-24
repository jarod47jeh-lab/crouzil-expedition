import { requireModule } from "@/lib/guard";
import { createClient } from "@/lib/supabase/server";
import { getApprovers, getAssets, getMembers, getPurchases, getQuotes, getRepairs } from "@/lib/data";
import { PurchasesView } from "./view";

export const metadata = { title: "Demandes d'achat" };

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ tab?: string; an?: string; repair?: string; asset?: string }> }) {
  const me = await requireModule("achats");
  const sp = await searchParams;
  const sb = await createClient();
  const [purchases, quotes, approvers, assets, repairs, members] = await Promise.all([getPurchases(sb), getQuotes(sb), getApprovers(sb), getAssets(sb), getRepairs(sb), getMembers(sb)]);
  return (
    <PurchasesView
      tab={sp.tab === "budget" ? "budget" : "list"}
      year={Number(sp.an) || new Date().getFullYear()}
      me={me.id}
      purchases={purchases}
      quotes={quotes}
      approvers={approvers}
      assets={assets}
      repairs={repairs}
      people={members
        .filter((m) => m.active && m.role !== "sales" && (m.role === "admin" || m.modules == null || m.modules.includes("achats")))
        .map((m) => ({ id: m.id, name: m.full_name || m.email }))}
      link={{ repair: repairs.find((r) => r.id === sp.repair) || null, asset: assets.find((a) => a.id === sp.asset) || null }}
    />
  );
}
