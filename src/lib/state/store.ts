import { kv } from "@vercel/kv";
import type { Workflow } from "@/lib/types/workflow";
import { logger } from "@/lib/utils/logger";

const WORKFLOW_PREFIX = "wf:";
const WORKFLOW_INDEX = "wf:index";
const TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export async function getWorkflow(
  threadId: string
): Promise<Workflow | null> {
  try {
    return await kv.get<Workflow>(`${WORKFLOW_PREFIX}${threadId}`);
  } catch (err) {
    logger.error("Failed to get workflow", {
      threadId,
      error: String(err),
    });
    return null;
  }
}

export async function saveWorkflow(workflow: Workflow): Promise<void> {
  workflow.updatedAt = new Date().toISOString();
  try {
    await kv.set(`${WORKFLOW_PREFIX}${workflow.id}`, workflow, {
      ex: TTL_SECONDS,
    });
    await kv.sadd(WORKFLOW_INDEX, workflow.id);
  } catch (err) {
    logger.error("Failed to save workflow", {
      workflowId: workflow.id,
      error: String(err),
    });
    throw err;
  }
}

export async function listActiveWorkflows(): Promise<string[]> {
  try {
    return await kv.smembers(WORKFLOW_INDEX);
  } catch {
    return [];
  }
}

export async function removeWorkflowFromIndex(
  threadId: string
): Promise<void> {
  await kv.srem(WORKFLOW_INDEX, threadId);
}

export async function getStaleWorkflows(
  maxAgeHours = 24
): Promise<Workflow[]> {
  const ids = await listActiveWorkflows();
  const cutoff = Date.now() - maxAgeHours * 60 * 60 * 1000;
  const stale: Workflow[] = [];

  for (const id of ids) {
    const wf = await getWorkflow(id);
    if (
      wf &&
      wf.state !== "delivered" &&
      new Date(wf.updatedAt).getTime() < cutoff
    ) {
      stale.push(wf);
    }
  }

  return stale;
}
