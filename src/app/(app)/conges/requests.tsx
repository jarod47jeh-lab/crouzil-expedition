"use client";
import { Check, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PANEL, PanelHead } from "@/components/ui/panel";
import { decideLeave } from "@/lib/actions/crud";
import { absencesOn, requestDays } from "@/lib/domain/conges";
import { LEAVE_COLOR, LEAVE_LABEL, LEAVE_STATUS, LEAVE_TYPES, TEAMS, teamMax } from "@/lib/domain/constants";
import { addDays, fmtDate, isWorkDay, iso, parse } from "@/lib/domain/dates";
import type { LeaveRequest, LeaveType } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import type { Props } from "./view";

export const Motif = ({ type }: { type: LeaveType }) => (
  <span className="inline-flex items-center gap-2">
    <i aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: LEAVE_COLOR[type] }} />
    {LEAVE_LABEL[type]}
  </span>
);

export function RequestsTab({ year, employees, leaves, marks, settings, onEdit }: Props & { onEdit: (r: LeaveRequest) => void }) {
  const router = useRouter();
  const canEdit = usePerms().write("conges");
  const [busy, start] = useTransition();
  const who = (id: string) => employees.find((e) => e.id === id);
  const name = (id: string) => who(id)?.name || "?";
  const decide = (r: LeaveRequest, s: "approved" | "rejected") =>
    start(async () => {
      const res = await decideLeave(r.id, s);
      if (!res.ok) return void toast.error(res.error);
      toast.success(s === "approved" ? `Demande de ${name(r.employee_id)} validée` : `Demande de ${name(r.employee_id)} refusée`, {
        action: { label: "Annuler", onClick: async () => { await decideLeave(r.id, "pending"); router.refresh(); } },
      });
      router.refresh();
    });
  const pending = leaves.filter((r) => r.status === "pending").sort((a, b) => a.start_date.localeCompare(b.start_date));
  /** Collègues du même service déjà absents pendant la demande, et le plus grand nombre le même jour si on valide */
  const clash = (r: LeaveRequest) => {
    const e = who(r.employee_id);
    // hors de la période lue par la page, on ne sait pas qui est absent
    if (!e || r.start_date < `${year - 1}-12-01` || r.end_date > `${year + 1}-12-31`) return null;
    const mates = new Set(employees.filter((x) => x.active && !x.freelance && x.team === e.team && x.id !== e.id).map((x) => x.id));
    const names = new Set<string>();
    let peak = 0;
    for (let d = parse(r.start_date), i = 0; iso(d) <= r.end_date && i < 400; d = addDays(d, 1), i++) {
      if (!isWorkDay(d)) continue;
      const a = absencesOn(d, leaves, marks).filter((x) => mates.has(x.employee_id));
      a.forEach((x) => names.add(name(x.employee_id)));
      peak = Math.max(peak, a.length + 1);
    }
    const max = teamMax(e.team, settings);
    return { names: [...names], peak, max, over: max != null && peak > max, team: TEAMS[e.team] };
  };

  return (
    <div className="grid gap-3.5">
      <section className={PANEL}>
        <PanelHead title={pending.length ? "À valider" : "Tout est décidé"} note={pending.length ? `${plural(pending.length, "demande")} en attente` : "Aucune demande n'attend de réponse."} />
        {pending.length > 0 && (
          <ul className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
            {pending.map((r) => {
              const e = who(r.employee_id);
              const c = clash(r);
              return (
                <li key={r.id} className="tile flex flex-col p-4">
                  <div className="flex items-start gap-3">
                    {e && <Avatar e={e} size={42} />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{name(r.employee_id)}</p>
                      <p className="text-[13px] text-muted">
                        <Motif type={r.type} />
                      </p>
                    </div>
                    <p className="tabular text-right text-2xl leading-none font-semibold">
                      {requestDays(r)}
                      <span className="mt-1 block text-xs font-medium text-muted">{requestDays(r) > 1 ? "jours" : "jour"}</span>
                    </p>
                  </div>
                  <p className="tabular mt-3 text-sm font-medium">{r.start_date === r.end_date ? `Le ${fmtDate(r.start_date)}` : `Du ${fmtDate(r.start_date)} au ${fmtDate(r.end_date)}`}</p>
                  {r.comment && <p className="mt-1 text-sm break-words text-muted">{r.comment}</p>}
                  {c && (
                    <p className={cn("mt-1 text-[13px]", c.over ? "font-semibold text-bad" : "text-muted")}>
                      {c.names.length ? `Déjà absents : ${c.names.join(", ")}` : `Personne d'autre d'absent, ${c.team}`}
                      {c.over && `. Jusqu'à ${c.peak} absents le même jour, seuil ${c.max}`}
                    </p>
                  )}
                  {canEdit && (
                    <div className="mt-auto flex items-center gap-2 pt-4">
                      <Button size="sm" disabled={busy} onClick={() => decide(r, "approved")}>
                        <Check className="h-3.5 w-3.5" /> Valider
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "rejected")}>
                        <X className="h-3.5 w-3.5" /> Refuser
                      </Button>
                      <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onEdit(r)}>
                        <Pencil className="h-3.5 w-3.5" /> Modifier
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <DataTable
        rows={leaves}
        table="leave_requests"
        exportName="demandes-conges"
        onEdit={onEdit}
        searchText={(r) => `${name(r.employee_id)} ${LEAVE_LABEL[r.type]} ${r.comment || ""}`}
        initialSort={{ key: "start", dir: "desc" }}
        filters={[
          { key: "status", label: "Statut", options: Object.entries(LEAVE_STATUS).map(([k, v]) => [k, v.label]), value: (r) => r.status },
          { key: "type", label: "Motif", options: LEAVE_TYPES.map((t) => [t.k, t.label]), value: (r) => r.type },
          { key: "emp", label: "Collaborateur", options: employees.filter((e) => !e.freelance).map((e) => [e.id, e.name]), value: (r) => r.employee_id },
        ]}
        columns={[
          { key: "who", header: "Collaborateur", sort: (r) => name(r.employee_id), cell: (r) => <Person e={who(r.employee_id)} /> },
          { key: "type", header: "Motif", sort: (r) => LEAVE_LABEL[r.type], cell: (r) => <Motif type={r.type} /> },
          { key: "start", header: "Du", sort: (r) => r.start_date, exportValue: (r) => fmtDate(r.start_date), cell: (r) => <span className="tabular">{fmtDate(r.start_date)}</span> },
          { key: "end", header: "Au", sort: (r) => r.end_date, exportValue: (r) => fmtDate(r.end_date), cell: (r) => <span className="tabular">{fmtDate(r.end_date)}</span> },
          { key: "days", header: "Jours", className: "text-right", sort: (r) => requestDays(r), cell: (r) => <span className="tabular">{requestDays(r)}</span> },
          { key: "status", header: "Statut", sort: (r) => r.status, exportValue: (r) => LEAVE_STATUS[r.status].label, cell: (r) => <Badge tone={LEAVE_STATUS[r.status].tone} dot>{LEAVE_STATUS[r.status].label}</Badge> },
          { key: "comment", header: "Commentaire", hideOnMobile: true, exportValue: (r) => r.comment, cell: (r) => <span className="line-clamp-1 text-muted">{r.comment}</span> },
        ]}
      />
    </div>
  );
}

/** Visage et nom, dans une ligne de tableau */
export function Person({ e }: { e?: Parameters<typeof Avatar>[0]["e"] }) {
  if (!e) return <b className="font-semibold">?</b>;
  return (
    <span className="flex items-center gap-2.5 font-semibold whitespace-nowrap">
      <Avatar e={e} size={28} />
      {e.name}
    </span>
  );
}
