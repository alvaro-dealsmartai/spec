import { NextResponse } from "next/server";
import { getDashboardStats, getActivityFeed } from "@/lib/utils/tracer";
import { listActiveWorkflows, getWorkflow } from "@/lib/state/store";
import { checkDashboardAuth } from "@/lib/utils/dashboard-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authError = checkDashboardAuth(req);
  if (authError) return authError;
  const [stats, activity, workflowIds] = await Promise.all([
    getDashboardStats(),
    getActivityFeed(20),
    listActiveWorkflows(),
  ]);

  let activeCount = 0;
  let deliveredCount = 0;

  for (const id of workflowIds.slice(0, 50)) {
    const wf = await getWorkflow(id);
    if (!wf) continue;
    if (wf.state === "delivered") deliveredCount++;
    else activeCount++;
  }

  const services = {
    slack: !!process.env.SLACK_BOT_TOKEN,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    github: !!process.env.GITHUB_TOKEN,
    linear: !!process.env.LINEAR_API_KEY,
    kv: !!process.env.KV_REST_API_URL,
  };

  const tools = [
    { name: "analyze_repo_structure", service: "github", description: "Get file/folder tree" },
    { name: "read_file", service: "github", description: "Read file contents" },
    { name: "search_code", service: "github", description: "Search for code patterns" },
    { name: "search_linear_issues", service: "linear", description: "Find related issues" },
    { name: "get_team_velocity", service: "linear", description: "Team throughput data" },
    { name: "get_backlog", service: "linear", description: "Current backlog" },
    { name: "create_linear_epic", service: "linear", description: "Create epic + sub-tasks" },
    { name: "scaffold_code", service: "github", description: "Create branch + push files" },
  ].map((t) => ({
    ...t,
    totalCalls: stats.toolUsage[t.name] ?? 0,
    lastUsed: stats.toolLastUsed[t.name] ?? null,
  }));

  const INPUT_COST_PER_M = 3;
  const OUTPUT_COST_PER_M = 15;
  const totalInputCost = (stats.tokens.input / 1_000_000) * INPUT_COST_PER_M;
  const totalOutputCost = (stats.tokens.output / 1_000_000) * OUTPUT_COST_PER_M;
  const todayInputCost = (stats.tokens.todayInput / 1_000_000) * INPUT_COST_PER_M;
  const todayOutputCost = (stats.tokens.todayOutput / 1_000_000) * OUTPUT_COST_PER_M;

  return NextResponse.json({
    services,
    stats: {
      totalWorkflows: stats.totalWorkflows,
      activeWorkflows: activeCount,
      deliveredWorkflows: deliveredCount,
      totalErrors: stats.totalErrors,
    },
    tokens: {
      input: stats.tokens.input,
      output: stats.tokens.output,
      todayInput: stats.tokens.todayInput,
      todayOutput: stats.tokens.todayOutput,
      totalCost: totalInputCost + totalOutputCost,
      todayCost: todayInputCost + todayOutputCost,
      inputCost: totalInputCost,
      outputCost: totalOutputCost,
    },
    tools,
    activity,
  });
}
