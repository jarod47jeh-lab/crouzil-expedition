import { requireModule } from "@/lib/guard";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAudit, getEquipment, getErrors, getLeaves, getMarks, getQualifications } from "@/lib/data";
import { balances } from "@/lib/domain/conges";
import type { Employee } from "@/lib/types";
import { EmployeeDetail } from "./view";

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ y?: string }> }) {
  await requireModule("equipe");
  const { id } = await params;
  const sp = await searchParams;
  const year = Number(sp.y) || new Date().getFullYear();
  const sb = await createClient();
  const { data } = await sb.from("employees").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const emp = data as Employee;
  const [reqs, marks, errors, audit, eq, q] = await Promise.all([
    getLeaves(sb, `${year}-01-01`, `${year}-12-31`),
    getMarks(sb, `${year}-01-01`, `${year}-12-31`),
    getErrors(sb),
    getAudit(sb, { table: "employees", rowId: id, limit: 30 }),
    getEquipment(sb),
    getQualifications(sb),
  ]);
  const mine = reqs.filter((r) => r.employee_id === id);
  // erreurs dont il est responsable : lien direct (error_responsibles), sinon ancien rapprochement par le nom
  const { data: own } = await sb.from("error_responsibles").select("error_id").eq("employee_id", id);
  const ownIds = new Set((own || []).map((r) => r.error_id as string));
  const first = emp.name.split(" ")[0].toLowerCase();
  const byName = (e: (typeof errors)[number]) => [e.picker, e.other_resp].some((n) => n && (n.toLowerCase() === emp.name.toLowerCase() || n.toLowerCase().split(" ")[0] === first));
  const linked = errors.filter((e) => ownIds.has(e.id) || (!ownIds.size && byName(e)));
  return (
    <EmployeeDetail
      emp={emp}
      year={year}
      bal={balances(emp, year, reqs, marks)}
      requests={mine}
      marks={marks.filter((m) => m.employee_id === id)}
      errors={linked}
      audit={audit}
      items={eq.items}
      issues={eq.issues.filter((i) => i.employee_id === id)}
      qualTypes={q.types}
      quals={q.quals.filter((x) => x.employee_id === id)}
    />
  );
}
