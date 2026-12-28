import { getAccess, getState, saveEvents } from "@/lib/aides-server";

/** Reçoit les gestes gardés sur le téléphone et renvoie l'état à jour */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const a = await getAccess((await params).token);
  if (!a) return Response.json({ gone: true }, { status: 404, headers });
  if (!a.authed) return Response.json({ code: true, hasPin: a.hasPin }, { status: 401, headers });
  const body = (await req.json().catch(() => null)) as { events?: unknown } | null;
  if (!Array.isArray(body?.events) || body.events.length > 50) return Response.json({}, { status: 400, headers });
  const results = await saveEvents(a, body.events);
  return Response.json({ results, state: await getState(a) }, { headers });
}
