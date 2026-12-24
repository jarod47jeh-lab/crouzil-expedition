import type { Viewport } from "next";
import { Suspense } from "react";
import { requireModule } from "@/lib/guard";
import { getFieldFeed } from "@/lib/terrain-data";
import { DeskView } from "./desk";
import { SalesView } from "./sales";

export const metadata = { title: "Remontées terrain" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function TerrainPage() {
  const p = await requireModule("terrain");
  const feed = await getFieldFeed();
  return <Suspense>{p.role === "sales" ? <SalesView initial={feed} /> : <DeskView initial={feed} />}</Suspense>;
}
