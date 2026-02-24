import { kv } from "@vercel/kv";
import { logger } from "./logger";

const TRACE_TTL = 60 * 60 * 24 * 7; // 7 days

export type TraceEventType =
  | "workflow_created"
  | "workflow_state_change"
  | "agent_start"
  | "agent_complete"
  | "agent_error"
  | "claude_request"
  | "claude_response"
  | "tool_start"
  | "tool_complete"
  | "tool_error"
  | "message_posted"
  | "approval"
  | "guardian_start"
  | "guardian_complete";

export interface TraceEvent {
  id: string;
  workflowId: string;
  type: TraceEventType;
  timestamp: string;
  agent?: "pm" | "eng";
  data: Record<string, unknown>;
}

function eventId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function trace(
  workflowId: string,
  type: TraceEventType,
  data: Record<string, unknown>,
  agent?: "pm" | "eng"
): Promise<void> {
  const event: TraceEvent = {
    id: eventId(),
    workflowId,
    type,
    timestamp: new Date().toISOString(),
    agent,
    data,
  };

  try {
    const key = `trace:${workflowId}:${event.id}`;
    await kv.set(key, event, { ex: TRACE_TTL });
    await kv.zadd(`traces:${workflowId}`, { score: Date.now(), member: event.id });
    await kv.expire(`traces:${workflowId}`, TRACE_TTL);

    // Update global activity feed
    await kv.lpush("dashboard:activity", JSON.stringify(event));
    await kv.ltrim("dashboard:activity", 0, 99);

    // Update tool usage counters
    if (type === "tool_complete" || type === "tool_start") {
      const toolName = data.tool as string;
      if (toolName) {
        await kv.hincrby("dashboard:tool_usage", toolName, 1);
        await kv.hset("dashboard:tool_last_used", { [toolName]: new Date().toISOString() });
      }
    }

    // Update workflow count
    if (type === "workflow_created") {
      await kv.incr("dashboard:total_workflows");
    }

    if (type === "agent_error" || type === "tool_error") {
      await kv.incr("dashboard:total_errors");
    }

    if (type === "claude_response") {
      const inputTokens = (data.inputTokens as number) ?? 0;
      const outputTokens = (data.outputTokens as number) ?? 0;
      if (inputTokens > 0 || outputTokens > 0) {
        const today = new Date().toISOString().slice(0, 10);
        await Promise.all([
          inputTokens > 0 ? kv.incrby("dashboard:tokens:input", inputTokens) : Promise.resolve(),
          outputTokens > 0 ? kv.incrby("dashboard:tokens:output", outputTokens) : Promise.resolve(),
          inputTokens > 0 ? kv.incrby(`dashboard:tokens:daily:${today}:input`, inputTokens) : Promise.resolve(),
          outputTokens > 0 ? kv.incrby(`dashboard:tokens:daily:${today}:output`, outputTokens) : Promise.resolve(),
        ]);
        await kv.expire(`dashboard:tokens:daily:${today}:input`, 90 * 86400);
        await kv.expire(`dashboard:tokens:daily:${today}:output`, 90 * 86400);
      }
    }
  } catch (err) {
    logger.warn("Trace write failed (non-fatal)", { error: String(err) });
  }
}

export async function getTraceEvents(workflowId: string): Promise<TraceEvent[]> {
  try {
    const eventIds = await kv.zrange(`traces:${workflowId}`, 0, -1) as string[];
    if (!eventIds || eventIds.length === 0) return [];

    const events: TraceEvent[] = [];
    for (const id of eventIds) {
      const event = await kv.get<TraceEvent>(`trace:${workflowId}:${id}`);
      if (event) events.push(event);
    }
    return events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  } catch {
    return [];
  }
}

export async function getActivityFeed(limit = 50): Promise<TraceEvent[]> {
  try {
    const raw = await kv.lrange("dashboard:activity", 0, limit - 1) as string[];
    return raw.map((r) => (typeof r === "string" ? JSON.parse(r) : r) as TraceEvent);
  } catch {
    return [];
  }
}

export async function getDashboardStats(): Promise<{
  totalWorkflows: number;
  totalErrors: number;
  toolUsage: Record<string, number>;
  toolLastUsed: Record<string, string>;
  tokens: { input: number; output: number; todayInput: number; todayOutput: number };
}> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [totalWorkflows, totalErrors, toolUsage, toolLastUsed, inputTokens, outputTokens, todayInput, todayOutput] = await Promise.all([
      kv.get<number>("dashboard:total_workflows"),
      kv.get<number>("dashboard:total_errors"),
      kv.hgetall<Record<string, number>>("dashboard:tool_usage"),
      kv.hgetall<Record<string, string>>("dashboard:tool_last_used"),
      kv.get<number>("dashboard:tokens:input"),
      kv.get<number>("dashboard:tokens:output"),
      kv.get<number>(`dashboard:tokens:daily:${today}:input`),
      kv.get<number>(`dashboard:tokens:daily:${today}:output`),
    ]);

    return {
      totalWorkflows: totalWorkflows ?? 0,
      totalErrors: totalErrors ?? 0,
      toolUsage: toolUsage ?? {},
      toolLastUsed: toolLastUsed ?? {},
      tokens: {
        input: inputTokens ?? 0,
        output: outputTokens ?? 0,
        todayInput: todayInput ?? 0,
        todayOutput: todayOutput ?? 0,
      },
    };
  } catch {
    return { totalWorkflows: 0, totalErrors: 0, toolUsage: {}, toolLastUsed: {}, tokens: { input: 0, output: 0, todayInput: 0, todayOutput: 0 } };
  }
}
