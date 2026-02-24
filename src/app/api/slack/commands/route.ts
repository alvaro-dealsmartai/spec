import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { postMessage } from "@/lib/slack/client";
import { verifySlackRequest } from "@/lib/slack/verify";
import { runAgent } from "@/lib/ai/claude";
import { getPMTools, getEngTools } from "@/lib/ai/tools";
import * as linear from "@/lib/linear/client";
import { markdownToSlack, splitForSlack, extractMermaidImageUrls, formatActionItems, formatConfidence } from "@/lib/utils/markdown";
import { logger } from "@/lib/utils/logger";
import { trace } from "@/lib/utils/tracer";
import { createWorkflow } from "@/lib/types/workflow";
import { saveWorkflow, getWorkflow, getStaleWorkflows } from "@/lib/state/store";
import { getConstitution, setObjective } from "@/lib/guardian/constitution";
import { kv } from "@vercel/kv";
import { acquireRateLimit } from "@/lib/utils/rate-limit";
import { SPEC_GENERATE_SYSTEM, SPEC_CHECK_SYSTEM, SPEC_HEALTH_SYSTEM, SPEC_SYNC_SYSTEM } from "@/lib/ai/prompts/spec-system";

export const runtime = "nodejs";
export const maxDuration = 120;

const MORGAN_USER_ID = process.env.MORGAN_USER_ID || "";
const ALVARO_USER_ID = process.env.ALVARO_USER_ID || "";
const STAN_USER_ID = process.env.STAN_USER_ID || "";
const JOHN_USER_ID = process.env.JOHN_USER_ID || "";

function tag(name: string, userId: string): string {
  return userId ? `<@${userId}>` : name;
}

async function postSummaryAndThread(
  channelId: string,
  summary: string,
  fullContent: string,
  actionItems: Array<{ who: string; userId?: string; action: string }>,
  confidence: { level: "high" | "medium" | "low"; reason: string }
): Promise<string> {
  const actions = formatActionItems(actionItems);
  const conf = formatConfidence(confidence.level, confidence.reason);
  const summaryMsg = `${summary}${actions}${conf}\n\n_Full details in thread ↓_`;

  const msg = await postMessage(channelId, summaryMsg);
  const threadTs = (msg as { ts?: string }).ts ?? "";

  const formatted = markdownToSlack(fullContent);
  for (const chunk of splitForSlack(formatted)) {
    await postMessage(channelId, chunk, threadTs);
  }

  return threadTs;
}

export async function POST(req: Request) {
  const rawBody = await req.text();

  const signingSecret = process.env.SLACK_SIGNING_SECRET;
  if (signingSecret) {
    const timestamp = req.headers.get("x-slack-request-timestamp") ?? "";
    const signature = req.headers.get("x-slack-signature") ?? "";
    if (!verifySlackRequest(signingSecret, timestamp, rawBody, signature)) {
      logger.warn("Commands: Slack signature verification failed");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  const params = new URLSearchParams(rawBody);
  const command = params.get("command") ?? "";
  const text = (params.get("text") ?? "").trim();
  const userId = params.get("user_id") ?? "";
  const channelId = params.get("channel_id") ?? "";

  if (command !== "/dealsmart") {
    return NextResponse.json({ response_type: "ephemeral", text: "Unknown command." }, { status: 200 });
  }

  const allowed = await acquireRateLimit(`cmd:${userId}`, 50, 60);
  if (!allowed) {
    return NextResponse.json({ response_type: "ephemeral", text: "⏱️ Rate limited. Please wait a moment before running another command." });
  }

  const subcommand = text.split(" ")[0]?.toLowerCase();
  const rest = text.slice(subcommand.length).trim();

  switch (subcommand) {
    case "sprint-plan":
    case "sprint": {
      waitUntil(handleSprintPlan(channelId, userId).catch((e) => logger.error("sprint-plan failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: ":calendar: Analyzing backlog and preparing sprint plan..." });
    }

    case "groom":
    case "grooming": {
      waitUntil(handleGroom(channelId, userId).catch((e) => logger.error("groom failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: ":broom: Analyzing backlog for cleanup and prioritization..." });
    }

    case "prd": {
      if (!rest) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart prd <your idea>`" });
      waitUntil(handlePRD(rest, channelId, userId).catch((e) => logger.error("prd failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: `:brain: Evaluating: _${rest.slice(0, 100)}_` });
    }

    case "plan": {
      if (!rest) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart plan <DEA-XXX or idea>`" });
      waitUntil(handlePlan(rest, channelId, userId).catch((e) => logger.error("plan failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: `:gear: Generating TDD for: _${rest.slice(0, 100)}_` });
    }

    case "prototype":
    case "design": {
      if (!rest) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart prototype <idea or DEA-XXX>`" });
      waitUntil(handlePrototype(rest, channelId, userId).catch((e) => logger.error("prototype failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: `:art: Creating design brief: _${rest.slice(0, 100)}_` });
    }

    case "set-objective": {
      if (STAN_USER_ID && userId !== STAN_USER_ID) {
        return NextResponse.json({ response_type: "ephemeral", text: ":lock: Only Stan can update the sprint objective." });
      }
      if (!rest) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart set-objective <new sprint objective>`" });
      waitUntil(
        setObjective(rest, userId)
          .then((c) =>
            postMessage(
              channelId,
              `:dart: *Sprint objective updated*\n_${c.objective}_\n\nThe Sprint Focus Guardian will evaluate new tickets against this objective.`
            )
          )
          .catch((e) => logger.error("set-objective failed", { error: String(e) }))
      );
      return NextResponse.json({ response_type: "in_channel", text: `:dart: Updating sprint objective...` });
    }

    case "guardian": {
      const c = await getConstitution();
      const updatedBy = c.updatedBy === "system" ? "default" : `<@${c.updatedBy}>`;
      return NextResponse.json({
        response_type: "in_channel",
        text: [
          `:shield: *Sprint Focus Guardian*`,
          ``,
          `*Current objective:* ${c.objective}`,
          `*Last updated:* ${new Date(c.updatedAt).toLocaleDateString()} by ${updatedBy}`,
          ``,
          `*Decision rules:*`,
          ...c.rules.map((r, i) => `${i + 1}. ${r}`),
          ``,
          `_Update: \`/dealsmart set-objective <new objective>\`_`,
        ].join("\n"),
      });
    }

    case "status": {
      const tid = rest;
      if (!tid) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart status <thread_id>`" });
      const wf = await getWorkflow(tid);
      if (!wf) return NextResponse.json({ response_type: "ephemeral", text: `No workflow found for ${tid}` });
      return NextResponse.json({ response_type: "in_channel", text: `*Workflow:* \`${wf.state}\`\n*Idea:* ${wf.idea.raw.slice(0, 200)}` });
    }

    case "stale": {
      const stale = await getStaleWorkflows();
      if (stale.length === 0) return NextResponse.json({ response_type: "ephemeral", text: "No stale workflows." });
      return NextResponse.json({ response_type: "in_channel", text: `*Stale (${stale.length}):*\n${stale.map((w) => `• \`${w.state}\` — ${w.idea.raw.slice(0, 80)}`).join("\n")}` });
    }

    case "spec": {
      if (!rest) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart spec <DEA-XXX or idea>`" });
      waitUntil(handleSpec(rest, channelId, userId).catch((e) => logger.error("spec failed", { error: String(e) })));
      const isTicket = /^DEA-\d+$/i.test(rest.trim());
      return NextResponse.json({ response_type: "in_channel", text: isTicket ? `:memo: Generating Feature Spec for ${rest.trim()}...` : `:memo: Drafting Feature Spec...` });
    }

    case "spec-check": {
      if (!rest) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart spec-check <DEA-XXX>`" });
      if (!/^DEA-\d+$/i.test(rest.trim())) return NextResponse.json({ response_type: "ephemeral", text: "Usage: `/dealsmart spec-check <DEA-XXX>` — must be a valid Linear identifier (e.g. DEA-123)" });
      waitUntil(handleSpecCheck(rest.trim(), channelId, userId).catch((e) => logger.error("spec-check failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: `:mag: Running Definition of Ready review for ${rest.trim()}...` });
    }

    case "spec-health": {
      waitUntil(handleSpecHealth(channelId, userId).catch((e) => logger.error("spec-health failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: `:stethoscope: Auditing spec library for staleness...` });
    }

    case "spec-sync": {
      waitUntil(handleSpecSync(channelId, userId).catch((e) => logger.error("spec-sync failed", { error: String(e) })));
      return NextResponse.json({ response_type: "in_channel", text: `:arrows_counterclockwise: Syncing specs against last sprint's completed work...` });
    }

    case "help":
    default:
      return NextResponse.json({
        response_type: "ephemeral",
        text: [
          ":large_blue_diamond: *DealSmart AI Assistant*",
          "",
          "*Planning:*",
          "• `/dealsmart sprint-plan` — Sprint planning with design pipeline",
          "• `/dealsmart groom` — Backlog grooming with priority ranking",
          "",
          "*Product:*",
          "• `/dealsmart prd <idea>` — PMF signal → Q&A → PRD → Linear ticket",
          "• `/dealsmart prototype <idea>` — Design brief for Morgan",
          "",
          "*Engineering:*",
          "• `/dealsmart plan <DEA-XXX>` — TDD with design gate check",
          "",
          "*Spec-Driven Agile:*",
          "• `/dealsmart spec <DEA-XXX or idea>` — Generate Feature Spec draft",
          "• `/dealsmart spec-check <DEA-XXX>` — Score spec 0–7 against Definition of Ready",
          "• `/dealsmart spec-health` — Audit spec library for stale specs",
          "• `/dealsmart spec-sync` — Post-sprint sync: compare shipped vs spec",
          "",
          "*Guardian:*",
          "• `/dealsmart guardian` — View current sprint objective & rules",
          "• `/dealsmart set-objective <text>` — Update the sprint objective",
          "",
          "*Always-on:*",
          "• `@DealSmart Bot <question>` — Ask anything",
          "",
          "_Sprint Focus Guardian auto-evaluates new Linear tickets against the objective._",
          "_No-Doc-No-Dev: moving a ticket to In Progress without spec-approved triggers a Slack alert._",
        ].join("\n"),
      });
  }
}

// ═══════════════════════════════════════════════════════════
// SPRINT PLAN
// ═══════════════════════════════════════════════════════════

async function handleSprintPlan(channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, ":calendar: *Sprint Plan*\nPulling backlog and velocity...");
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const systemPrompt = `You are the DealSmart sprint planning assistant.

Call get_backlog and get_team_velocity, then produce this EXACT format:

*📅 Sprint Plan*

*In Progress:*
[List tickets currently being worked on with assignees]

*✅ Ready for Eng (design-ready):*
[Tickets with design-ready label that eng can pick up]

*🎨 Needs Design:*
[Tickets without design-ready that need Morgan's screens]

*🚫 Blocked:*
[Tickets blocked on dependencies]

*📊 Forecast:*
[Estimated completion for go-live items based on velocity]

IMPORTANT: Only use ticket identifiers like DEA-872. Do NOT include URLs — the system auto-links them.
Keep each section to 2-3 lines max. Be concise.
End with EXACTLY this section (fill in the specifics):

ACTIONS:
- MORGAN: [what she should design this week]
- ALVARO: [what eng should pick up]
- STAN: [any decisions needed]
- CONFIDENCE: high - [if you got clean data from all tools] / medium - [only if a tool call actually failed or returned an error] / low - [only if multiple tools failed]`;

  const workflow = createWorkflow(threadTs, channelId, userId, "Sprint planning");
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(systemPrompt, [{ role: "user" as const, content: "Run sprint planning analysis." }], getPMTools(), workflow, "pm");
    await trace(threadTs, "agent_complete", { command: "sprint-plan" }, "pm");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);

    const actionItems = actions.map((a) => resolveAction(a));
    const summaryText = markdownToSlack(summary);

    await postMessage(channelId, summaryText + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      const formatted = markdownToSlack(details);
      for (const chunk of splitForSlack(formatted)) {
        await postMessage(channelId, chunk, threadTs);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// GROOM
// ═══════════════════════════════════════════════════════════

async function handleGroom(channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, ":broom: *Backlog Grooming*\nAnalyzing...");
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const systemPrompt = `You are the DealSmart backlog grooming assistant.

Call get_backlog and get_team_velocity, then produce this EXACT format:

*🧹 Backlog Health* — [X] tickets analyzed

*Close:* [tickets to close with reasons — or "None"]
*Merge:* [duplicate pairs to merge — or "None"]
*Missing Estimates:* [tickets without estimates]
*Design Needed:* [tickets that need design-needed label]

*Top 5 Priorities:*
1. [ticket] [P0/P1/P2/P3] — [reason]
2. ...

IMPORTANT: Only use ticket identifiers like DEA-872. Do NOT include URLs — the system auto-links them.
Keep it concise — max 2-3 lines per section.

End with EXACTLY:
ACTIONS:
- JOHN: [what to close/merge/update]
- ALVARO: [what to estimate]
- MORGAN: [what needs design]
- CONFIDENCE: high - [if tools returned clean data] / medium - [only if a tool call failed] / low - [only if multiple tools failed]`;

  const workflow = createWorkflow(threadTs, channelId, userId, "Backlog grooming");
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(systemPrompt, [{ role: "user" as const, content: "Run backlog grooming." }], getPMTools(), workflow, "pm");
    await trace(threadTs, "agent_complete", { command: "groom" }, "pm");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));
    const summaryText = markdownToSlack(summary);

    await postMessage(channelId, summaryText + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      for (const chunk of splitForSlack(markdownToSlack(details))) {
        await postMessage(channelId, chunk, threadTs);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// PRD — Step 1: PMF + Questions
// ═══════════════════════════════════════════════════════════

async function handlePRD(idea: string, channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, `:brain: *PRD* — _${idea.slice(0, 80)}_\nEvaluating...`);
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const systemPrompt = `You are the DealSmart AI Product Manager. Evaluate this idea BEFORE writing the PRD.

1. Check codebase briefly (1-2 tool calls)
2. Check Linear backlog (call get_backlog and search_linear_issues)

Then output this EXACT format:

*Build Signal:* 🟢 BUILD / 🟡 CONSIDER / 🔴 DEFER — [1 sentence reason]
*Dependencies:* [DEA-XXX if part of bigger epic, or "None"]
*Overlap:* [DEA-XXX if similar ticket exists, or "None"]

*Clarifying Questions:*
1. 🔴 [blocking question]
2. 🔴 [blocking question]
3. 🔵 [nice-to-have question]
4. 🔵 [nice-to-have question]

Answer in this thread to generate the full PRD.

End with EXACTLY:
ACTIONS:
- STAN: Answer the blocking questions above
- CONFIDENCE: high - [if tools returned clean data] / medium - [only if a tool call failed] / low - [only if multiple tools failed]

Do NOT generate the PRD yet. Only signal, dependencies, and questions.
Only use ticket identifiers like DEA-872. Do NOT include URLs — the system auto-links them.`;

  const workflow = createWorkflow(threadTs, channelId, userId, idea);
  workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
  workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(systemPrompt, [{ role: "user" as const, content: `Evaluate: ${idea}` }], getPMTools(), workflow, "pm");
    await trace(threadTs, "agent_complete", { command: "prd-questions", idea: idea.slice(0, 100) }, "pm");

    const { summary, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    await kv.set(`prd:${threadTs}`, { idea, channelId, userId, phase: "awaiting_answers" }, { ex: 86400 });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// PRD — Step 2: Generate from answers
export async function handlePRDAnswers(threadTs: string, channelId: string, userId: string, answerText: string) {
  const prdState = await kv.get<{ idea: string; phase: string }>(`prd:${threadTs}`);
  if (!prdState || prdState.phase !== "awaiting_answers") return false;

  await kv.set(`prd:${threadTs}`, { ...prdState, phase: "generating" }, { ex: 86400 });
  await postMessage(channelId, `:memo: Generating PRD...`, threadTs);

  const workflow = await getWorkflow(threadTs);
  if (!workflow) return true;

  workflow.context.messages.push({ ts: "", userId, text: answerText, isBot: false, role: "answer" });
  await saveWorkflow(workflow);

  const history = workflow.context.messages.map((m) => `[${m.isBot ? "Bot" : "User"}]: ${m.text}`).join("\n\n");

  const systemPrompt = `Generate a concise PRD based on the conversation. Format:

# Feature: [Name]
## Build Signal
## Dependencies
## Context & Background (3-4 sentences max)
## User Stories (3-5 max)
## Acceptance Criteria (checkboxes — these become Linear sub-tasks)
## Edge Cases (3-5 max)
## Design Needs ([Figma needed / Prototype / None])
## Priority: [P0/P1/P2/P3] — [1 sentence]

Keep it SHORT. No filler. Each acceptance criterion should be a standalone testable item.

End with EXACTLY:
ACTIONS:
- JOHN: Review and confirm priority
- MORGAN: [what design work is needed, or "No design needed"]
- ALVARO: Review when design-ready label is added
- CONFIDENCE: [high/medium/low] - [what bot is unsure about]`;

  try {
    const result = await runAgent(systemPrompt, [{ role: "user" as const, content: `${history}\n\nGenerate the PRD.` }], [], workflow, "pm");
    await trace(threadTs, "agent_complete", { command: "prd-generate" }, "pm");

    // Extract acceptance criteria as sub-tasks
    const subtasks = extractAcceptanceCriteria(result.text);
    const needsDesign = /figma|design needed|mockup/i.test(result.text) && !/no design needed/i.test(result.text);
    const isDefer = /🔴 DEFER|DEFER/i.test(result.text);
    const labels = ["bot-generated", "needs-review"];
    if (needsDesign) labels.push("design-needed");

    // Parse output for summary vs details
    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    // Create structured Linear ticket
    const ticket = await linear.createStructuredTicket({
      title: prdState.idea.slice(0, 100),
      description: summary.slice(0, 500),
      fullContent: result.text,
      subtasks,
      priority: isDefer ? 4 : 3,
      labels,
    });

    // Post concise summary
    const summaryMsg = `✅ *PRD Complete* — ${linear.slackLink(ticket.identifier)}\n${subtasks.length} acceptance criteria as sub-tasks | ${labels.join(", ")}\n\n${markdownToSlack(summary.slice(0, 400))}`;
    await postMessage(channelId, summaryMsg + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    // Full PRD in thread
    for (const chunk of splitForSlack(markdownToSlack(details || result.text))) {
      await postMessage(channelId, chunk, threadTs);
    }

    await kv.del(`prd:${threadTs}`);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
    await kv.del(`prd:${threadTs}`);
  }
  return true;
}

// ═══════════════════════════════════════════════════════════
// PLAN (TDD) — with design gate
// ═══════════════════════════════════════════════════════════

async function handlePlan(input: string, channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, `:gear: *TDD Generator* — _${input.slice(0, 80)}_`);
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const isTicketRef = /^DEA-\d+$/i.test(input.trim());
  let context = input;
  let designWarning = "";

  if (isTicketRef) {
    const designCheck = await linear.checkDesignReady(input.trim());
    if (!designCheck.ready && !designCheck.hasDesignLinks) {
      designWarning = `⚠️ *Design gate:* ${input.trim()} — no \`design-ready\` label. TDD may need revision after design.\n`;
      await postMessage(channelId, designWarning, threadTs);
    } else if (designCheck.ready) {
      await postMessage(channelId, `✅ *Design gate:* ${input.trim()} has \`design-ready\`. Good to generate TDD.`, threadTs);
    }

    const searchResult = await linear.searchIssues(input.trim());
    context = `Linear ticket ${input.trim()}:\n${searchResult}\n\nGenerate TDD.${designWarning ? " Designs NOT finalized." : ""}`;
  }

  const systemPrompt = `Generate a concise TDD. Call get_team_velocity for estimate calibration.

Format:
*⚙️ TDD:* [Name]
*Estimate:* [X days] | *Files:* [X to change, Y new]

*Key Decisions:*
• [decision 1]
• [decision 2]

*Steps:*
1. [step] — [files]
2. [step] — [files]

*DB Changes:* [summary or "None"]
*API Changes:* [summary or "None"]
*Risks:* [top 1-2]

Include a mermaid architecture diagram.
Keep total output under 60 lines. Be specific about file paths.
Estimates: aggressive, this team ships fast (3-7 days typical).

End with EXACTLY:
ACTIONS:
- ALVARO: Validate architecture and estimate
- CONFIDENCE: [high/medium/low] - [what needs human review]`;

  const workflow = createWorkflow(threadTs, channelId, userId, input);
  workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
  workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
  workflow.context.repoBranch = "develop";
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(systemPrompt, [{ role: "user" as const, content: context }], getEngTools(), workflow, "eng");
    await trace(threadTs, "agent_complete", { command: "plan" }, "eng");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      for (const chunk of splitForSlack(markdownToSlack(details))) {
        await postMessage(channelId, chunk, threadTs);
      }
    }

    const diagramUrls = extractMermaidImageUrls(result.text);
    for (const url of diagramUrls) {
      try {
        await postMessage(channelId, "Architecture:", threadTs, [
          { type: "image", title: { type: "plain_text", text: "Architecture" }, image_url: url, alt_text: "Architecture diagram" },
        ]);
      } catch {
        await postMessage(channelId, `:bar_chart: ${url}`, threadTs);
      }
    }

    // If ticket ref, update the Linear ticket with TDD as comment
    if (isTicketRef) {
      try {
        await linear.addCommentToTicket(input.trim(), `# TDD\n\n${result.text}`);
        await linear.addLabelsToTicket(input.trim(), ["bot-generated"]);
        await postMessage(channelId, `📎 TDD added to ${linear.slackLink(input.trim())} as comment`, threadTs);
      } catch { /* non-fatal */ }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// PROTOTYPE — design brief
// ═══════════════════════════════════════════════════════════

async function handlePrototype(input: string, channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, `:art: *Design Brief* — _${input.slice(0, 80)}_`);
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const systemPrompt = `Create a CONCISE design brief. Format:

*🎨 Design Brief:* [Name]

*What it does:* [2 sentences]

*Screens Needed:*
1. [Screen] — [key elements]
2. [Screen] — [key elements]

*User Flow:* [3-5 steps]

*Edge Cases:* [2-3 key ones]

Keep it under 30 lines. Designer should start making screens from this immediately.

End with EXACTLY:
ACTIONS:
- MORGAN: Create screens for the above, add design-ready label when done
- CONFIDENCE: [high/medium/low] - [reason]`;

  const workflow = createWorkflow(threadTs, channelId, userId, input);
  workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
  workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(systemPrompt, [{ role: "user" as const, content: `Design brief for: ${input}` }], getPMTools(), workflow, "pm");
    await trace(threadTs, "agent_complete", { command: "prototype" }, "pm");

    const { summary, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════

function parseAgentOutput(text: string): {
  summary: string;
  details: string;
  actions: Array<{ name: string; action: string }>;
  confidence: { level: "high" | "medium" | "low"; reason: string };
} {
  let summary = text;
  let details = "";
  const actions: Array<{ name: string; action: string }> = [];
  let confidence: { level: "high" | "medium" | "low"; reason: string } = { level: "medium", reason: "Standard analysis" };

  // Extract ACTIONS block
  const actionsMatch = text.match(/ACTIONS:\n([\s\S]*?)(?:\n\n|$)/i);
  if (actionsMatch) {
    const actionLines = actionsMatch[1].split("\n").filter((l) => l.trim().startsWith("-"));
    for (const line of actionLines) {
      const match = line.match(/-\s*(\w+):\s*(.+)/);
      if (match) {
        if (match[1].toUpperCase() === "CONFIDENCE") {
          const confMatch = match[2].match(/(high|medium|low)\s*[-–—]\s*(.*)/i);
          if (confMatch) {
            confidence = { level: confMatch[1].toLowerCase() as "high" | "medium" | "low", reason: confMatch[2].trim() };
          }
        } else {
          actions.push({ name: match[1], action: match[2].trim() });
        }
      }
    }
    summary = text.slice(0, actionsMatch.index).trim();
  }

  // Split summary vs details at first major section break
  const detailBreak = summary.indexOf("\n## ");
  if (detailBreak > 200) {
    details = summary.slice(detailBreak);
    summary = summary.slice(0, detailBreak);
  } else if (summary.length > 1500) {
    const breakPoint = summary.indexOf("\n\n", 800);
    if (breakPoint > 0) {
      details = summary.slice(breakPoint);
      summary = summary.slice(0, breakPoint);
    }
  }

  return { summary, details, actions, confidence };
}

function resolveAction(a: { name: string; action: string }): { who: string; userId?: string; action: string } {
  const nameMap: Record<string, { who: string; userId: string }> = {
    STAN: { who: "Stan", userId: STAN_USER_ID },
    JOHN: { who: "John", userId: JOHN_USER_ID },
    MORGAN: { who: "Morgan", userId: MORGAN_USER_ID },
    ALVARO: { who: "Alvaro", userId: ALVARO_USER_ID },
  };
  const resolved = nameMap[a.name.toUpperCase()];
  return resolved
    ? { who: resolved.who, userId: resolved.userId || undefined, action: a.action }
    : { who: a.name, action: a.action };
}

function extractAcceptanceCriteria(text: string): Array<{ title: string; description: string }> {
  const criteria: Array<{ title: string; description: string }> = [];
  const lines = text.split("\n");
  for (const line of lines) {
    const match = line.match(/^-\s*\[[\sx]\]\s*(.+)/);
    if (match) {
      criteria.push({ title: match[1].trim(), description: "" });
    }
  }
  return criteria;
}

// ═══════════════════════════════════════════════════════════
// SPEC — generate Feature Spec draft
// ═══════════════════════════════════════════════════════════

async function handleSpec(input: string, channelId: string, userId: string) {
  const isTicketRef = /^DEA-\d+$/i.test(input.trim());
  const identifier = isTicketRef ? input.trim().toUpperCase() : null;

  const initMsg = await postMessage(
    channelId,
    isTicketRef
      ? `:memo: *Feature Spec* — generating for ${identifier}...`
      : `:memo: *Feature Spec* — drafting from idea...`
  );
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const userMessage = isTicketRef
    ? `Generate a Feature Spec for ${identifier}. Use get_issue_detail to fetch the full issue context first, then post the spec with add_spec_comment and apply the spec-draft label with add_labels.`
    : `Generate a Feature Spec for this idea: ${input}\n\nThis is a raw idea with no Linear ticket yet. Do NOT call any write tools — just output the spec draft here for team review.`;

  const workflow = createWorkflow(threadTs, channelId, userId, isTicketRef ? `Spec: ${identifier}` : `Spec: ${input.slice(0, 80)}`);
  workflow.state = "drafting_spec";
  if (identifier) workflow.spec = { issueIdentifier: identifier, status: "draft" };
  workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
  workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(SPEC_GENERATE_SYSTEM, [{ role: "user" as const, content: userMessage }], getPMTools(), workflow, "pm");
    await trace(threadTs, "agent_complete", { command: "spec", identifier: identifier ?? "idea" }, "pm");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      for (const chunk of splitForSlack(markdownToSlack(details))) {
        await postMessage(channelId, chunk, threadTs);
      }
    }

    const hint = identifier
      ? `\n_Run \`/dealsmart spec-check ${identifier}\` when ready for Definition of Ready review._`
      : `\n_Create a Linear ticket and run \`/dealsmart spec DEA-XXX\` to attach this spec, then \`/dealsmart spec-check DEA-XXX\` for DoR review._`;
    await postMessage(channelId, hint, threadTs);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// SPEC-CHECK — Definition of Ready review
// ═══════════════════════════════════════════════════════════

async function handleSpecCheck(identifier: string, channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, `:mag: *Spec Review* — evaluating ${identifier} against Definition of Ready...`);
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const workflow = createWorkflow(threadTs, channelId, userId, `Spec Check: ${identifier}`);
  workflow.state = "reviewing_spec";
  workflow.spec = { issueIdentifier: identifier };
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(
      SPEC_CHECK_SYSTEM,
      [{ role: "user" as const, content: `Run Definition of Ready review for ${identifier}.` }],
      getPMTools(),
      workflow,
      "pm"
    );
    await trace(threadTs, "agent_complete", { command: "spec-check", identifier }, "pm");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      for (const chunk of splitForSlack(markdownToSlack(details))) {
        await postMessage(channelId, chunk, threadTs);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// SPEC-HEALTH — spec library staleness audit
// ═══════════════════════════════════════════════════════════

async function handleSpecHealth(channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, `:stethoscope: *Spec Health Audit* — scanning spec library...`);
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const workflow = createWorkflow(threadTs, channelId, userId, "Spec health audit");
  workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
  workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(
      SPEC_HEALTH_SYSTEM,
      [{ role: "user" as const, content: "Run spec health audit across the full spec library." }],
      getPMTools(),
      workflow,
      "pm"
    );
    await trace(threadTs, "agent_complete", { command: "spec-health" }, "pm");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      for (const chunk of splitForSlack(markdownToSlack(details))) {
        await postMessage(channelId, chunk, threadTs);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}

// ═══════════════════════════════════════════════════════════
// SPEC-SYNC — post-sprint spec synchronization
// ═══════════════════════════════════════════════════════════

async function handleSpecSync(channelId: string, userId: string) {
  const initMsg = await postMessage(channelId, `:arrows_counterclockwise: *Spec Sync* — comparing last sprint against spec library...`);
  const threadTs = (initMsg as { ts?: string }).ts ?? "";

  const workflow = createWorkflow(threadTs, channelId, userId, "Spec sync");
  workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
  workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
  await saveWorkflow(workflow);

  try {
    const result = await runAgent(
      SPEC_SYNC_SYSTEM,
      [{ role: "user" as const, content: "Run post-sprint spec sync for the last 14 days." }],
      getPMTools(),
      workflow,
      "pm"
    );
    await trace(threadTs, "agent_complete", { command: "spec-sync" }, "pm");

    const { summary, details, actions, confidence } = parseAgentOutput(result.text);
    const actionItems = actions.map((a) => resolveAction(a));

    await postMessage(channelId, markdownToSlack(summary) + formatActionItems(actionItems) + formatConfidence(confidence.level, confidence.reason), threadTs);

    if (details) {
      for (const chunk of splitForSlack(markdownToSlack(details))) {
        await postMessage(channelId, chunk, threadTs);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await postMessage(channelId, `:warning: Error: ${errMsg.slice(0, 300)}`, threadTs);
  }
}
