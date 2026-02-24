import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { verifySlackRequest } from "@/lib/slack/verify";
import { handleSlackEvent } from "@/lib/slack/handler";
import { logger } from "@/lib/utils/logger";
import { kv } from "@vercel/kv";

export const runtime = "nodejs";
export const maxDuration = 120;

async function acquireEventLock(eventId: string): Promise<boolean> {
  const key = `evt:${eventId}`;
  const result = await kv.set(key, "1", { nx: true, ex: 300 });
  return result === "OK";
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  let payload: Record<string, unknown>;

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (payload.type === "url_verification") {
    return NextResponse.json({ challenge: payload.challenge });
  }

  const signingSecret = process.env.SLACK_SIGNING_SECRET;
  if (signingSecret) {
    const timestamp = req.headers.get("x-slack-request-timestamp") ?? "";
    const signature = req.headers.get("x-slack-signature") ?? "";
    if (!verifySlackRequest(signingSecret, timestamp, rawBody, signature)) {
      logger.warn("Slack signature verification failed");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  if (req.headers.get("x-slack-retry-num")) {
    return new Response("OK", { status: 200 });
  }

  const event = payload.event as Record<string, unknown> | undefined;
  if (!event) {
    return new Response("OK", { status: 200 });
  }

  // Only process message events — app_mention duplicates them
  if (event.type === "app_mention") {
    return new Response("OK", { status: 200 });
  }

  // Deduplicate: use event ts + channel as lock key.
  // This runs BEFORE waitUntil so both concurrent invocations
  // race on KV atomically — only one wins.
  const eventId = `${event.ts}:${event.channel}`;
  const locked = await acquireEventLock(eventId);
  if (!locked) {
    logger.info("Duplicate event blocked at route level", { eventId });
    return new Response("OK", { status: 200 });
  }

  waitUntil(
    handleSlackEvent({
      type: event.type as string,
      subtype: event.subtype as string | undefined,
      channel: event.channel as string,
      user: event.user as string | undefined,
      bot_id: event.bot_id as string | undefined,
      text: event.text as string | undefined,
      ts: event.ts as string,
      thread_ts: event.thread_ts as string | undefined,
    }).catch((err) => {
      logger.error("Unhandled error in event handler", {
        error: String(err),
        event: JSON.stringify(event),
      });
    })
  );

  return new Response("OK", { status: 200 });
}
