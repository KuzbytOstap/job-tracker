import { NextRequest, NextResponse } from "next/server";
import { checkSession } from "@/lib/auth";
import { forbiddenResponse, serverErrorResponse, unauthorizedResponse } from "@/lib/api-response";
import { parseJsonBody } from "@/lib/profile/route-helpers";
import { submitOutcomeSchema } from "@/lib/profile/schemas";
import { classifySubmitOutcome } from "@/lib/profile/submit-outcome-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const check = await checkSession();
  if (check.status === "unauthenticated") return unauthorizedResponse();
  if (check.status === "forbidden") return forbiddenResponse();

  const body = await parseJsonBody(request, submitOutcomeSchema);
  if (!body.ok) return body.response;

  try {
    const outcome = await classifySubmitOutcome(check.session.user.id, body.data.texts);
    return NextResponse.json(outcome, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[submit-outcome] classification failed", { name: error instanceof Error ? error.name : "unknown" });
    return serverErrorResponse();
  }
}
