import { NextRequest, NextResponse } from "next/server";
import { checkSession } from "@/lib/auth";
import { forbiddenResponse, serverErrorResponse, unauthorizedResponse } from "@/lib/api-response";
import { checkVacancyFit } from "@/lib/fit-analysis-service";
import { parseJsonBody } from "@/lib/profile/route-helpers";
import { fitCheckSchema } from "@/lib/profile/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const check = await checkSession();
  if (check.status === "unauthenticated") return unauthorizedResponse();
  if (check.status === "forbidden") return forbiddenResponse();

  const body = await parseJsonBody(request, fitCheckSchema);
  if (!body.ok) return body.response;

  try {
    const outcome = await checkVacancyFit(check.session.user.id, {
      vacancyText: body.data.vacancyText,
      company: body.data.company ?? null,
      position: body.data.position ?? null,
      mode: body.data.mode ?? "full",
    });
    return NextResponse.json(outcome, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[fit-check] failed", { name: error instanceof Error ? error.name : "unknown" });
    return serverErrorResponse();
  }
}
