"use client";
/* File d'attente du téléphone : une remontée est d'abord gardée ici, puis envoyée. Rien ne se perd sans réseau. */
import { addReportPhoto, createReport, type NewFieldReport } from "@/lib/actions/terrain";
import { createClient } from "@/lib/supabase/client";

export interface Queued extends NewFieldReport {
  user: string;
  photos: Blob[];
  /** Texte enregistré par le serveur, il ne reste que les photos */
  sent?: boolean;
  /** Refus du serveur : réessayer ne servirait à rien */
  error?: string;
}

const STORE = "remontees";
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open("terrain", 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => {
      const t = db.transaction(STORE, mode);
      const r = f(t.objectStore(STORE));
      t.oncomplete = () => res(r.result);
      t.onerror = t.onabort = () => rej(t.error);
    });
  } finally {
    db.close();
  }
}

export const queuePut = (q: Queued) => tx("readwrite", (s) => s.put(q));
export const queueDrop = (id: string) => tx("readwrite", (s) => s.delete(id));
export const queueList = async (user: string) => ((await tx("readonly", (s) => s.getAll())) as Queued[]).filter((q) => q.user === user);

async function sendPhotos(q: Pick<Queued, "id" | "photos">) {
  const sb = createClient();
  for (const [i, blob] of q.photos.entries()) {
    const path = `${q.id}/${i + 1}.jpg`;
    const { error } = await sb.storage.from("field-photos").upload(path, blob, { contentType: "image/jpeg" });
    // déjà déposée lors d'un essai précédent : on continue
    if (error && !/exists|duplicate/i.test(error.message)) throw error;
    const r = await addReportPhoto(path);
    if (!r.ok) throw new Error(r.error);
  }
}

const report = ({ id, category, client_id, client_name, urgent, body, written_at, deliver_on }: Queued): NewFieldReport => ({ id, category, client_id, client_name, urgent, body, written_at, deliver_on });

/** Envoi immédiat depuis le dépôt, sans file d'attente. Lève une erreur sans réseau ; réessayer avec le même identifiant ne crée pas de doublon. */
export async function sendNow(q: Queued) {
  const r = await createReport(report(q));
  if (r.ok) await sendPhotos(q);
  return r;
}

async function send(q: Queued) {
  if (!q.sent) {
    const r = await createReport(report(q));
    if (!r.ok) return queuePut({ ...q, error: r.error });
    q.sent = true;
    await queuePut(q);
  }
  await sendPhotos(q);
  await queueDrop(q.id);
}

let running: Promise<void> | null = null;
/** Envoie ce qui attend. Un échec réseau laisse la remontée en place pour le prochain essai. */
export function syncQueue(user: string): Promise<void> {
  running ||= (async () => {
    for (const q of await queueList(user)) {
      if (q.error) continue;
      try {
        await send(q);
      } catch {
        // toujours pas de réseau
      }
    }
  })().finally(() => (running = null));
  return running;
}
