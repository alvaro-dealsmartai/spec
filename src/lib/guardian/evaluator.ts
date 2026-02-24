import { runAgent } from "@/lib/ai/claude";
import { getBacklog, slackLink } from "@/lib/linear/client";
import { getConstitution, resolveSlackUserId } from "./constitution";
import { postMessage } from "@/lib/slack/client";
import { createWorkflow } from "@/lib/types/workflow";
import { saveWorkflow } from "@/lib/state/store";
import { markdownToSlack } from "@/lib/utils/markdown";
import { trace } from "@/lib/utils/tracer";
import { logger } from "@/lib/utils/logger";
import { kv } from "@vercel/kv";

async function runNoDocCheck(
  ticket: WebhookTicketData,
  identifier: string,
  channelId: string
): Promise<void> {
  const dedupKey = `guardian:nodoc:${identifier}`;
  const already = await kv.get(dedupKey);
  if (already) {
    logger.info("Guardian: skipping duplicate no-doc check", { identifier });
    return;
  }
  await kv.set(dedupKey, "1", { ex: 1800 });

  const labels = ticket.labels?.map((l) => l.name.toLowerCase()) ?? [];

  if (labels.includes("spec-approved")) {
    logger.info("Guardian: no-doc check passed — spec-approved present", { identifier });
    return;
  }

  const ticketLink = slackLink(identifier);
  const assigneeName = ticket.assignee?.name ?? "Team";
  const assigneeSlackId = resolveSlackUserId(assigneeName);
  const assigneeMention = assigneeSlackId ? `<@${assigneeSlackId}>` : assigneeName;
  const stanId = process.env.STAN_USER_ID;
  const stanMention = stanId ? `<@${stanId}>` : "Stan";

  const hasSpecDraft = labels.includes("spec-draft");
  const advice = hasSpecDraft
    ? `A spec draft exists but hasn't passed review. Run \`/dealsmart spec-check ${identifier}\` to complete the DoR review.`
    : `No Feature Spec has been written for this ticket. Run \`/dealsmart spec ${identifier}\` to generate one first.`;

  const message = [
    `🚫 *No-Doc-No-Dev* — ${ticketLink} moved to In Progress`,
    ``,
    `${assigneeMention} this ticket is missing a \`spec-approved\` label.`,
    advice,
    ``,
    `cc ${stanMention}`,
  ].join("\n");

  await postMessage(channelId, message);
  logger.info("Guardian: no-doc blocker posted", { identifier, hasSpecDraft });
}

export interface WebhookTicketData {
  id: string;
  identifier?: string;
  number?: number;
  title: string;
  description?: string;
  priority: number;
  url: string;
  assignee?: { id: string; name: string };
  state?: { name: string; type: string };
  team?: { id: string; key: string; name: string };
  labels?: Array<{ id?: string; name: string }>;
}

export async function evaluateTicket(
  ticket: WebhookTicketData,
  opts: { noDocCheck?: boolean } = {}
): Promise<void> {
  const identifier =
    ticket.identifier ||
    (ticket.team?.key && ticket.number
      ? `${ticket.team.key}-${ticket.number}`
      : ticket.id);

  if (ticket.labels?.some((l) => l.name === "bot-generated")) {
    logger.info("Guardian: skipping bot-generated ticket", { identifier });
    return;
  }

  const channelId = process.env.SLACK_CHANNEL_ID;
  if (!channelId) {
    logger.error("Guardian: SLACK_CHANNEL_ID not set");
    return;
  }

  if (opts.noDocCheck) {
    await runNoDocCheck(ticket, identifier, channelId);
    return;
  }

  const dedupKey = `guardian:eval:${identifier}`;
  const already = await kv.get(dedupKey);
  if (already) {
    logger.info("Guardian: skipping duplicate evaluation", { identifier });
    return;
  }
  await kv.set(dedupKey, "1", { ex: 300 });

  if (process.env.GUARDIAN_ENABLED === "false") {
    logger.info("Guardian: disabled via env", { identifier });
    return;
  }

  const constitution = await getConstitution();
  const backlog = await getBacklog();

  const assigneeName = ticket.assignee?.name ?? "Unknown";
  const assigneeSlackId = resolveSlackUserId(assigneeName);
  const priorityLabel =
    ["None", "Urgent", "High", "Medium", "Low"][ticket.priority] ?? "None";

  const systemPrompt = `You are the Sprint Focus Guardian for the DealSmart engineering team.

Your job: evaluate whether a newly created or assigned ticket aligns with the team's current sprint objective.

CURRENT OBJECTIVE: ${constitution.objective}

DECISION RULES:
${constitution.rules.map((r, i) => `${i + 1}. ${r}`).join("\n")}

You will receive the new ticket details and the FULL current backlog (all states — triage, backlog, in progress, done).

Evaluate and output EXACTLY this format:

VERDICT: [one of: ✅ ALIGNED, ⚠️ REVIEW, 🔴 OFF-TRACK]
REASON: [1-2 sentences max]
OVERLAP: [list any related/duplicate tickets from the backlog, or "None"]
RECOMMENDATION: [1 sentence — continue, re-prioritize, park, merge, etc.]

Rules:
- Be direct and concise. If the ticket clearly supports the objective, mark ALIGNED and move on.
- Only flag REVIEW or OFF-TRACK when there's a genuine concern about sprint focus.
- Reference specific ticket identifiers (DEA-XXX) when noting overlap.
- Do NOT include URLs — the system auto-links ticket identifiers.`;

  const userMessage = `NEW TICKET:
- Identifier: ${identifier}
- Title: ${ticket.title}
- Description: ${(ticket.description || "None").slice(0, 500)}
- Priority: ${priorityLabel}
- Assignee: ${assigneeName}
- State: ${ticket.state?.name ?? "Unknown"}
- Labels: ${ticket.labels?.map((l) => l.name).join(", ") || "None"}

FULL BACKLOG:
${backlog}

Evaluate this ticket against the current objective and decision rules.`;

  const workflowId = `guardian:${identifier}:${Date.now()}`;
  const workflow = createWorkflow(
    workflowId,
    channelId,
    "guardian",
    `Guardian: ${identifier}`
  );
  await saveWorkflow(workflow);

  try {
    await trace(workflowId, "guardian_start", {
      identifier,
      assignee: assigneeName,
      title: ticket.title,
    });

    const result = await runAgent(
      systemPrompt,
      [{ role: "user" as const, content: userMessage }],
      [],
      workflow,
      "pm"
    );

    const verdictMatch = result.text.match(/VERDICT:\s*(.*)/i);
    const reasonMatch = result.text.match(/REASON:\s*(.*)/i);
    const overlapMatch = result.text.match(/OVERLAP:\s*(.*)/i);
    const recoMatch = result.text.match(/RECOMMENDATION:\s*(.*)/i);

    const verdict = verdictMatch?.[1]?.trim() ?? "Unknown";
    const reason = reasonMatch?.[1]?.trim() ?? "";
    const overlap = overlapMatch?.[1]?.trim() ?? "";
    const recommendation = recoMatch?.[1]?.trim() ?? "";

    const isAligned = verdict.includes("ALIGNED") || verdict.includes("✅");
    const isOffTrack = verdict.includes("OFF-TRACK") || verdict.includes("🔴");

    const assigneeMention = assigneeSlackId
      ? `<@${assigneeSlackId}>`
      : assigneeName;
    const ticketLink = slackLink(identifier);
    const alvaroId = process.env.ALVARO_USER_ID;
    const stanId = process.env.STAN_USER_ID;

    let slackMessage: string;

    if (isAligned) {
      slackMessage = [
        `🔍 *Sprint Focus* — ${ticketLink} ✅`,
        `${assigneeMention} picked up: _${ticket.title}_`,
        reason,
      ].join("\n");
    } else {
      const lines = [
        `🔍 *Sprint Focus Guardian*`,
        `${assigneeMention} created: ${ticketLink} — _${ticket.title}_`,
        ``,
        verdict,
        reason,
      ];

      if (overlap && overlap !== "None") {
        lines.push(`*Overlap:* ${markdownToSlack(overlap)}`);
      }
      if (recommendation) {
        lines.push(`*Recommendation:* ${recommendation}`);
      }

      lines.push(``, `_Objective: ${constitution.objective}_`);

      if (isOffTrack && stanId) {
        lines.push(`cc <@${stanId}>`);
      }
      if (alvaroId) {
        lines.push(`cc <@${alvaroId}>`);
      }

      slackMessage = lines.filter(Boolean).join("\n");
    }

    await postMessage(channelId, slackMessage);

    await trace(workflowId, "guardian_complete", {
      identifier,
      verdict,
      aligned: isAligned,
    });

    logger.info("Guardian: evaluation posted", {
      identifier,
      aligned: isAligned,
      verdict,
    });
  } catch (err) {
    logger.error("Guardian: evaluation failed", {
      identifier,
      error: String(err),
    });
    await trace(workflowId, "agent_error", { error: String(err) });
  }
}
