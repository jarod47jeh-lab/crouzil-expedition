"use client";
import { CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, CloudOff, Coffee, Delete, Pencil, Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/app/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { SignaturePad, type PadHandle } from "@/components/ui/signature-pad";
import type { CodeResult, HelperState } from "@/lib/aides-server";
import { badField, checkHours, dayLong, dayName, fixText, flagsOf, mondayOf, paris, shift, SIGN_FROM, weekLabel, weekTotal, workOf, type HelperDay, type Trip } from "@/lib/domain/aides";
import { fmtDur } from "@/lib/domain/worktime";
import { cn } from "@/lib/utils";
import { Reminder } from "./reminder";
import { useHours } from "./store";

const BIG = "press h-16 w-full justify-center rounded-2xl text-lg";
const MID = "press h-12 w-full justify-center rounded-xl text-base";
const F = "min-h-12 text-base";
const OTHER = "__autre";
/** En haut : la barre du bas et les boutons restent libres */
const TOP = { position: "top-center" } as const;

export function HelperPhone({ token, name, hasPin, initial }: { token: string; name: string; hasPin: boolean; initial: HelperState | null }) {
  const h = useHours(token, initial);
  if (h.gone)
    return (
      <Screen>
        <div className="grid justify-items-center gap-3 pt-20 text-center">
          <Logo className="h-14 w-14" />
          <h1 className="text-xl">Ce lien n&apos;est plus actif</h1>
          <p className="text-muted">Demande un nouveau lien à ton responsable d&apos;expédition.</p>
        </div>
      </Screen>
    );
  if (!h.view) return <CodeScreen token={token} name={name} first={!hasPin} waiting={h.waiting} onOpen={h.open} />;
  return <Hours key={token} {...h} token={token} view={h.view} />;
}

const Screen = ({ children }: { children: React.ReactNode }) => <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">{children}</main>;

/* ---------------------------------------------------------------- code */

function CodeScreen({ token, name, first, waiting, onOpen }: { token: string; name: string; first: boolean; waiting: number; onOpen: (s: HelperState) => void }) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [choose, setChoose] = useState(first);

  const send = async (code: string) => {
    setBusy(true);
    try {
      const r = (await (await fetch(`/h/${token}/code`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: code }) })).json()) as CodeResult;
      if (r.ok) return onOpen(r.state);
      setError(r.error);
      setAgain(null);
    } catch {
      setError("Pas de réseau. Réessaie dans un instant.");
    } finally {
      setPin("");
      setBusy(false);
    }
  };
  const add = (c: string) => {
    if (busy || pin.length > 3) return;
    const v = pin + c;
    setError("");
    setPin(v);
    if (v.length < 4) return;
    if (!choose) return void send(v);
    if (again == null) {
      setAgain(v);
      setPin("");
    } else if (again === v) void send(v).then(() => setChoose(true));
    else {
      setAgain(null);
      setPin("");
      setError("Les deux codes sont différents. Recommence.");
    }
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => (/^\d$/.test(e.key) ? add(e.key) : e.key === "Backspace" && setPin((p) => p.slice(0, -1)));
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const key = "press grid h-16 place-items-center rounded-2xl border border-line bg-surface text-2xl font-medium active:bg-surface-2";
  return (
    <Screen>
      <div className="m-auto w-full max-w-72 py-8 text-center">
        <Logo className="mx-auto h-16 w-16" />
        <h1 className="mt-4 text-2xl">Bonjour {name}</h1>
        <p className="mt-1 text-muted">{!choose ? "Tape ton code à 4 chiffres" : again == null ? "Choisis un code à 4 chiffres. Il te sera demandé pour ouvrir tes heures." : "Tape ce code une deuxième fois"}</p>
        <div className="my-6 flex justify-center gap-4" role="status" aria-label={`${pin.length} chiffres sur 4`}>
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={cn("h-4 w-4 rounded-full border-2", i < pin.length ? "border-brand bg-brand" : "border-muted/60")} />
          ))}
        </div>
        <p role="alert" className={cn("mb-4 min-h-10 text-sm text-bad", !error && "invisible")}>
          {error || "."}
        </p>
        <div className="grid grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((c) => (
            <button key={c} type="button" className={key} onClick={() => add(c)}>
              {c}
            </button>
          ))}
          <span />
          <button type="button" className={key} onClick={() => add("0")}>
            0
          </button>
          <button type="button" className={key} onClick={() => setPin((p) => p.slice(0, -1))} aria-label="Effacer le dernier chiffre">
            <Delete className="h-6 w-6" />
          </button>
        </div>
        {!choose && <p className="mt-6 text-sm text-muted">Code oublié ? Demande à ton responsable de le réinitialiser.</p>}
        {waiting > 0 && <p className="mt-3 text-sm text-muted">Tes dernières heures sont gardées sur ce téléphone. Elles partiront après le code.</p>}
      </div>
    </Screen>
  );
}

/* ---------------------------------------------------------------- heures */

type Mode = { k: "day" } | { k: "week" } | { k: "edit"; date: string; back: "day" | "week" } | { k: "pause" } | { k: "sign" };
type H = ReturnType<typeof useHours>;

function Hours({ view, now, push, waiting, token }: Pick<H, "now" | "push" | "waiting"> & { view: HelperState; token: string }) {
  const t = now == null ? null : paris(now);
  const [mode, setMode] = useState<Mode>({ k: "day" });
  const [week, setWeek] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  // des heures en cours de saisie : demander avant de quitter l'écran
  const dirty = useRef(false);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const guard = (f: () => void) => (dirty.current ? setLeave(() => f) : f());
  // ouverte depuis le rappel du vendredi : directement sur la semaine
  useEffect(() => {
    const open = () => {
      setWeek(null);
      setMode({ k: "week" });
    };
    if (new URLSearchParams(location.search).has("semaine")) {
      window.history.replaceState(null, "", location.pathname);
      open();
    }
    const onMsg = (e: MessageEvent) => typeof e.data?.open === "string" && open();
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, []);
  // un envoi normal prend moins d'une seconde : on ne prévient que si ça dure
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!waiting) return setStuck(false);
    const x = setTimeout(() => setStuck(true), navigator.onLine ? 3000 : 0);
    return () => clearTimeout(x);
  }, [waiting]);
  useEffect(() => {
    // accolades nécessaires : les navigateurs récents renvoient une promesse, que React prendrait pour un nettoyage
    void top.current?.scrollIntoView();
  }, [mode]);

  // l'heure du téléphone n'est connue qu'une fois la page ouverte
  if (!t) return <Screen>{null}</Screen>;
  const monday = week ?? mondayOf(t.date);
  const tab = mode.k === "week" || mode.k === "sign" || (mode.k === "edit" && mode.back === "week") ? "week" : "day";
  const asked = view.weeks.filter((w) => w.ask);
  const act = (e: Parameters<typeof push>[0], done: string) => {
    const err = push(e);
    if (err) toast.error(err, TOP);
    else toast.success(done, TOP);
    return !err;
  };
  const p = { view, t, act, setMode, setWeek, now: now! };

  return (
    <Screen>
      <div ref={top} />
      <header className="-mx-4 flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <Logo className="h-10 w-10" />
        <div className="min-w-0">
          <h1 className="text-lg leading-tight">{tab === "day" ? dayLong(t.date) : "Ma semaine"}</h1>
          <p className="truncate text-sm text-muted">{view.name}</p>
        </div>
        <span className="tabular ml-auto text-muted">{fmtDur(t.min)}</span>
      </header>
      <div className="flex-1 py-5">
        {stuck && (
          <p role="status" className="mb-4 flex items-start gap-2 rounded-xl bg-warn/14 px-3 py-2.5 text-sm">
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-warn" /> C&apos;est noté sur ton téléphone. L&apos;envoi se fera tout seul dès qu&apos;il y a du réseau.
          </p>
        )}
        {mode.k !== "edit" &&
          mode.k !== "sign" &&
          asked.map((w) => (
            <div key={w.monday} role="alert" className="mb-4 rounded-xl bg-bad/10 px-4 py-3">
              <p className="flex items-center gap-2 font-medium text-bad">
                <CircleAlert className="h-4 w-4 shrink-0" /> Correction demandée
              </p>
              <p className="mt-1 break-words">{w.ask}</p>
              <p className="mt-1 text-sm text-muted">
                {w.ask_by ? `${w.ask_by}, semaine ` : "Semaine "}
                {weekLabel(w.monday)}
              </p>
              {!(tab === "week" && monday === w.monday) && (
                <Button
                  variant="outline"
                  className="press mt-3 h-11"
                  onClick={() => {
                    setWeek(w.monday);
                    setMode({ k: "week" });
                  }}
                >
                  Ouvrir cette semaine
                </Button>
              )}
            </div>
          ))}
        {mode.k === "edit" ? (
          <Edit {...p} dirty={dirty} guard={guard} date={mode.date} back={() => setMode({ k: mode.back })} />
        ) : mode.k === "sign" ? (
          <Sign {...p} monday={monday} />
        ) : mode.k === "week" ? (
          <Week {...p} monday={monday} />
        ) : (
          <Today {...p} pause={mode.k === "pause"} />
        )}
        {(mode.k === "day" || mode.k === "week") && <Reminder token={token} />}
      </div>
      <Dialog
        open={!!leave}
        onClose={() => setLeave(null)}
        title="Abandonner la saisie ?"
        footer={
          <>
            <Button variant="outline" className="press h-11" onClick={() => setLeave(null)}>
              Continuer la saisie
            </Button>
            <Button
              variant="danger"
              className="press h-11"
              onClick={() => {
                leave?.();
                setLeave(null);
              }}
            >
              Abandonner
            </Button>
          </>
        }
      >
        <p>Les heures que tu viens de taper ne sont pas enregistrées.</p>
      </Dialog>
      <nav className="bottom-bar sticky bottom-0 -mx-4 grid grid-cols-2 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        {(
          [
            ["day", "Aujourd'hui", Clock],
            ["week", "Ma semaine", CalendarDays],
          ] as const
        ).map(([k, l, Icon]) => (
          <button
            key={k}
            type="button"
            aria-current={tab === k ? "page" : undefined}
            onClick={() =>
              guard(() => {
                setWeek(null);
                setMode({ k });
              })
            }
            className={cn("press grid h-16 place-items-center content-center gap-1 text-[13px] font-medium", tab === k ? "text-brand" : "text-muted")}
          >
            <Icon className="h-5 w-5" /> {l}
          </button>
        ))}
      </nav>
    </Screen>
  );
}

interface P {
  view: HelperState;
  t: { date: string; min: number };
  now: number;
  act: (e: Parameters<H["push"]>[0], done: string) => boolean;
  setMode: (m: Mode) => void;
  setWeek: (m: string | null) => void;
}

/** Chauffeur, camion et tournée, repris de la dernière journée */
function useTrip(view: HelperState, from?: Trip, error?: string) {
  const last = from ?? view.days.at(-1);
  const known = !last || view.drivers.includes(last.driver);
  const [driver, setDriver] = useState(known ? (last?.driver ?? "") : OTHER);
  const [other, setOther] = useState(known ? "" : last!.driver);
  const [truck, setTruck] = useState(last?.truck ?? "");
  const [tour, setTour] = useState(last?.tour ?? "");
  const trucks = truck && !view.trucks.includes(truck) ? [truck, ...view.trucks] : view.trucks;
  const value: Trip = { driver: (driver === OTHER ? other : driver).trim(), truck: truck || null, tour: tour.trim() || null };
  const fields = (
    <>
      <Field label="Chauffeur" error={driver !== OTHER && error}>
        <Select className={F} name="driver" aria-invalid={(driver !== OTHER && !!error) || undefined} value={driver} onChange={(e) => setDriver(e.target.value)} placeholder="Choisir le chauffeur" options={[...view.drivers, [OTHER, "Autre chauffeur"]]} />
      </Field>
      {driver === OTHER && (
        <Field label="Nom du chauffeur" error={error}>
          <Input className={F} name="other" aria-invalid={!!error || undefined} value={other} maxLength={80} onChange={(e) => setOther(e.target.value)} />
        </Field>
      )}
      <Field label="Camion">
        <Select className={F} name="truck" value={truck} onChange={(e) => setTruck(e.target.value)} placeholder="Je ne sais pas" options={trucks} />
      </Field>
      <Field label="N° de tournée (facultatif)">
        <Input className={F} name="tour" value={tour} maxLength={20} onChange={(e) => setTour(e.target.value)} />
      </Field>
    </>
  );
  return { value, fields, field: driver === OTHER ? "other" : "driver" };
}

const Line = ({ l, children }: { l: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 py-1.5">
    <dt className="text-muted">{l}</dt>
    <dd className="text-right font-medium break-words">{children}</dd>
  </div>
);
const pauseText = (n: number) => (n ? (n < 60 ? `${n} min` : fmtDur(n)) : "aucune");

function Summary({ d, now, children }: { d: HelperDay; now: number; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      {children}
      <p className="tabular mt-3 text-5xl leading-none font-medium tracking-tight">{fmtDur(workOf(d, now))}</p>
      <p className="mt-1.5 text-muted">de travail{d.end_min == null ? " pour l'instant" : ""}, pauses déduites</p>
      <dl className="mt-4 border-t border-line pt-3">
        <Line l="Prise en charge">
          <span className="tabular">{fmtDur(d.start_min)}</span>
        </Line>
        {d.end_min != null && (
          <Line l="Fin de tournée">
            <span className="tabular">{fmtDur(d.end_min)}</span>
          </Line>
        )}
        <Line l="Pause">{pauseText(d.pause_min)}</Line>
        <Line l="Chauffeur">{d.driver}</Line>
        {d.truck && <Line l="Camion">{d.truck}</Line>}
        {d.tour && <Line l="Tournée">{d.tour}</Line>}
      </dl>
    </Card>
  );
}

function Today({ pause, ...p }: P & { pause: boolean }) {
  const { view, t, act, setMode } = p;
  const d = view.days.find((x) => x.date === t.date);
  const forgot = view.days.filter((x) => x.date < t.date && x.end_min == null);
  const locked = !!view.weeks.find((w) => w.monday === mondayOf(t.date))?.validated_at;
  if (pause && d && d.end_min == null) return <AskPause {...p} d={d} />;
  return (
    <div className="grid gap-4">
      {forgot.map((x) => (
        <div key={x.date} className="rounded-xl bg-warn/14 px-4 py-3">
          <p className="font-medium">{dayLong(x.date)} n&apos;est pas terminé</p>
          <p className="mt-0.5 text-sm text-muted">Tu as commencé à {fmtDur(x.start_min)}, sans noter la fin.</p>
          <Button variant="outline" className="press mt-3 h-11" onClick={() => setMode({ k: "edit", date: x.date, back: "day" })}>
            Indiquer l&apos;heure de fin
          </Button>
        </div>
      ))}
      {!d ? (
        <Start {...p} />
      ) : d.end_min != null ? (
        <>
          <Summary d={d} now={t.min}>
            <Badge tone="ok" className="text-sm">
              <CircleCheck className="h-4 w-4" /> Journée terminée
            </Badge>
          </Summary>
          {!locked && (
            <Button variant="outline" className={MID} onClick={() => setMode({ k: "edit", date: t.date, back: "day" })}>
              <Pencil className="h-4 w-4" /> Corriger mes heures
            </Button>
          )}
        </>
      ) : (
        <>
          <Summary d={d} now={t.min}>
            {d.pause_from != null ? (
              <Badge tone="warn" className="text-sm">
                <Coffee className="h-4 w-4" /> En pause depuis {fmtDur(d.pause_from)}
              </Badge>
            ) : (
              <Badge tone="ok" dot className="text-sm">
                En tournée
              </Badge>
            )}
          </Summary>
          {d.pause_from != null ? (
            <Button className={BIG} onClick={() => act({ kind: "resume", date: t.date }, "Pause terminée")}>
              <Play className="h-5 w-5" /> Je reprends
            </Button>
          ) : (
            <Button variant="outline" className={BIG} onClick={() => act({ kind: "pause", date: t.date }, "Bonne pause")}>
              <Coffee className="h-5 w-5" /> Je prends ma pause
            </Button>
          )}
          <Button
            variant={d.pause_from != null ? "outline" : "primary"}
            className={BIG}
            onClick={() => {
              const real = d.pause_min + (d.pause_from != null ? t.min - d.pause_from : 0);
              if (real === 0 && t.min - d.start_min >= view.rule.pauseFrom) setMode({ k: "pause" });
              else act({ kind: "end", date: t.date }, "Journée terminée, merci");
            }}
          >
            <Square className="h-5 w-5" /> J&apos;ai fini
          </Button>
        </>
      )}
    </div>
  );
}

function Start({ view, t, act, setMode }: P) {
  const trip = useTrip(view);
  return (
    <div className="grid gap-4">
      <p>Vérifie avec qui tu tournes, puis touche « Je commence » quand le chauffeur te récupère.</p>
      {trip.fields}
      <Button className={BIG} onClick={() => (trip.value.driver ? act({ kind: "start", date: t.date, ...trip.value }, `C'est noté : ${fmtDur(t.min)}`) : toast.error("Indique ton chauffeur.", TOP))}>
        <Play className="h-5 w-5" /> Je commence
      </Button>
      <Button variant="ghost" className={cn(MID, "text-brand")} onClick={() => setMode({ k: "edit", date: t.date, back: "day" })}>
        J&apos;ai oublié, je saisis mes heures
      </Button>
    </div>
  );
}

function AskPause({ view, t, act, setMode, d }: P & { d: HelperDay }) {
  const [n, setN] = useState(String(view.rule.pauseShort));
  const end = (m?: number) => act({ kind: "end", date: t.date, ...(m ? { pause: m } : {}) }, "Journée terminée, merci") && setMode({ k: "day" });
  return (
    <div className="grid gap-4">
      <h2 className="text-xl">As-tu pris une pause ?</h2>
      <p>Ta journée dure {fmtDur(t.min - d.start_min)} et aucune pause n&apos;est notée.</p>
      <Field label="Durée de la pause">
        <Select className={F} name="pause" value={n} onChange={(e) => setN(e.target.value)} options={PAUSES.slice(1)} />
      </Field>
      <Button className={BIG} onClick={() => end(Number(n))}>
        Oui, j&apos;ai pris cette pause
      </Button>
      <Button variant="outline" className={MID} onClick={() => end()}>
        Non, pas de pause
      </Button>
      <Button variant="ghost" className={cn(MID, "text-brand")} onClick={() => setMode({ k: "day" })}>
        Retour, je n&apos;ai pas fini
      </Button>
    </div>
  );
}

const PAUSES: [string, string][] = [["0", "Aucune"], ...[15, 20, 30, 45, 60, 90].map((n): [string, string] => [String(n), n < 60 ? `${n} minutes` : n === 60 ? "1 heure" : "1 heure 30"])];
const toInput = (n: number | null | undefined) => (n == null ? "" : `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`);
const fromInput = (s: string) => (/^\d{2}:\d{2}/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)) : null);

function Edit({ view, act, now, date, back, dirty, guard }: P & { date: string; back: () => void; dirty: React.RefObject<boolean>; guard: (f: () => void) => void }) {
  const d = view.days.find((x) => x.date === date);
  const [error, setError] = useState<{ f: string; t: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const trip = useTrip(view, d, error?.f === "driver" || error?.f === "other" ? error.t : undefined);
  const [a, setA] = useState(toInput(d?.start_min));
  const [b, setB] = useState(toInput(d?.end_min));
  const [n, setN] = useState(String(d?.pause_min ?? 0));
  const now_ = JSON.stringify([a, b, n, trip.value]);
  const [first] = useState(now_);
  const changed = now_ !== first;
  useEffect(() => {
    dirty.current = changed;
    if (!changed) return;
    const k = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", k);
    return () => {
      dirty.current = false;
      window.removeEventListener("beforeunload", k);
    };
  }, [changed, dirty]);
  /** Message sous le champ concerné, qui reçoit le focus */
  const refuse = (f: string, t: string) => {
    setError({ f, t });
    (form.current?.elements.namedItem(f) as HTMLElement | null)?.focus();
  };
  const pauses = PAUSES.some(([v]) => v === n) ? PAUSES : [...PAUSES, [n, `${n} minutes`] as [string, string]].sort((x, y) => Number(x[0]) - Number(y[0]));
  const save = () => {
    const start_min = fromInput(a), end_min = fromInput(b);
    if (start_min == null || end_min == null) return refuse(start_min == null ? "start" : "end", "Indique les deux heures.");
    if (!trip.value.driver) return refuse(trip.field, "Indique ton chauffeur.");
    const h = { start_min, end_min, pause_min: Number(n) };
    const err = checkHours(h, date, now);
    if (err) return refuse(badField(h), err);
    if (act({ kind: "save", date, ...trip.value, ...h }, "Heures enregistrées")) back();
  };
  return (
    <form
      ref={form}
      noValidate
      className="grid gap-4"
      onChange={() => setError(null)}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h2 className="text-xl">{dayLong(date)}</h2>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Prise en charge" error={error?.f === "start" && error.t}>
          <Input aria-invalid={error?.f === "start" || undefined} className={cn(F, "tabular")} type="time" name="start" value={a} onChange={(e) => setA(e.target.value)} />
        </Field>
        <Field label="Fin de tournée" error={error?.f === "end" && error.t}>
          <Input aria-invalid={error?.f === "end" || undefined} className={cn(F, "tabular")} type="time" name="end" value={b} onChange={(e) => setB(e.target.value)} />
        </Field>
      </div>
      <Field label="Pause" error={error?.f === "pause" && error.t}>
        <Select aria-invalid={error?.f === "pause" || undefined} className={F} name="pause" value={n} onChange={(e) => setN(e.target.value)} options={pauses} />
      </Field>
      {trip.fields}
      <p className="text-sm text-muted">Ton responsable verra que ces heures ont été saisies ou corrigées à la main.</p>
      <Button type="submit" className={BIG}>
        Enregistrer
      </Button>
      <Button type="button" variant="ghost" className={cn(MID, "text-brand")} onClick={() => guard(back)}>
        Annuler
      </Button>
    </form>
  );
}

function Week({ view, t, setMode, setWeek, monday }: P & { monday: string }) {
  const current = mondayOf(t.date);
  const w = view.weeks.find((x) => x.monday === monday);
  const days = view.days.filter((d) => mondayOf(d.date) === monday);
  const all = Array.from({ length: 7 }, (_, i) => shift(monday, i));
  // samedi et dimanche : seulement s'ils sont travaillés, ou si c'est aujourd'hui
  const shown = all.filter((x, i) => i < 5 || x === t.date || days.some((d) => d.date === x));
  const extra = all.filter((x) => !shown.includes(x) && x <= t.date);
  const total = weekTotal(days);
  const locked = !!w?.validated_at || monday < SIGN_FROM;
  const nav = "press grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-surface disabled:opacity-40";
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <button type="button" className={nav} aria-label="Semaine précédente" disabled={monday <= shift(current, -28)} onClick={() => setWeek(shift(monday, -7))}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <p className="flex-1 text-center text-sm">{cap(weekLabel(monday))}</p>
        <button type="button" className={nav} aria-label="Semaine suivante" disabled={monday >= current} onClick={() => setWeek(shift(monday, 7))}>
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      <div className="text-center">
        <p className="tabular text-5xl leading-none font-medium tracking-tight">{fmtDur(days.reduce((n, d) => n + workOf(d, d.date === t.date ? t.min : undefined), 0))}</p>
        <p className="mt-1.5 text-muted">de travail cette semaine</p>
      </div>
      {locked ? (
        <p className="rounded-xl bg-ok/12 px-4 py-3">Ta semaine est validée. Elle ne peut plus être modifiée.</p>
      ) : (
        w?.signed_at && <p className="rounded-xl bg-ok/12 px-4 py-3">Semaine signée. Si tu la corriges, il faudra signer à nouveau.</p>
      )}
      <Card className="divide-y divide-line overflow-hidden">
        {shown.map((x) => {
          const d = days.find((y) => y.date === x);
          const live = !!d && d.end_min == null && x === t.date;
          const off = locked || x > t.date || live;
          return (
            <button key={x} type="button" disabled={off} onClick={() => setMode({ k: "edit", date: x, back: "week" })} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {dayName(x)} {Number(x.slice(8))}
                </span>
                <span className="block text-sm text-muted">
                  {!d ? (x > t.date ? "À venir" : "Rien de noté") : live ? `En cours depuis ${fmtDur(d.start_min)}` : d.end_min == null ? "Fin à indiquer" : `${fmtDur(d.start_min)} à ${fmtDur(d.end_min)}, ${d.pause_min ? `pause ${pauseText(d.pause_min)}` : "sans pause"}`}
                </span>
                {d?.fixes.map((f, i) => (
                  <span key={i} className="block text-sm text-warn">
                    {fixText(f)}
                  </span>
                ))}
                {d && (d.end_min == null ? !live : flagsOf(d, view.rule).length > 0) && (
                  <Badge tone="warn" className="mt-1">
                    {d.end_min == null ? "À terminer" : flagsOf(d, view.rule).join(", ")}
                  </Badge>
                )}
              </span>
              <span className="tabular font-medium">{d && (live || d.end_min != null) ? fmtDur(workOf(d, t.min)) : "–"}</span>
              {!off && <ChevronRight className="h-4 w-4 shrink-0 text-muted" />}
            </button>
          );
        })}
      </Card>
      {!locked && (
        <>
          {extra.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {extra.map((x) => (
                <Button key={x} variant="outline" className="press h-11" onClick={() => setMode({ k: "edit", date: x, back: "week" })}>
                  Ajouter le {dayName(x).toLowerCase()}
                </Button>
              ))}
            </div>
          )}
          {!w?.signed_at && days.length > 0 && (
            <>
              <Button className={BIG} disabled={total == null} onClick={() => setMode({ k: "sign" })}>
                Signer ma semaine
              </Button>
              <p className="text-sm text-muted">{total == null ? "Tu pourras signer quand toutes tes journées seront terminées." : "Signe quand tu as fait ta dernière journée de la semaine."}</p>
            </>
          )}
          <p className="text-sm text-muted">Touche une journée pour la remplir ou la corriger.</p>
        </>
      )}
    </div>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Sign({ view, act, setMode, monday }: P & { monday: string }) {
  const pad = useRef<PadHandle>(null);
  const days = view.days.filter((d) => mondayOf(d.date) === monday);
  const total = weekTotal(days);
  if (total == null) return null;
  return (
    <div className="grid gap-4">
      <h2 className="text-xl">Signer ma semaine</h2>
      <p>
        J&apos;atteste avoir été présent(e) sur les tournées de la semaine {weekLabel(monday)}, aux dates et horaires indiqués : <b className="tabular font-medium">{fmtDur(total)}</b> au total, sur {days.length} jour{days.length > 1 ? "s" : ""}.
      </p>
      <SignaturePad ref={pad} />
      <Button
        className={BIG}
        onClick={() => {
          const signature = pad.current?.png();
          if (!signature) return void toast.error("Signe d'abord dans le cadre.", TOP);
          if (act({ kind: "sign", date: monday, total, signature }, "Semaine signée, merci")) setMode({ k: "week" });
        }}
      >
        Signer et envoyer
      </Button>
      <Button variant="outline" className={MID} onClick={() => pad.current?.clear()}>
        Effacer la signature
      </Button>
      <Button variant="ghost" className={cn(MID, "text-brand")} onClick={() => setMode({ k: "week" })}>
        Retour à ma semaine
      </Button>
    </div>
  );
}
