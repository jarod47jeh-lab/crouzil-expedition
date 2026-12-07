"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Plus, UserPlus, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { usePerms } from "@/components/app/perms-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { EntityForm, useEditor } from "@/components/ui/entity-form";
import { patchRows, type ResponsibleInput } from "@/lib/actions/crud";
import { fmtDate } from "@/lib/domain/dates";
import { PERSON_ROLES, RESP_ROLE_KEYS, RESP_ROLES, peopleRanking, roleOfOrigin } from "@/lib/domain/errors";
import type { DeliveryError, Employee, ErrorPerson, ErrorResponsible, RespRole } from "@/lib/types";
import { cn, plural } from "@/lib/utils";

export type RespDraft = ResponsibleInput & { role: RespRole };

/** Pastilles « Nom · rôle » d'une erreur */
export function RespChips({ list, className }: { list: Pick<ErrorResponsible, "name" | "role" | "employee_id">[]; className?: string }) {
  if (!list.length) return <span className="text-muted">Non renseigné</span>;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {list.map((r, i) => (
        <span key={i} className="inline-flex items-center gap-1.5 rounded-md border border-line px-1.5 py-0.5 text-xs whitespace-nowrap">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: RESP_ROLES[r.role].color }} />
          {r.employee_id ? (
            <Link href={`/equipe/${r.employee_id}`} className="hover:text-brand">
              {r.name}
            </Link>
          ) : (
            r.name
          )}
          <span className="text-muted">{RESP_ROLES[r.role].label}</span>
        </span>
      ))}
    </span>
  );
}

/** Saisie des responsables d'une erreur : une ligne par personne, avec son rôle dans l'erreur */
export function ResponsiblesEditor({ value, onChange, employees, people, origin }: { value: RespDraft[]; onChange: (v: RespDraft[]) => void; employees: Employee[]; people: ErrorPerson[]; origin?: string | null }) {
  const set = (i: number, p: Partial<RespDraft>) => onChange(value.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const options = (role: RespRole): [string, string][] => {
    if (role === "preparateur" || role === "chauffeur") {
      const team = role === "preparateur" ? "prep" : "chauf";
      const own = employees.filter((e) => e.team === team && e.active);
      const others = employees.filter((e) => e.team !== team && e.active);
      return [...own, ...others].map((e) => [`e:${e.id}`, e.name]);
    }
    return people.filter((p) => p.role === role && p.active).map((p) => [`p:${p.id}`, p.name]);
  };
  const add = () => onChange([...value, { role: value.length ? "autre" : roleOfOrigin(origin), employee_id: null, person_id: null, name: "" }]);
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-ink/85">Personnes responsables</span>
        <Button type="button" size="sm" variant="outline" onClick={add}>
          <UserPlus className="h-4 w-4" /> Ajouter une personne
        </Button>
      </div>
      {!value.length && <p className="rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted">Aucune personne. Ajoutez le préparateur, le télévendeur, le commercial ou toute autre personne en cause.</p>}
      {value.map((r, i) => {
        const opts = options(r.role);
        const sel = r.employee_id ? `e:${r.employee_id}` : r.person_id ? `p:${r.person_id}` : r.name ? "libre" : "";
        return (
          <div key={i} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] items-start gap-2 rounded-lg border border-line p-2">
            <select className="field pr-8" aria-label="Rôle dans l'erreur" value={r.role} onChange={(e) => set(i, { role: e.target.value as RespRole, employee_id: null, person_id: null, name: "" })}>
              {RESP_ROLE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {RESP_ROLES[k].label}
                </option>
              ))}
            </select>
            <div className="grid gap-2">
              <select
                className="field pr-8"
                aria-label="Personne"
                value={sel}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "libre" || v === "") return set(i, { employee_id: null, person_id: null, name: v === "libre" ? r.name : "" });
                  const label = opts.find(([k]) => k === v)?.[1] || "";
                  set(i, v.startsWith("e:") ? { employee_id: v.slice(2), person_id: null, name: label } : { person_id: v.slice(2), employee_id: null, name: label });
                }}
              >
                <option value="">Choisir</option>
                {opts.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
                <option value="libre">Autre nom, à saisir</option>
              </select>
              {sel === "libre" || (!r.employee_id && !r.person_id && r.name) ? (
                <input
                  className="field"
                  placeholder={r.role === "client" ? "Nom du client ou du contact" : "Nom et prénom"}
                  value={r.name}
                  onChange={(e) => set(i, { name: e.target.value, employee_id: null, person_id: null })}
                  autoFocus
                />
              ) : null}
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Retirer cette personne">
              <X className="h-4 w-4" />
            </Button>
          </div>
        );
      })}
      <p className="text-xs text-muted">Un nouveau télévendeur ou commercial saisi ici rejoint le répertoire des intervenants.</p>
    </div>
  );
}

// ---------------------------------------------------------------------
/** Onglet « Personnes » : toutes les personnes ayant commis une erreur, tous rôles confondus, et le répertoire des intervenants */
export function PeopleTab({ errors, resp, people, inPeriod, label }: { errors: DeliveryError[]; resp: ErrorResponsible[]; people: ErrorPerson[]; inPeriod: (d: string) => boolean; label: string }) {
  const [role, setRole] = useState<RespRole | "">("");
  const rows = useMemo(() => errors.filter((e) => inPeriod(e.date)), [errors, inPeriod]);
  const ranking = useMemo(() => peopleRanking(rows, resp), [rows, resp]);
  const shown = role ? ranking.filter((p) => p.roles.includes(role)) : ranking;
  const withResp = new Set(resp.filter((r) => rows.some((e) => e.id === r.error_id)).map((r) => r.error_id));
  const missing = rows.filter((e) => !withResp.has(e.id)).length;
  const byRole = RESP_ROLE_KEYS.map((k) => ({ k, n: ranking.filter((p) => p.roles.includes(k)).length })).filter((x) => x.n);
  const max = shown[0]?.errors || 1;

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader
          title={`Personnes ayant commis une erreur, ${label}`}
          subtitle={`${plural(ranking.length, "personne")} sur ${plural(rows.length, "erreur")}${missing ? ` · ${plural(missing, "erreur")} sans responsable renseigné` : ""}`}
        />
        <div className="flex flex-wrap gap-1.5 px-5 pb-4">
          <button type="button" onClick={() => setRole("")} aria-pressed={!role} className={cn("h-8 rounded-lg border px-3 text-sm", !role ? "border-ink/20 bg-surface-2 font-medium" : "border-line text-muted hover:text-ink")}>
            Tous les rôles
          </button>
          {byRole.map(({ k, n }) => (
            <button key={k} type="button" onClick={() => setRole(k)} aria-pressed={role === k} className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm", role === k ? "border-ink/20 bg-surface-2 font-medium" : "border-line text-muted hover:text-ink")}>
              <span className="h-2 w-2 rounded-full" style={{ background: RESP_ROLES[k].color }} />
              {RESP_ROLES[k].plural}
              <span className="tabular text-xs text-muted">{n}</span>
            </button>
          ))}
        </div>
        {shown.length ? (
          <ol className="grid px-5 pb-4">
            {shown.map((p, i) => {
              const types = Object.entries(p.byType).sort((a, b) => b[1] - a[1]);
              return (
                <li key={p.key} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-line py-2.5 first:border-t-0">
                  <span className="tabular text-sm text-muted">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {p.employeeId ? (
                        <Link href={`/equipe/${p.employeeId}`} className="font-medium hover:text-brand">
                          {p.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{p.name}</span>
                      )}
                      {p.roles.map((r) => (
                        <span key={r} className="inline-flex items-center gap-1 text-xs text-muted">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: RESP_ROLES[r].color }} />
                          {RESP_ROLES[r].label}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full" style={{ width: `${(p.errors / max) * 100}%`, background: RESP_ROLES[p.roles[0]].color }} />
                    </div>
                    <p className="mt-1 truncate text-xs text-muted">
                      {types.slice(0, 3).map(([t, n]) => `${t} ${n}`).join(" · ")}
                      {p.last && ` · dernière le ${fmtDate(p.last)}`}
                    </p>
                  </div>
                  <span className="tabular text-xl font-medium">{p.errors}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <Empty title="Aucune personne pour cette période">Renseignez les personnes responsables dans chaque erreur (bouton Modifier du détail).</Empty>
        )}
      </Card>
      <PeopleDirectory people={people} resp={resp} />
    </div>
  );
}

/** Répertoire des intervenants hors Collaborateurs : télévendeurs, commerciaux, Service Commande, clients, autres */
function PeopleDirectory({ people, resp }: { people: ErrorPerson[]; resp: ErrorResponsible[] }) {
  const router = useRouter();
  const canEdit = usePerms().write("erreurs");
  const ed = useEditor<ErrorPerson>();
  const [, start] = useTransition();
  const count = (id: string) => new Set(resp.filter((r) => r.person_id === id).map((r) => r.error_id)).size;
  const toggle = (p: ErrorPerson) =>
    start(async () => {
      const r = await patchRows("error_people", [p.id], { active: !p.active });
      if (!r.ok) return void toast.error(r.error);
      toast.success(p.active ? "Intervenant archivé" : "Intervenant réactivé");
      router.refresh();
    });
  return (
    <Card>
      <CardHeader
        title="Répertoire des intervenants"
        subtitle="Télévendeurs, commerciaux et autres personnes hors Collaborateurs : ils n'apparaissent ni au planning ni aux congés"
        actions={
          canEdit ? (
            <Button variant="outline" onClick={ed.create}>
              <Plus className="h-4 w-4" /> Ajouter
            </Button>
          ) : undefined
        }
      />
      <DataTable
        rows={people}
        onEdit={canEdit ? ed.edit : undefined}
        exportName="intervenants-erreurs"
        searchText={(p) => `${p.name} ${RESP_ROLES[p.role].label} ${p.note || ""}`}
        initialSort={{ key: "name", dir: "asc" }}
        empty="Aucun intervenant pour l'instant"
        filters={[{ key: "role", label: "Rôle", options: PERSON_ROLES.map((r) => [r, RESP_ROLES[r].label]), value: (p) => p.role }]}
        columns={[
          { key: "name", header: "Nom", sort: (p) => p.name, cell: (p) => <span className={cn("font-medium", !p.active && "text-muted line-through")}>{p.name}</span> },
          { key: "role", header: "Rôle", sort: (p) => RESP_ROLES[p.role].label, exportValue: (p) => RESP_ROLES[p.role].label, cell: (p) => <Badge tone="muted">{RESP_ROLES[p.role].label}</Badge> },
          { key: "n", header: "Erreurs", sort: (p) => count(p.id), exportValue: (p) => count(p.id), cell: (p) => <span className="tabular">{count(p.id)}</span> },
          { key: "note", header: "Note", hideOnMobile: true, cell: (p) => <span className="text-xs text-muted">{p.note}</span> },
          ...(canEdit
            ? [
                {
                  key: "act",
                  header: "",
                  cell: (p: ErrorPerson) => (
                    <span className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" onClick={() => toggle(p)} aria-label={p.active ? `Archiver ${p.name}` : `Réactiver ${p.name}`} title={p.active ? "Archiver" : "Réactiver"}>
                        {p.active ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />}
                      </Button>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
      <EntityForm
        open={ed.open}
        onClose={ed.close}
        title={ed.row ? "Modifier l'intervenant" : "Nouvel intervenant"}
        table="error_people"
        id={ed.row?.id}
        initial={ed.row ? { ...ed.row } : { role: "televendeur", active: true }}
        fields={[
          { name: "name", label: "Nom et prénom", required: true },
          { name: "role", label: "Rôle", type: "select", required: true, options: PERSON_ROLES.map((r) => [r, RESP_ROLES[r].label]) },
          { name: "note", label: "Note", type: "textarea", placeholder: "Secteur, service, téléphone…" },
        ]}
      />
    </Card>
  );
}
