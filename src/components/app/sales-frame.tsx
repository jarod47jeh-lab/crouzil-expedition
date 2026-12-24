"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, LogOut } from "lucide-react";
import { signOut } from "@/lib/actions/auth";
import { forgetDevice } from "@/lib/terrain-device";
import { Logo } from "./logo";

/** Cadre des comptes « Commercial » : l'écran des remontées occupe tout le téléphone. */
export function SalesFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/terrain") return <>{children}</>;
  return (
    <div className="min-h-dvh">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3">
        <Link href="/terrain" className="grid h-11 w-11 place-items-center rounded-xl hover:bg-surface-2" aria-label="Retour aux remontées">
          <ChevronLeft className="h-6 w-6" />
        </Link>
        <Logo className="h-10 w-10" />
        <button
          className="ml-auto flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted hover:bg-surface-2"
          onClick={async () => {
            await forgetDevice();
            await signOut();
          }}
        >
          <LogOut className="h-4 w-4" /> Se déconnecter
        </button>
      </header>
      <main className="mx-auto max-w-3xl p-4">{children}</main>
    </div>
  );
}
