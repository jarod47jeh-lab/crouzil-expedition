"use client";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/** Fenêtres ouvertes, la dernière au-dessus : elle seule reçoit Échap et garde le focus */
const stack: symbol[] = [];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const Close = createContext<() => void>(() => {});
/** Bouton « Annuler » du bas : prévient lui aussi avant de perdre une saisie */
export const DialogCancel = ({ children = "Annuler" }: { children?: React.ReactNode }) => {
  const close = useContext(Close);
  return (
    <Button type="button" variant="ghost" onClick={close}>
      {children}
    </Button>
  );
};

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
  dirty = false,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  /** Une saisie serait perdue : demander avant de fermer */
  dirty?: boolean;
}) {
  const title_ = useId();
  const panel = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const shown = useRef(false);
  const [asking, setAsking] = useState(false);
  // noté avant l'affichage : un champ en autoFocus prend le focus avant les effets
  if (open && !shown.current && typeof document !== "undefined") origin.current = document.activeElement as HTMLElement | null;
  const close = () => (dirty ? setAsking(true) : onClose());
  const escape = useRef(close);
  useEffect(() => {
    escape.current = asking ? () => setAsking(false) : close;
  });

  useEffect(() => {
    if (!open) return;
    shown.current = true;
    setAsking(false);
    const me = Symbol();
    stack.push(me);
    const box = panel.current;
    if (box) box.inert = false;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === "Escape") return escape.current();
      if (e.key !== "Tab" || !panel.current) return;
      const list = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length);
      const at = document.activeElement;
      const inside = panel.current.contains(at) && at !== panel.current;
      const edge = e.shiftKey ? list[0] : list[list.length - 1];
      if (inside && at !== edge) return;
      if (!inside && !e.shiftKey && at === panel.current) return;
      e.preventDefault();
      (e.shiftKey ? list[list.length - 1] : list[0])?.focus();
    };
    document.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      shown.current = false;
      // pendant l'animation de fermeture, la fenêtre ne reçoit plus le clavier
      if (box) box.inert = true;
      stack.splice(stack.indexOf(me), 1);
      document.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
      if (origin.current?.isConnected) origin.current.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (!open || !dirty) return;
    const k = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", k);
    return () => window.removeEventListener("beforeunload", k);
  }, [open, dirty]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
          />
          <motion.div
            ref={panel}
            tabIndex={-1}
            style={{ outline: "none" }}
            role="dialog"
            aria-labelledby={title_}
            aria-modal="true"
            className={cn(
              "relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-pop sm:rounded-2xl",
              wide ? "sm:max-w-3xl" : "sm:max-w-xl",
            )}
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
              <div>
                <h2 id={title_} className="text-lg font-medium">{title}</h2>
                {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
              </div>
              <button type="button" onClick={close} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface-2" aria-label="Fermer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
            {asking ? (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-warn/10 px-6 py-3">
                <p role="alert" className="mr-auto text-sm font-medium">
                  Abandonner ce qui est saisi ?
                </p>
                <Button type="button" variant="outline" autoFocus onClick={() => (setAsking(false), panel.current?.focus())}>
                  Continuer la saisie
                </Button>
                <Button type="button" variant="danger" onClick={onClose}>
                  Abandonner
                </Button>
              </div>
            ) : (
              footer && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-surface-2/50 px-6 py-3">
                  <Close.Provider value={close}>{footer}</Close.Provider>
                </div>
              )
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
