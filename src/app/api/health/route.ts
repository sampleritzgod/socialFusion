import { NextResponse } from "next/server";

/** Liveness only. Deliberately does not touch the database or report its state. */
export function GET() {
  return NextResponse.json({ status: "ok" });
}
