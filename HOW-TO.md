# DealSmart AI Assistant — How To Guide

## What Is This?

An AI product assistant in Slack. It helps you plan sprints, write PRDs, groom the backlog, create design briefs, and answer questions — all connected through Linear as the single source of truth.

**Dashboard:** https://dealsmart-pm-bot.vercel.app

---

## Commands

| Command | What it does | Who |
|---|---|---|
| `/dealsmart sprint-plan` | Plan the next sprint | Stan, John |
| `/dealsmart groom` | Clean up the backlog | John |
| `/dealsmart prd <idea>` | PMF signal → Q&A → PRD → Linear ticket | Stan, John |
| `/dealsmart prototype <idea>` | Design brief for Morgan | Stan, John |
| `/dealsmart plan <DEA-XXX>` | TDD with design gate check | Alvaro |
| `/dealsmart guardian` | View sprint objective & rules | Anyone |
| `/dealsmart set-objective <text>` | Update the sprint objective | Stan |
| `@DealSmart Bot <question>` | Ask anything | Anyone |

---

## How Every Output Works

Every command follows the same pattern:

1. **Summary** — 5-6 lines in the channel with the key result
2. **Action items** — Who does what next, with @mentions
3. **Confidence signal** — How sure the bot is (and what it doesn't know)
4. **Full details** — In the thread for anyone who wants depth

All ticket references (DEA-XXX) are clickable links to Linear.

---

## Sprint Planning

**When:** Monday morning
**Command:** `/dealsmart sprint-plan`

The bot pulls your Linear backlog and shows:
- What's in progress and who's working on it
- What's ready for eng (has `design-ready` label)
- What needs Morgan's screens first
- Tickets blocked on dependencies
- Forecast based on team velocity

Ends with action items: what Morgan should design, what Alvaro should pick up, what decisions Stan needs to make.

---

## Backlog Grooming

**When:** Every 2 weeks
**Command:** `/dealsmart groom`

The bot reviews every ticket and outputs:
- Stale tickets to close
- Duplicates to merge
- Missing estimates
- Design dependencies
- Top 5 priority ranking with reasoning

Ends with action items: what John should close/merge, what Alvaro should estimate.

---

## Creating a PRD

**When:** New feature idea
**Command:** `/dealsmart prd Add an in-showroom status indicator`

### Step 1: Bot evaluates
- **Build Signal** — 🟢 BUILD / 🟡 CONSIDER / 🔴 DEFER
- **Dependencies** — Is this part of a bigger epic?
- **Clarifying questions** — 4-6 questions to answer

### Step 2: You answer in the thread
Just reply with your answers. The bot generates:
- Full PRD (in thread)
- **Linear ticket** with acceptance criteria as sub-issues
- Auto-labels: `bot-generated`, `design-needed`, `needs-review`
- Action items: who reviews, who designs, who builds

DEFER ideas get low priority in Linear automatically.

---

## Design Brief for Morgan

**When:** A ticket needs screens
**Command:** `/dealsmart prototype role-based access for sales advisor`

Bot generates a lightweight brief:
- What it does (2 sentences)
- Screens needed (list)
- User flow (steps)
- Edge cases

Tags Morgan with action item. When she's done, she adds the `design-ready` label.

---

## Engineering TDD

**When:** Design is done, eng is ready to build
**Command:** `/dealsmart plan DEA-872`

Bot checks for `design-ready` label first:
- ✅ Found → generates TDD
- ⚠️ Not found → warns, generates anyway with caveat

The TDD is added as a comment on the Linear ticket. Includes architecture decisions, file paths, effort estimate.

---

## Ask Anything

**When:** Anytime
**How:** `@DealSmart Bot what's blocking go-live?`

The bot answers conversationally, pulling from the codebase, Linear, and Git history. Shows confidence level and action items when relevant.

### What it can do

- Search the codebase (file tree, file contents, code patterns)
- Search and review Linear tickets
- Check team velocity and backlog
- **View recent Git commits** — "what changed this week?"
- **Compare branches** — "what's the diff between develop and main?"
- **Tag team members** — "tag Alvaro and tell him to review this"

### @Name tagging

The bot can tag any team member by name. Just ask it to notify someone:

`@DealSmart Bot tag John and Alvaro and tell them to look at this thread`

Supported names: @Stan, @Alvaro, @John, @Morgan, @Gui, @Douglas

---

## Labels

| Label | Who sets it | Meaning |
|---|---|---|
| `design-ready` | Morgan | Screens done, eng can build |
| `design-needed` | Bot (auto) | Needs screens before eng |
| `customer-request` | Stan/John | Dealership asked for this |
| `go-live` | Stan/John | Required for launch |
| `needs-review` | Bot (auto) | Bot output needs human check |
| `bot-generated` | Bot (auto) | Created by the bot |
| `blocked` | Anyone | Waiting on something |

---

## Weekly Rhythm

| Day | What | Command |
|---|---|---|
| Monday | Plan the sprint | `/dealsmart sprint-plan` |
| Monday | Set sprint focus | `/dealsmart set-objective <goal>` |
| Monday | Assign design work | `/dealsmart prototype <ticket>` |
| Midweek | Morgan finishes screens | Adds `design-ready` label |
| Anytime | New idea | `/dealsmart prd <idea>` |
| Anytime | New ticket created | Guardian auto-evaluates |
| When ready | Eng starts building | `/dealsmart plan DEA-XXX` |
| Bi-weekly | Clean up backlog | `/dealsmart groom` |

---

## Sprint Focus Guardian

The Guardian automatically evaluates every new or newly-assigned Linear ticket against the team's current sprint objective. It posts a verdict in Slack so drift is caught immediately.

### How It Works

1. A developer creates or self-assigns a ticket in Linear
2. Linear webhook fires → bot receives it at `/api/linear/webhook`
3. Bot pulls the **full backlog** (all states) and the **sprint constitution** (objective + rules)
4. Claude evaluates alignment and posts to Slack:
   - **✅ ALIGNED** — Brief one-liner, no action needed
   - **⚠️ REVIEW** — Flags concern, cc's Alvaro
   - **🔴 OFF-TRACK** — Full analysis, cc's Alvaro + Stan

### Setup

1. In Linear: **Settings → Webhooks → New Webhook**
2. URL: `https://dealsmart-pm-bot.vercel.app/api/linear/webhook`
3. Select **Issues** under "Data change events"
4. (Optional) Copy the signing secret → add as `LINEAR_WEBHOOK_SECRET` env var in Vercel
5. Add `GUI_USER_ID` and `DOUGLAS_USER_ID` env vars in Vercel for full team mapping

### Commands

| Command | What it does |
|---|---|
| `/dealsmart guardian` | View current objective & decision rules |
| `/dealsmart set-objective <text>` | Update the sprint objective |

### Default Decision Rules

1. Tickets in the current sprint plan are always aligned
2. Bug fixes on the critical path are always aligned
3. New feature ideas should be captured as backlog items, not started mid-sprint
4. Design work should focus on screens needed for current sprint tickets
5. Tech debt is acceptable only if it unblocks sprint goals
6. Duplicates/overlaps get flagged for merge

### Skipped Tickets

- Tickets with the `bot-generated` label (created by the bot itself)
- Same ticket evaluated twice within 5 minutes (dedup)
- Guardian disabled via `GUARDIAN_ENABLED=false` env var

---

## Dashboard

**https://dealsmart-pm-bot.vercel.app**

- **Overview** — Key metrics, services, forecast
- **Pipeline** — Live Kanban board from Linear (Triage → Design → In Progress → Done)
- **Workflows** — Bot trace history
- **Tools** — Tool usage stats
- **Activity** — Real-time event feed
- **Architecture** — System map and data flow
