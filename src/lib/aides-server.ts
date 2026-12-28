import "server-only";
/* Téléphone des aides-chauffeurs : pas de compte, un lien personnel et un code. Tout passe par ici, côté serveur. */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { applyEvent, mondayOf, paris, readEvent, shift, BACK, type HelperDay, type HelperWeek, type PauseRule } from "@/lib/domain/aides";
import { mergeParams } from "@/lib/domain/worktime";
import { createAdminClient } from "@/lib/supabase/admin";

const COOKIE = "heures_session";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const DAY_COLS = "date,start_min,end_min,pause_min,pause_from,driver,truck,tour,manual,late,fixes";
export const WEEK_COLS = "monday,signed_at,signature,ask,ask_by,validated_at,validated_by_name";

export interface HelperState {
  /** Instant de lecture, pour préférer la copie la plus récente */
  at: number;
  name: string;
  days: HelperDay[];
  weeks: Omit<HelperWeek, "signature">[];
  drivers: string[];
  trucks: string[];
  rule: PauseRule;
}
export interface Access {
  employee: string;
  name: string;
  hasPin: boolean;
  authed: boolean;
}

/** null : lien inconnu, coupé, ou personne partie */
export async function getAccess(token: string): Promise<Access | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const sb = createAdminClient();
  const { data: a, error } = await sb.from("helper_access").select("employee_id,pin_hash").eq("token", token).eq("active", true).maybeSingle();
  if (error) throw new Error(error.message);
  if (!a) return null;
  const { data: e } = await sb.from("employees").select("name").eq("id", a.employee_id).eq("active", true).is("deleted_at", null).maybeSingle();
  if (!e) return null;
  const c = (await cookies()).get(COOKIE)?.value;
  let authed = false;
  if (c) {
    const { data: s } = await sb.from("helper_sessions").select("employee_id").eq("token_hash", sha(c)).eq("employee_id", a.employee_id).gt("expires_at", new Date().toISOString()).maybeSingle();
    authed = !!s;
  }
  return { employee: a.employee_id, name: e.name, hasPin: !!a.pin_hash, authed };
}

export async function getState(a: Access): Promise<HelperState> {
  const sb = createAdminClient();
  const from = mondayOf(shift(paris(Date.now()).date, -BACK));
  const [days, weeks, staff, trucks, set] = await Promise.all([
    sb.from("helper_days").select(DAY_COLS).eq("employee_id", a.employee).gte("date", from).order("date"),
    sb.from("helper_weeks").select("monday,signed_at,ask,ask_by,validated_at,validated_by_name").eq("employee_id", a.employee).gte("monday", from).order("monday"),
    sb.from("employees").select("name,job_title").eq("team", "chauf").eq("active", true).is("deleted_at", null).order("name"),
    sb.from("assets").select("name").eq("kind", "VEH").eq("active", true).is("deleted_at", null).order("name"),
    sb.from("worktime_settings").select("params").eq("id", 1).maybeSingle(),
  ]);
  if (days.error || weeks.error) throw new Error("lecture impossible");
  const { pauseFrom, pauseShort, serviceDay } = mergeParams(set.data?.params);
  return {
    at: Date.now(),
    name: a.name,
    // une copie nette : rien d'autre que ces champs ne part vers le téléphone
    days: (days.data as unknown as HelperDay[]).map(({ date, start_min, end_min, pause_min, pause_from, driver, truck, tour, manual, late, fixes }) => ({ date, start_min, end_min, pause_min, pause_from, driver, truck, tour, manual, late, fixes })),
    weeks: (weeks.data as unknown as HelperState["weeks"]).map(({ monday, signed_at, ask, ask_by, validated_at, validated_by_name }) => ({ monday, signed_at, ask, ask_by, validated_at, validated_by_name })),
    drivers: (staff.data || []).filter((x) => !/aide/i.test(x.job_title || "")).map((x) => x.name as string),
    trucks: (trucks.data || []).map((x) => x.name as string),
    rule: { pauseFrom, pauseShort, serviceDay },
  };
}

export type CodeResult = { ok: true; state: HelperState } | { ok: false; error: string; gone?: boolean };
export async function enterCode(token: string, pin: unknown): Promise<CodeResult> {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) return { ok: false, error: "Le code a 4 chiffres." };
  const gone = { ok: false as const, gone: true, error: "Ce lien n'est plus actif. Demande un nouveau lien à ton responsable." };
  if (!/^[0-9a-f]{64}$/.test(token)) return gone;
  const sb = createAdminClient();
  const { data, error } = await sb.rpc("helper_try", { p_token: token });
  if (error) throw new Error(error.message);
  const t = data as { locked: boolean; pin_hash: string | null; left: number } | null;
  if (!t) return gone;
  if (t.locked) return { ok: false, error: "Trop d'essais. Attends 15 minutes, ou demande à ton responsable de réinitialiser ton code." };
  let hash: string;
  if (t.pin_hash) {
    const [salt, want] = t.pin_hash.split(":");
    const got = scryptSync(pin, salt, 32);
    if (!timingSafeEqual(got, Buffer.from(want, "hex")))
      return { ok: false, error: t.left ? `Ce n'est pas le bon code. Il te reste ${t.left} essai${t.left > 1 ? "s" : ""}.` : "Trop d'essais. Attends 15 minutes, ou demande à ton responsable de réinitialiser ton code." };
    hash = t.pin_hash;
  } else {
    if (/^(\d)\1{3}$/.test(pin) || pin === "1234") return { ok: false, error: "Ce code est trop facile à deviner. Choisis-en un autre." };
    const salt = randomBytes(16).toString("hex");
    hash = `${salt}:${scryptSync(pin, salt, 32).toString("hex")}`;
  }
  const session = randomBytes(32).toString("hex");
  const opened = await sb.rpc("helper_open", { p_token: token, p_pin_hash: hash, p_session: sha(session) });
  if (opened.error) throw new Error(opened.error.message);
  if (!opened.data) return { ok: false, error: "Le code vient de changer. Réessaie." };
  (await cookies()).set(COOKIE, session, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: `/h/${token}`, maxAge: 60 * 86400 });
  const a = await getAccess(token);
  if (!a) return gone;
  return { ok: true, state: await getState({ ...a, authed: true }) };
}

/** Enregistre les gestes dans l'ordre. Un refus n'arrête pas les suivants ; une panne, si. */
export async function saveEvents(a: Access, events: unknown[]): Promise<{ id: string; error?: string }[]> {
  const sb = createAdminClient();
  const now = Date.now();
  const out: { id: string; error?: string }[] = [];
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await sb.rpc(fn, args);
    // P0001 : message écrit pour l'utilisateur dans la base ; 23514 : saisie hors limites
    if (error?.code === "P0001") return { error: error.message };
    if (error?.code === "23514") return { error: "Ces heures ne sont pas possibles." };
    if (error) throw new Error(`${fn} ${error.code}`);
    return { data: data as string };
  };
  for (const raw of events) {
    const id = String((raw as { id?: unknown })?.id ?? "");
    const e = readEvent(raw, now);
    if (typeof e === "string") {
      out.push({ id, error: e });
      continue;
    }
    if (e.kind === "sign") {
      const r = await call("helper_sign", { p_employee: a.employee, p_event: e.id, p_monday: e.date, p_total: e.total, p_signature: e.signature, p_at: e.at });
      out.push({ id, error: r.error });
      continue;
    }
    for (let i = 0; ; i++) {
      const { data: d, error } = await sb.from("helper_days").select(DAY_COLS + ",version").eq("employee_id", a.employee).eq("date", e.date).maybeSingle();
      if (error || i > 3) throw new Error("journée illisible");
      const old = (d as unknown as (HelperDay & { version: number }) | null) || undefined;
      const next = applyEvent(old, e, now);
      if (typeof next === "string") {
        // geste déjà reçu dont la réponse s'est perdue : ce n'est pas une erreur
        const { data: seen } = await sb.from("helper_events").select("id").eq("id", e.id).maybeSingle();
        out.push(seen ? { id } : { id, error: next });
        break;
      }
      const { id: _i, at, date, kind, ...data } = e;
      void _i;
      const r = await call("helper_apply", { p_employee: a.employee, p_event: e.id, p_kind: kind, p_date: date, p_at: at, p_data: data, p_day: next, p_version: old?.version ?? 0 });
      if (r.data === "retry") continue;
      out.push({ id, error: r.error });
      break;
    }
  }
  void sb.from("helper_access").update({ last_seen_at: new Date().toISOString() }).eq("employee_id", a.employee).then(() => {});
  return out;
}
