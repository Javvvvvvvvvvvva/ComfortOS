import { NextResponse } from "next/server";
import { evaluateMvpReadiness } from "@/lib/health/readiness";

export async function GET() {
  // Do not turn a public probe into a paid or automated Directions request.
  const { routing } = evaluateMvpReadiness().subsystems;
  return NextResponse.json({ ...routing, checksAreLive:false, healthy:null }, {
    status: routing.productionReady ? 200 : 503,
    headers: { "Cache-Control":"private, no-store" },
  });
}
