import { NextResponse } from "next/server";
import { getWorkflow, saveWorkflow } from "@/lib/state/store";
import type { WorkflowState } from "@/lib/types/workflow";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await params;
  const workflow = await getWorkflow(threadId);
  if (!workflow) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(workflow);
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await params;
  const workflow = await getWorkflow(threadId);
  if (!workflow) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = await req.json();
  if (body.state) {
    workflow.state = body.state as WorkflowState;
  }
  await saveWorkflow(workflow);
  return NextResponse.json(workflow);
}
