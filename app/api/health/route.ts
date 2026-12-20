import { NextResponse } from "next/server";
import { evaluateMvpReadiness } from "@/lib/health/readiness";
import { logServerEvent } from "@/lib/observability/serverLog";
import { serverTrace } from "@/lib/observability/requestJournal";

export async function GET() {
  const readiness = evaluateMvpReadiness();
  // Correlate this check with the log sink without echoing a caller-supplied ID.
  const requestId = serverTrace() ?? crypto.randomUUID();
  const ready = readiness.status === "ready";
  const status = ready ? 200 : 503;
  logServerEvent("info", "readiness_checked", { requestId, status, ready });
  return NextResponse.json(readiness, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId },
  });
}
