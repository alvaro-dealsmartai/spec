import { NextResponse } from "next/server";
import { getStaleWorkflows, saveWorkflow } from "@/lib/state/store";
import { postMessage } from "@/lib/slack/client";
import { logger } from "@/lib/utils/logger";

export const runtime = "nodejs";

export async function GET() {
  try {
    const stale = await getStaleWorkflows(24);

    for (const workflow of stale) {
      if (workflow.state === "stale") continue;

      workflow.state = "stale";
      await saveWorkflow(workflow);

      await postMessage(
        workflow.channelId,
        `:hourglass: This workflow has been inactive for 24+ hours. Current state: \`${workflow.state}\`.\nReply to resume, or it will be archived.`,
        workflow.id
      );

      logger.info("Marked workflow as stale", { workflowId: workflow.id });
    }

    return NextResponse.json({
      checked: stale.length,
      markedStale: stale.filter((w) => w.state === "stale").length,
    });
  } catch (err) {
    logger.error("Stale cron failed", { error: String(err) });
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
