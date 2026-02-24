export type WorkflowState =
  | "idle"
  | "analyzing"
  | "clarifying_pm"
  | "drafting_prd"
  | "prd_review"
  | "planning_eng"
  | "clarifying_eng"
  | "routing_to_pm"
  | "plan_review"
  | "delivered"
  | "stale"
  | "drafting_spec"
  | "reviewing_spec";

export type QuestionPriority = "blocking" | "important" | "nice_to_have";
export type QuestionStatus = "open" | "answered" | "skipped";
export type QuestionSource = "pm_bot" | "eng_bot" | "human";

export type MessageRole =
  | "idea"
  | "question"
  | "answer"
  | "document"
  | "approval"
  | "general";

export interface OpenQuestion {
  id: string;
  workflowId: string;
  source: QuestionSource;
  assignedTo: string;
  question: string;
  context?: string;
  priority: QuestionPriority;
  status: QuestionStatus;
  answer?: string;
  answeredBy?: string;
  createdAt: string;
  answeredAt?: string;
}

export interface ThreadMessage {
  ts: string;
  userId: string;
  text: string;
  isBot: boolean;
  role: MessageRole;
}

export interface Workflow {
  id: string;
  channelId: string;
  state: WorkflowState;
  triggeredBy: string;
  createdAt: string;
  updatedAt: string;

  idea: {
    raw: string;
    summary?: string;
  };

  pm: {
    questions: OpenQuestion[];
    answers: Record<string, string>;
    prd?: string;
    prdApproved?: boolean;
    prdApprovedBy?: string;
  };

  eng: {
    questions: OpenQuestion[];
    answers: Record<string, string>;
    codebaseAnalysis?: string;
    plan?: string;
    planApproved?: boolean;
    planApprovedBy?: string;
    estimateDays?: number;
  };

  linear?: {
    epicId?: string;
    issueIds?: string[];
    url?: string;
  };

  spec?: {
    issueIdentifier?: string;
    status?: "draft" | "review" | "approved" | "stale";
    lastCheckedAt?: string;
    doRScore?: number;
  };

  context: {
    messages: ThreadMessage[];
    repoOwner?: string;
    repoName?: string;
    repoBranch?: string;
    relatedIssues?: string[];
    scaffoldBranch?: string;
    scaffoldPR?: string;
  };
}

export interface WorkflowEvent {
  type:
    | "new_idea"
    | "message"
    | "approve"
    | "reject"
    | "evaluate_effort"
    | "ship_it"
    | "status";
  threadId: string;
  channelId: string;
  userId: string;
  text: string;
  ts: string;
}

export function createWorkflow(
  threadId: string,
  channelId: string,
  userId: string,
  ideaText: string
): Workflow {
  const now = new Date().toISOString();
  return {
    id: threadId,
    channelId,
    state: "analyzing",
    triggeredBy: userId,
    createdAt: now,
    updatedAt: now,
    idea: { raw: ideaText },
    pm: { questions: [], answers: {} },
    eng: { questions: [], answers: {} },
    context: {
      messages: [
        {
          ts: threadId,
          userId,
          text: ideaText,
          isBot: false,
          role: "idea",
        },
      ],
    },
  };
}
