import { NextResponse } from "next/server";
import { integrationStatus } from "@/lib/config";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ app: "equity-tracker", integrations: integrationStatus(), time: new Date().toISOString() });
}
