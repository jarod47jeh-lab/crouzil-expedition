"use client";
/* Rappel du vendredi : l'aide l'active une fois, sur son téléphone. */
import { Bell, Share } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { enablePush, pushState, refreshPush, registerWorker, type PushState } from "@/lib/terrain-device";

export function Reminder({ token }: { token: string }) {
  const [st, setSt] = useState<PushState>("none");
  const [busy, setBusy] = useState(false);
  const save = useCallback(
    async (sub: PushSubscription) => {
      const k = sub.toJSON().keys!;
      const r = await fetch(`/h/${token}/push`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth }) });
      if (!r.ok) throw new Error("abonnement refusé");
    },
    [token],
  );
  useEffect(() => {
    void (async () => {
      try {
        await registerWorker();
        const s = await pushState();
        setSt(s);
        if (s === "ok") await refreshPush(save);
      } catch {
        // sans réseau ou sans service worker, les heures marchent quand même
      }
    })();
  }, [save]);
  if (st === "none" || st === "ok") return null;
  return (
    <div className="mt-5 flex items-start gap-3 rounded-xl border border-line bg-surface p-4">
      {st === "install" ? <Share className="mt-0.5 h-5 w-5 shrink-0 text-brand" /> : <Bell className="mt-0.5 h-5 w-5 shrink-0 text-brand" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium">Rappel du vendredi</p>
        <p className="mt-0.5 text-sm text-muted">
          {st === "install"
            ? "Touche Partager dans Safari, puis « Sur l'écran d'accueil ». Ouvre ensuite tes heures depuis la nouvelle icône pour activer le rappel."
            : st === "denied"
              ? "Les notifications sont bloquées sur ce téléphone. Autorise-les dans ses réglages pour recevoir le rappel."
              : "Reçois une notification pour ne pas oublier de signer ta semaine."}
        </p>
        {st === "ask" && (
          <Button
            variant="outline"
            className="press mt-3 h-11"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const s = await enablePush(save);
                setSt(s);
                if (s === "ok") toast.success("Rappel activé", { position: "top-center" });
              } catch {
                toast.error("Activation impossible. Réessaie avec du réseau.", { position: "top-center" });
              }
              setBusy(false);
            }}
          >
            Activer le rappel
          </Button>
        )}
      </div>
    </div>
  );
}
