import { LinearClient } from "@linear/sdk";
import { logger } from "@/lib/utils/logger";

let _client: LinearClient | null = null;

function getClient(): LinearClient {
  if (!_client) {
    const key = process.env.LINEAR_API_KEY;
    if (!key) throw new Error("LINEAR_API_KEY is not set");
    _client = new LinearClient({ apiKey: key });
  }
  return _client;
}

function teamId() {
  return process.env.LINEAR_TEAM_ID ?? "";
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const key = process.env.LINEAR_API_KEY;
  if (!key) throw new Error("LINEAR_API_KEY is not set");

  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { "Authorization": key, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`Linear API HTTP ${res.status}: ${await res.text()}`);
  }

  const json = await res.json() as { data: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(`Linear GraphQL: ${json.errors.map((e) => e.message).join(", ")}`);
  }
  return json.data;
}

const LINEAR_ORG = "dealsmartai";

export function ticketUrl(identifier: string): string {
  return `https://linear.app/${LINEAR_ORG}/issue/${identifier}`;
}

export function slackLink(identifier: string): string {
  return `<${ticketUrl(identifier)}|${identifier}>`;
}

const knownTickets = new Map<string, string>();

export function hyperlinkTickets(text: string): string {
  let cleaned = text.replace(/\(https?:\/\/linear\.app\/[^\s)]+\)/g, "");
  cleaned = cleaned.replace(/https?:\/\/linear\.app\/\S+/g, "");
  return cleaned.replace(/(?<![\|\/])\b(DEA-\d+)\b(?![^<]*>)/g, (match) => {
    const url = knownTickets.get(match) || ticketUrl(match);
    return `<${url}|${match}>`;
  });
}

// ─── Search ──────────────────────────────────────────────

export async function searchIssues(query: string): Promise<string> {
  const client = getClient();
  try {
    const results = await client.searchIssues(query, { first: 10 });
    if (results.nodes.length === 0) return `No Linear issues found for "${query}"`;

    const issues = await Promise.all(
      results.nodes.map(async (issue) => {
        const state = await issue.state;
        knownTickets.set(issue.identifier, issue.url);
        return `  ${issue.identifier}: ${issue.title} [${state?.name ?? "unknown"}] (priority: ${issue.priority})`;
      })
    );
    return `Linear issues matching "${query}":\n${issues.join("\n")}`;
  } catch (err) {
    logger.error("searchIssues failed", { query, error: String(err) });
    return `Error searching Linear: ${String(err)}`;
  }
}

// ─── Create Structured Ticket ────────────────────────────

interface SubTask {
  title: string;
  description: string;
  estimate?: number;
}

interface CreateTicketOptions {
  title: string;
  description: string;
  fullContent?: string;
  subtasks?: SubTask[];
  priority?: number;
  estimate?: number;
  labels?: string[];
  parentId?: string;
}

export async function createStructuredTicket(opts: CreateTicketOptions): Promise<{
  id: string; identifier: string; url: string; subIssueIds: string[];
}> {
  const client = getClient();
  const tid = teamId();

  const labelIds: string[] = [];
  if (opts.labels && opts.labels.length > 0) {
    try {
      const allLabels = await client.issueLabels({ first: 100 });
      for (const name of opts.labels) {
        const match = allLabels.nodes.find((l) => l.name.toLowerCase() === name.toLowerCase());
        if (match) labelIds.push(match.id);
      }
    } catch {
      logger.warn("Could not resolve label IDs", { labels: opts.labels });
    }
  }

  const issueResult = await client.createIssue({
    teamId: tid, title: opts.title, description: opts.description,
    priority: opts.priority ?? 3, estimate: opts.estimate,
    labelIds: labelIds.length > 0 ? labelIds : undefined, parentId: opts.parentId,
  });

  const issue = await issueResult.issue;
  if (!issue) throw new Error("Failed to create ticket");

  if (opts.fullContent) {
    try { await client.createComment({ issueId: issue.id, body: opts.fullContent }); }
    catch (err) { logger.warn("Failed to add comment", { error: String(err) }); }
  }

  const subIssueIds: string[] = [];
  if (opts.subtasks) {
    for (const sub of opts.subtasks) {
      try {
        const subResult = await client.createIssue({
          teamId: tid, title: sub.title, description: sub.description,
          priority: opts.priority ?? 3, estimate: sub.estimate,
          parentId: issue.id, labelIds: labelIds.length > 0 ? labelIds : undefined,
        });
        const subIssue = await subResult.issue;
        if (subIssue) subIssueIds.push(subIssue.id);
      } catch { logger.warn("Failed to create sub-issue", { title: sub.title }); }
    }
  }

  knownTickets.set(issue.identifier, issue.url);
  logger.info("Created structured ticket", { id: issue.id, identifier: issue.identifier, subtasks: subIssueIds.length });

  return { id: issue.id, identifier: issue.identifier, url: issue.url, subIssueIds };
}

export async function createEpic(
  title: string, description: string, subtasks: SubTask[] = [],
  priority: number = 3, totalEstimate?: number
): Promise<{ epicId: string; issueIds: string[]; url: string }> {
  const result = await createStructuredTicket({ title, description, subtasks, priority, estimate: totalEstimate });
  return { epicId: result.id, issueIds: result.subIssueIds, url: result.url };
}

// ─── Add Labels ──────────────────────────────────────────

export async function addLabelsToTicket(issueIdentifier: string, labelNames: string[]): Promise<void> {
  const client = getClient();
  try {
    const results = await client.searchIssues(issueIdentifier, { first: 1 });
    const searchResult = results.nodes[0];
    if (!searchResult) return;

    const issue = await client.issue(searchResult.id);
    const existingLabels = await issue.labels();
    const existingIds = existingLabels.nodes.map((l) => l.id);

    const allLabels = await client.issueLabels({ first: 100 });
    const newIds = labelNames
      .map((name) => allLabels.nodes.find((l) => l.name.toLowerCase() === name.toLowerCase())?.id)
      .filter(Boolean) as string[];

    const combined = [...new Set([...existingIds, ...newIds])];
    await issue.update({ labelIds: combined });
  } catch (err) { logger.warn("addLabelsToTicket failed", { issueIdentifier, error: String(err) }); }
}

// ─── Add Comment ─────────────────────────────────────────

export async function addCommentToTicket(issueIdentifier: string, body: string): Promise<void> {
  const client = getClient();
  try {
    const results = await client.searchIssues(issueIdentifier, { first: 1 });
    const searchResult = results.nodes[0];
    if (!searchResult) return;
    await client.createComment({ issueId: searchResult.id, body });
  } catch (err) { logger.warn("addCommentToTicket failed", { error: String(err) }); }
}

// ─── Check Design Ready ─────────────────────────────────

export async function checkDesignReady(issueIdentifier: string): Promise<{ ready: boolean; hasDesignLinks: boolean; labels: string[] }> {
  const client = getClient();
  try {
    const results = await client.searchIssues(issueIdentifier, { first: 1 });
    const searchResult = results.nodes[0];
    if (!searchResult) return { ready: false, hasDesignLinks: false, labels: [] };

    const issue = await client.issue(searchResult.id);
    const labels = await issue.labels();
    const labelNames = labels.nodes.map((l) => l.name);
    const designReady = labelNames.some((l) => l.toLowerCase().includes("design-ready"));
    const desc = issue.description ?? "";
    const hasDesignLinks = /figma\.com|prototype|design/i.test(desc);

    return { ready: designReady, hasDesignLinks, labels: labelNames };
  } catch { return { ready: false, hasDesignLinks: false, labels: [] }; }
}

// ─── Velocity — all completed/canceled, counts everything ─

export async function getTeamVelocity(): Promise<string> {
  try {
    const cutoff90 = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const cutoff7 = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const cutoff30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const result = await gql<{ all: { nodes: Array<{ identifier: string; title: string; estimate: number | null; completedAt: string | null; state: { name: string } | null; assignee: { name: string } | null }> }; recent: { nodes: Array<{ identifier: string; title: string; state: { name: string } | null; assignee: { name: string } | null }> } }>(
      `query($teamId: ID!) {
        all: issues(filter: { team: { id: { eq: $teamId } }, state: { type: { in: ["completed", "canceled"] } }, completedAt: { gte: "${cutoff90}" } }, first: 100) {
          nodes { identifier title estimate completedAt state { name } assignee { name } }
        }
        recent: issues(filter: { team: { id: { eq: $teamId } }, state: { type: { in: ["completed", "canceled"] } }, completedAt: { gte: "${cutoff7}" } }, first: 50) {
          nodes { identifier title state { name } assignee { name } }
        }
      }`,
      { teamId: teamId() }
    );

    const all = result.all.nodes;
    const recent = result.recent.nodes;
    const last30 = all.filter((i) => i.completedAt && new Date(i.completedAt) >= new Date(cutoff30));

    const withEstimates = all.filter((i) => i.estimate);
    const totalEstimated = withEstimates.reduce((s, i) => s + (i.estimate ?? 0), 0);

    // Per-person breakdown
    const byPerson: Record<string, { total: number; last30: number; last7: number }> = {};
    for (const issue of all) {
      const name = issue.assignee?.name ?? "Unassigned";
      if (!byPerson[name]) byPerson[name] = { total: 0, last30: 0, last7: 0 };
      byPerson[name].total++;
    }
    for (const issue of last30) {
      const name = issue.assignee?.name ?? "Unassigned";
      if (byPerson[name]) byPerson[name].last30++;
    }
    for (const issue of recent) {
      const name = issue.assignee?.name ?? "Unassigned";
      if (!byPerson[name]) byPerson[name] = { total: 0, last30: 0, last7: 0 };
      byPerson[name].last7++;
    }

    const personLines = Object.entries(byPerson)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([name, d]) => `  ${name}: ${d.total} total (${d.last30} last 30d, ${d.last7} last 7d)`);

    const lines = [
      `Team velocity (last 90 days):`,
      `  Total completed/closed: ${all.length}`,
      `  Last 30 days: ${last30.length}`,
      `  Last 7 days: ${recent.length}`,
      `  Issues per month: ~${Math.round(all.length / 3)}`,
      `  With estimates: ${withEstimates.length} of ${all.length} (${all.length > 0 ? Math.round((withEstimates.length / all.length) * 100) : 0}%)`,
      totalEstimated > 0 ? `  Total estimated days: ${totalEstimated}` : "",
      totalEstimated > 0 ? `  Avg estimate: ${(totalEstimated / withEstimates.length).toFixed(1)} days` : "",
      "",
      `By team member:`,
      ...personLines,
      "",
      `Shipped last 7 days (${recent.length}):`,
      ...recent.slice(0, 15).map((i) => `  ${i.identifier} [${i.state?.name ?? "?"}] ${i.title.slice(0, 60)} — ${i.assignee?.name ?? "unassigned"}`),
    ].filter(Boolean);

    return lines.join("\n");
  } catch (err) {
    logger.error("getTeamVelocity failed", { error: String(err) });
    return `Error fetching velocity: ${String(err)}`;
  }
}

// ─── Backlog — ALL states for full picture ───────────────

export async function getBacklog(): Promise<string> {
  try {
    const result = await gql<{ issues: { nodes: Array<{
      id: string; identifier: string; title: string; url: string;
      priority: number; estimate: number | null;
      state: { name: string; type: string } | null;
      labels: { nodes: Array<{ name: string }> };
      parent: { identifier: string } | null;
      assignee: { name: string } | null;
    }> } }>(
      `query($teamId: ID!) {
        issues(filter: { team: { id: { eq: $teamId } } }, first: 100) {
          nodes {
            id identifier title url priority estimate
            state { name type }
            labels { nodes { name } }
            parent { identifier }
            assignee { name }
          }
        }
      }`,
      { teamId: teamId() }
    );

    const issues = result.issues.nodes;

    // Group by state type for summary
    const byState: Record<string, number> = {};
    for (const issue of issues) {
      const state = issue.state?.name ?? "Unknown";
      byState[state] = (byState[state] ?? 0) + 1;
    }

    const lines: string[] = [
      `All tickets (${issues.length}):`,
      `State breakdown: ${Object.entries(byState).map(([s, c]) => `${s}: ${c}`).join(", ")}`,
      "",
    ];

    for (const issue of issues) {
      const est = issue.estimate ? `${issue.estimate}d` : "no est";
      const pri = ["", "Urgent", "High", "Medium", "Low"][issue.priority] ?? "None";
      const labelNames = issue.labels.nodes.map((l) => l.name).join(", ");
      const designReady = issue.labels.nodes.some((l) => l.name.toLowerCase().includes("design-ready"));
      const parentInfo = issue.parent ? ` (child of ${issue.parent.identifier})` : "";
      const designTag = designReady ? " ✅design-ready" : "";
      const assignee = issue.assignee ? ` @${issue.assignee.name}` : "";

      knownTickets.set(issue.identifier, issue.url);
      lines.push(`  ${issue.identifier} [${pri}] [${issue.state?.name ?? "?"}] ${issue.title} (${est})${assignee}${parentInfo}${designTag}${labelNames ? ` [labels: ${labelNames}]` : ""}`);
    }
    return lines.join("\n");
  } catch (err) {
    logger.error("getBacklog failed", { error: String(err) });
    return `Error fetching backlog: ${String(err)}`;
  }
}

// ─── Pipeline State (single GraphQL call) ────────────────

export interface PipelineTicket {
  identifier: string; title: string; url: string; state: string;
  priority: string; estimate: number | null; labels: string[];
  assignee: string | null; updatedAt: string; createdAt: string;
  parentIdentifier: string | null;
}

export async function getPipelineState(): Promise<PipelineTicket[]> {
  try {
    const result = await gql<{ issues: { nodes: Array<{
      identifier: string; title: string; url: string; priority: number;
      estimate: number | null; updatedAt: string; createdAt: string;
      state: { name: string } | null;
      labels: { nodes: Array<{ name: string }> };
      assignee: { name: string } | null;
      parent: { identifier: string } | null;
    }> } }>(
      `query($teamId: ID!) {
        issues(filter: { team: { id: { eq: $teamId } }, state: { type: { in: ["backlog", "unstarted", "started", "triage", "completed"] } } }, first: 100) {
          nodes {
            identifier title url priority estimate updatedAt createdAt
            state { name }
            labels { nodes { name } }
            assignee { name }
            parent { identifier }
          }
        }
      }`,
      { teamId: teamId() }
    );

    return result.issues.nodes.map((issue) => ({
      identifier: issue.identifier, title: issue.title, url: issue.url,
      state: issue.state?.name ?? "Unknown",
      priority: ["None", "Urgent", "High", "Medium", "Low"][issue.priority] ?? "None",
      estimate: issue.estimate ?? null,
      labels: issue.labels.nodes.map((l) => l.name),
      assignee: issue.assignee?.name ?? null,
      updatedAt: issue.updatedAt, createdAt: issue.createdAt,
      parentIdentifier: issue.parent?.identifier ?? null,
    }));
  } catch (err) {
    logger.error("getPipelineState failed", { error: String(err) });
    return [];
  }
}

// ─── Issue Detail ─────────────────────────────────────────

export interface IssueDetail {
  id: string;
  identifier: string;
  title: string;
  description: string | null;
  url: string;
  state: { name: string; type: string } | null;
  labels: Array<{ id: string; name: string }>;
  assignee: { id: string; name: string } | null;
  comments: Array<{ id: string; body: string; createdAt: string; user: { name: string } | null }>;
}

export async function getIssueDetail(identifier: string): Promise<IssueDetail | null> {
  try {
    const client = getClient();
    const results = await client.searchIssues(identifier, { first: 1 });
    const searchResult = results.nodes[0];
    if (!searchResult) return null;

    const data = await gql<{
      issue: {
        id: string; identifier: string; title: string; description: string | null; url: string;
        state: { name: string; type: string } | null;
        labels: { nodes: Array<{ id: string; name: string }> };
        assignee: { id: string; name: string } | null;
        comments: { nodes: Array<{ id: string; body: string; createdAt: string; user: { name: string } | null }> };
      };
    }>(
      `query($id: String!) {
        issue(id: $id) {
          id identifier title description url
          state { name type }
          labels { nodes { id name } }
          assignee { id name }
          comments(last: 20) { nodes { id body createdAt user { name } } }
        }
      }`,
      { id: searchResult.id }
    );

    knownTickets.set(data.issue.identifier, data.issue.url);
    return {
      id: data.issue.id,
      identifier: data.issue.identifier,
      title: data.issue.title,
      description: data.issue.description,
      url: data.issue.url,
      state: data.issue.state,
      labels: data.issue.labels.nodes,
      assignee: data.issue.assignee,
      comments: data.issue.comments.nodes,
    };
  } catch (err) {
    logger.error("getIssueDetail failed", { identifier, error: String(err) });
    return null;
  }
}

// ─── Issues By Label ──────────────────────────────────────

export interface LabeledIssue {
  identifier: string;
  title: string;
  url: string;
  state: { name: string; type: string } | null;
  labels: Array<{ name: string }>;
  updatedAt: string;
  assignee: { name: string } | null;
}

export async function getIssuesByLabel(labelName: string): Promise<LabeledIssue[]> {
  try {
    const result = await gql<{
      issues: {
        nodes: Array<{
          identifier: string; title: string; url: string; updatedAt: string;
          state: { name: string; type: string } | null;
          labels: { nodes: Array<{ name: string }> };
          assignee: { name: string } | null;
        }>;
      };
    }>(
      `query($teamId: ID!, $labelName: String!) {
        issues(filter: {
          team: { id: { eq: $teamId } }
          labels: { name: { containsIgnoreCase: $labelName } }
        }, first: 100) {
          nodes {
            identifier title url updatedAt
            state { name type }
            labels { nodes { name } }
            assignee { name }
          }
        }
      }`,
      { teamId: teamId(), labelName }
    );

    return result.issues.nodes.map((issue) => ({
      identifier: issue.identifier,
      title: issue.title,
      url: issue.url,
      state: issue.state,
      labels: issue.labels.nodes,
      updatedAt: issue.updatedAt,
      assignee: issue.assignee,
    }));
  } catch (err) {
    logger.error("getIssuesByLabel failed", { labelName, error: String(err) });
    return [];
  }
}

// ─── Recently Completed Issues ────────────────────────────

export async function getRecentlyCompletedIssues(days: number = 14): Promise<string> {
  try {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const result = await gql<{
      issues: {
        nodes: Array<{
          identifier: string; title: string; url: string; completedAt: string | null;
          state: { name: string } | null;
          labels: { nodes: Array<{ name: string }> };
          assignee: { name: string } | null;
        }>;
      };
    }>(
      `query($teamId: ID!) {
        issues(filter: {
          team: { id: { eq: $teamId } }
          state: { type: { eq: "completed" } }
          completedAt: { gte: "${cutoff}" }
        }, first: 100) {
          nodes {
            identifier title url completedAt
            state { name }
            labels { nodes { name } }
            assignee { name }
          }
        }
      }`,
      { teamId: teamId() }
    );

    const issues = result.issues.nodes;
    if (issues.length === 0) return `No issues completed in the last ${days} days.`;

    const lines = [
      `Issues completed in the last ${days} days (${issues.length}):`,
      ...issues.map((i) => {
        const labelNames = i.labels.nodes.map((l) => l.name).join(", ");
        const completedDate = i.completedAt ? new Date(i.completedAt).toLocaleDateString() : "unknown";
        return `  ${i.identifier} [${i.state?.name ?? "?"}] ${i.title} — ${i.assignee?.name ?? "unassigned"} (completed ${completedDate})${labelNames ? ` [labels: ${labelNames}]` : ""}`;
      }),
    ];

    return lines.join("\n");
  } catch (err) {
    logger.error("getRecentlyCompletedIssues failed", { days, error: String(err) });
    return `Error fetching recently completed issues: ${String(err)}`;
  }
}

// ─── Remove Labels ────────────────────────────────────────

export async function removeLabelsFromTicket(issueIdentifier: string, labelNames: string[]): Promise<void> {
  const client = getClient();
  try {
    const results = await client.searchIssues(issueIdentifier, { first: 1 });
    const searchResult = results.nodes[0];
    if (!searchResult) return;

    const issue = await client.issue(searchResult.id);
    const existingLabels = await issue.labels();
    const removeSet = new Set(labelNames.map((n) => n.toLowerCase()));
    const remainingIds = existingLabels.nodes
      .filter((l) => !removeSet.has(l.name.toLowerCase()))
      .map((l) => l.id);

    await issue.update({ labelIds: remainingIds });
  } catch (err) {
    logger.warn("removeLabelsFromTicket failed", { issueIdentifier, error: String(err) });
  }
}
