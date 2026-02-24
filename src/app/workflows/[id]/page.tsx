"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

interface WorkflowDetail {
  id: string; state: string; idea: string; triggeredBy: string;
  createdAt: string; updatedAt: string; hasPRD: boolean; prdApproved: boolean;
  hasPlan: boolean; planApproved: boolean; estimateDays?: number;
  linearUrl?: string; branch?: string;
}

interface TraceEvent {
  id: string; workflowId: string; type: string; timestamp: string;
  agent?: string; data: Record<string, unknown>;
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
};

const PIPELINE = ["analyzing", "clarifying_pm", "prd_review", "planning_eng", "plan_review", "delivered"];

const EVENT_STYLES: Record<string, { icon: string; color: string; label: string }> = {
  workflow_created: { icon: "✦", color: "#3b82f6", label: "Workflow Created" },
  workflow_state_change: { icon: "↻", color: "#6366f1", label: "State Change" },
  agent_start: { icon: "▶", color: "#8b5cf6", label: "Agent Started" },
  agent_complete: { icon: "✓", color: "#22c55e", label: "Agent Complete" },
  agent_error: { icon: "✗", color: "#ef4444", label: "Agent Error" },
  claude_response: { icon: "◆", color: "#f59e0b", label: "Claude Response" },
  tool_start: { icon: "⚡", color: "#a855f7", label: "Tool Called" },
  tool_complete: { icon: "✓", color: "#22c55e", label: "Tool Complete" },
  tool_error: { icon: "✗", color: "#ef4444", label: "Tool Error" },
  message_posted: { icon: "◇", color: "#3b82f6", label: "Message" },
  approval: { icon: "★", color: "#22c55e", label: "Approved" },
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTime(ts: string): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function estimateCost(tokens: number): string {
  const cost = (tokens / 1_000_000) * 18;
  return cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`;
}

export default function WorkflowDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const [workflow, setWorkflow] = useState<WorkflowDetail | null>(null);
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const token = process.env.NEXT_PUBLIC_DASHBOARD_TOKEN || "";
      const headers: Record<string, string> = token ? { "x-dashboard-token": token } : {};
      const res = await fetch(`/api/dashboard/workflows/${id}/trace`, { headers });
      if (!res.ok) return;
      const d = await res.json();
      setWorkflow(d.workflow);
      setEvents(d.events);
      setLoading(false);
    };
    load();
    const interval = setInterval(load, 8000);
    return () => clearInterval(interval);
  }, [id]);

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
      <div style={{ width: 40, height: 40, border: "3px solid var(--card-border)", borderTopColor: "var(--accent)", borderRadius: "50%", animation: "pulse-live 1s linear infinite" }} />
    </div>
  );

  if (!workflow) return (
    <main style={{ maxWidth: 900, margin: "60px auto", padding: "0 24px" }}>
      <p style={{ color: "var(--red)" }}>Workflow not found</p>
      <a href="/" style={{ color: "var(--accent)", fontSize: 13 }}>← Back to dashboard</a>
    </main>
  );

  const meta = STATE_META[workflow.state] ?? { color: "#6b7280", bg: "rgba(107,114,128,0.12)", label: workflow.state };
  const currentIndex = PIPELINE.indexOf(workflow.state);

  const totalDuration = events.length >= 2
    ? new Date(events[events.length - 1].timestamp).getTime() - new Date(events[0].timestamp).getTime() : 0;
  const claudeCalls = events.filter((e) => e.type === "claude_response").length;
  const toolCalls = events.filter((e) => e.type === "tool_complete" || e.type === "tool_start").length;
  const errors = events.filter((e) => e.type.includes("error")).length;
  const totalTokens = events
    .filter((e) => e.type === "claude_response")
    .reduce((s, e) => s + ((e.data.inputTokens as number) ?? 0) + ((e.data.outputTokens as number) ?? 0), 0);

  return (
    <main style={{ maxWidth: 960, margin: "40px auto", padding: "0 32px" }} className="animate-fade">
      <a href="/" style={{ color: "var(--fg-dim)", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4, marginBottom: 24 }}>
        ← Dashboard
      </a>

      {/* Header */}
      <div style={{ marginBottom: 32 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.5px" }}>Workflow Trace</h1>
          <span className="badge" style={{ background: meta.bg, color: meta.color }}>{meta.label}</span>
        </div>
        <p style={{ color: "var(--fg-dim)", fontSize: 14, lineHeight: 1.5 }}>{workflow.idea}</p>
      </div>

      {/* Visual pipeline */}
      <div className="glass-card" style={{ padding: "20px 24px", marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 0 }}>
          {PIPELINE.map((s, i) => {
            const sMeta = STATE_META[s] ?? { color: "#6b7280", label: s };
            const isActive = s === workflow.state;
            const isPast = i < currentIndex;
            const isFuture = i > currentIndex;
            return (
              <div key={s} style={{ display: "flex", alignItems: "center", flex: 1 }}>
                <div style={{
                  width: 28, height: 28, borderRadius: "50%",
                  background: isPast ? sMeta.color : isActive ? sMeta.color : "var(--card)",
                  border: `2px solid ${isPast || isActive ? sMeta.color : "var(--card-border)"}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 12, color: isPast || isActive ? "white" : "var(--muted)",
                  fontWeight: 700, flexShrink: 0,
                  boxShadow: isActive ? `0 0 12px ${sMeta.color}40` : "none",
                }}>
                  {isPast ? "✓" : i + 1}
                </div>
                {i < PIPELINE.length - 1 && (
                  <div style={{
                    flex: 1, height: 2, marginLeft: 4, marginRight: 4,
                    background: isPast ? sMeta.color : "var(--card-border)",
                    opacity: isFuture ? 0.3 : 1,
                  }} />
                )}
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", marginTop: 8 }}>
          {PIPELINE.map((s) => {
            const sMeta = STATE_META[s] ?? { label: s };
            return <div key={s} style={{ flex: 1, fontSize: 9, color: "var(--muted)", textAlign: "center" }}>{sMeta.label}</div>;
          })}
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 12, marginBottom: 24 }}>
        <StatBox label="Duration" value={totalDuration > 0 ? formatDuration(totalDuration) : "—"} color="var(--accent)" />
        <StatBox label="Claude Calls" value={String(claudeCalls)} color="var(--amber)" />
        <StatBox label="Tool Calls" value={String(toolCalls)} color="var(--purple)" />
        <StatBox label="Tokens" value={totalTokens > 0 ? totalTokens.toLocaleString() : "—"} color="var(--fg-dim)" />
        <StatBox label="Est. Cost" value={totalTokens > 0 ? estimateCost(totalTokens) : "—"} color={errors > 0 ? "var(--red)" : "var(--green)"} />
      </div>

      {/* Info bar */}
      <div className="glass-card" style={{ display: "flex", gap: 24, padding: "12px 20px", marginBottom: 32, fontSize: 12 }}>
        <span style={{ color: "var(--muted)" }}>Branch: <strong style={{ color: "var(--fg)" }}>{workflow.branch ?? "develop"}</strong></span>
        {workflow.estimateDays ? <span style={{ color: "var(--muted)" }}>Estimate: <strong style={{ color: "var(--fg)" }}>{workflow.estimateDays}d</strong></span> : null}
        {workflow.linearUrl ? <a href={workflow.linearUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>Linear ↗</a> : null}
        <span style={{ color: "var(--muted)" }}>PRD: {workflow.prdApproved ? <span style={{ color: "var(--green)" }}>✓</span> : workflow.hasPRD ? <span style={{ color: "var(--amber)" }}>Draft</span> : "—"}</span>
        <span style={{ color: "var(--muted)" }}>Plan: {workflow.planApproved ? <span style={{ color: "var(--green)" }}>✓</span> : workflow.hasPlan ? <span style={{ color: "var(--amber)" }}>Draft</span> : "—"}</span>
        {errors > 0 ? <span style={{ color: "var(--red)" }}>{errors} error{errors > 1 ? "s" : ""}</span> : null}
      </div>

      {/* Timeline */}
      <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 16, color: "var(--fg-dim)" }}>
        Event Timeline <span style={{ color: "var(--muted)", fontWeight: 400 }}>({events.length} events)</span>
      </h3>

      <div style={{ position: "relative", paddingLeft: 28 }}>
        <div style={{ position: "absolute", left: 9, top: 0, bottom: 0, width: 2, background: "var(--card-border)" }} />

        {events.map((event, i) => {
          const style = EVENT_STYLES[event.type] ?? { icon: "•", color: "var(--muted)", label: event.type };
          const isOpen = expanded.has(event.id);
          const dur = event.data.durationMs as number | undefined;

          return (
            <div key={event.id} className="animate-slide" style={{ marginBottom: 4, position: "relative", animationDelay: `${i * 15}ms`, animationFillMode: "both" }}>
              <div style={{
                position: "absolute", left: -24, top: 10,
                width: 14, height: 14, borderRadius: "50%",
                background: "var(--bg)", border: `2px solid ${style.color}`,
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 7, color: style.color, fontWeight: 700,
              }}>{style.icon}</div>

              <div onClick={() => { const n = new Set(expanded); if (n.has(event.id)) n.delete(event.id); else n.add(event.id); setExpanded(n); }}
                className="glass-card" style={{ padding: "10px 16px", cursor: "pointer" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{style.label}</span>
                    {event.agent ? <span className="badge" style={{ background: event.agent === "pm" ? "var(--green-glow)" : "var(--purple-glow)", color: event.agent === "pm" ? "var(--green)" : "var(--purple)", fontSize: 9 }}>{event.agent.toUpperCase()}</span> : null}
                    {event.data.tool ? <code style={{ fontSize: 10, color: "var(--accent)", background: "var(--accent-glow)", padding: "2px 6px", borderRadius: 4 }}>{String(event.data.tool)}</code> : null}
                    {dur ? <span style={{ fontSize: 10, color: "var(--muted)", background: "var(--card)", padding: "2px 6px", borderRadius: 4 }}>{formatDuration(dur)}</span> : null}
                    {event.data.inputTokens ? <span style={{ fontSize: 10, color: "var(--amber)" }}>{String(((event.data.inputTokens as number) + ((event.data.outputTokens as number) ?? 0)))} tok</span> : null}
                  </div>
                  <span style={{ fontSize: 10, color: "var(--muted)", fontFamily: "monospace" }}>{formatTime(event.timestamp)}</span>
                </div>

                {!isOpen && (event.data.resultPreview || event.data.error || event.data.idea) ? (
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {String(event.data.resultPreview || event.data.error || event.data.idea || "").slice(0, 120)}
                  </div>
                ) : null}

                {isOpen ? (
                  <pre style={{
                    marginTop: 8, fontSize: 11, color: "var(--fg-dim)",
                    background: "var(--bg)", padding: 12, borderRadius: 8,
                    overflow: "auto", maxHeight: 300, whiteSpace: "pre-wrap",
                    wordBreak: "break-all", border: "1px solid var(--card-border)",
                  }}>
                    {JSON.stringify(event.data, null, 2)}
                  </pre>
                ) : null}
              </div>
            </div>
          );
        })}

        {events.length === 0 && (
          <div style={{ textAlign: "center", padding: 48 }}>
            <p style={{ color: "var(--muted)", fontSize: 13, marginBottom: 4 }}>No trace events</p>
            <p style={{ color: "var(--muted)", fontSize: 11 }}>This workflow was created before tracing was enabled.</p>
          </div>
        )}
      </div>
    </main>
  );
}

function StatBox({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="glass-card" style={{ padding: 14, textAlign: "center" }}>
      <div style={{ fontSize: 18, fontWeight: 700, color, letterSpacing: "-0.5px" }}>{value}</div>
      <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>{label}</div>
    </div>
  );
}
