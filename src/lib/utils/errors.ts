export class AppError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class SlackVerificationError extends AppError {
  constructor(message = "Invalid Slack request signature") {
    super(message, "SLACK_VERIFICATION_FAILED", 401);
  }
}

export class WorkflowNotFoundError extends AppError {
  constructor(threadId: string) {
    super(`Workflow not found: ${threadId}`, "WORKFLOW_NOT_FOUND", 404, {
      threadId,
    });
  }
}

export class AIError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "AI_ERROR", 500, details);
  }
}

export function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
