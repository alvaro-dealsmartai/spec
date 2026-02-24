import type { MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { runAgent, type AgentResult } from "../claude";
import { PM_SYSTEM_PROMPT } from "../prompts/pm-system";
import { getPMTools, parseQuestionsFromText } from "../tools";
import { formatThreadHistory } from "../prompts/shared";
import type { Workflow } from "@/lib/types/workflow";
import { saveWorkflow } from "@/lib/state/store";
import { logger } from "@/lib/utils/logger";

function buildMessages(workflow: Workflow): MessageParam[] {
  const history = formatThreadHistory(workflow.context.messages);

  const branchInfo = workflow.context.repoBranch ? ` (branch: ${workflow.context.repoBranch})` : "";
  const repoInfo = workflow.context.repoOwner && workflow.context.repoName
    ? `GitHub repo: ${workflow.context.repoOwner}/${workflow.context.repoName}${branchInfo}`
    : "No GitHub repo configured.";

  const stateContext = [
    `Current workflow state: ${workflow.state}`,
    `Idea: ${workflow.idea.raw}`,
    repoInfo,
    workflow.idea.summary ? `Summary: ${workflow.idea.summary}` : "",
    workflow.pm.questions.length > 0
      ? `Open PM questions: ${workflow.pm.questions.filter((q) => q.status === "open").length} open, ${workflow.pm.questions.filter((q) => q.status === "answered").length} answered`
      : "",
    workflow.pm.prd ? "PRD has been drafted." : "",
    workflow.pm.prdApproved ? "PRD is approved." : "",
  ]
    .filter(Boolean)
    .join("\n");

  let instruction: string;

  switch (workflow.state) {
    case "analyzing":
      instruction = `You just received a new idea. Do a BRIEF codebase check (1-3 tool calls max), then post a brief analysis followed by numbered clarifying questions.
Do NOT just summarize. You MUST end with questions.`;
      break;

    case "clarifying_pm":
      instruction = `The user has answered your questions. Review their answers in the thread history.
DO NOT use any GitHub tools.
- If you need more info, ask 1-3 follow-up questions.
- If you have enough context (blocking questions answered):
  1. Call get_backlog to review ALL current Linear tickets — open, in progress, backlog, everything
  2. Call get_team_velocity to understand current capacity and throughput
  3. Call search_linear_issues with relevant keywords to find related/overlapping work
  4. Then generate the FULL PRD document

  The PRD MUST start with "# Feature:" and include ALL sections.

  The "Suggested Priority & Backlog Context" section is CRITICAL and MUST include:
  - Priority rating (P0/P1/P2) with business rationale
  - SPECIFIC comparison against existing Linear tickets (reference ticket IDs like DEA-XXX)
  - Which existing tickets this is more/less important than, and why
  - Whether any existing tickets overlap, should be combined, or are prerequisites
  - Where this slots in the current sprint/backlog order
  - Team capacity assessment: can the team take this on now or should it wait?
  - Any tickets that should be deprioritized to make room for this

  Do NOT give a generic priority. Reference REAL ticket IDs from the backlog.
  Do NOT just summarize. Output the COMPLETE formatted PRD.`;
      break;

    case "drafting_prd":
      instruction = `Generate the full PRD document now. DO NOT use any GitHub tools.
The PRD MUST start with "# Feature:" and include ALL sections.`;
      break;

    case "prd_review":
      instruction = `The PRD is under review. If the user requested changes, update the PRD.`;
      break;

    case "routing_to_pm":
      instruction = `Engineering has a question for the product team. Route it to Stan/John.`;
      break;

    default:
      instruction = `Take the appropriate next action based on the workflow state and conversation.`;
  }

  return [
    {
      role: "user",
      content: `${stateContext}\n\n--- Thread History ---\n${history}\n\n--- Instructions ---\n${instruction}`,
    },
  ];
}

function detectPRD(text: string): string | null {
  const prdStart = text.indexOf("# Feature");
  if (prdStart === -1) return null;

  let prd = text.slice(prdStart);

  // Strip trailing code block fence if present
  const lastBackticks = prd.lastIndexOf("```");
  if (lastBackticks > prd.length - 10) {
    prd = prd.slice(0, lastBackticks).trim();
  }

  if (prd.includes("## User Stories") || prd.includes("## Acceptance Criteria")) {
    return prd;
  }
  return null;
}

export async function runPMAgent(workflow: Workflow): Promise<AgentResult> {
  logger.info("Running PM agent", {
    workflowId: workflow.id,
    state: workflow.state,
  });

  const messages = buildMessages(workflow);
  const tools = getPMTools();
  const result = await runAgent(PM_SYSTEM_PROMPT, messages, tools, workflow, "pm");

  // Parse questions if present
  if (result.text.match(/\d+\.\s/) && !detectPRD(result.text)) {
    const questions = parseQuestionsFromText(
      result.text, workflow.id, "pm_bot", workflow.triggeredBy
    );
    if (questions.length > 0) {
      result.workflow.pm.questions.push(...questions);
      // Force state to clarifying_pm when questions are asked
      if (result.workflow.state === "analyzing") {
        result.workflow.state = "clarifying_pm";
      }
    }
  }

  // Detect and store PRD, force state transition
  const prd = detectPRD(result.text);
  if (prd) {
    result.workflow.pm.prd = prd;
    result.workflow.state = "prd_review";
    logger.info("PRD detected, forcing state to prd_review", { workflowId: workflow.id });
  }

  await saveWorkflow(result.workflow);
  return result;
}
