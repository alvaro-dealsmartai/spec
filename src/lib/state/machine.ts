import type { WorkflowState, WorkflowEvent } from "@/lib/types/workflow";

interface Transition {
  from: WorkflowState | WorkflowState[];
  event: WorkflowEvent["type"];
  to: WorkflowState;
}

const TRANSITIONS: Transition[] = [
  { from: "idle", event: "new_idea", to: "analyzing" },
  { from: "analyzing", event: "message", to: "clarifying_pm" },
  { from: "clarifying_pm", event: "message", to: "clarifying_pm" },
  { from: "clarifying_pm", event: "message", to: "drafting_prd" },
  { from: "drafting_prd", event: "message", to: "prd_review" },
  { from: "prd_review", event: "approve", to: "prd_review" },
  { from: "prd_review", event: "reject", to: "clarifying_pm" },
  { from: "prd_review", event: "evaluate_effort", to: "planning_eng" },
  { from: "planning_eng", event: "message", to: "clarifying_eng" },
  { from: "clarifying_eng", event: "message", to: "clarifying_eng" },
  { from: "clarifying_eng", event: "message", to: "planning_eng" },
  { from: ["planning_eng", "clarifying_eng"], event: "message", to: "routing_to_pm" },
  { from: "routing_to_pm", event: "message", to: "planning_eng" },
  { from: "planning_eng", event: "message", to: "plan_review" },
  { from: "plan_review", event: "approve", to: "delivered" },
  { from: "plan_review", event: "reject", to: "planning_eng" },
  { from: "plan_review", event: "ship_it", to: "delivered" },
];

/**
 * Valid next states from any given state. The AI agent uses this
 * to decide which transition to make; the machine doesn't enforce
 * a single path because the agent needs flexibility.
 */
const VALID_NEXT: Record<WorkflowState, WorkflowState[]> = {
  idle: ["analyzing"],
  analyzing: ["clarifying_pm", "drafting_prd"],
  clarifying_pm: ["clarifying_pm", "drafting_prd"],
  drafting_prd: ["prd_review", "clarifying_pm"],
  prd_review: ["planning_eng", "clarifying_pm", "prd_review"],
  planning_eng: ["clarifying_eng", "plan_review", "routing_to_pm"],
  clarifying_eng: ["clarifying_eng", "planning_eng", "plan_review", "routing_to_pm"],
  routing_to_pm: ["planning_eng", "clarifying_eng"],
  plan_review: ["delivered", "planning_eng", "plan_review"],
  delivered: ["delivered"],
  stale: ["analyzing", "stale"],
  drafting_spec: ["reviewing_spec", "drafting_spec"],
  reviewing_spec: ["drafting_spec", "reviewing_spec"],
};

export function canTransition(
  from: WorkflowState,
  to: WorkflowState
): boolean {
  return VALID_NEXT[from]?.includes(to) ?? false;
}

export function getValidNextStates(current: WorkflowState): WorkflowState[] {
  return VALID_NEXT[current] ?? [];
}

export function isTerminal(state: WorkflowState): boolean {
  return state === "delivered";
}

export function isPMPhase(state: WorkflowState): boolean {
  return ["analyzing", "clarifying_pm", "drafting_prd", "prd_review", "routing_to_pm"].includes(
    state
  );
}

export function isEngPhase(state: WorkflowState): boolean {
  return ["planning_eng", "clarifying_eng", "plan_review"].includes(state);
}

export { TRANSITIONS };
