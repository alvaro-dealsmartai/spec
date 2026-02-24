import type { MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { runAgent, type AgentResult } from "../claude";
import { ENG_SYSTEM_PROMPT } from "../prompts/eng-system";
import { getEngTools, parseQuestionsFromText } from "../tools";
import { formatThreadHistory } from "../prompts/shared";
import type { Workflow } from "@/lib/types/workflow";
import { saveWorkflow } from "@/lib/state/store";
import { logger } from "@/lib/utils/logger";

function buildMessages(workflow: Workflow): MessageParam[] {
  const history = formatThreadHistory(workflow.context.messages);

  const branchInfo = workflow.context.repoBranch ? ` (branch: ${workflow.context.repoBranch})` : "";
  const repoInfo = workflow.context.repoOwner && workflow.context.repoName
    ? `Target repository: ${workflow.context.repoOwner}/${workflow.context.repoName}${branchInfo}`
    : `Target repository: ${process.env.GITHUB_DEFAULT_OWNER}/${process.env.GITHUB_DEFAULT_REPO}`;

  const stateContext = [
    `Current workflow state: ${workflow.state}`,
    `Feature idea: ${workflow.idea.raw}`,
    repoInfo,
    workflow.idea.summary ? `Summary: ${workflow.idea.summary}` : "",
    workflow.pm.prd ? `\n--- Product Requirements ---\n${workflow.pm.prd}\n---` : "",
    workflow.eng.codebaseAnalysis
      ? `\n--- Previous Codebase Analysis ---\n${workflow.eng.codebaseAnalysis}\n---`
      : "",
    workflow.eng.plan ? `\n--- Engineering Plan ---\n${workflow.eng.plan}\n---` : "",
    workflow.eng.planApproved ? "Plan is APPROVED." : "",
    workflow.eng.estimateDays ? `Effort estimate: ${workflow.eng.estimateDays} days` : "",
  ]
    .filter(Boolean)
    .join("\n");

  let instruction: string;

  switch (workflow.state) {
    case "planning_eng":
      instruction = `Analyze the codebase (use tools) and generate a detailed architecture plan.
The plan MUST be in a markdown code block and start with "# Engineering Plan:".
Include ALL sections: Overview, Architecture Decisions, Implementation Steps, Files to Create/Modify, Database Changes, API Changes, Testing Strategy, Risks, Effort Estimate.`;
      break;

    case "clarifying_eng":
      instruction = `The engineer has answered your questions. Review answers in thread history.
DO NOT use GitHub tools. If ready, generate the architecture plan.`;
      break;

    case "delivered":
      instruction = `The plan has been APPROVED. You MUST now do these steps IN ORDER:

1. Call create_linear_epic to create the Linear epic. The epic description MUST include BOTH the full PRD and the full Engineering Plan. Use subtasks for each implementation step.

2. Call scaffold_code to create a feature branch with boilerplate files. Use branch name "ai/{ticket_id}-{short-slug}". Generate real boilerplate files based on the "Files to Create/Modify" section of the engineering plan. Each file should contain:
   - Proper imports and module structure for the project's tech stack
   - Interface/type definitions
   - Stub functions with TODO comments explaining what to implement
   - Any boilerplate patterns observed in the codebase

3. Respond with a brief delivery summary including the Linear link AND the PR link.

DO NOT regenerate the plan. DO NOT analyze the codebase.`;
      break;

    default:
      instruction = `Take the appropriate engineering action based on the current state.`;
  }

  return [
    {
      role: "user",
      content: `${stateContext}\n\n--- Thread History ---\n${history}\n\n--- Instructions ---\n${instruction}`,
    },
  ];
}

function detectPlan(text: string): string | null {
  // Find the plan start marker
  const planStart = text.indexOf("# Engineering Plan");
  if (planStart === -1) return null;

  // Extract everything from the plan header onwards
  let plan = text.slice(planStart);

  // If it's wrapped in a markdown code block, strip the trailing ```
  // but be careful not to strip inner code blocks (like mermaid)
  const lastBackticks = plan.lastIndexOf("```");
  const lastMermaidEnd = plan.lastIndexOf("```\n\n##");
  if (lastBackticks > lastMermaidEnd && lastBackticks > plan.length - 10) {
    plan = plan.slice(0, lastBackticks).trim();
  }

  if (plan.includes("## Implementation Steps") || plan.includes("## Architecture Decisions")) {
    return plan;
  }
  return null;
}

function extractEstimate(text: string): number | null {
  const match = text.match(/\*\*Total\*\*\s*\|\s*\*\*(\d+(?:\.\d+)?)\*\*/);
  return match ? parseFloat(match[1]) : null;
}

export async function runEngAgent(workflow: Workflow): Promise<AgentResult> {
  logger.info("Running Eng agent", {
    workflowId: workflow.id,
    state: workflow.state,
  });

  const messages = buildMessages(workflow);
  const tools = getEngTools();
  const result = await runAgent(ENG_SYSTEM_PROMPT, messages, tools, workflow, "eng");

  // Detect and store plan, force state transition
  const plan = detectPlan(result.text);
  if (plan && workflow.state !== "delivered") {
    result.workflow.eng.plan = plan;
    result.workflow.state = "plan_review";
    logger.info("Eng plan detected, forcing state to plan_review", { workflowId: workflow.id });
  }

  // Extract effort estimate
  const estimate = extractEstimate(result.text);
  if (estimate) {
    result.workflow.eng.estimateDays = estimate;
  }

  // Parse questions if present (and no plan detected)
  if (!plan && result.text.match(/\d+\.\s.*\[blocking\]/i)) {
    const questions = parseQuestionsFromText(
      result.text, workflow.id, "eng_bot", ""
    );
    if (questions.length > 0) {
      result.workflow.eng.questions.push(...questions);
      if (result.workflow.state === "planning_eng") {
        result.workflow.state = "clarifying_eng";
      }
    }
  }

  await saveWorkflow(result.workflow);
  return result;
}
