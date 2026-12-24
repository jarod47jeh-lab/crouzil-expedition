import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { FieldFeed } from "@/lib/domain/terrain";

/** Tout l'écran en un appel ; la base contrôle les droits et choisit ce que chacun voit. */
export async function getFieldFeed(): Promise<FieldFeed> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("field_feed");
  if (error) throw new Error(error.message);
  const feed = data as FieldFeed;
  const paths = feed.reports.flatMap((r) => r.photos);
  if (paths.length) {
    const { data: signed } = await sb.storage.from("field-photos").createSignedUrls(paths, 3600);
    const url = new Map((signed || []).map((s) => [s.path, s.signedUrl]));
    for (const r of feed.reports) r.photos = r.photos.map((p) => url.get(p) || "").filter(Boolean);
  }
  return feed;
}
