import Anthropic from "@anthropic-ai/sdk";
import type {
  MessageParam,
  ContentBlockParam,
  ToolResultBlockParam,
  Tool,
} from "@anthropic-ai/sdk/resources/messages";
import { executeTool } from "./tools";
import type { Workflow } from "@/lib/types/workflow";
import { logger } from "@/lib/utils/logger";
import { trace } from "@/lib/utils/tracer";

let _client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!_client) {
    _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return _client;
}

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6";
const MAX_TOKENS = 4096;
const MAX_TOOL_ROUNDS = 10;

export interface AgentResult {
  text: string;
  workflow: Workflow;
  toolsUsed: string[];
}

export async function runAgent(
  systemPrompt: string,
  messages: MessageParam[],
  tools: Tool[],
  workflow: Workflow,
  agentType?: "pm" | "eng"
): Promise<AgentResult> {
  const client = getClient();
  const toolsUsed: string[] = [];
  let currentWorkflow = { ...workflow };
  let conversationMessages = [...messages];
  let rounds = 0;
  const agentStart = Date.now();

  await trace(workflow.id, "agent_start", {
    state: workflow.state,
    toolCount: tools.length,
  }, agentType);

  while (rounds < MAX_TOOL_ROUNDS) {
    rounds++;
    const reqStart = Date.now();

    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: systemPrompt,
      messages: conversationMessages,
      ...(tools.length > 0 ? { tools } : {}),
    });

    const reqDuration = Date.now() - reqStart;

    await trace(workflow.id, "claude_response", {
      round: rounds,
      stopReason: response.stop_reason,
      contentBlocks: response.content.length,
      inputTokens: response.usage?.input_tokens,
      outputTokens: response.usage?.output_tokens,
      durationMs: reqDuration,
    }, agentType);

    logger.info("Claude response", {
      stopReason: response.stop_reason,
      contentBlocks: response.content.length,
      round: rounds,
    });

    const textBlocks = response.content.filter((b) => b.type === "text");
    const toolUseBlocks = response.content.filter((b) => b.type === "tool_use");
    const text = textBlocks.map((b) => ("text" in b ? b.text : "")).join("\n").trim();

    if (toolUseBlocks.length === 0) {
      await trace(workflow.id, "agent_complete", {
        rounds,
        toolsUsed,
        durationMs: Date.now() - agentStart,
        textLength: text.length,
      }, agentType);

      return {
        text: text || "I've completed the task.",
        workflow: currentWorkflow,
        toolsUsed,
      };
    }

    const toolResults: ToolResultBlockParam[] = [];

    for (const block of toolUseBlocks) {
      if (block.type !== "tool_use") continue;

      const toolStart = Date.now();
      await trace(workflow.id, "tool_start", {
        tool: block.name,
        input: JSON.stringify(block.input).slice(0, 500),
      }, agentType);

      toolsUsed.push(block.name);

      try {
        const { result, workflow: updated } = await executeTool(
          block.name,
          block.input as Record<string, unknown>,
          currentWorkflow
        );
        currentWorkflow = updated;

        await trace(workflow.id, "tool_complete", {
          tool: block.name,
          durationMs: Date.now() - toolStart,
          resultLength: result.length,
          resultPreview: result.slice(0, 300),
        }, agentType);

        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: result,
        });
      } catch (err) {
        await trace(workflow.id, "tool_error", {
          tool: block.name,
          error: String(err),
          durationMs: Date.now() - toolStart,
        }, agentType);

        logger.error("Tool execution failed", {
          tool: block.name,
          error: String(err),
        });
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: `Error: ${String(err)}`,
          is_error: true,
        });
      }
    }

    conversationMessages.push({
      role: "assistant",
      content: response.content as ContentBlockParam[],
    });
    conversationMessages.push({
      role: "user",
      content: toolResults,
    });
  }

  conversationMessages.push({
    role: "user",
    content:
      "You have used the maximum number of tool calls. Please provide your final response now based on the information gathered.",
  });

  const finalResponse = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: systemPrompt,
    messages: conversationMessages,
  });

  const text = finalResponse.content
    .filter((b) => b.type === "text")
    .map((b) => ("text" in b ? b.text : ""))
    .join("\n")
    .trim();

  await trace(workflow.id, "agent_complete", {
    rounds,
    toolsUsed,
    durationMs: Date.now() - agentStart,
    textLength: text.length,
    exhaustedRounds: true,
  }, agentType);

  return {
    text: text || "I've completed my analysis. Let me know if you have any questions.",
    workflow: currentWorkflow,
    toolsUsed,
  };
}
