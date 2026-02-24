import { Octokit } from "@octokit/rest";
import { logger } from "@/lib/utils/logger";

let _client: Octokit | null = null;

function getClient(): Octokit {
  if (!_client) {
    const token = process.env.GITHUB_TOKEN;
    if (!token) throw new Error("GITHUB_TOKEN is not set");
    _client = new Octokit({ auth: token });
  }
  return _client;
}

function defaultOwner() {
  return process.env.GITHUB_DEFAULT_OWNER ?? "dealsmart";
}

function defaultRepo() {
  return process.env.GITHUB_DEFAULT_REPO ?? "dealsmart-ui-flow";
}

function defaultBranch() {
  return process.env.GITHUB_DEFAULT_BRANCH ?? "main";
}

export async function getMostRecentBranch(
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();
  try {
    const { data: branches } = await octokit.repos.listBranches({
      owner, repo, per_page: 100,
    });

    let latest = { name: "main", date: new Date(0) };

    const checks = branches.slice(0, 30).map(async (branch) => {
      try {
        const { data: commit } = await octokit.repos.getCommit({
          owner, repo, ref: branch.name,
        });
        const date = new Date(commit.commit.committer?.date ?? 0);
        return { name: branch.name, date };
      } catch {
        return { name: branch.name, date: new Date(0) };
      }
    });

    const results = await Promise.all(checks);
    for (const r of results) {
      if (r.date > latest.date) latest = r;
    }

    logger.info("Detected most recent branch", { branch: latest.name, date: latest.date.toISOString() });
    return latest.name;
  } catch (err) {
    logger.error("getMostRecentBranch failed", { error: String(err) });
    return "main";
  }
}

export async function getRepoTree(
  owner = defaultOwner(),
  repo = defaultRepo(),
  path = "",
  ref = defaultBranch()
): Promise<string> {
  const octokit = getClient();
  try {
    const { data } = await octokit.repos.getContent({ owner, repo, path, ref });
    if (!Array.isArray(data)) {
      return `File: ${path} (${(data as { size?: number }).size ?? 0} bytes)`;
    }

    const entries = data.map((item) => {
      const prefix = item.type === "dir" ? "dir " : "file";
      return `  ${prefix}  ${item.path}`;
    });
    const branchLabel = ref ? ` (branch: ${ref})` : "";
    return `Repository: ${owner}/${repo}${path ? `/${path}` : ""}${branchLabel}\n${entries.join("\n")}`;
  } catch (err) {
    logger.error("getRepoTree failed", { owner, repo, path, ref, error: String(err) });
    return `Error reading ${owner}/${repo}/${path}: ${String(err)}`;
  }
}

export async function readFile(
  path: string,
  owner = defaultOwner(),
  repo = defaultRepo(),
  ref = defaultBranch()
): Promise<string> {
  const octokit = getClient();
  try {
    const { data } = await octokit.repos.getContent({ owner, repo, path, ref });
    if (Array.isArray(data) || !("content" in data)) {
      return `Error: ${path} is a directory, not a file`;
    }
    const content = Buffer.from(
      (data as { content: string }).content,
      "base64"
    ).toString("utf-8");

    const MAX_CHARS = 12_000;
    if (content.length > MAX_CHARS) {
      return content.slice(0, MAX_CHARS) + "\n\n[...truncated]";
    }
    return content;
  } catch (err) {
    logger.error("readFile failed", { owner, repo, path, ref, error: String(err) });
    return `Error reading file ${path}: ${String(err)}`;
  }
}

export async function searchCode(
  query: string,
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();
  try {
    const { data } = await octokit.search.code({
      q: `${query} repo:${owner}/${repo}`,
      per_page: 10,
    });

    if (data.total_count === 0) return `No results for "${query}"`;

    const results = data.items.map(
      (item) => `  ${item.path} (score: ${item.score})`
    );
    return `Found ${data.total_count} results for "${query}":\n${results.join("\n")}`;
  } catch (err) {
    // GitHub code search requires the repo to be indexed; fall back gracefully
    logger.warn("searchCode failed, falling back", { query, error: String(err) });
    return `Code search unavailable for "${query}". Try read_file on specific paths.`;
  }
}

export async function getRecentPRs(
  owner = defaultOwner(),
  repo = defaultRepo(),
  limit = 5
): Promise<string> {
  const octokit = getClient();
  try {
    const { data } = await octokit.pulls.list({
      owner,
      repo,
      state: "all",
      sort: "updated",
      direction: "desc",
      per_page: limit,
    });

    const prs = data.map(
      (pr) =>
        `  #${pr.number} [${pr.state}] ${pr.title} (by ${pr.user?.login})`
    );
    return `Recent PRs for ${owner}/${repo}:\n${prs.join("\n")}`;
  } catch (err) {
    logger.error("getRecentPRs failed", { error: String(err) });
    return "Unable to fetch recent PRs.";
  }
}

export async function getRecentCommits(
  days = 7,
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();
  try {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const { data } = await octokit.repos.listCommits({
      owner, repo, since, per_page: 50,
    });

    if (data.length === 0) return `No commits in the last ${days} days for ${owner}/${repo}.`;

    const commits = data.map((c) => {
      const date = c.commit.committer?.date
        ? new Date(c.commit.committer.date).toLocaleDateString()
        : "?";
      const author = c.commit.author?.name ?? c.author?.login ?? "unknown";
      const msg = c.commit.message.split("\n")[0].slice(0, 100);
      const sha = c.sha.slice(0, 7);
      const stats = c.stats
        ? ` (+${c.stats.additions}/-${c.stats.deletions})`
        : "";
      return `  ${sha} ${date} (${author}) ${msg}${stats}`;
    });

    return `${data.length} commits in last ${days} days for ${owner}/${repo}:\n${commits.join("\n")}`;
  } catch (err) {
    logger.error("getRecentCommits failed", { error: String(err) });
    return `Error fetching commits: ${String(err)}`;
  }
}

export async function compareCommits(
  base: string,
  head: string,
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();
  try {
    const { data } = await octokit.repos.compareCommits({
      owner, repo, base, head,
    });

    const lines = [
      `Comparing ${base}...${head} in ${owner}/${repo}:`,
      `  Status: ${data.status} | Commits: ${data.total_commits} | Files changed: ${data.files?.length ?? 0}`,
      `  Additions: +${data.files?.reduce((s, f) => s + f.additions, 0) ?? 0} | Deletions: -${data.files?.reduce((s, f) => s + f.deletions, 0) ?? 0}`,
      ``,
      `Commits:`,
    ];

    for (const c of data.commits.slice(0, 25)) {
      const author = c.commit.author?.name ?? "unknown";
      const msg = c.commit.message.split("\n")[0].slice(0, 80);
      lines.push(`  ${c.sha.slice(0, 7)} (${author}) ${msg}`);
    }

    if (data.files && data.files.length > 0) {
      lines.push(``, `Files changed:`);
      for (const f of data.files.slice(0, 30)) {
        lines.push(`  ${f.status} ${f.filename} (+${f.additions}/-${f.deletions})`);
      }
      if (data.files.length > 30) {
        lines.push(`  ... and ${data.files.length - 30} more files`);
      }
    }

    return lines.join("\n");
  } catch (err) {
    logger.error("compareCommits failed", { error: String(err) });
    return `Error comparing: ${String(err)}`;
  }
}

export async function getDefaultBranchSha(
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();
  const { data } = await octokit.repos.get({ owner, repo });
  const branch = data.default_branch;
  const { data: ref } = await octokit.git.getRef({ owner, repo, ref: `heads/${branch}` });
  return ref.object.sha;
}

export async function createBranch(
  branchName: string,
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();
  const baseSha = await getDefaultBranchSha(owner, repo);
  await octokit.git.createRef({
    owner,
    repo,
    ref: `refs/heads/${branchName}`,
    sha: baseSha,
  });
  logger.info("Created branch", { branch: branchName, baseSha });
  return baseSha;
}

export interface FileToCreate {
  path: string;
  content: string;
}

export async function pushFiles(
  branchName: string,
  files: FileToCreate[],
  commitMessage: string,
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<string> {
  const octokit = getClient();

  const { data: refData } = await octokit.git.getRef({
    owner, repo, ref: `heads/${branchName}`,
  });
  const baseSha = refData.object.sha;

  const { data: baseCommit } = await octokit.git.getCommit({
    owner, repo, commit_sha: baseSha,
  });
  const baseTreeSha = baseCommit.tree.sha;

  const tree = files.map((f) => ({
    path: f.path,
    mode: "100644" as const,
    type: "blob" as const,
    content: f.content,
  }));

  const { data: newTree } = await octokit.git.createTree({
    owner, repo, base_tree: baseTreeSha, tree,
  });

  const { data: newCommit } = await octokit.git.createCommit({
    owner, repo,
    message: commitMessage,
    tree: newTree.sha,
    parents: [baseSha],
  });

  await octokit.git.updateRef({
    owner, repo,
    ref: `heads/${branchName}`,
    sha: newCommit.sha,
  });

  logger.info("Pushed files to branch", {
    branch: branchName,
    fileCount: files.length,
    commitSha: newCommit.sha,
  });

  return newCommit.sha;
}

export async function createPR(
  branchName: string,
  title: string,
  body: string,
  owner = defaultOwner(),
  repo = defaultRepo()
): Promise<{ url: string; number: number }> {
  const octokit = getClient();
  const { data: repoData } = await octokit.repos.get({ owner, repo });
  const base = repoData.default_branch;

  const { data: pr } = await octokit.pulls.create({
    owner, repo, title, body, head: branchName, base, draft: true,
  });

  logger.info("Created PR", { pr: pr.number, url: pr.html_url });
  return { url: pr.html_url, number: pr.number };
}
