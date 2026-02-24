import { NextResponse } from "next/server";
import { getWorkflow } from "@/lib/state/store";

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

  const allQuestions = [
    ...workflow.pm.questions.map((q) => ({ ...q, agent: "pm" })),
    ...workflow.eng.questions.map((q) => ({ ...q, agent: "eng" })),
  ];

  const status = new URL(_req.url).searchParams.get("status");
  const filtered = status
    ? allQuestions.filter((q) => q.status === status)
    : allQuestions;

  return NextResponse.json({
    total: filtered.length,
    open: filtered.filter((q) => q.status === "open").length,
    questions: filtered,
  });
}
