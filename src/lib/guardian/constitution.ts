import { kv } from "@vercel/kv";
import { logger } from "@/lib/utils/logger";

export interface Constitution {
  objective: string;
  rules: string[];
  updatedAt: string;
  updatedBy: string;
}

const KV_KEY = "guardian:constitution";

const DEFAULT_CONSTITUTION: Constitution = {
  objective:
    "Ship the current sprint priorities to production. Focus on go-live critical path items.",
  rules: [
    "Tickets in the current sprint plan are always aligned",
    "Bug fixes on the critical path are always aligned",
    "New feature ideas should be captured as backlog items, not started mid-sprint",
    "Design work should focus on screens needed for current sprint tickets",
    "Tech debt is acceptable to work on only if it unblocks sprint goals",
    "If a ticket duplicates or overlaps with an existing one, flag it for merge",
  ],
  updatedAt: new Date().toISOString(),
  updatedBy: "system",
};

export async function getConstitution(): Promise<Constitution> {
  try {
    const stored = await kv.get<Constitution>(KV_KEY);
    return stored ?? DEFAULT_CONSTITUTION;
  } catch (err) {
    logger.warn("Failed to get constitution, using default", {
      error: String(err),
    });
    return DEFAULT_CONSTITUTION;
  }
}

export async function setObjective(
  objective: string,
  userId: string
): Promise<Constitution> {
  const current = await getConstitution();
  const updated: Constitution = {
    ...current,
    objective,
    updatedAt: new Date().toISOString(),
    updatedBy: userId,
  };
  await kv.set(KV_KEY, updated);
  return updated;
}

export function resolveSlackUserId(
  linearDisplayName: string
): string | null {
  const firstName = linearDisplayName.split(" ")[0].toLowerCase();
  const mapping: Record<string, string | undefined> = {
    stan: process.env.STAN_USER_ID,
    alvaro: process.env.ALVARO_USER_ID,
    john: process.env.JOHN_USER_ID,
    morgan: process.env.MORGAN_USER_ID,
    gui: process.env.GUI_USER_ID,
    douglas: process.env.DOUGLAS_USER_ID,
  };
  return mapping[firstName] ?? null;
}
