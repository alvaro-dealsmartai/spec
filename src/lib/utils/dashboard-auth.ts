import { NextResponse } from "next/server";

export function checkDashboardAuth(req: Request): NextResponse | null {
  const token = process.env.DASHBOARD_TOKEN;
  if (!token) return null;

  const url = new URL(req.url);
  const queryToken = url.searchParams.get("token");
  const headerToken =
    req.headers.get("x-dashboard-token") ||
    req.headers.get("authorization")?.replace("Bearer ", "");

  if (queryToken === token || headerToken === token) return null;

  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
