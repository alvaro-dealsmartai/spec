import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { evaluateTicket } from "@/lib/guardian/evaluator";
import type { WebhookTicketData } from "@/lib/guardian/evaluator";
import { logger } from "@/lib/utils/logger";
import crypto from "crypto";

export const runtime = "nodejs";
export const maxDuration = 60;

function verifySignature(body: string, signature: string | null): boolean {
  const secret = process.env.LINEAR_WEBHOOK_SECRET;
  if (!secret) return true;
  if (!signature) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex");

  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expected)
    );
  } catch {
    return false;
  }
}

interface LinearWebhookPayload {
  action: string;
  type: string;
  data: WebhookTicketData;
  actor?: { id: string; name: string; type: string };
  updatedFrom?: Record<string, unknown>;
  url?: string;
  createdAt?: string;
}

export async function POST(req: Request) {
  const body = await req.text();
  const signature = req.headers.get("linear-signature");

  if (!verifySignature(body, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: LinearWebhookPayload;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (payload.type !== "Issue") {
    return NextResponse.json({ ok: true });
  }

  const isStartedTransition =
    payload.action === "update" &&
    payload.updatedFrom != null &&
    "stateId" in payload.updatedFrom &&
    payload.data.state?.type === "started";

  const shouldEvaluate =
    (payload.action === "create" && payload.data.assignee) ||
    (payload.action === "update" &&
      payload.updatedFrom &&
      "assigneeId" in payload.updatedFrom &&
      payload.data.assignee) ||
    isStartedTransition;

  if (shouldEvaluate) {
    logger.info("Guardian: ticket event detected", {
      action: payload.action,
      identifier: payload.data.identifier ?? payload.data.id,
      assignee: payload.data.assignee?.name,
      title: payload.data.title,
      isStartedTransition,
    });

    waitUntil(
      evaluateTicket(payload.data, { noDocCheck: isStartedTransition }).catch((err) =>
        logger.error("Guardian evaluation failed", { error: String(err) })
      )
    );
  }

  return NextResponse.json({ ok: true });
}
