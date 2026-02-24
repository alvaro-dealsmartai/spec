import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { getWorkflow, saveWorkflow } from "@/lib/state/store";
import { postMessage, getUserName } from "@/lib/slack/client";
import { verifySlackRequest } from "@/lib/slack/verify";
import { planReviewButtons } from "@/lib/slack/blocks";
import { runEngAgent } from "@/lib/ai/agents/eng-agent";
import { logger } from "@/lib/utils/logger";
import { markdownToSlack, splitForSlack } from "@/lib/utils/markdown";
import * as linear from "@/lib/linear/client";
import { kv } from "@vercel/kv";

export const runtime = "nodejs";
export const maxDuration = 120;

async function acquireApprovalLock(workflowId: string, action: string): Promise<boolean> {
  const key = `approval:${workflowId}:${action}`;
  const result = await kv.set(key, "1", { nx: true, ex: 300 });
  return result === "OK";
}

const ALVARO_USER_ID = process.env.ALVARO_USER_ID || "";
const PRODUCT_APPROVERS = [
  process.env.STAN_USER_ID || "",
  process.env.JOHN_USER_ID || "",
].filter(Boolean);

function tagAlvaro(): string {
  return ALVARO_USER_ID ? `<@${ALVARO_USER_ID}>` : "Engineering team";
}

export async function POST(req: Request) {
  const rawBody = await req.text();

  const signingSecret = process.env.SLACK_SIGNING_SECRET;
  if (signingSecret) {
    const timestamp = req.headers.get("x-slack-request-timestamp") ?? "";
    const signature = req.headers.get("x-slack-signature") ?? "";
    if (!verifySlackRequest(signingSecret, timestamp, rawBody, signature)) {
      logger.warn("Interactions: Slack signature verification failed");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  const params = new URLSearchParams(rawBody);
  const payloadStr = params.get("payload");
  if (!payloadStr) {
    return NextResponse.json({ error: "Missing payload" }, { status: 400 });
  }

  const payload = JSON.parse(payloadStr);
  const action = payload.actions?.[0];
  if (!action) return new Response("OK", { status: 200 });

  const workflowId = action.value as string;
  const actionId = action.action_id as string;
  const userId = payload.user?.id as string;
  const channel = payload.channel?.id as string;

  waitUntil(
    handleInteraction(actionId, workflowId, userId, channel).catch((err) => {
      logger.error("Interaction handler failed", { error: String(err) });
    })
  );

  return new Response("OK", { status: 200 });
}

async function handleInteraction(actionId: string, workflowId: string, userId: string, channel: string) {
  const workflow = await getWorkflow(workflowId);
  if (!workflow) return;

  const userName = await getUserName(userId);

  if (actionId === "approve_prd") {
    if (PRODUCT_APPROVERS.length > 0 && !PRODUCT_APPROVERS.includes(userId)) {
      await postMessage(channel, `:lock: Only product team members can approve the PRD.`, workflowId);
      return;
    }
    const locked = await acquireApprovalLock(workflowId, "prd_approve");
    if (!locked) {
      logger.info("Duplicate PRD approval blocked (button)", { workflowId });
      return;
    }
    workflow.pm.prdApproved = true;
    workflow.pm.prdApprovedBy = userId;
    workflow.state = "planning_eng";
    await saveWorkflow(workflow);

    await postMessage(channel, `:white_check_mark: PRD approved by ${userName}! Starting engineering analysis...`, workflowId);

    try {
      const result = await runEngAgent(workflow);
      const planContent = result.workflow.eng.plan && (result.text.includes("# Engineering Plan") || result.text.includes("## Architecture Decisions"))
        ? result.text
        : result.workflow.eng.plan || result.text;
      const formatted = markdownToSlack(planContent);
      for (const chunk of splitForSlack(formatted)) {
        await postMessage(channel, chunk, workflowId);
      }

      if (result.workflow.state === "plan_review" && result.workflow.eng.plan) {
        await postMessage(
          channel,
          "Engineering plan ready for review:",
          workflowId,
          planReviewButtons(workflowId, result.workflow.eng.estimateDays, tagAlvaro())
        );
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error("Eng agent failed from button", { error: errMsg });
      await postMessage(channel, `:warning: Engineering analysis error: ${errMsg.slice(0, 300)}`, workflowId);
    }

  } else if (actionId === "reject_prd") {
    workflow.state = "clarifying_pm";
    await saveWorkflow(workflow);
    await postMessage(channel, `:pencil2: ${userName} requested changes to the PRD. What would you like modified?`, workflowId);

  } else if (actionId === "approve_plan") {
    if (ALVARO_USER_ID && userId !== ALVARO_USER_ID) {
      await postMessage(channel, `:lock: Only ${tagAlvaro()} can approve the engineering plan.`, workflowId);
      return;
    }

    const planLocked = await acquireApprovalLock(workflowId, "plan_approve");
    if (!planLocked) {
      logger.info("Duplicate plan approval blocked (button)", { workflowId });
      return;
    }
    workflow.eng.planApproved = true;
    workflow.eng.planApprovedBy = userId;
    workflow.state = "delivered";
    await saveWorkflow(workflow);

    await postMessage(channel, `:white_check_mark: Plan approved by ${userName}! Creating Linear issues...`, workflowId);

    // Direct delivery — no Claude needed
    await deliverFeatureFromInteraction(workflow, channel, workflowId);

  } else if (actionId === "reject_plan") {
    if (ALVARO_USER_ID && userId !== ALVARO_USER_ID) {
      await postMessage(channel, `:lock: Only ${tagAlvaro()} can request changes to the engineering plan.`, workflowId);
      return;
    }

    workflow.state = "planning_eng";
    await saveWorkflow(workflow);
    await postMessage(channel, `:pencil2: ${userName} requested changes to the engineering plan. What should be revised?`, workflowId);
  }
}

async function deliverFeatureFromInteraction(workflow: NonNullable<Awaited<ReturnType<typeof getWorkflow>>>, channel: string, threadTs: string) {
  const ideaSummary = workflow.idea.raw.slice(0, 80).replace(/\s+/g, " ");
  const estimate = workflow.eng.estimateDays;

  const epicDescription = [
    workflow.pm.prd ? `# Product Requirements\n\n${workflow.pm.prd}` : "",
    workflow.eng.plan ? `\n\n# Engineering Plan\n\n${workflow.eng.plan}` : "",
  ].filter(Boolean).join("\n");

  let linearUrl = "";
  try {
    const subtasks: Array<{ title: string; description: string }> = [];
    const steps = (workflow.eng.plan || "").match(/\d+\.\s+\*{0,2}(.+?)\*{0,2}(?:\n|$)/g);
    if (steps) {
      for (const step of steps.slice(0, 10)) {
        const title = step.replace(/^\d+\.\s+\*{0,2}/, "").replace(/\*{0,2}$/, "").trim();
        if (title.length > 5 && title.length < 200) subtasks.push({ title, description: "" });
      }
    }

    const { epicId, issueIds, url } = await linear.createEpic(
      ideaSummary, epicDescription, subtasks, 2, estimate
    );
    workflow.linear = { epicId, issueIds, url };
    linearUrl = url;
    await saveWorkflow(workflow);
    await postMessage(channel, `:white_check_mark: Linear epic created with ${issueIds.length} sub-tasks`, threadTs);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logger.error("Linear creation failed", { error: errMsg });
    await postMessage(channel, `:warning: Linear creation failed: ${errMsg.slice(0, 200)}`, threadTs);
  }

  let deliveryMsg = `:rocket: *Feature delivered!*`;
  if (estimate) deliveryMsg += `\n*Estimated effort:* ${estimate} days`;
  if (linearUrl) deliveryMsg += `\n*Linear:* ${linearUrl}`;
  await postMessage(channel, deliveryMsg, threadTs);
}
