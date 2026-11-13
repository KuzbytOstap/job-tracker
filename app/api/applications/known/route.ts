import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkSession } from "@/lib/auth";
import { forbiddenResponse, serverErrorResponse, unauthorizedResponse } from "@/lib/api-response";
import { parseJsonBody } from "@/lib/profile/route-helpers";
import { knownVacanciesSchema } from "@/lib/profile/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SCANNED_APPLICATIONS_LIMIT = 5000;

function normalize(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export async function POST(request: NextRequest) {
  const check = await checkSession();
  if (check.status === "unauthenticated") return unauthorizedResponse();
  if (check.status === "forbidden") return forbiddenResponse();

  const body = await parseJsonBody(request, knownVacanciesSchema);
  if (!body.ok) return body.response;

  try {
    const applications = await prisma.jobApplication.findMany({
      where: { userId: check.session.user.id },
      select: { link: true, sourceUrls: true, company: true, position: true },
      orderBy: { createdAt: "desc" },
      take: SCANNED_APPLICATIONS_LIMIT,
    });
    const haystack = applications.flatMap((application) => [application.link ?? "", ...application.sourceUrls]);
    const titles = new Set(
      applications.map((application) => `${normalize(application.company)}|${normalize(application.position)}`),
    );
    const known = body.data.items
      .filter((item) => {
        if (haystack.some((url) => url.includes(item.key))) return true;
        const company = normalize(item.company);
        const title = normalize(item.title);
        return Boolean(company && title) && titles.has(`${company}|${title}`);
      })
      .map((item) => item.key);
    return NextResponse.json({ known }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[applications-known] failed", { name: error instanceof Error ? error.name : "unknown" });
    return serverErrorResponse();
  }
}
