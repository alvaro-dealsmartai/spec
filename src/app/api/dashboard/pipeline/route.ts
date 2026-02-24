import { NextResponse } from "next/server";
import { getPipelineState, getTeamVelocity } from "@/lib/linear/client";
import { checkDashboardAuth } from "@/lib/utils/dashboard-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authError = checkDashboardAuth(req);
  if (authError) return authError;
  const [tickets, velocityRaw] = await Promise.all([
    getPipelineState(),
    getTeamVelocity(),
  ]);

  // Group by state
  const pipeline: Record<string, typeof tickets> = {
    Triage: [],
    Backlog: [],
    "Design Needed": [],
    "Design Ready": [],
    "In Progress": [],
    "In Review": [],
    Done: [],
    Other: [],
  };

  for (const t of tickets) {
    const hasDesignNeeded = t.labels.some((l) => l.toLowerCase().includes("design-needed"));
    const hasDesignReady = t.labels.some((l) => l.toLowerCase().includes("design-ready"));
    const state = t.state.toLowerCase();

    if (state.includes("triage")) pipeline["Triage"].push(t);
    else if (state.includes("done") || state.includes("completed") || state.includes("cancelled")) pipeline["Done"].push(t);
    else if (state.includes("progress") || state.includes("started")) pipeline["In Progress"].push(t);
    else if (state.includes("review")) pipeline["In Review"].push(t);
    else if (hasDesignReady) pipeline["Design Ready"].push(t);
    else if (hasDesignNeeded) pipeline["Design Needed"].push(t);
    else if (state.includes("backlog") || state.includes("unstarted")) pipeline["Backlog"].push(t);
    else pipeline["Other"].push(t);
  }

  // Calculate forecast
  const velocityMatch = velocityRaw.match(/Issues per month: ~(\d+)/);
  const issuesPerMonth = velocityMatch ? parseInt(velocityMatch[1]) : 0;
  const openCount = tickets.filter((t) => !t.state.toLowerCase().includes("done") && !t.state.toLowerCase().includes("completed")).length;
  const forecastWeeks = issuesPerMonth > 0 ? Math.ceil((openCount / issuesPerMonth) * 4.3) : null;

  // Stale tickets (not updated in 5+ days, not done)
  const fiveDaysAgo = Date.now() - 5 * 24 * 60 * 60 * 1000;
  const stale = tickets.filter((t) =>
    !t.state.toLowerCase().includes("done") &&
    !t.state.toLowerCase().includes("completed") &&
    new Date(t.updatedAt).getTime() < fiveDaysAgo
  );

  return NextResponse.json({
    pipeline,
    stats: {
      total: tickets.length,
      open: openCount,
      done: pipeline["Done"].length,
      inProgress: pipeline["In Progress"].length,
      needsDesign: pipeline["Design Needed"].length,
      designReady: pipeline["Design Ready"].length,
      staleCount: stale.length,
      issuesPerMonth,
      forecastWeeks,
    },
    stale,
  });
}
