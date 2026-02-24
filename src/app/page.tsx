"use client";

import { useEffect, useState, useCallback } from "react";

interface TokenData {
  input: number; output: number;
  todayInput: number; todayOutput: number;
  totalCost: number; todayCost: number;
  inputCost: number; outputCost: number;
}

interface DashboardData {
  services: Record<string, boolean>;
  stats: { totalWorkflows: number; activeWorkflows: number; deliveredWorkflows: number; totalErrors: number };
  tokens: TokenData;
  tools: Array<{ name: string; service: string; description: string; totalCalls: number; lastUsed: string | null }>;
  activity: Array<{ id: string; workflowId: string; type: string; timestamp: string; agent?: string; data: Record<string, unknown> }>;
}

interface WorkflowSummary {
  id: string; state: string; idea: string; triggeredBy: string;
  createdAt: string; updatedAt: string; hasPRD: boolean; prdApproved: boolean;
  hasPlan: boolean; planApproved: boolean; estimateDays?: number;
  linearUrl?: string; branch?: string;
}

const STATE_META: Record<string, { color: string; bg: string; label: string }> = {
  analyzing: { color: "#3b82f6", bg: "rgba(59,130,246,0.12)", label: "Analyzing" },
  clarifying_pm: { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)", label: "PM Q&A" },
  drafting_prd: { color: "#6366f1", bg: "rgba(99,102,241,0.12)", label: "Drafting" },
  prd_review: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)", label: "PRD Review" },
  planning_eng: { color: "#a855f7", bg: "rgba(168,85,247,0.12)", label: "Eng Planning" },
  clarifying_eng: { color: "#7c3aed", bg: "rgba(124,58,237,0.12)", label: "Eng Q&A" },
  plan_review: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)", label: "Plan Review" },
  delivered: { color: "#22c55e", bg: "rgba(34,197,94,0.12)", label: "Delivered" },
  stale: { color: "#6b7280", bg: "rgba(107,114,128,0.12)", label: "Stale" },
};

const EVENT_META: Record<string, { icon: string; color: string }> = {
  workflow_created: { icon: "✦", color: "#3b82f6" },
  agent_start: { icon: "▶", color: "#8b5cf6" },
  agent_complete: { icon: "✓", color: "#22c55e" },
  agent_error: { icon: "✗", color: "#ef4444" },
  claude_response: { icon: "◆", color: "#f59e0b" },
  tool_start: { icon: "⚡", color: "#a855f7" },
  tool_complete: { icon: "✓", color: "#22c55e" },
  tool_error: { icon: "✗", color: "#ef4444" },
  approval: { icon: "★", color: "#22c55e" },
};

const NAV = [
  { id: "overview", label: "Overview", icon: "◉" },
  { id: "pipeline", label: "Pipeline", icon: "▸" },
  { id: "workflows", label: "Workflows", icon: "◎" },
  { id: "tools", label: "Tools", icon: "⚡" },
  { id: "activity", label: "Activity", icon: "◈" },
] as const;

const NAV_LINKS = [
  { href: "/architecture", label: "Architecture", icon: "◐" },
] as const;

interface PipelineTicket {
  identifier: string; title: string; url: string; state: string;
  priority: string; estimate: number | null; labels: string[];
  assignee: string | null; updatedAt: string; parentIdentifier: string | null;
}

interface PipelineData {
  pipeline: Record<string, PipelineTicket[]>;
  stats: {
    total: number; open: number; done: number; inProgress: number;
    needsDesign: number; designReady: number; staleCount: number;
    issuesPerMonth: number; forecastWeeks: number | null;
  };
  stale: PipelineTicket[];
}

function timeAgo(ts: string): string {
  const diff = Date.now() - new Date(ts).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatCost(n: number): string {
  if (n < 0.01 && n > 0) return "<$0.01";
  return `$${n.toFixed(2)}`;
}

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [pipelineData, setPipelineData] = useState<PipelineData | null>(null);
  const [tab, setTab] = useState<string>("overview");
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());

  const load = useCallback(async () => {
    const token = process.env.NEXT_PUBLIC_DASHBOARD_TOKEN || "";
    const headers: Record<string, string> = token ? { "x-dashboard-token": token } : {};
    try {
      const [s, w, p] = await Promise.all([
        fetch("/api/dashboard/stats", { headers }).then((r) => r.json()),
        fetch("/api/dashboard/workflows", { headers }).then((r) => r.json()),
        fetch("/api/dashboard/pipeline", { headers }).then((r) => r.json()).catch(() => null),
      ]);
      setData(s);
      setWorkflows(w.workflows || []);
      if (p) setPipelineData(p);
      setLastUpdate(new Date());
    } catch { /* silently retry */ }
  }, []);

  useEffect(() => { load(); const i = setInterval(load, 12000); return () => clearInterval(i); }, [load]);

  if (!data) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 40, height: 40, border: "3px solid var(--card-border)", borderTopColor: "var(--accent)", borderRadius: "50%", animation: "pulse-live 1s linear infinite", margin: "0 auto 16px" }} />
        <p style={{ color: "var(--muted)", fontSize: 14 }}>Loading dashboard...</p>
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      {/* Sidebar */}
      <nav style={{
        width: "var(--sidebar-w)", background: "var(--bg-secondary)",
        borderRight: "1px solid var(--card-border)", padding: "24px 0",
        position: "fixed", top: 0, left: 0, bottom: 0, zIndex: 10,
        display: "flex", flexDirection: "column",
      }}>
        <div style={{ padding: "0 20px", marginBottom: 32 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: "linear-gradient(135deg, var(--accent), var(--purple))", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 700, color: "white" }}>D</div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: "-0.3px" }}>DealSmart</div>
              <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "1px" }}>PM Bot</div>
            </div>
          </div>
        </div>

        <div style={{ flex: 1 }}>
          {NAV.map((n) => (
            <button key={n.id} onClick={() => setTab(n.id)} style={{
              display: "flex", alignItems: "center", gap: 10, width: "100%",
              padding: "10px 20px", border: "none", cursor: "pointer",
              background: tab === n.id ? "var(--accent-glow)" : "transparent",
              borderLeft: tab === n.id ? "2px solid var(--accent)" : "2px solid transparent",
              color: tab === n.id ? "var(--fg)" : "var(--fg-dim)",
              fontSize: 13, fontWeight: 500, textAlign: "left",
              transition: "all 0.15s ease",
            }}>
              <span style={{ fontSize: 16, opacity: tab === n.id ? 1 : 0.5 }}>{n.icon}</span>
              {n.label}
            </button>
          ))}
        </div>

        <div style={{ borderTop: "1px solid var(--card-border)", margin: "8px 0" }} />
        {NAV_LINKS.map((n) => (
          <a key={n.href} href={n.href} style={{
            display: "flex", alignItems: "center", gap: 10, width: "100%",
            padding: "10px 20px", color: "var(--fg-dim)", fontSize: 13,
            fontWeight: 500, textDecoration: "none",
          }}>
            <span style={{ fontSize: 16, opacity: 0.5 }}>{n.icon}</span>
            {n.label}
          </a>
        ))}

        {/* Status footer */}
        <div style={{ padding: "16px 20px", borderTop: "1px solid var(--card-border)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
            <div className="live-dot" />
            <span style={{ fontSize: 11, color: "var(--green)", fontWeight: 600 }}>LIVE</span>
            <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: "auto" }}>{lastUpdate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            {Object.entries(data.services).map(([name, ok]) => (
              <div key={name} title={name} style={{
                width: 8, height: 8, borderRadius: "50%",
                background: ok ? "var(--green)" : "var(--red)",
              }} />
            ))}
          </div>
        </div>
      </nav>

      {/* Main content */}
      <main style={{ marginLeft: "var(--sidebar-w)", flex: 1, padding: "32px 40px", maxWidth: 1200 }}>
        {tab === "overview" && <OverviewTab data={data} workflows={workflows} pipelineData={pipelineData} />}
        {tab === "pipeline" && <PipelineTab data={pipelineData} />}
        {tab === "workflows" && <WorkflowsTab workflows={workflows} />}
        {tab === "tools" && <ToolsTab tools={data.tools} />}
        {tab === "activity" && <ActivityTab activity={data.activity} />}
      </main>
    </div>
  );
}

function OverviewTab({ data, workflows, pipelineData }: { data: DashboardData; workflows: WorkflowSummary[]; pipelineData: PipelineData | null }) {
  const t = data.tokens;

  return (
    <div className="animate-fade">
      <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4, letterSpacing: "-0.5px" }}>Dashboard</h1>
      <p style={{ color: "var(--muted)", fontSize: 13, marginBottom: 32 }}>Real-time observability for the AI workflow pipeline</p>

      {/* Metric row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 16, marginBottom: 40 }}>
        <MetricCard label="Open Tickets" value={pipelineData?.stats.open ?? data.stats.activeWorkflows} icon="◎" color="var(--accent)" glow="glow-accent" />
        <MetricCard label="In Progress" value={pipelineData?.stats.inProgress ?? 0} icon="▶" color="var(--green)" glow="glow-green" />
        <MetricCard label="Needs Design" value={pipelineData?.stats.needsDesign ?? 0} icon="🎨" color="var(--amber)" glow="glow-amber" isText />
        <MetricCard label="Design Ready" value={pipelineData?.stats.designReady ?? 0} icon="✓" color="var(--green)" glow="glow-green" />
        <MetricCard label="Stale (5d+)" value={pipelineData?.stats.staleCount ?? 0} icon="⚠" color={pipelineData?.stats.staleCount ? "var(--red)" : "var(--muted)"} glow={pipelineData?.stats.staleCount ? "glow-red" : ""} />
        <MetricCard label="AI Cost" value={formatCost(t.totalCost)} icon="◆" color="var(--amber)" glow="glow-amber" isText />
      </div>

      {/* Token cost card */}
      <div className="glass-card" style={{ padding: 24, marginBottom: 40 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 4 }}>Token Cost — Claude Sonnet 4</h3>
            <p style={{ fontSize: 11, color: "var(--muted)" }}>$3/M input · $15/M output · tracked since deployment</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 28, fontWeight: 700, color: "var(--fg)", letterSpacing: "-1px" }}>{formatCost(t.totalCost)}</div>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>all time</div>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
          <div style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)" }}>
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>Input Tokens</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--fg)" }}>{formatTokens(t.input)}</div>
            <div style={{ fontSize: 11, color: "var(--accent)", marginTop: 2 }}>{formatCost(t.inputCost)}</div>
          </div>
          <div style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)" }}>
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>Output Tokens</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--fg)" }}>{formatTokens(t.output)}</div>
            <div style={{ fontSize: 11, color: "var(--purple)", marginTop: 2 }}>{formatCost(t.outputCost)}</div>
          </div>
          <div style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)" }}>
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>Today</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--fg)" }}>{formatCost(t.todayCost)}</div>
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{formatTokens(t.todayInput + t.todayOutput)} tokens</div>
          </div>
          <div style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)" }}>
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>Per Workflow</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--fg)" }}>{data.stats.totalWorkflows > 0 ? formatCost(t.totalCost / data.stats.totalWorkflows) : "—"}</div>
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{data.stats.totalWorkflows} workflows</div>
          </div>
        </div>
      </div>

      {/* Two columns */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 40 }}>
        {/* Services */}
        <div className="glass-card" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 16, color: "var(--fg-dim)" }}>Connected Services</h3>
          {Object.entries(data.services).map(([name, ok]) => (
            <div key={name} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--card-border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 8, height: 8, borderRadius: "50%", background: ok ? "var(--green)" : "var(--red)" }} />
                <span style={{ textTransform: "capitalize", fontSize: 13 }}>{name}</span>
              </div>
              <span style={{ fontSize: 11, color: ok ? "var(--green)" : "var(--red)", fontWeight: 600 }}>{ok ? "Connected" : "Offline"}</span>
            </div>
          ))}
        </div>

        {/* Tool distribution */}
        <div className="glass-card" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 16, color: "var(--fg-dim)" }}>Tool Usage</h3>
          {data.tools.filter((t) => t.totalCalls > 0).sort((a, b) => b.totalCalls - a.totalCalls).map((t) => {
            const max = Math.max(...data.tools.map((x) => x.totalCalls), 1);
            return (
              <div key={t.name} style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <code style={{ fontSize: 11, color: "var(--accent)" }}>{t.name}</code>
                  <span style={{ fontSize: 11, color: "var(--muted)" }}>{t.totalCalls}</span>
                </div>
                <div className="progress-bar">
                  <div className="progress-bar-fill" style={{ width: `${(t.totalCalls / max) * 100}%`, background: "var(--accent)" }} />
                </div>
              </div>
            );
          })}
          {data.tools.every((t) => t.totalCalls === 0) && <p style={{ color: "var(--muted)", fontSize: 12 }}>No tool calls yet</p>}
        </div>
      </div>

      {/* Recent workflows */}
      <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: "var(--fg-dim)" }}>Recent Workflows</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {workflows.slice(0, 6).map((wf, i) => {
          const meta = STATE_META[wf.state] ?? { color: "#6b7280", bg: "rgba(107,114,128,0.12)", label: wf.state };
          return (
            <a key={wf.id} href={`/workflows/${wf.id}`} className="glass-card animate-fade" style={{ padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", textDecoration: "none", color: "inherit", animationDelay: `${i * 50}ms`, animationFillMode: "both" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, marginBottom: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{wf.idea}</div>
                <div style={{ display: "flex", gap: 12, fontSize: 11, color: "var(--muted)" }}>
                  <span>{timeAgo(wf.createdAt)} ago</span>
                  {wf.estimateDays ? <span>{wf.estimateDays}d estimate</span> : null}
                  {wf.branch ? <span>branch: {wf.branch}</span> : null}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {wf.linearUrl ? <span style={{ fontSize: 11, color: "var(--accent)" }}>Linear ↗</span> : null}
                <span className="badge" style={{ background: meta.bg, color: meta.color }}>{meta.label}</span>
              </div>
            </a>
          );
        })}
        {workflows.length === 0 && <p style={{ color: "var(--muted)", textAlign: "center", padding: 40, fontSize: 13 }}>No workflows yet. Post an idea in Slack to get started.</p>}
      </div>
    </div>
  );
}

function WorkflowsTab({ workflows }: { workflows: WorkflowSummary[] }) {
  const [filter, setFilter] = useState<string>("all");
  const filtered = filter === "all" ? workflows : workflows.filter((w) => w.state === filter);
  const states = ["all", ...new Set(workflows.map((w) => w.state))];

  return (
    <div className="animate-fade">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.5px" }}>Workflows</h1>
          <p style={{ color: "var(--muted)", fontSize: 13 }}>{workflows.length} total</p>
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          {states.map((s) => (
            <button key={s} onClick={() => setFilter(s)} style={{
              padding: "6px 12px", borderRadius: 20, border: "none", cursor: "pointer",
              background: filter === s ? "var(--accent)" : "var(--card)",
              color: filter === s ? "white" : "var(--fg-dim)",
              fontSize: 11, fontWeight: 600, textTransform: "capitalize",
            }}>{s === "all" ? "All" : (STATE_META[s]?.label ?? s)}</button>
          ))}
        </div>
      </div>

      {/* Pipeline visualization */}
      <div style={{ display: "flex", gap: 4, marginBottom: 32, padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius)" }}>
        {["analyzing", "clarifying_pm", "prd_review", "planning_eng", "plan_review", "delivered"].map((s) => {
          const count = workflows.filter((w) => w.state === s).length;
          const meta = STATE_META[s] ?? { color: "#6b7280", bg: "rgba(107,114,128,0.12)", label: s };
          return (
            <div key={s} style={{ flex: 1, textAlign: "center" }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: count > 0 ? meta.color : "var(--muted)" }}>{count}</div>
              <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>{meta.label}</div>
              <div style={{ height: 3, borderRadius: 2, background: count > 0 ? meta.color : "var(--card-border)", marginTop: 8, opacity: count > 0 ? 1 : 0.3 }} />
            </div>
          );
        })}
      </div>

      {filtered.map((wf, i) => {
        const meta = STATE_META[wf.state] ?? { color: "#6b7280", bg: "rgba(107,114,128,0.12)", label: wf.state };
        return (
          <a key={wf.id} href={`/workflows/${wf.id}`} className="glass-card animate-fade" style={{
            display: "grid", gridTemplateColumns: "1fr 100px 80px 80px 80px",
            gap: 16, padding: "14px 20px", marginBottom: 6,
            textDecoration: "none", color: "inherit", alignItems: "center",
            animationDelay: `${i * 30}ms`, animationFillMode: "both",
          }}>
            <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 }}>{wf.idea}</div>
            <span className="badge" style={{ background: meta.bg, color: meta.color, justifySelf: "center" }}>{meta.label}</span>
            <span style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>{wf.estimateDays ? `${wf.estimateDays}d` : "—"}</span>
            <span style={{ textAlign: "center" }}>{wf.linearUrl ? <span style={{ fontSize: 11, color: "var(--accent)" }}>View ↗</span> : <span style={{ color: "var(--muted)", fontSize: 11 }}>—</span>}</span>
            <span style={{ fontSize: 11, color: "var(--muted)", textAlign: "right" }}>{timeAgo(wf.updatedAt)}</span>
          </a>
        );
      })}
      {filtered.length === 0 && <p style={{ color: "var(--muted)", textAlign: "center", padding: 40 }}>No workflows match this filter</p>}
    </div>
  );
}

function ToolsTab({ tools }: { tools: DashboardData["tools"] }) {
  const grouped: Record<string, typeof tools> = {};
  for (const t of tools) { if (!grouped[t.service]) grouped[t.service] = []; grouped[t.service].push(t); }

  const serviceColors: Record<string, string> = { github: "#3b82f6", linear: "#6366f1", workflow: "#a855f7" };

  return (
    <div className="animate-fade">
      <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4, letterSpacing: "-0.5px" }}>Tools</h1>
      <p style={{ color: "var(--muted)", fontSize: 13, marginBottom: 32 }}>All available tools and their usage metrics</p>

      {Object.entries(grouped).map(([service, serviceTools]) => (
        <div key={service} style={{ marginBottom: 32 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
            <div style={{ width: 12, height: 12, borderRadius: 3, background: serviceColors[service] ?? "var(--muted)" }} />
            <h3 style={{ fontSize: 13, fontWeight: 600, textTransform: "uppercase", letterSpacing: "1px", color: "var(--fg-dim)" }}>{service}</h3>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
            {serviceTools.map((t, i) => (
              <div key={t.name} className="glass-card animate-fade" style={{ padding: 20, animationDelay: `${i * 50}ms`, animationFillMode: "both" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                  <code style={{ fontSize: 12, color: serviceColors[service] ?? "var(--accent)", fontWeight: 600 }}>{t.name}</code>
                  <span style={{ fontSize: 20, fontWeight: 700, color: t.totalCalls > 0 ? "var(--fg)" : "var(--muted)" }}>{t.totalCalls}</span>
                </div>
                <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>{t.description}</p>
                <div style={{ fontSize: 11, color: "var(--muted)" }}>
                  Last used: {t.lastUsed ? timeAgo(t.lastUsed) + " ago" : "never"}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function PipelineTab({ data }: { data: PipelineData | null }) {
  if (!data) return <p style={{ color: "var(--muted)", textAlign: "center", padding: 40 }}>Loading pipeline...</p>;

  const COLUMNS = ["Triage", "Design Needed", "Design Ready", "In Progress", "In Review", "Done"];
  const columnColors: Record<string, string> = {
    Triage: "#6b7280", "Design Needed": "#f59e0b", "Design Ready": "#22c55e",
    "In Progress": "#3b82f6", "In Review": "#a855f7", Done: "#22c55e",
  };

  return (
    <div className="animate-fade">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.5px" }}>Pipeline</h1>
          <p style={{ color: "var(--muted)", fontSize: 13 }}>
            {data.stats.open} open · {data.stats.issuesPerMonth} issues/month
            {data.stats.forecastWeeks ? ` · ~${data.stats.forecastWeeks} weeks to clear backlog` : ""}
          </p>
        </div>
      </div>

      {/* Kanban board */}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${COLUMNS.length}, 1fr)`, gap: 12, marginBottom: 32 }}>
        {COLUMNS.map((col) => {
          const tickets = data.pipeline[col] || [];
          const color = columnColors[col] || "var(--muted)";
          return (
            <div key={col}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 12, padding: "0 4px" }}>
                <div style={{ width: 8, height: 8, borderRadius: 2, background: color }} />
                <span style={{ fontSize: 11, fontWeight: 600, color: "var(--fg-dim)", textTransform: "uppercase", letterSpacing: "0.5px" }}>{col}</span>
                <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: "auto" }}>{tickets.length}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minHeight: 100 }}>
                {tickets.slice(0, 10).map((t) => (
                  <a key={t.identifier} href={t.url} target="_blank" rel="noreferrer" className="glass-card" style={{
                    padding: "10px 12px", textDecoration: "none", color: "inherit", display: "block",
                  }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color, marginBottom: 4 }}>{t.identifier}</div>
                    <div style={{ fontSize: 11, color: "var(--fg-dim)", lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const }}>{t.title}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 10, color: "var(--muted)" }}>
                      <span>{t.assignee || "unassigned"}</span>
                      {t.estimate ? <span>{t.estimate}d</span> : null}
                    </div>
                  </a>
                ))}
                {tickets.length === 0 && <div style={{ fontSize: 11, color: "var(--muted)", textAlign: "center", padding: 20 }}>Empty</div>}
                {tickets.length > 10 && <div style={{ fontSize: 10, color: "var(--muted)", textAlign: "center" }}>+{tickets.length - 10} more</div>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Stale tickets */}
      {data.stale.length > 0 && (
        <div className="glass-card glow-red" style={{ padding: 20, marginBottom: 24 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--red)", marginBottom: 12 }}>⚠ Stale Tickets (no update in 5+ days)</h3>
          {data.stale.map((t) => (
            <a key={t.identifier} href={t.url} target="_blank" rel="noreferrer" style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--card-border)", textDecoration: "none", color: "inherit", fontSize: 12 }}>
              <span><span style={{ color: "var(--red)", fontWeight: 600 }}>{t.identifier}</span> — {t.title.slice(0, 60)}</span>
              <span style={{ color: "var(--muted)" }}>{t.assignee || "unassigned"}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function ActivityTab({ activity }: { activity: DashboardData["activity"] }) {
  return (
    <div className="animate-fade">
      <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4, letterSpacing: "-0.5px" }}>Activity Feed</h1>
      <p style={{ color: "var(--muted)", fontSize: 13, marginBottom: 32 }}>Real-time event stream from the workflow pipeline</p>

      <div style={{ position: "relative", paddingLeft: 24 }}>
        <div style={{ position: "absolute", left: 7, top: 0, bottom: 0, width: 2, background: "var(--card-border)" }} />

        {activity.map((event, i) => {
          const meta = EVENT_META[event.type] ?? { icon: "•", color: "var(--muted)" };
          return (
            <div key={i} className="animate-slide" style={{ marginBottom: 4, position: "relative", animationDelay: `${i * 20}ms`, animationFillMode: "both" }}>
              <div style={{ position: "absolute", left: -20, top: 12, width: 12, height: 12, borderRadius: "50%", background: "var(--bg)", border: `2px solid ${meta.color}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 7, color: meta.color }}>{meta.icon}</div>
              <a href={`/workflows/${event.workflowId}`} className="glass-card" style={{ display: "block", padding: "10px 16px", textDecoration: "none", color: "inherit" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{event.type.replace(/_/g, " ")}</span>
                    {event.agent ? <span className="badge" style={{ background: event.agent === "pm" ? "var(--green-glow)" : "var(--purple-glow)", color: event.agent === "pm" ? "var(--green)" : "var(--purple)", fontSize: 10 }}>{event.agent.toUpperCase()}</span> : null}
                    {event.data.tool ? <code style={{ fontSize: 10, color: "var(--accent)" }}>{String(event.data.tool)}</code> : null}
                    {event.data.durationMs ? <span style={{ fontSize: 10, color: "var(--muted)" }}>{String(event.data.durationMs)}ms</span> : null}
                  </div>
                  <span style={{ fontSize: 10, color: "var(--muted)" }}>{timeAgo(event.timestamp)}</span>
                </div>
              </a>
            </div>
          );
        })}
        {activity.length === 0 && <p style={{ color: "var(--muted)", textAlign: "center", padding: 40 }}>No activity yet. Run a workflow to see events here.</p>}
      </div>
    </div>
  );
}

function MetricCard({ label, value, icon, color, glow, isText }: { label: string; value: number | string; icon: string; color: string; glow: string; isText?: boolean }) {
  return (
    <div className={`glass-card ${glow} animate-count`} style={{ padding: 20, textAlign: "center" }}>
      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
        <span style={{ color, fontSize: 14 }}>{icon}</span>
        {label}
      </div>
      <div style={{ fontSize: isText ? 20 : 28, fontWeight: 700, color, letterSpacing: "-1px" }}>
        {value}
      </div>
    </div>
  );
}
