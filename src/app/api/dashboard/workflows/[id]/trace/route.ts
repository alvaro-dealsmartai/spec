import { NextResponse } from "next/server";
import { getTraceEvents } from "@/lib/utils/tracer";
import { getWorkflow } from "@/lib/state/store";
import { checkDashboardAuth } from "@/lib/utils/dashboard-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = checkDashboardAuth(req);
  if (authError) return authError;

  const { id } = await params;
  const [workflow, events] = await Promise.all([
    getWorkflow(id),
    getTraceEvents(id),
  ]);

  if (!workflow) {
    return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
  }

  return NextResponse.json({
    workflow: {
      id: workflow.id,
      state: workflow.state,
      idea: workflow.idea.raw,
      triggeredBy: workflow.triggeredBy,
      createdAt: workflow.createdAt,
      updatedAt: workflow.updatedAt,
      hasPRD: !!workflow.pm.prd,
      prdApproved: !!workflow.pm.prdApproved,
      hasPlan: !!workflow.eng.plan,
      planApproved: !!workflow.eng.planApproved,
      estimateDays: workflow.eng.estimateDays,
      linearUrl: workflow.linear?.url,
      branch: workflow.context.repoBranch,
    },
    events,
  });
}
