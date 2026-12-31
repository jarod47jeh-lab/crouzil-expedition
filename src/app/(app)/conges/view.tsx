"use client";
import { CalendarCheck2, Plus } from "lucide-react";
import { CongesExportButton } from "@/components/app/export-buttons";
import { CanWrite } from "@/components/app/perms-context";
import { Button } from "@/components/ui/button";
import { useEditor, useOpenOnNew } from "@/components/ui/entity-form";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs } from "@/components/ui/tabs";
import type { DayMark, Employee, FreelanceCall, LeaveRequest, Settings } from "@/lib/types";
import { BalancesTab } from "./balances";
import { DayTab } from "./day";
import { LeaveForm } from "./leave-form";
import { PlanningTab } from "./planning";
import { RequestsTab } from "./requests";

export interface Props {
  tab: string;
  day: string;
  year: number;
  month: number;
  employees: Employee[];
  leaves: LeaveRequest[];
  marks: DayMark[];
  calls: FreelanceCall[];
  settings: Settings;
}

export function CongesView(p: Props) {
  const leave = useEditor<LeaveRequest>();
  useOpenOnNew(leave.create);
  const pending = p.leaves.filter((r) => r.status === "pending");
  const q = (o: Record<string, string | number>) => "/conges?" + new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();
  return (
    <>
      <PageHeader
        title="Présences et congés"
        icon={<CalendarCheck2 />}
        subtitle="Qui est là, planning, demandes et soldes"
        actions={
          <>
            <CongesExportButton year={p.year} month={p.month} employees={p.employees} leaves={p.leaves} marks={p.marks} calls={p.calls} settings={p.settings} />
            <CanWrite module="conges">
              <Button onClick={leave.create}>
                <Plus className="h-4 w-4" /> Nouvelle demande
              </Button>
            </CanWrite>
          </>
        }
      />
      <Tabs
        id="conges-tabs"
        active={p.tab}
        tabs={[
          { key: "jour", label: "Journalier", href: q({ tab: "jour", d: p.day }) },
          { key: "planning", label: "Planning", href: q({ tab: "planning", y: p.year, m: p.month }) },
          { key: "demandes", label: "Demandes", href: q({ tab: "demandes", y: p.year }), count: pending.length },
          { key: "soldes", label: "Soldes et statistiques", href: q({ tab: "soldes", y: p.year }) },
        ]}
      />
      {p.tab === "jour" && <DayTab {...p} />}
      {p.tab === "planning" && <PlanningTab {...p} onEdit={leave.edit} />}
      {p.tab === "demandes" && <RequestsTab {...p} onEdit={leave.edit} />}
      {p.tab === "soldes" && <BalancesTab {...p} />}
      <LeaveForm open={leave.open} onClose={leave.close} row={leave.row} employees={p.employees} requests={p.leaves} defaultDate={p.day} />
    </>
  );
}
