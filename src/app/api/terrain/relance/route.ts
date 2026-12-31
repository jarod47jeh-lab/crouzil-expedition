import { timingSafeEqual } from "node:crypto";
import { flushNotifications, remindHelpers } from "@/lib/push";

export const dynamic = "force-dynamic";

/** Appelée toutes les 5 minutes par la base (voir README) : alerte la direction, envoie ce qui attend, et le vendredi rappelle aux aides de signer leur semaine. */
async function run(req: Request) {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET || ""}`);
  const got = Buffer.from(req.headers.get("authorization") || "");
  if (!process.env.CRON_SECRET || want.length !== got.length || !timingSafeEqual(want, got)) return new Response("Non autorisé", { status: 401 });
  const [r, reminded] = await Promise.all([flushNotifications(), remindHelpers()]);
  return Response.json({ ...r, reminded });
}
export { run as GET, run as POST };
