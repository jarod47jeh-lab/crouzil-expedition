import { getAccess } from "@/lib/aides-server";
import { createAdminClient } from "@/lib/supabase/admin";

/** L'aide accepte les notifications sur ce téléphone */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const a = await getAccess((await params).token);
  if (!a?.authed) return Response.json({}, { status: a ? 401 : 404, headers });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const ok = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
  if (!ok(b?.endpoint, 1000) || !b.endpoint.startsWith("https://") || !ok(b.p256dh, 200) || !ok(b.auth, 100)) return Response.json({}, { status: 400, headers });
  const { error } = await createAdminClient().rpc("helper_subscribe", { p_employee: a.employee, p_endpoint: b.endpoint, p_p256dh: b.p256dh, p_auth: b.auth });
  if (error) {
    console.error("helper_subscribe", error.code, error.message);
    return Response.json({}, { status: 500, headers });
  }
  return Response.json({ ok: true }, { headers });
}
