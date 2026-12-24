import { timingSafeEqual } from "node:crypto";
import { flushNotifications } from "@/lib/push";

export const dynamic = "force-dynamic";

/** Appelée toutes les 5 minutes par la base (voir README) : alerte la direction et envoie ce qui attend. */
async function run(req: Request) {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET || ""}`);
  const got = Buffer.from(req.headers.get("authorization") || "");
  if (!process.env.CRON_SECRET || want.length !== got.length || !timingSafeEqual(want, got)) return new Response("Non autorisé", { status: 401 });
  return Response.json(await flushNotifications());
}
export { run as GET, run as POST };
