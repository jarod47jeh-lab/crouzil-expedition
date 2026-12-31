"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";

/** Choix libre de deux dates, partagé par la vue semaine et la vue période */
export function PeriodPicker({ today, from, to, aide }: { today: string; from?: string; to?: string; aide?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      key={`${from}${to}`}
      aria-label="Choisir une période"
      className="flex w-full flex-wrap items-center gap-2 text-sm sm:ml-auto sm:w-auto"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const q = new URLSearchParams({ du: String(f.get("du")), au: String(f.get("au")), ...(aide ? { aide } : {}) });
        start(() => router.push(`/aides-chauffeurs?${q}`));
      }}
    >
      <label className="flex items-center gap-2 text-muted">
        Du <Input type="date" name="du" required max={today} defaultValue={from ?? `${today.slice(0, 8)}01`} className="w-38" />
      </label>
      <label className="flex items-center gap-2 text-muted">
        au <Input type="date" name="au" required max={today} defaultValue={to ?? today} className="w-38" />
      </label>
      <Button type="submit" variant="outline" loading={pending}>
        Afficher
      </Button>
    </form>
  );
}
