import { hyperlinkTickets } from "@/lib/linear/client";

/**
 * Convert GitHub/Claude markdown to Slack mrkdwn format,
 * then hyperlink all DEA-XXX references.
 */
export function markdownToSlack(md: string): string {
  let text = md;

  text = text.replace(/```mermaid\n[\s\S]*?```/g, "");

  text = text.replace(/```(?:markdown|sql|typescript|python)?\n([\s\S]*?)```/g, (_match, code) => {
    return code.split("\n").map((line: string) => `> ${line}`).join("\n");
  });

  text = text.replace(/^#{1}\s+(.+)$/gm, "\n:large_blue_diamond: *$1*\n");
  text = text.replace(/^#{2}\s+(.+)$/gm, "\n*$1*");
  text = text.replace(/^#{3,}\s+(.+)$/gm, "*$1*");
  text = text.replace(/\*\*(.+?)\*\*/g, "*$1*");
  text = text.replace(/^(\s*)-\s*\[x\]\s*/gm, "$1:white_check_mark: ");
  text = text.replace(/^(\s*)-\s*\[\s*\]\s*/gm, "$1:white_small_square: ");

  text = text.replace(/^\|(.+)\|$/gm, (_match, row) => {
    const cells = row.split("|").map((c: string) => c.trim()).filter(Boolean);
    if (cells.every((c: string) => /^[-:]+$/.test(c))) return "";
    return `  ${cells.join("  •  ")}`;
  });

  text = text.replace(/^---+$/gm, "───────────────────");
  text = text.replace(/\n{4,}/g, "\n\n\n");

  // Hyperlink all DEA-XXX references
  text = hyperlinkTickets(text);

  return text.trim();
}

export function extractMermaidImageUrls(md: string): string[] {
  const mermaidBlocks = md.match(/```mermaid\n([\s\S]*?)```/g);
  if (!mermaidBlocks) return [];

  return mermaidBlocks.map((block) => {
    const code = block.replace(/```mermaid\n/, "").replace(/```$/, "").trim();
    const encoded = Buffer.from(code).toString("base64url");
    return `https://mermaid.ink/img/${encoded}?theme=dark`;
  });
}

export function splitForSlack(text: string, maxLen = 3800): string[] {
  if (text.length <= maxLen) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= maxLen) { chunks.push(remaining); break; }
    let breakAt = remaining.lastIndexOf("\n\n", maxLen);
    if (breakAt < maxLen * 0.5) breakAt = remaining.lastIndexOf("\n", maxLen);
    if (breakAt < maxLen * 0.3) breakAt = maxLen;
    chunks.push(remaining.slice(0, breakAt));
    remaining = remaining.slice(breakAt).trimStart();
  }

  return chunks;
}

/**
 * Format action items for Slack. Tags people using their Slack user IDs.
 */
export function formatActionItems(items: Array<{ who: string; userId?: string; action: string }>): string {
  if (items.length === 0) return "";
  const lines = items.map((item) => {
    const mention = item.userId ? `<@${item.userId}>` : item.who;
    return `→ ${mention}: ${item.action}`;
  });
  return `\n*What's Next:*\n${lines.join("\n")}`;
}

/**
 * Format a confidence signal.
 */
export function formatConfidence(level: "high" | "medium" | "low", reason: string): string {
  const emoji = { high: "🟢", medium: "🟡", low: "🔴" };
  const label = { high: "HIGH CONFIDENCE", medium: "MEDIUM CONFIDENCE", low: "LOW CONFIDENCE" };
  return `\n${emoji[level]} *${label[level]}* — ${reason}`;
}
