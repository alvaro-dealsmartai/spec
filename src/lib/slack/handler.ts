import { postMessage, addReaction } from "./client";
import { runAgent } from "@/lib/ai/claude";
import { getPMTools, getEngTools } from "@/lib/ai/tools";
import { createWorkflow } from "@/lib/types/workflow";
import { getWorkflow, saveWorkflow } from "@/lib/state/store";
import { logger } from "@/lib/utils/logger";
import { markdownToSlack, splitForSlack } from "@/lib/utils/markdown";
import { trace } from "@/lib/utils/tracer";
import { acquireRateLimit } from "@/lib/utils/rate-limit";
import { handlePRDAnswers } from "@/app/api/slack/commands/route";
import { kv } from "@vercel/kv";

interface SlackEvent {
  type: string;
  subtype?: string;
  channel: string;
  user?: string;
  bot_id?: string;
  text?: string;
  ts: string;
  thread_ts?: string;
}

const ASSISTANT_PROMPT = `You are the DealSmart AI Assistant. You help the product team with questions about their codebase, backlog, priorities, and product decisions.

You have access to tools to:
- Analyze the GitHub codebase (file tree, file contents, code search)
- View recent Git commits and compare branches (get_recent_commits, compare_branches)
- Search and review Linear issues
- Check team velocity and backlog

Answer questions concisely and actionably. Reference specific Linear ticket IDs (DEA-XXX) and file paths when relevant. Use Slack formatting (*bold*, \`code\`, bullet points).

If someone asks about priorities, check the backlog first. If someone asks about implementation, check the codebase first. If someone asks what changed recently, use get_recent_commits. If someone asks a general question, answer from your knowledge.

You can tag team members in your responses using @Name format:
@Stan, @Alvaro, @John, @Morgan, @Gui, @Douglas
The system converts these to proper Slack mentions automatically. Use them when someone asks you to tag or notify a person.

You are NOT running a formal workflow. You are a helpful assistant that answers questions and provides insights. Be conversational and direct.`;

function resolveSlackMentions(text: string): string {
  const nameMap: Record<string, string | undefined> = {
    stan: process.env.STAN_USER_ID,
    alvaro: process.env.ALVARO_USER_ID,
    john: process.env.JOHN_USER_ID,
    morgan: process.env.MORGAN_USER_ID,
    gui: process.env.GUI_USER_ID,
    douglas: process.env.DOUGLAS_USER_ID,
  };

  return text.replace(/@(Stan|Alvaro|John|Morgan|Gui|Douglas)\b/gi, (_match, name: string) => {
    const id = nameMap[name.toLowerCase()];
    return id ? `<@${id}>` : `@${name}`;
  });
}

export async function handleSlackEvent(event: SlackEvent) {
  if (event.bot_id || event.subtype === "bot_message") return;
  if (!event.text || !event.user) return;

  const text = event.text;
  const channel = event.channel;
  const ts = event.ts;
  const threadTs = event.thread_ts;

  // Check if this is a reply in a PRD thread (answers to clarifying questions)
  if (threadTs) {
    const prdState = await kv.get<{ idea: string; phase: string }>(`prd:${threadTs}`);
    if (prdState && prdState.phase === "awaiting_answers") {
      const answerText = text.replace(/<@[A-Z0-9]+>/g, "").replace(/\s+/g, " ").trim();
      if (answerText) {
        await handlePRDAnswers(threadTs, channel, event.user, answerText);
        return;
      }
    }
  }

  const isBotMention = text.includes(`<@${process.env.SLACK_BOT_USER_ID}>`) ||
    text.toLowerCase().includes("@dealsmart");

  // If it's a thread reply, check if the bot is already in this conversation
  const isActiveThread = threadTs ? !!(await getWorkflow(threadTs)) : false;

  // Respond if: explicitly @mentioned OR replying in an active bot thread
  if (!isBotMention && !isActiveThread) return;

  const question = text.replace(/<@[A-Z0-9]+>/g, "").replace(/\s+/g, " ").trim();
  if (!question) {
    await postMessage(channel, "Hey! Ask me anything about the backlog, codebase, or priorities. You can also use `/dealsmart help` for specific commands.", ts);
    return;
  }

  const rateLimited = !(await acquireRateLimit(`ask:${event.user}`, 40, 60));
  if (rateLimited) {
    await postMessage(channel, "⏱️ Too many questions too fast. Give me a moment.", ts);
    return;
  }

  logger.info("Assistant question", { channel, user: event.user, question: question.slice(0, 100) });
  await addReaction(channel, ts, "eyes");

  const replyTs = threadTs || ts;

  const existingWorkflow = threadTs ? await getWorkflow(threadTs) : null;
  const workflow = existingWorkflow || createWorkflow(replyTs, channel, event.user, question);
  if (!existingWorkflow) {
    workflow.context.repoOwner = process.env.GITHUB_DEFAULT_OWNER;
    workflow.context.repoName = process.env.GITHUB_DEFAULT_REPO;
    await saveWorkflow(workflow);
    await trace(workflow.id, "workflow_created", { question: question.slice(0, 200) });
  }

  workflow.context.messages.push({
    ts, userId: event.user, text: question, isBot: false, role: "general",
  });
  await saveWorkflow(workflow);

  const isEngQuestion = /\b(implement|code|architect|build|file|database|api|schema|migration|how\s+to\s+build)\b/i.test(question);
  const tools = isEngQuestion ? getEngTools() : getPMTools();
  const agentType = isEngQuestion ? "eng" as const : "pm" as const;

  const history = workflow.context.messages
    .map((m) => `[${m.isBot ? "Bot" : "User"}]: ${m.text}`)
    .join("\n\n");

  const messages = [{
    role: "user" as const,
    content: `${history}\n\n--- Current Question ---\n${question}`,
  }];

  try {
    await trace(workflow.id, "agent_start", { question: question.slice(0, 100) }, agentType);

    const result = await runAgent(ASSISTANT_PROMPT, messages, tools, workflow, agentType);

    await trace(workflow.id, "agent_complete", {
      toolsUsed: result.toolsUsed,
      responseLength: result.text.length,
    }, agentType);

    workflow.context.messages.push({
      ts: "", userId: "bot", text: result.text, isBot: true, role: "general",
    });
    await saveWorkflow(workflow);

    const formatted = resolveSlackMentions(markdownToSlack(result.text));
    for (const chunk of splitForSlack(formatted)) {
      await postMessage(channel, chunk, replyTs);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logger.error("Assistant failed", { error: errMsg });
    await trace(workflow.id, "agent_error", { error: errMsg }, agentType);
    await postMessage(channel, `:warning: ${errMsg.slice(0, 300)}`, replyTs);
  }
}
