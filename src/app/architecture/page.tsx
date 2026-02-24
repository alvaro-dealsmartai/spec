"use client";

const SERVICES = [
  { id: "slack", label: "Slack", sub: "Events · Interactions · Commands", color: "#4A154B", x: 80, y: 200, w: 160, h: 80 },
  { id: "vercel", label: "Vercel Serverless", sub: "Event Handler · Dedup · Routing", color: "#3b82f6", x: 340, y: 120, w: 200, h: 80 },
  { id: "kv", label: "Vercel KV", sub: "State · Dedup · Constitution", color: "#ef4444", x: 340, y: 280, w: 200, h: 70 },
  { id: "pm", label: "PM Agent", sub: "Analyze · Q&A · PRD", color: "#22c55e", x: 640, y: 80, w: 160, h: 80 },
  { id: "eng", label: "Eng Agent", sub: "Plan · Estimate · Deliver", color: "#a855f7", x: 640, y: 240, w: 160, h: 80 },
  { id: "guardian", label: "Sprint Guardian", sub: "Webhook · Evaluate · Verdict", color: "#f43f5e", x: 500, y: 400, w: 180, h: 70 },
  { id: "claude", label: "Claude Sonnet 4", sub: "Tool-use loop · Max 10 rounds", color: "#f59e0b", x: 900, y: 160, w: 180, h: 80 },
  { id: "github", label: "GitHub API", sub: "Repo analysis · File read · Search", color: "#6366f1", x: 1140, y: 80, w: 160, h: 70 },
  { id: "linear", label: "Linear API", sub: "Tickets · Labels · Webhooks", color: "#6366f1", x: 1140, y: 200, w: 160, h: 70 },
  { id: "mermaid", label: "Mermaid.ink", sub: "Diagram rendering", color: "#06b6d4", x: 1140, y: 310, w: 160, h: 60 },
];

const CONNECTIONS = [
  { from: "slack", to: "vercel", label: "POST /api/slack/*" },
  { from: "vercel", to: "kv", label: "State + Dedup" },
  { from: "vercel", to: "pm", label: "PM phases" },
  { from: "vercel", to: "eng", label: "Eng phases" },
  { from: "pm", to: "claude", label: "Tool-use" },
  { from: "eng", to: "claude", label: "Tool-use" },
  { from: "claude", to: "github", label: "Codebase" },
  { from: "claude", to: "linear", label: "Issues" },
  { from: "vercel", to: "mermaid", label: "Diagrams" },
  { from: "linear", to: "guardian", label: "Webhook" },
  { from: "guardian", to: "claude", label: "Evaluate" },
  { from: "guardian", to: "slack", label: "Verdict" },
];

const PIPELINE_STEPS = [
  { id: "sprint", label: "Sprint Plan", sub: "/dealsmart sprint-plan", icon: "📅", color: "#3b82f6" },
  { id: "groom", label: "Groom", sub: "/dealsmart groom", icon: "🧹", color: "#06b6d4" },
  { id: "prd", label: "PRD", sub: "/dealsmart prd → Q&A → PRD", icon: "📄", color: "#6366f1" },
  { id: "prototype", label: "Design Brief", sub: "/dealsmart prototype", icon: "🎨", color: "#f59e0b" },
  { id: "plan", label: "TDD", sub: "/dealsmart plan (after design)", icon: "⚙️", color: "#a855f7" },
  { id: "guardian", label: "Guardian", sub: "Auto-evaluates new tickets", icon: "🔍", color: "#f43f5e" },
  { id: "ask", label: "Ask Anything", sub: "@DealSmart Bot", icon: "💬", color: "#22c55e" },
];

const TOOLS = [
  { name: "analyze_repo_structure", service: "GitHub", agent: "PM + Eng", desc: "Get file/folder tree" },
  { name: "read_file", service: "GitHub", agent: "PM + Eng", desc: "Read file contents" },
  { name: "search_code", service: "GitHub", agent: "PM + Eng", desc: "Search for patterns" },
  { name: "search_linear_issues", service: "Linear", agent: "PM + Eng", desc: "Find related issues" },
  { name: "get_team_velocity", service: "Linear", agent: "PM + Eng", desc: "Team throughput" },
  { name: "get_backlog", service: "Linear", agent: "PM + Eng", desc: "Current backlog" },
  { name: "create_linear_epic", service: "Linear", agent: "Eng only", desc: "Create epic + tasks" },
];

export default function ArchitecturePage() {
  return (
    <main style={{ maxWidth: 1400, margin: "40px auto", padding: "0 32px" }} className="animate-fade">
      <a href="/" style={{ color: "var(--fg-dim)", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4, marginBottom: 24 }}>← Dashboard</a>

      <h1 style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.5px", marginBottom: 4 }}>System Architecture</h1>
      <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 40 }}>Complete visual map of the DealSmart PM Bot workflow pipeline</p>

      {/* System diagram */}
      <div className="glass-card" style={{ padding: 32, marginBottom: 40, overflow: "auto" }}>
        <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 20, textTransform: "uppercase", letterSpacing: "1px" }}>System Map</h3>
        <svg width="1340" height="500" viewBox="0 0 1340 500" style={{ display: "block" }}>
          {/* Connection lines */}
          {CONNECTIONS.map((c, i) => {
            const from = SERVICES.find((s) => s.id === c.from)!;
            const to = SERVICES.find((s) => s.id === c.to)!;
            const ltr = from.x + from.w / 2 < to.x + to.w / 2;
            const x1 = ltr ? from.x + from.w : from.x;
            const y1 = from.y + from.h / 2;
            const x2 = ltr ? to.x : to.x + to.w;
            const y2 = to.y + (to.h ?? 80) / 2;
            const mx = (x1 + x2) / 2;
            return (
              <g key={i}>
                <path d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="2" />
                <circle cx={x2} cy={y2} r="3" fill="rgba(255,255,255,0.15)" />
                <text x={mx} y={Math.min(y1, y2) - 6} fill="rgba(255,255,255,0.25)" fontSize="9" textAnchor="middle" fontFamily="Inter, sans-serif">{c.label}</text>
              </g>
            );
          })}

          {/* Service boxes */}
          {SERVICES.map((s) => (
            <g key={s.id}>
              <rect x={s.x} y={s.y} width={s.w} height={s.h} rx="10" fill="rgba(255,255,255,0.03)" stroke={s.color} strokeWidth="1.5" strokeOpacity="0.5" />
              <rect x={s.x} y={s.y} width={s.w} height={s.h} rx="10" fill={s.color} fillOpacity="0.06" />
              <text x={s.x + s.w / 2} y={s.y + s.h / 2 - 6} fill="white" fontSize="13" fontWeight="600" textAnchor="middle" fontFamily="Inter, sans-serif">{s.label}</text>
              <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 12} fill="rgba(255,255,255,0.4)" fontSize="9" textAnchor="middle" fontFamily="Inter, sans-serif">{s.sub}</text>
            </g>
          ))}

          {/* User icon */}
          <text x="30" y="230" fontSize="28">👤</text>
          <text x="25" y="260" fill="rgba(255,255,255,0.4)" fontSize="9" fontFamily="Inter, sans-serif">User</text>
          <path d={`M 55 235 L 80 235`} stroke="rgba(255,255,255,0.1)" strokeWidth="2" />
        </svg>
      </div>

      {/* Workflow pipeline */}
      <div className="glass-card" style={{ padding: 32, marginBottom: 40 }}>
        <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 24, textTransform: "uppercase", letterSpacing: "1px" }}>Workflow Pipeline</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 0 }}>
          {PIPELINE_STEPS.map((step, i) => (
            <div key={step.id} style={{ display: "flex", alignItems: "center", flex: 1 }}>
              <div style={{ textAlign: "center", flex: 1 }}>
                <div style={{
                  width: 52, height: 52, borderRadius: "50%", margin: "0 auto 8px",
                  background: `${step.color}15`, border: `2px solid ${step.color}60`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 22,
                }}>
                  {step.icon}
                </div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--fg)", marginBottom: 2 }}>{step.label}</div>
                <div style={{ fontSize: 10, color: "var(--muted)" }}>{step.sub}</div>
              </div>
              {i < PIPELINE_STEPS.length - 1 && (
                <div style={{ width: 40, height: 2, background: "var(--card-border)", flexShrink: 0, position: "relative" }}>
                  <div style={{ position: "absolute", right: -4, top: -3, width: 0, height: 0, borderLeft: "6px solid var(--card-border)", borderTop: "4px solid transparent", borderBottom: "4px solid transparent" }} />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Two columns: Tools + Data flow */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 40 }}>
        {/* Tools */}
        <div className="glass-card" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 16, textTransform: "uppercase", letterSpacing: "1px" }}>Tools ({TOOLS.length})</h3>
          {TOOLS.map((t) => (
            <div key={t.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--card-border)" }}>
              <div>
                <code style={{ fontSize: 11, color: "var(--accent)" }}>{t.name}</code>
                <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>{t.desc}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 10, color: "var(--fg-dim)" }}>{t.service}</div>
                <div style={{ fontSize: 9, color: "var(--muted)" }}>{t.agent}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Data flow */}
        <div className="glass-card" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 16, textTransform: "uppercase", letterSpacing: "1px" }}>Data Flow</h3>
          {[
            { step: "1", label: "User runs /dealsmart command or @mentions bot", color: "#4A154B" },
            { step: "2", label: "Agent calls Claude with tools (GitHub, Linear)", color: "#f59e0b" },
            { step: "3", label: "Output parsed: summary + actions + confidence", color: "#22c55e" },
            { step: "4", label: "Summary posted to channel, details in thread", color: "#4A154B" },
            { step: "5", label: "Linear ticket created with sub-issues + auto-labels", color: "#6366f1" },
            { step: "6", label: "Labels connect commands: design-needed → design-ready → TDD", color: "#6366f1" },
            { step: "7", label: "Action items tell each person what to do next", color: "#22c55e" },
            { step: "8", label: "Pipeline dashboard shows live state from Linear", color: "#3b82f6" },
            { step: "G1", label: "Guardian: Linear webhook fires on new/assigned ticket", color: "#f43f5e" },
            { step: "G2", label: "Guardian: Full backlog + constitution loaded from KV", color: "#f43f5e" },
            { step: "G3", label: "Guardian: Claude evaluates alignment → ALIGNED / REVIEW / OFF-TRACK", color: "#f43f5e" },
            { step: "G4", label: "Guardian: Verdict posted to Slack, cc's leadership if off-track", color: "#f43f5e" },
          ].map((item) => (
            <div key={item.step} style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "8px 0", borderBottom: "1px solid var(--card-border)" }}>
              <div style={{
                width: 22, height: 22, borderRadius: "50%",
                background: `${item.color}20`, border: `1.5px solid ${item.color}60`,
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 10, fontWeight: 700, color: item.color, flexShrink: 0,
              }}>{item.step}</div>
              <span style={{ fontSize: 12, color: "var(--fg-dim)", lineHeight: "22px" }}>{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Permissions */}
      <div className="glass-card" style={{ padding: 24, marginBottom: 40 }}>
        <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 16, textTransform: "uppercase", letterSpacing: "1px" }}>Permissions</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 12 }}>
          {[
            { action: "Set go-live label", who: "Stan / John", color: "var(--green)" },
            { action: "Set customer-request label", who: "Stan / John", color: "var(--green)" },
            { action: "Set design-ready label", who: "Morgan", color: "var(--amber)" },
            { action: "Run /dealsmart plan", who: "Alvaro", color: "var(--purple)" },
            { action: "Run /dealsmart prd", who: "Stan / John", color: "var(--accent)" },
            { action: "Run /dealsmart sprint-plan", who: "Stan / John", color: "var(--accent)" },
            { action: "Run /dealsmart groom", who: "John", color: "var(--cyan)" },
            { action: "Set sprint objective", who: "Stan", color: "var(--accent)" },
            { action: "Guardian auto-evaluation", who: "Automatic", color: "#f43f5e" },
            { action: "@DealSmart Bot questions", who: "Anyone", color: "var(--fg-dim)" },
          ].map((p) => (
            <div key={p.action} style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)", textAlign: "center" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--fg)", marginBottom: 4 }}>{p.action}</div>
              <div style={{ fontSize: 11, color: p.color }}>{p.who}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Tech stack */}
      <div className="glass-card" style={{ padding: 24 }}>
        <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg-dim)", marginBottom: 16, textTransform: "uppercase", letterSpacing: "1px" }}>Tech Stack</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
          {[
            { cat: "Runtime", items: "Next.js 15 · TypeScript · React 19" },
            { cat: "AI", items: "Claude Sonnet 4 · Tool-use · 10 rounds max" },
            { cat: "State", items: "Vercel KV (Upstash Redis) · 30d TTL" },
            { cat: "Integrations", items: "Slack Web API · GitHub Octokit · Linear SDK" },
            { cat: "Hosting", items: "Vercel Serverless · 120s timeout" },
            { cat: "Observability", items: "KV traces · Dashboard · Activity feed" },
          ].map((t) => (
            <div key={t.cat} style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--accent)", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>{t.cat}</div>
              <div style={{ fontSize: 12, color: "var(--fg-dim)", lineHeight: 1.6 }}>{t.items}</div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
