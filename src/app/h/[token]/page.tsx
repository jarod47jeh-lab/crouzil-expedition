import type { Metadata, Viewport } from "next";
import { Logo } from "@/components/app/logo";
import { getAccess, getState } from "@/lib/aides-server";
import { HelperPhone } from "./phone";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  return {
    title: { absolute: "Mes heures" },
    description: "Heures des aides-chauffeurs, Crouzil Boissons",
    manifest: `/h/${encodeURIComponent((await params).token)}/manifest`,
    appleWebApp: { capable: true, title: "Mes heures" },
    // le lien est personnel : il ne part jamais vers un autre site
    referrer: "no-referrer",
  };
}

export default async function HelperPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const a = await getAccess(token);
  if (!a)
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="grid max-w-sm justify-items-center gap-3">
          <Logo className="h-14 w-14" />
          <h1 className="text-xl">Ce lien n&apos;est plus actif</h1>
          <p className="text-muted">Demande un nouveau lien à ton responsable d&apos;expédition.</p>
        </div>
      </main>
    );
  return <HelperPhone token={token} name={a.name} hasPin={a.hasPin} initial={a.authed ? await getState(a) : null} />;
}
