/** Panneau de verre du nouveau style, et ses éléments */
export const PANEL = "glass min-w-0 p-4 sm:p-5";
/** Bouton rond dans une barre de verre */
export const ROUND = "press grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-(--track)";

export function PanelHead({ title, note, children }: { title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-[17px] leading-tight">{title}</h2>
        {note && <p className="mt-1 text-[13px] text-muted">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** Barre de niveau, avec un repère éventuel. Dessin seul : le chiffre est écrit à côté. */
export function Level({ value, max, mark, color = "var(--s1)", className = "h-2" }: { value: number; max: number; mark?: number; color?: string; className?: string }) {
  const pc = (v: number) => `${Math.max(0, Math.min(100, (v / (max || 1)) * 100))}%`;
  return (
    <span aria-hidden className={`relative block rounded-full bg-(--track) ${className}`}>
      <i className="block h-full rounded-full" style={{ width: pc(value), background: color }} />
      {mark != null && <i className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: pc(mark) }} />}
    </span>
  );
}
