import "server-only";
import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

interface Claimed {
  id: number;
  email: string;
  report_id: string | null;
  title: string;
  body: string;
  subs: { endpoint: string; keys: { p256dh: string; auth: string } }[];
}

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function email(n: Claimed, url: string) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_EMAIL_FROM;
  if (!key || !from) return;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `terrain-${n.id}` },
    body: JSON.stringify({ from, to: n.email, subject: n.title, text: `${n.body}\n\n${url}`, html: `<p>${esc(n.body)}</p><p><a href="${url}">Ouvrir la remontée</a></p>` }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) console.error("E-mail de notification refusé", r.status);
}

/** Relance les urgents en retard, puis envoie les notifications en attente : téléphone, sinon e-mail. Ne lève jamais d'erreur. */
export async function flushNotifications(): Promise<{ escalated: number; sent: number }> {
  try {
    const sb = createAdminClient();
    const { data: escalated, error: e1 } = await sb.rpc("field_escalate");
    if (e1) throw e1;
    const { data, error } = await sb.rpc("field_claim_notifications");
    if (error) throw error;
    const list = (data || []) as Claimed[];
    const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    const vapid = pub && priv ? { subject: site().startsWith("https") ? site() : "https://localhost", publicKey: pub, privateKey: priv } : null;
    await Promise.allSettled(
      list.map(async (n) => {
        const path = n.report_id ? `/terrain?r=${n.report_id}` : "/terrain?t=infos";
        const payload = JSON.stringify({ title: n.title, body: n.body, url: path, tag: n.report_id || `n${n.id}` });
        const done = await Promise.all(
          vapid
            ? n.subs.map((s) =>
                webpush.sendNotification(s, payload, { vapidDetails: vapid, TTL: 6 * 3600, urgency: "high", timeout: 8000 }).then(
                  () => true,
                  async (e: { statusCode?: number }) => {
                    // téléphone désinscrit ou application supprimée
                    if (e.statusCode === 404 || e.statusCode === 410) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
                    else console.error("Notification refusée", e.statusCode);
                    return false;
                  },
                ),
              )
            : [],
        );
        if (!done.some(Boolean)) await email(n, site() + path);
      }),
    );
    return { escalated: (escalated as number) || 0, sent: list.length };
  } catch (e) {
    console.error("Envoi des notifications impossible", e instanceof Error ? e.message : e);
    return { escalated: 0, sent: 0 };
  }
}
