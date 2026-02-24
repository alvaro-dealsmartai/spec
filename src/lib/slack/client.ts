import { WebClient } from "@slack/web-api";

let _client: WebClient | null = null;

export function getSlackClient(): WebClient {
  if (!_client) {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) throw new Error("SLACK_BOT_TOKEN is not set");
    _client = new WebClient(token);
  }
  return _client;
}

export async function postMessage(
  channel: string,
  text: string,
  threadTs?: string,
  blocks?: unknown[]
) {
  const client = getSlackClient();
  const safeText = text?.trim() || (blocks ? "..." : "(no response)");
  return client.chat.postMessage({
    channel,
    text: safeText,
    thread_ts: threadTs,
    blocks: blocks as never,
    unfurl_links: false,
  });
}

export async function addReaction(
  channel: string,
  timestamp: string,
  emoji: string
) {
  const client = getSlackClient();
  try {
    await client.reactions.add({ channel, timestamp, name: emoji });
  } catch {
    // Reaction may already exist
  }
}

export async function getThreadMessages(
  channel: string,
  threadTs: string
): Promise<Array<{ user?: string; text?: string; ts?: string; bot_id?: string }>> {
  const client = getSlackClient();
  const result = await client.conversations.replies({
    channel,
    ts: threadTs,
    limit: 200,
  });
  return (result.messages ?? []) as Array<{
    user?: string;
    text?: string;
    ts?: string;
    bot_id?: string;
  }>;
}

export async function getUserName(userId: string): Promise<string> {
  const client = getSlackClient();
  try {
    const result = await client.users.info({ user: userId });
    return (
      (result.user as { real_name?: string })?.real_name ?? userId
    );
  } catch {
    return userId;
  }
}
