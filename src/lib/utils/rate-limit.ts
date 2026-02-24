import { kv } from "@vercel/kv";

export async function acquireRateLimit(
  key: string,
  maxRequests = 10,
  windowSeconds = 60
): Promise<boolean> {
  const rateKey = `rl:${key}`;
  try {
    const count = await kv.incr(rateKey);
    if (count === 1) {
      await kv.expire(rateKey, windowSeconds);
    }
    return count <= maxRequests;
  } catch {
    return true;
  }
}
