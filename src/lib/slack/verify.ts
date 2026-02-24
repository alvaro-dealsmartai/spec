import { createHmac, timingSafeEqual } from "crypto";

const SLACK_VERSION = "v0";
const MAX_AGE_SECONDS = 300; // 5 minutes

export function verifySlackRequest(
  signingSecret: string,
  requestTimestamp: string,
  rawBody: string,
  signature: string
): boolean {
  const ts = parseInt(requestTimestamp, 10);
  if (isNaN(ts)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > MAX_AGE_SECONDS) return false;

  const sigBaseString = `${SLACK_VERSION}:${requestTimestamp}:${rawBody}`;
  const hmac = createHmac("sha256", signingSecret);
  hmac.update(sigBaseString);
  const computed = `${SLACK_VERSION}=${hmac.digest("hex")}`;

  try {
    return timingSafeEqual(
      Buffer.from(computed, "utf8"),
      Buffer.from(signature, "utf8")
    );
  } catch {
    return false;
  }
}
