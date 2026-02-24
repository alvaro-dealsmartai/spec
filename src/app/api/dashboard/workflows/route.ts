import { NextResponse } from "next/server";
import { listActiveWorkflows, getWorkflow } from "@/lib/state/store";
import { checkDashboardAuth } from "@/lib/utils/dashboard-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authError = checkDashboardAuth(req);
  if (authError) return authError;
  const ids = await listActiveWorkflows();
  const workflows = [];

  for (const id of ids.slice(0, 50)) {
    const wf = await getWorkflow(id);
    if (!wf) continue;
    workflows.push({
      id: wf.id,
      state: wf.state,
      idea: wf.idea.raw.slice(0, 120),
      triggeredBy: wf.triggeredBy,
      createdAt: wf.createdAt,
      updatedAt: wf.updatedAt,
      hasPRD: !!wf.pm.prd,
      prdApproved: !!wf.pm.prdApproved,
      hasPlan: !!wf.eng.plan,
      planApproved: !!wf.eng.planApproved,
      estimateDays: wf.eng.estimateDays,
      linearUrl: wf.linear?.url,
      branch: wf.context.repoBranch,
    });
  }

  workflows.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  return NextResponse.json({ workflows });
}
