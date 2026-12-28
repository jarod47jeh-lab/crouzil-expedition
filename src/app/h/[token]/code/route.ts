import { enterCode } from "@/lib/aides-server";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = (await req.json().catch(() => null)) as { pin?: unknown } | null;
  return Response.json(await enterCode(token, body?.pin), { headers: { "Cache-Control": "no-store" } });
}
