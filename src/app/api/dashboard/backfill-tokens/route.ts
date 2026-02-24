import { NextResponse } from "next/server";
import { kv } from "@vercel/kv";
import { listActiveWorkflows } from "@/lib/state/store";
import { getTraceEvents } from "@/lib/utils/tracer";
import { checkDashboardAuth } from "@/lib/utils/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const authError = checkDashboardAuth(req);
  if (authError) return authError;

  const workflowIds = await listActiveWorkflows();
  let totalInput = 0;
  let totalOutput = 0;
  let eventCount = 0;
  const dailyTotals: Record<string, { input: number; output: number }> = {};

  for (const id of workflowIds) {
    const events = await getTraceEvents(id);
    for (const event of events) {
      if (event.type !== "claude_response") continue;

      const input = (event.data.inputTokens as number) ?? 0;
      const output = (event.data.outputTokens as number) ?? 0;
      if (input === 0 && output === 0) continue;

      totalInput += input;
      totalOutput += output;
      eventCount++;

      const day = event.timestamp.slice(0, 10);
      if (!dailyTotals[day]) dailyTotals[day] = { input: 0, output: 0 };
      dailyTotals[day].input += input;
      dailyTotals[day].output += output;
    }
  }

  await kv.set("dashboard:tokens:input", totalInput);
  await kv.set("dashboard:tokens:output", totalOutput);

  for (const [day, totals] of Object.entries(dailyTotals)) {
    await kv.set(`dashboard:tokens:daily:${day}:input`, totals.input, { ex: 90 * 86400 });
    await kv.set(`dashboard:tokens:daily:${day}:output`, totals.output, { ex: 90 * 86400 });
  }

  const inputCost = (totalInput / 1_000_000) * 3;
  const outputCost = (totalOutput / 1_000_000) * 15;

  return NextResponse.json({
    backfilled: true,
    workflowsScanned: workflowIds.length,
    claudeResponses: eventCount,
    tokens: { input: totalInput, output: totalOutput },
    cost: { input: inputCost, output: outputCost, total: inputCost + outputCost },
    dailyBreakdown: Object.entries(dailyTotals)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, t]) => ({ day, input: t.input, output: t.output })),
  });
}
