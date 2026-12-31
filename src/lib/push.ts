import "server-only";
import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

interface Sub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
interface Claimed {
  id: number;
  email: string;
  report_id: string | null;
  title: string;
  body: string;
  subs: Sub[];
}

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const vapidKeys = () => {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  return pub && priv ? { subject: site().startsWith("https") ? site() : "https://localhost", publicKey: pub, privateKey: priv } : null;
};

/** Envoie à un téléphone ; l'oublie s'il s'est désinscrit ou si l'application est supprimée */
const send = (sb: ReturnType<typeof createAdminClient>, table: "push_subscriptions" | "helper_push", s: Sub, payload: string, vapid: NonNullable<ReturnType<typeof vapidKeys>>) =>
  webpush.sendNotification(s, payload, { vapidDetails: vapid, TTL: 6 * 3600, urgency: "high", timeout: 8000 }).then(
    () => true,
    async (e: { statusCode?: number }) => {
      if (e.statusCode === 404 || e.statusCode === 410) await sb.from(table).delete().eq("endpoint", s.endpoint);
      else console.error("Notification refusée", e.statusCode);
      return false;
    },
  );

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
    const vapid = vapidKeys();
    await Promise.allSettled(
      list.map(async (n) => {
        const path = n.report_id ? `/terrain?r=${n.report_id}` : "/terrain?t=infos";
        const payload = JSON.stringify({ title: n.title, body: n.body, url: path, tag: n.report_id || `n${n.id}` });
        const done = await Promise.all(vapid ? n.subs.map((s) => send(sb, "push_subscriptions", s, payload, vapid)) : []);
        if (!done.some(Boolean)) await email(n, site() + path);
      }),
    );
    return { escalated: (escalated as number) || 0, sent: list.length };
  } catch (e) {
    console.error("Envoi des notifications impossible", e instanceof Error ? e.message : e);
    return { escalated: 0, sent: 0 };
  }
}

/** Vendredi après-midi (jeudi si férié) : rappelle aux aides-chauffeurs de signer leur semaine. La base choisit qui, et une seule fois. Ne lève jamais d'erreur. */
export async function remindHelpers(): Promise<number> {
  try {
    const vapid = vapidKeys();
    if (!vapid) return 0;
    const sb = createAdminClient();
    const { data, error } = await sb.rpc("helper_claim_reminders");
    if (error) throw error;
    const list = (data || []) as { employee: string; monday: string; token: string; subs: Sub[] }[];
    const sent = await Promise.all(
      list.map(async (r) => {
        const payload = JSON.stringify({ title: "Signe ta semaine", body: "Relis tes heures, puis signe ta semaine.", url: `/h/${r.token}?semaine`, tag: `semaine-${r.monday}` });
        const done = await Promise.all(r.subs.map((s) => send(sb, "helper_push", s, payload, vapid)));
        if (done.some(Boolean)) return true;
        // rien n'est parti : nouvel essai au prochain passage, tant qu'un téléphone est inscrit
        await sb.from("helper_reminders").delete().eq("employee_id", r.employee).eq("monday", r.monday);
        return false;
      }),
    );
    return sent.filter(Boolean).length;
  } catch (e) {
    console.error("Rappel du vendredi impossible", e instanceof Error ? e.message : e);
    return 0;
  }
}
