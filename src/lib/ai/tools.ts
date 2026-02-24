import type { Tool } from "@anthropic-ai/sdk/resources/messages";
import * as github from "@/lib/github/client";
import * as linear from "@/lib/linear/client";
import type { Workflow, OpenQuestion } from "@/lib/types/workflow";
import { saveWorkflow } from "@/lib/state/store";
import { nanoid } from "nanoid";

/**
 * Tool definitions sent to Claude. These describe what tools are available.
 */
export const SHARED_TOOLS: Tool[] = [
  {
    name: "analyze_repo_structure",
    description:
      "Get the file/folder tree of a GitHub repository path. Use this first to understand project structure before reading specific files.",
    input_schema: {
      type: "object" as const,
      properties: {
        owner: { type: "string", description: "GitHub org or user (defaults to env config)" },
        repo: { type: "string", description: "Repository name (defaults to env config)" },
        path: { type: "string", description: "Path within repo. Empty string for root." },
        branch: { type: "string", description: "Git branch to read from (defaults to main). Try 'develop' or other branches if files aren't found on main." },
      },
      required: [],
    },
  },
  {
    name: "read_file",
    description:
      "Read the contents of a specific file from the GitHub repository. Returns up to 12k characters.",
    input_schema: {
      type: "object" as const,
      properties: {
        path: { type: "string", description: "File path within the repository" },
        owner: { type: "string" },
        repo: { type: "string" },
        branch: { type: "string", description: "Git branch to read from (defaults to main). Try 'develop' or other branches if files aren't found on main." },
      },
      required: ["path"],
    },
  },
  {
    name: "search_code",
    description: "Search for code patterns or keywords across the repository.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Search query (code pattern, function name, etc.)" },
        owner: { type: "string" },
        repo: { type: "string" },
      },
      required: ["query"],
    },
  },
  {
    name: "search_linear_issues",
    description:
      "Search existing Linear issues to find related work, duplicates, or prior art.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Search query for Linear issues" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_team_velocity",
    description:
      "Get team velocity data from Linear: completed issues, average estimates, and throughput over the last 90 days. Useful for calibrating effort estimates.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "get_backlog",
    description:
      "Get the current Linear backlog with priorities and estimates. Useful for understanding current workload and detecting duplicate/related work.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [],
    },
  },
  {
    name: "get_recent_commits",
    description:
      "Get recent Git commits for the repository. Shows who committed what and when. Use this when someone asks what changed recently, what was shipped, or what happened this week/last week.",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Number of days to look back (default: 7)" },
        owner: { type: "string", description: "GitHub org or user (defaults to env config)" },
        repo: { type: "string", description: "Repository name (defaults to env config)" },
      },
      required: [],
    },
  },
  {
    name: "compare_branches",
    description:
      "Compare two Git branches, tags, or commit SHAs. Shows the diff: commits, files changed, additions/deletions. Use this to compare branches like 'develop' vs 'main'.",
    input_schema: {
      type: "object" as const,
      properties: {
        base: { type: "string", description: "Base ref — branch name, tag, or commit SHA" },
        head: { type: "string", description: "Head ref — branch name, tag, or commit SHA" },
        owner: { type: "string" },
        repo: { type: "string" },
      },
      required: ["base", "head"],
    },
  },
  {
    name: "get_issue_detail",
    description:
      "Fetch a Linear issue by identifier (e.g. DEA-123) with full context: title, description, state, labels, assignee, and last 20 comments. Use this before writing or reviewing a spec.",
    input_schema: {
      type: "object" as const,
      properties: {
        identifier: { type: "string", description: "Linear issue identifier, e.g. DEA-123" },
      },
      required: ["identifier"],
    },
  },
  {
    name: "get_issues_by_label",
    description:
      "Find all Linear issues that have a given label (case-insensitive). Use this to query the spec library (e.g. labelName: 'spec-approved').",
    input_schema: {
      type: "object" as const,
      properties: {
        labelName: { type: "string", description: "Label name to filter by, e.g. 'spec-approved'" },
      },
      required: ["labelName"],
    },
  },
  {
    name: "get_recently_completed",
    description:
      "Get Linear issues completed in the last N days. Use this for post-sprint spec sync to see what shipped.",
    input_schema: {
      type: "object" as const,
      properties: {
        days: { type: "number", description: "Number of days to look back (default: 14)" },
      },
      required: [],
    },
  },
  {
    name: "add_spec_comment",
    description:
      "Post a Feature Spec as a comment on a Linear issue. Use this after writing a spec to attach it to the ticket.",
    input_schema: {
      type: "object" as const,
      properties: {
        identifier: { type: "string", description: "Linear issue identifier, e.g. DEA-123" },
        body: { type: "string", description: "The spec content in Markdown format" },
      },
      required: ["identifier", "body"],
    },
  },
  {
    name: "add_labels",
    description:
      "Add labels to a Linear issue. Use this to apply spec lifecycle labels: spec-draft, spec-approved, spec-needed, spec-stale.",
    input_schema: {
      type: "object" as const,
      properties: {
        identifier: { type: "string", description: "Linear issue identifier, e.g. DEA-123" },
        labels: { type: "array", items: { type: "string" }, description: "Label names to add" },
      },
      required: ["identifier", "labels"],
    },
  },
  {
    name: "remove_labels",
    description:
      "Remove labels from a Linear issue. Use this to remove spec-draft when applying spec-approved.",
    input_schema: {
      type: "object" as const,
      properties: {
        identifier: { type: "string", description: "Linear issue identifier, e.g. DEA-123" },
        labels: { type: "array", items: { type: "string" }, description: "Label names to remove" },
      },
      required: ["identifier", "labels"],
    },
  },
];

export const ENG_ONLY_TOOLS: Tool[] = [
  {
    name: "create_linear_epic",
    description:
      "Create a Linear epic with sub-tasks from the approved engineering plan.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: { type: "string", description: "Epic title" },
        description: { type: "string", description: "Epic description (Markdown)" },
        subtasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              description: { type: "string" },
              estimate: { type: "number", description: "Estimate in days" },
            },
            required: ["title", "description"],
          },
          description: "List of sub-tasks for the epic",
        },
        priority: {
          type: "number",
          description: "1=urgent, 2=high, 3=medium, 4=low",
        },
        total_estimate: {
          type: "number",
          description: "Total estimated days for the epic",
        },
      },
      required: ["title", "description"],
    },
  },
  {
    name: "scaffold_code",
    description:
      "Create a feature branch with boilerplate files based on the engineering plan. Pushes files to GitHub and opens a PR. Use this after the plan is approved and Linear ticket is created.",
    input_schema: {
      type: "object" as const,
      properties: {
        branch_name: {
          type: "string",
          description: "Branch name, e.g. 'ai/DEA-801-lead-enrichment'",
        },
        ticket_id: {
          type: "string",
          description: "Linear ticket ID, e.g. 'DEA-801'",
        },
        title: {
          type: "string",
          description: "PR title, e.g. 'feat: Lead enrichment scaffold'",
        },
        files: {
          type: "array",
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "File path in the repo" },
              content: { type: "string", description: "File content (boilerplate, interfaces, stubs)" },
            },
            required: ["path", "content"],
          },
          description: "Files to create in the branch",
        },
      },
      required: ["branch_name", "ticket_id", "title", "files"],
    },
  },
];

export function getPMTools(): Tool[] {
  return SHARED_TOOLS;
}

export function getEngTools(): Tool[] {
  return [...SHARED_TOOLS, ...ENG_ONLY_TOOLS];
}

/**
 * Execute a tool call from Claude and return the result string.
 */
export async function executeTool(
  toolName: string,
  toolInput: Record<string, unknown>,
  workflow: Workflow
): Promise<{ result: string; workflow: Workflow }> {
  let result: string;

  switch (toolName) {
    case "analyze_repo_structure": {
      const owner = (toolInput.owner as string) || workflow.context.repoOwner;
      const repo = (toolInput.repo as string) || workflow.context.repoName;
      const ref = (toolInput.branch as string) || workflow.context.repoBranch;
      result = await github.getRepoTree(owner, repo, (toolInput.path as string) ?? "", ref);
      break;
    }

    case "read_file": {
      const owner = (toolInput.owner as string) || workflow.context.repoOwner;
      const repo = (toolInput.repo as string) || workflow.context.repoName;
      const ref = (toolInput.branch as string) || workflow.context.repoBranch;
      result = await github.readFile(toolInput.path as string, owner, repo, ref);
      break;
    }

    case "search_code": {
      const owner = (toolInput.owner as string) || workflow.context.repoOwner;
      const repo = (toolInput.repo as string) || workflow.context.repoName;
      result = await github.searchCode(toolInput.query as string, owner, repo);
      break;
    }

    case "search_linear_issues": {
      result = await linear.searchIssues(toolInput.query as string);
      break;
    }

    case "get_team_velocity": {
      result = await linear.getTeamVelocity();
      break;
    }

    case "get_backlog": {
      result = await linear.getBacklog();
      break;
    }

    case "get_recent_commits": {
      const owner = (toolInput.owner as string) || workflow.context.repoOwner;
      const repo = (toolInput.repo as string) || workflow.context.repoName;
      const days = (toolInput.days as number) || 7;
      result = await github.getRecentCommits(days, owner, repo);
      break;
    }

    case "compare_branches": {
      const owner = (toolInput.owner as string) || workflow.context.repoOwner;
      const repo = (toolInput.repo as string) || workflow.context.repoName;
      result = await github.compareCommits(
        toolInput.base as string,
        toolInput.head as string,
        owner,
        repo
      );
      break;
    }

    case "update_workflow_state": {
      result = "State transitions are handled automatically. Just produce your output and the system will transition.";
      break;
    }

    case "create_linear_epic": {
      const { epicId, issueIds, url } = await linear.createEpic(
        toolInput.title as string,
        toolInput.description as string,
        (toolInput.subtasks as Array<{ title: string; description: string; estimate?: number }>) ?? [],
        (toolInput.priority as number) ?? 3,
        toolInput.total_estimate as number | undefined
      );
      workflow.linear = { epicId, issueIds, url };
      workflow.eng.estimateDays = toolInput.total_estimate as number;
      await saveWorkflow(workflow);
      result = `Linear epic created: ${url}\nEpic ID: ${epicId}\nSub-tasks created: ${issueIds.length}`;
      break;
    }

    case "scaffold_code": {
      const owner = workflow.context.repoOwner || process.env.GITHUB_DEFAULT_OWNER;
      const repo = workflow.context.repoName || process.env.GITHUB_DEFAULT_REPO;
      const branchName = toolInput.branch_name as string;
      const files = toolInput.files as Array<{ path: string; content: string }>;
      const ticketId = toolInput.ticket_id as string;
      const prTitle = toolInput.title as string;

      await github.createBranch(branchName, owner, repo);
      const commitSha = await github.pushFiles(
        branchName,
        files,
        `feat(${ticketId}): scaffold boilerplate from AI plan`,
        owner,
        repo
      );

      const prBody = [
        `## ${prTitle}`,
        "",
        `Scaffolded by DealSmart AI Bot from engineering plan.`,
        ticketId ? `Linear: ${ticketId}` : "",
        workflow.linear?.url ? `Epic: ${workflow.linear.url}` : "",
        "",
        "### Files created:",
        ...files.map((f) => `- \`${f.path}\``),
        "",
        "> This is AI-generated boilerplate. Review and modify before merging.",
      ].filter(Boolean).join("\n");

      const { url: prUrl, number: prNumber } = await github.createPR(
        branchName,
        prTitle,
        prBody,
        owner,
        repo
      );

      workflow.context.scaffoldBranch = branchName;
      workflow.context.scaffoldPR = prUrl;
      await saveWorkflow(workflow);

      result = `Branch created: ${branchName}\nCommit: ${commitSha}\nPR: ${prUrl} (#${prNumber})\nFiles scaffolded: ${files.length}`;
      break;
    }

    case "get_issue_detail": {
      const detail = await linear.getIssueDetail(toolInput.identifier as string);
      if (!detail) {
        result = `No Linear issue found for identifier: ${toolInput.identifier}`;
      } else {
        const commentSummary = detail.comments.length > 0
          ? `\n\nComments (${detail.comments.length}):\n` + detail.comments.map((c) =>
              `[${new Date(c.createdAt).toLocaleDateString()} - ${c.user?.name ?? "unknown"}]: ${c.body.slice(0, 500)}`
            ).join("\n\n")
          : "\n\nNo comments.";
        result = [
          `Issue: ${detail.identifier} — ${detail.title}`,
          `URL: ${detail.url}`,
          `State: ${detail.state?.name ?? "unknown"} (type: ${detail.state?.type ?? "unknown"})`,
          `Labels: ${detail.labels.map((l) => l.name).join(", ") || "None"}`,
          `Assignee: ${detail.assignee?.name ?? "Unassigned"}`,
          `Description: ${(detail.description ?? "None").slice(0, 1000)}`,
          commentSummary,
        ].join("\n");
      }
      break;
    }

    case "get_issues_by_label": {
      const issues = await linear.getIssuesByLabel(toolInput.labelName as string);
      if (issues.length === 0) {
        result = `No issues found with label "${toolInput.labelName}".`;
      } else {
        const lines = [`Issues with label "${toolInput.labelName}" (${issues.length}):`];
        for (const issue of issues) {
          const labelNames = issue.labels.map((l) => l.name).join(", ");
          const daysSince = Math.floor((Date.now() - new Date(issue.updatedAt).getTime()) / (1000 * 60 * 60 * 24));
          lines.push(`  ${issue.identifier} [${issue.state?.name ?? "?"}] ${issue.title} — ${issue.assignee?.name ?? "unassigned"} (updated ${daysSince}d ago)${labelNames ? ` [labels: ${labelNames}]` : ""}`);
        }
        result = lines.join("\n");
      }
      break;
    }

    case "get_recently_completed": {
      const days = (toolInput.days as number) || 14;
      result = await linear.getRecentlyCompletedIssues(days);
      break;
    }

    case "add_spec_comment": {
      await linear.addCommentToTicket(toolInput.identifier as string, toolInput.body as string);
      result = `Spec comment added to ${toolInput.identifier}.`;
      break;
    }

    case "add_labels": {
      await linear.addLabelsToTicket(toolInput.identifier as string, toolInput.labels as string[]);
      result = `Labels [${(toolInput.labels as string[]).join(", ")}] added to ${toolInput.identifier}.`;
      break;
    }

    case "remove_labels": {
      await linear.removeLabelsFromTicket(toolInput.identifier as string, toolInput.labels as string[]);
      result = `Labels [${(toolInput.labels as string[]).join(", ")}] removed from ${toolInput.identifier}.`;
      break;
    }

    default:
      result = `Unknown tool: ${toolName}`;
  }

  return { result, workflow };
}

/**
 * Build structured question objects from a numbered list that Claude produces.
 */
export function parseQuestionsFromText(
  text: string,
  workflowId: string,
  source: "pm_bot" | "eng_bot",
  assignedTo: string
): OpenQuestion[] {
  const lines = text.split("\n").filter((l) => /^\d+\./.test(l.trim()));
  return lines.map((line) => {
    const isBlocking = line.includes(":red_circle:") || line.toLowerCase().includes("[blocking]");
    const cleaned = line
      .replace(/^\d+\.\s*/, "")
      .replace(/:red_circle:|:large_blue_circle:|\[blocking\]|\[nice-to-have\]/gi, "")
      .trim();

    return {
      id: nanoid(10),
      workflowId,
      source,
      assignedTo,
      question: cleaned,
      priority: isBlocking ? "blocking" : "nice_to_have",
      status: "open",
      createdAt: new Date().toISOString(),
    } satisfies OpenQuestion;
  });
}
