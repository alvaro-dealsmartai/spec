# DealSmart AI Workflow Bot — Product Requirements Document

**Version:** 1.0
**Date:** February 17, 2026
**Authors:** Stan Morodokhin, John, Alvaro Raminelli
**Status:** Draft

---

## Table of Contents

1. [Overview](#1-overview)
2. [Problem Statement](#2-problem-statement)
3. [Workflow Design](#3-workflow-design)
4. [User Personas & Roles](#4-user-personas--roles)
5. [Functional Requirements](#5-functional-requirements)
6. [Technical Architecture](#6-technical-architecture)
7. [API Design](#7-api-design)
8. [Folder Structure](#8-folder-structure)
9. [Data Models](#9-data-models)
10. [Integration Specs](#10-integration-specs)
11. [Phases & Milestones](#11-phases--milestones)
12. [Open Questions](#12-open-questions)

---

## 1. Overview

### What

An AI-powered workflow orchestration system for DealSmart that automates the journey from **product idea to engineering plan**. Two AI agents — an **AI PM Bot** and an **AI Engineering Bot** — collaborate in Slack threads to analyze ideas, ask clarifying questions, generate requirements, evaluate engineering effort, and produce architecture plans.

### Why

The current process has friction between product ideation and engineering execution:
- PRDs are often skipped or outdated by the time engineering starts
- Open questions block progress and lack a structured tracking system
- Context is lost between Slack conversations, documents, and Linear tasks
- Engineers lack detailed product context; PMs lack visibility into technical constraints

### Who

Internal DealSmart team only (Stan, John, Alvaro, designer). 4-5 users total.

### How

A **Slack-first** bot powered by **Claude (Anthropic)** with MCP tool-use, connected to **GitHub** for codebase analysis and **Linear** for task management. Deployed on **Vercel** as a Next.js application.

---

## 2. Problem Statement

| Pain Point | Current State | Desired State |
|---|---|---|
| Idea-to-plan takes too long | Manual PRD writing, meetings, back-and-forth | Bot drafts PRD in minutes from a Slack thread |
| Open questions block work | Tracked informally in docs/Slack | Bot tracks, routes, and resolves open questions |
| Context lost between tools | Spread across Slack, Docs, Figma, Linear | Bot is the single orchestration layer |
| Engineers lack product context | Receive partial requirements | Bot generates detailed AI Plans from product context |
| Effort estimation is ad-hoc | Engineers estimate from incomplete info | Bot analyzes codebase and generates informed estimates |

---

## 3. Workflow Design

### 3.1 End-to-End Workflow

```
┌─────────────────────────────────────────────────────────────────────┐
│                    DealSmart AI Workflow Bot                         │
│                                                                     │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐     │
│  │  IDEATE   │───▶│ CLARIFY  │───▶│  PLAN    │───▶│ ESTIMATE │     │
│  │          │    │          │    │          │    │          │     │
│  │ Slack    │    │ AI PM    │    │ AI Eng   │    │ AI Eng   │     │
│  │ Thread   │    │ Bot      │    │ Bot      │    │ Bot      │     │
│  └──────────┘    └──────────┘    └──────────┘    └──────────┘     │
│       │               │               │               │            │
│       ▼               ▼               ▼               ▼            │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐     │
│  │ PREVIEW  │    │ RESOLVE  │    │ APPROVE  │    │ DELIVER  │     │
│  │          │    │          │    │          │    │          │     │
│  │ Optional │    │ Open Qs  │    │ Human    │    │ Linear   │     │
│  │ Vibe Code│    │ Routing  │    │ Review   │    │ + Notify │     │
│  └──────────┘    └──────────┘    └──────────┘    └──────────┘     │
└─────────────────────────────────────────────────────────────────────┘
```

### 3.2 Detailed Workflow Steps

#### Phase A: Ideation & PM Analysis

```
Step 1: TRIGGER
├── Stan posts idea in #product-ideas Slack channel
├── Format: Free-form text, voice memo transcript, or tagged message
└── Bot detects new thread via Slack Events API

Step 2: AI PM ACTIVATION
├── Bot acknowledges: "Got it. Let me analyze this idea."
├── Bot reads existing codebase via GitHub API (if relevant repo referenced)
├── Bot cross-references with open Linear issues to check for duplicates/overlap
└── Bot generates initial analysis:
    ├── Feature summary (1-2 sentences)
    ├── Affected areas of the codebase
    ├── Potential user impact
    └── List of clarifying questions (product-focused)

Step 3: PRODUCT Q&A
├── Bot posts clarifying questions in the thread
├── Questions are numbered and tagged by priority (blocking vs nice-to-have)
├── Stan/John answer questions in the thread
├── Bot processes answers and updates its understanding
├── Bot may generate follow-up questions (max 2 rounds)
└── Bot confirms: "I have enough context to draft requirements."

Step 4: REQUIREMENTS GENERATION
├── Bot generates a structured requirements document:
│   ├── Context & Background
│   ├── User Stories
│   ├── Acceptance Criteria
│   ├── Edge Cases
│   ├── UI/UX Considerations
│   ├── Open Questions (if any remain)
│   └── Suggested Priority (P0/P1/P2)
├── Bot posts summary in thread + links to full doc
└── Stan/John approve or request changes
```

#### Phase B: Engineering Analysis

```
Step 5: ENGINEERING HANDOFF
├── Stan triggers: "evaluate effort" or "plan this"
├── AI Eng Bot activates in the same thread
├── Bot reads the generated requirements
├── Bot performs deep codebase analysis via GitHub:
│   ├── Identifies affected files/modules
│   ├── Maps dependencies
│   ├── Checks for existing patterns to follow
│   └── Flags potential technical debt or risks
└── Bot generates technical clarifying questions (eng-focused)

Step 6: TECHNICAL Q&A
├── Bot posts engineering questions in thread (tagged @alvaro)
├── Alvaro answers technical questions
├── If Alvaro has a business/product question:
│   ├── Bot routes question back to Stan/John
│   ├── Stan/John answer
│   └── Bot incorporates answer and continues
└── Bot confirms: "Ready to generate the architecture plan."

Step 7: ARCHITECTURE PLAN
├── Bot generates an AI Plan (Markdown):
│   ├── Overview & Goals
│   ├── Architecture Decisions
│   ├── Implementation Steps (ordered)
│   ├── Files to Create/Modify
│   ├── Code Snippets (key patterns)
│   ├── Database Changes (if any)
│   ├── API Changes (if any)
│   ├── Testing Strategy
│   ├── Risks & Mitigations
│   └── Estimated Effort (in days)
├── Bot shares plan with Alvaro for review
└── Alvaro approves or requests revisions

Step 8: DELIVERY
├── Bot creates Linear issue (Epic + sub-tasks)
├── Bot links requirements doc and architecture plan
├── Bot notifies Stan: "Feature X will take ~3 days to build"
├── Bot sets Linear status to "Ready for Development"
└── Thread is archived with full context preserved
```

### 3.3 State Machine

```
                    ┌─────────────┐
                    │   IDLE      │
                    └──────┬──────┘
                           │ new idea posted
                           ▼
                    ┌─────────────┐
              ┌────▶│  ANALYZING  │
              │     └──────┬──────┘
              │            │ analysis complete
              │            ▼
              │     ┌─────────────┐
              │     │  CLARIFYING │◀──── answers received,
              │     │  (PM)       │      need more info
              │     └──────┬──────┘
              │            │ enough context
              │            ▼
              │     ┌─────────────┐
              │     │  DRAFTING   │
              │     │  (PRD)      │
              │     └──────┬──────┘
              │            │ PRD approved
              │            ▼
              │     ┌─────────────┐     business question
  revision ───┤     │  PLANNING   │────────────┐
  requested   │     │  (ENG)      │            │
              │     └──────┬──────┘            ▼
              │            │            ┌─────────────┐
              │            │            │  ROUTING     │
              │            │            │  (to PM)     │
              │            │            └──────┬──────┘
              │            │                   │
              │            │◀──────────────────┘
              │            │ plan complete
              │            ▼
              │     ┌─────────────┐
              │     │  REVIEWING  │
              │     └──────┬──────┘
              │            │ approved
              │            ▼
              │     ┌─────────────┐
              └────▶│  DELIVERED  │
                    └─────────────┘
```

### 3.4 Quick Commands

Users can interact with the bot via natural language or slash commands:

| Command | Action |
|---|---|
| `@dealsmart-bot new idea: <text>` | Start a new idea thread |
| `@dealsmart-bot clarify` | Ask bot to generate more questions |
| `@dealsmart-bot draft prd` | Generate requirements document |
| `@dealsmart-bot evaluate effort` | Trigger engineering analysis |
| `@dealsmart-bot plan` | Generate architecture plan |
| `@dealsmart-bot preview` | Generate vibe-code preview (Phase 2) |
| `@dealsmart-bot status` | Show current workflow state |
| `@dealsmart-bot open questions` | List all unresolved questions |
| `@dealsmart-bot ship it` | Create Linear issue and deliver |

---

## 4. User Personas & Roles

### Stan (Product Lead)
- **Primary trigger**: Posts ideas, answers business questions
- **Notifications**: PRD ready for review, effort estimates, questions routed to him
- **Permissions**: Can approve/reject PRDs, trigger any workflow step

### John (Product)
- **Role**: Co-answers product questions, reviews requirements
- **Notifications**: New ideas, PRD drafts, open questions
- **Permissions**: Same as Stan

### Alvaro (Engineering Lead)
- **Role**: Answers technical questions, reviews architecture plans
- **Notifications**: Engineering questions, plans ready for review
- **Permissions**: Can approve/reject plans, modify technical scope

### Designer (Design)
- **Role**: Receives design briefs from approved PRDs (Phase 2)
- **Notifications**: New design tasks, requirement changes
- **Permissions**: View-only on workflow, can comment

---

## 5. Functional Requirements

### 5.1 Core Features (MVP — Phase 1)

| ID | Feature | Description | Priority |
|---|---|---|---|
| F1 | Slack Event Listener | Detect new messages in designated channels/threads | P0 |
| F2 | Conversation State Machine | Track workflow state per thread (idle → delivered) | P0 |
| F3 | AI PM Analysis | Analyze idea, generate clarifying questions | P0 |
| F4 | Product Q&A Loop | Multi-round question/answer with context accumulation | P0 |
| F5 | Requirements Generation | Generate structured PRD from conversation context | P0 |
| F6 | GitHub Codebase Analysis | Read repo structure, files, understand architecture | P0 |
| F7 | AI Eng Planning | Generate architecture plan with effort estimate | P0 |
| F8 | Technical Q&A Loop | Route questions between eng and product | P0 |
| F9 | Open Question Tracking | Track all unresolved questions with ownership | P0 |
| F10 | Linear Integration | Create epics/issues from approved plans | P1 |
| F11 | Thread Summarization | Summarize long threads for context handoff | P1 |

### 5.2 Phase 2 Features

| ID | Feature | Description | Priority |
|---|---|---|---|
| F12 | Vibe Code Preview | Generate a lightweight code preview for validation | P2 |
| F13 | Figma Integration | Pull Figma designs into the workflow | P2 |
| F14 | User Behavior Insights | Connect production analytics for feature decisions | P2 |
| F15 | Vercel Preview Deploys | Auto-deploy vibe code previews for review | P2 |
| F16 | Auto-Prioritization | AI-suggested prioritization based on impact analysis | P2 |
| F17 | Meeting Transcript Ingestion | Process meeting recordings into actionable items | P3 |

---

## 6. Technical Architecture

### 6.1 System Diagram

```
┌───────────────────────────────────────────────────────────────┐
│                         Vercel                                 │
│                                                                │
│  ┌────────────────┐    ┌────────────────┐                     │
│  │  Next.js App   │    │  Vercel KV     │                     │
│  │                │    │  (State Store)  │                     │
│  │  /api/slack    │───▶│  - workflows   │                     │
│  │  /api/linear   │    │  - threads     │                     │
│  │  /api/cron     │    │  - questions   │                     │
│  └───────┬────────┘    └────────────────┘                     │
│          │                                                     │
└──────────┼─────────────────────────────────────────────────────┘
           │
           ▼
┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
│   Anthropic API  │  │   GitHub API     │  │   Linear API     │
│                  │  │                  │  │                  │
│  Claude Sonnet   │  │  Repo analysis   │  │  Issue creation  │
│  Tool-use (MCP)  │  │  File reading    │  │  Epic management │
│  Structured out  │  │  PR awareness    │  │  Status sync     │
└──────────────────┘  └──────────────────┘  └──────────────────┘
           │
           ▼
┌──────────────────┐
│   Slack API      │
│                  │
│  Events API      │
│  Web API         │
│  Bot messaging   │
└──────────────────┘
```

### 6.2 Tech Stack

| Layer | Technology | Rationale |
|---|---|---|
| Runtime | Next.js 15 (App Router) | Existing stack, Vercel-native |
| Language | TypeScript | Type safety, team familiarity |
| AI Engine | Claude 4 Sonnet (Anthropic) | Best tool-use, MCP support |
| State Store | Vercel KV (Redis) | Serverless-friendly, low-latency |
| Bot Framework | Slack Bolt.js | Official SDK, event handling |
| Hosting | Vercel | Existing infra, serverless functions |
| Task Management | Linear SDK | Official API client |
| Code Analysis | GitHub REST/GraphQL API | Repo access, file reading |
| Monitoring | Vercel Analytics + Logs | Built-in, zero config |

### 6.3 Key Design Decisions

1. **Slack-first, not UI-first**: All interaction happens in Slack threads. No separate dashboard for MVP. Linear is the output, not the input.

2. **Stateless serverless with KV**: Each Slack event triggers a serverless function. Workflow state is stored in Vercel KV with thread ID as key. No long-running processes.

3. **Claude tool-use over custom chains**: Instead of LangChain or complex pipelines, we use Claude's native tool-use capability. The AI decides when to call GitHub, Linear, or internal tools based on context.

4. **Thread = Workflow**: Each Slack thread is one feature workflow. Thread ID is the primary key for all state. This keeps context naturally grouped.

5. **Two-agent pattern**: PM Bot and Eng Bot are the same Claude instance with different system prompts and tool sets. The "handoff" is a prompt switch, not a separate service.

---

## 7. API Design

### 7.1 API Routes

```
/api
├── /slack
│   ├── /events          POST  — Slack Events API webhook (message, reaction, app_mention)
│   ├── /interactions    POST  — Slack Block Kit interactions (buttons, modals)
│   └── /commands        POST  — Slash command handler
│
├── /workflows
│   ├── /[threadId]      GET   — Get workflow state for a thread
│   ├── /[threadId]      PATCH — Update workflow state (internal)
│   └── /[threadId]/questions  GET — List open questions for a workflow
│
├── /ai
│   ├── /pm              POST  — AI PM agent endpoint (analyze, clarify, draft)
│   ├── /eng             POST  — AI Eng agent endpoint (plan, estimate)
│   └── /summarize       POST  — Summarize a thread or document
│
├── /github
│   ├── /analyze         POST  — Analyze a repo/path for a feature
│   └── /search          POST  — Search codebase for patterns
│
├── /linear
│   ├── /create          POST  — Create epic + issues from plan
│   └── /sync            POST  — Sync status between Linear and workflow
│
└── /cron
    └── /stale           GET   — Check for stale workflows (no activity >24h)
```

### 7.2 Slack Event Handler Flow

```typescript
// POST /api/slack/events
// 1. Verify Slack signature
// 2. Parse event type
// 3. Route to handler:
//    - message → handleMessage()
//    - app_mention → handleMention()
//    - reaction_added → handleReaction()

interface SlackEventPayload {
  type: 'event_callback' | 'url_verification';
  event: {
    type: string;
    channel: string;
    thread_ts?: string;
    text: string;
    user: string;
    ts: string;
  };
}
```

### 7.3 AI Agent Request/Response

```typescript
// POST /api/ai/pm
interface AIRequest {
  threadId: string;
  action: 'analyze' | 'clarify' | 'draft_prd' | 'resolve_question';
  context: {
    messages: SlackMessage[];     // Full thread history
    currentState: WorkflowState;  // Current state machine state
    codebaseContext?: string;     // GitHub analysis results
    existingIssues?: LinearIssue[]; // Related Linear issues
  };
}

interface AIResponse {
  action: 'post_message' | 'post_questions' | 'post_document' | 'update_state';
  content: string;               // Message/document content
  questions?: OpenQuestion[];    // Generated questions
  stateTransition?: WorkflowState; // New state to transition to
  metadata?: Record<string, any>;
}
```

---

## 8. Folder Structure

```
dealsmart-pm-bot/
├── README.md
├── PRD.md                          # This document
├── package.json
├── tsconfig.json
├── next.config.ts
├── vercel.json
├── .env.local                      # Local env vars (not committed)
├── .env.example                    # Template for env vars
│
├── src/
│   ├── app/
│   │   ├── layout.tsx              # Root layout (minimal — bot is Slack-first)
│   │   ├── page.tsx                # Status dashboard (simple health check)
│   │   │
│   │   └── api/
│   │       ├── slack/
│   │       │   ├── events/
│   │       │   │   └── route.ts    # Slack Events API webhook
│   │       │   ├── interactions/
│   │       │   │   └── route.ts    # Block Kit interaction handler
│   │       │   └── commands/
│   │       │       └── route.ts    # Slash command handler
│   │       │
│   │       ├── ai/
│   │       │   ├── pm/
│   │       │   │   └── route.ts    # AI PM agent endpoint
│   │       │   ├── eng/
│   │       │   │   └── route.ts    # AI Eng agent endpoint
│   │       │   └── summarize/
│   │       │       └── route.ts    # Thread/doc summarizer
│   │       │
│   │       ├── workflows/
│   │       │   └── [threadId]/
│   │       │       ├── route.ts    # GET/PATCH workflow state
│   │       │       └── questions/
│   │       │           └── route.ts # GET open questions
│   │       │
│   │       ├── github/
│   │       │   ├── analyze/
│   │       │   │   └── route.ts    # Codebase analyzer
│   │       │   └── search/
│   │       │       └── route.ts    # Code search
│   │       │
│   │       ├── linear/
│   │       │   ├── create/
│   │       │   │   └── route.ts    # Create issues from plan
│   │       │   └── sync/
│   │       │       └── route.ts    # Status sync webhook
│   │       │
│   │       └── cron/
│   │           └── stale/
│   │               └── route.ts    # Stale workflow checker
│   │
│   ├── lib/
│   │   ├── ai/
│   │   │   ├── claude.ts           # Anthropic client setup + tool definitions
│   │   │   ├── prompts/
│   │   │   │   ├── pm-system.ts    # AI PM system prompt
│   │   │   │   ├── eng-system.ts   # AI Eng system prompt
│   │   │   │   └── shared.ts       # Shared prompt fragments
│   │   │   ├── tools/
│   │   │   │   ├── index.ts        # Tool registry
│   │   │   │   ├── github.ts       # GitHub analysis tool definitions
│   │   │   │   ├── linear.ts       # Linear management tool definitions
│   │   │   │   ├── slack.ts        # Slack messaging tool definitions
│   │   │   │   └── knowledge.ts    # Internal knowledge base tools
│   │   │   └── agents/
│   │   │       ├── pm-agent.ts     # PM agent orchestrator
│   │   │       └── eng-agent.ts    # Eng agent orchestrator
│   │   │
│   │   ├── slack/
│   │   │   ├── client.ts           # Slack Web API client
│   │   │   ├── verify.ts           # Request signature verification
│   │   │   ├── messages.ts         # Message formatting helpers
│   │   │   └── blocks.ts           # Block Kit UI builders
│   │   │
│   │   ├── github/
│   │   │   ├── client.ts           # GitHub API client (Octokit)
│   │   │   ├── analyzer.ts         # Codebase analysis logic
│   │   │   └── types.ts            # GitHub-related types
│   │   │
│   │   ├── linear/
│   │   │   ├── client.ts           # Linear SDK client
│   │   │   ├── mapper.ts           # Plan-to-issue mapper
│   │   │   └── types.ts            # Linear-related types
│   │   │
│   │   ├── state/
│   │   │   ├── store.ts            # Vercel KV state management
│   │   │   ├── machine.ts          # Workflow state machine logic
│   │   │   └── types.ts            # State types and transitions
│   │   │
│   │   ├── types/
│   │   │   ├── workflow.ts         # Core workflow types
│   │   │   ├── ai.ts               # AI request/response types
│   │   │   └── events.ts           # Event types
│   │   │
│   │   └── utils/
│   │       ├── logger.ts           # Structured logging
│   │       ├── errors.ts           # Error handling
│   │       └── markdown.ts         # Markdown generation helpers
│   │
│   └── templates/
│       ├── prd.ts                  # PRD document template
│       ├── ai-plan.ts             # Engineering AI Plan template
│       └── questions.ts            # Question formatting template
│
├── scripts/
│   └── setup-slack.ts              # Slack app configuration helper
│
└── docs/
    ├── WORKFLOW.md                  # Workflow documentation
    └── SETUP.md                    # Setup and deployment guide
```

---

## 9. Data Models

### 9.1 Workflow State (Vercel KV)

```typescript
// Key: workflow:{threadId}
interface Workflow {
  id: string;                       // Slack thread_ts
  channelId: string;                // Slack channel ID
  state: WorkflowState;            // Current state machine state
  triggeredBy: string;              // Slack user ID who started it
  createdAt: string;                // ISO timestamp
  updatedAt: string;                // ISO timestamp

  idea: {
    raw: string;                    // Original idea text
    summary?: string;               // AI-generated summary
  };

  pm: {
    questions: OpenQuestion[];      // Questions generated by PM bot
    answers: Record<string, string>; // Question ID → answer
    prd?: string;                   // Generated PRD markdown
    prdApproved?: boolean;
    prdApprovedBy?: string;
  };

  eng: {
    questions: OpenQuestion[];      // Questions generated by Eng bot
    answers: Record<string, string>;
    codebaseAnalysis?: string;      // GitHub analysis results
    plan?: string;                  // Generated AI Plan markdown
    planApproved?: boolean;
    planApprovedBy?: string;
    estimateDays?: number;          // Effort estimate
  };

  linear?: {
    epicId?: string;
    issueIds?: string[];
    url?: string;
  };

  context: {
    messages: ThreadMessage[];      // Accumulated thread messages
    repoPath?: string;             // GitHub repo being analyzed
    relatedIssues?: string[];      // Related Linear issue IDs
  };
}

type WorkflowState =
  | 'idle'
  | 'analyzing'
  | 'clarifying_pm'
  | 'drafting_prd'
  | 'prd_review'
  | 'planning_eng'
  | 'clarifying_eng'
  | 'routing_to_pm'        // Eng has a product question
  | 'plan_review'
  | 'delivered'
  | 'stale';
```

### 9.2 Open Question

```typescript
interface OpenQuestion {
  id: string;                       // Unique question ID
  workflowId: string;              // Parent workflow (thread ID)
  source: 'pm_bot' | 'eng_bot' | 'human';
  assignedTo: string;              // Slack user ID
  question: string;                // The question text
  context?: string;                // Why this question matters
  priority: 'blocking' | 'important' | 'nice_to_have';
  status: 'open' | 'answered' | 'skipped';
  answer?: string;
  answeredBy?: string;
  createdAt: string;
  answeredAt?: string;
}
```

### 9.3 Thread Message

```typescript
interface ThreadMessage {
  ts: string;                       // Slack message timestamp
  userId: string;                   // Who sent it
  text: string;                     // Message content
  isBot: boolean;                   // Whether from our bot
  role: 'idea' | 'question' | 'answer' | 'document' | 'approval' | 'general';
}
```

---

## 10. Integration Specs

### 10.1 Slack App Configuration

```yaml
App Name: DealSmart Bot
Bot Token Scopes:
  - app_mentions:read
  - channels:history
  - channels:read
  - chat:write
  - groups:history
  - groups:read
  - reactions:read
  - reactions:write
  - users:read

Event Subscriptions:
  - message.channels
  - message.groups
  - app_mention
  - reaction_added

Slash Commands:
  - /dealsmart — Main command entry point

Interactivity:
  - Request URL: https://<app>.vercel.app/api/slack/interactions
```

### 10.2 Claude Configuration

```typescript
// AI PM Bot — System Prompt Core
const PM_SYSTEM = `You are the DealSmart AI Product Manager. Your role is to:
1. Analyze product ideas and identify key requirements
2. Ask clarifying questions about business logic, user needs, and edge cases
3. Generate structured PRDs with user stories and acceptance criteria
4. Track open questions and route them to the right people
5. Understand the existing codebase context to make informed suggestions

You communicate in Slack threads. Be concise, structured, and actionable.
Use numbered questions. Tag people when routing questions.
Never assume — always ask when uncertain about business requirements.`;

// AI Eng Bot — System Prompt Core
const ENG_SYSTEM = `You are the DealSmart AI Engineer. Your role is to:
1. Analyze the codebase to understand current architecture
2. Evaluate technical feasibility and effort for features
3. Generate detailed AI Plans (architecture docs) in Markdown
4. Ask clarifying technical questions and route business questions back to PM
5. Create actionable Linear issues with clear acceptance criteria

You think in terms of: files to modify, dependencies, database changes,
API contracts, and testing strategy. Be specific about code paths.
Estimate effort in days (0.5, 1, 2, 3, 5, 8).`;

// Tool Definitions for Claude
const tools = [
  {
    name: 'analyze_codebase',
    description: 'Read and analyze files from the GitHub repository',
    input_schema: { /* repo, path, query */ }
  },
  {
    name: 'search_code',
    description: 'Search the codebase for specific patterns or references',
    input_schema: { /* repo, query, fileTypes */ }
  },
  {
    name: 'post_slack_message',
    description: 'Post a message to the current Slack thread',
    input_schema: { /* channel, thread_ts, text, blocks */ }
  },
  {
    name: 'create_linear_issue',
    description: 'Create a Linear issue or epic',
    input_schema: { /* title, description, priority, estimate, labels */ }
  },
  {
    name: 'get_open_questions',
    description: 'List all open questions for the current workflow',
    input_schema: { /* workflowId, status, assignedTo */ }
  },
  {
    name: 'update_workflow_state',
    description: 'Transition the workflow to a new state',
    input_schema: { /* workflowId, newState, reason */ }
  }
];
```

### 10.3 GitHub Integration

```typescript
// Repos to analyze (configured per workflow or globally)
const DEFAULT_REPOS = [
  { owner: 'dealsmart', repo: 'dealsmart-ui-flow', branch: 'main' },
  // Add more repos as needed
];

// Analysis capabilities:
// 1. Read file tree (understand project structure)
// 2. Read specific files (understand implementation details)
// 3. Search for patterns (find related code)
// 4. Read recent PRs (understand recent changes)
```

### 10.4 Linear Integration

```typescript
// When a plan is approved, create:
// 1. Epic — linked to the workflow thread
// 2. Sub-tasks — one per implementation step in the AI Plan
// 3. Labels — auto-tagged (feature, bug-fix, refactor, etc.)
// 4. Estimate — from the AI Eng bot's assessment
// 5. Assignee — based on affected code area

// Linear webhook sends status updates back to Slack thread
```

---

## 11. Phases & Milestones

### Phase 1: MVP (Target: 1 day)

**Goal**: Working Slack bot that can take an idea and produce a PRD + engineering plan.

| Task | Description | Est. |
|---|---|---|
| Project scaffolding | Next.js + TypeScript + Vercel config | 30 min |
| Slack event handler | Receive and verify Slack events | 1 hr |
| Vercel KV state | Workflow state storage and retrieval | 30 min |
| AI PM agent | Claude integration with PM system prompt | 1.5 hr |
| AI Eng agent | Claude integration with Eng system prompt + GitHub tools | 1.5 hr |
| GitHub analyzer | Read repos, analyze structure, search code | 1 hr |
| Q&A loop | Multi-round question/answer handling in threads | 1 hr |
| Linear creation | Create epic + issues from approved plan | 30 min |
| Deploy to Vercel | Environment variables, webhook URLs, test | 30 min |

**Total estimated: ~8 hours**

### Phase 2: Polish (Week 2-3)

- Vibe code preview generation (Vercel preview deploys)
- Figma integration (pull designs into context)
- Better Block Kit UI (interactive buttons for approve/reject/ask more)
- Slash commands
- Stale workflow notifications
- Thread summarization for long conversations

### Phase 3: Intelligence (Month 2)

- User behavior analytics integration
- Auto-prioritization suggestions
- Meeting transcript ingestion
- Cross-feature dependency detection
- Historical velocity for better estimates
- Proactive suggestions ("Hey, this is similar to feature X you built last month")

---

## 12. Open Questions

| # | Question | Owner | Status |
|---|---|---|---|
| 1 | Which Slack channel(s) should the bot monitor? Create a new #product-ideas? | Stan | Open |
| 2 | Which GitHub repos should be available for code analysis? | Alvaro | Open |
| 3 | What Linear team/project should issues be created in? | Alvaro | Open |
| 4 | Should the bot respond to all messages or only @mentions? | Stan | Open |
| 5 | What's the Anthropic API budget/rate limit for this? | Stan | Open |
| 6 | Should PRD and AI Plan documents be stored in the repo (as .md files) or only in Slack/Linear? | Team | Open |
| 7 | How should the bot handle concurrent workflows (multiple ideas in parallel)? | Alvaro | Open |
| 8 | What constitutes a "large" vs "small" feature for PRD generation? | Stan/John | Open |

---

## Appendix: Environment Variables

```bash
# .env.example

# Slack
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
SLACK_APP_TOKEN=xapp-...          # For socket mode (dev only)

# Anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-4-20250514

# GitHub
GITHUB_TOKEN=ghp_...
GITHUB_DEFAULT_OWNER=dealsmart
GITHUB_DEFAULT_REPO=dealsmart-ui-flow

# Linear
LINEAR_API_KEY=lin_api_...
LINEAR_TEAM_ID=...

# Vercel KV
KV_REST_API_URL=...
KV_REST_API_TOKEN=...
KV_REST_API_READ_ONLY_TOKEN=...

# App
NEXT_PUBLIC_APP_URL=https://dealsmart-pm-bot.vercel.app
```
