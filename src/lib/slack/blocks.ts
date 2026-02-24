/**
 * Slack Block Kit builders for structured bot messages.
 */

export function headerBlock(text: string) {
  return { type: "header", text: { type: "plain_text", text, emoji: true } };
}

export function markdownBlock(text: string) {
  return { type: "section", text: { type: "mrkdwn", text } };
}

export function divider() {
  return { type: "divider" };
}

export function prdReviewButtons(workflowId: string) {
  return [
    markdownBlock(":memo: *PRD is ready for review*"),
    {
      type: "actions",
      block_id: `prd_review_${workflowId}`,
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: ":white_check_mark: Approve PRD", emoji: true },
          style: "primary",
          action_id: "approve_prd",
          value: workflowId,
        },
        {
          type: "button",
          text: { type: "plain_text", text: ":pencil2: Request Changes", emoji: true },
          style: "danger",
          action_id: "reject_prd",
          value: workflowId,
        },
      ],
    },
  ];
}

export function planReviewButtons(workflowId: string, estimateDays?: number, alvaroTag?: string) {
  const who = alvaroTag || "Engineering team";
  const summary = estimateDays
    ? `:clipboard: ${who} — *Engineering plan ready for review* — Estimated effort: *${estimateDays} days*`
    : `:clipboard: ${who} — *Engineering plan ready for review*`;

  return [
    markdownBlock(summary),
    {
      type: "actions",
      block_id: `plan_review_${workflowId}`,
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: ":white_check_mark: Approve & Create Linear", emoji: true },
          style: "primary",
          action_id: "approve_plan",
          value: workflowId,
        },
        {
          type: "button",
          text: { type: "plain_text", text: ":pencil2: Request Changes", emoji: true },
          style: "danger",
          action_id: "reject_plan",
          value: workflowId,
        },
      ],
    },
  ];
}

export function statusBlock(
  state: string,
  summary: string,
  estimate?: number
) {
  const stateEmoji: Record<string, string> = {
    analyzing: ":mag:",
    clarifying_pm: ":question:",
    drafting_prd: ":memo:",
    prd_review: ":eyes:",
    planning_eng: ":gear:",
    clarifying_eng: ":wrench:",
    routing_to_pm: ":leftwards_arrow_with_hook:",
    plan_review: ":clipboard:",
    delivered: ":white_check_mark:",
    stale: ":hourglass:",
  };

  let text = `${stateEmoji[state] ?? ":robot_face:"} *Status:* \`${state}\`\n${summary}`;
  if (estimate) {
    text += `\n*Estimated effort:* ${estimate} day${estimate !== 1 ? "s" : ""}`;
  }

  return [markdownBlock(text)];
}

export function questionsBlock(
  questions: Array<{ id: string; question: string; priority: string }>
) {
  const lines = questions.map(
    (q, i) =>
      `${i + 1}. ${q.priority === "blocking" ? ":red_circle:" : ":large_blue_circle:"} ${q.question}`
  );
  return markdownBlock(lines.join("\n"));
}
