import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkSession } from "@/lib/auth";
import { APPLICATION_DETAIL_INCLUDE, toApplicationDTO, toApplicationWithMeta } from "@/lib/applications";
import { getAutoIgnoreAfterDays } from "@/lib/user-settings";
import { forbiddenResponse, notFoundResponse, serverErrorResponse, unauthorizedResponse } from "@/lib/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, { params }: RouteContext) {
  const check = await checkSession();
  if (check.status === "unauthenticated") return unauthorizedResponse();
  if (check.status === "forbidden") return forbiddenResponse();

  const { id } = await params;
  const userId = check.session.user.id;

  try {
    const now = new Date();
    const marked = await prisma.jobApplication.updateMany({
      where: { id, userId, isDraft: true },
      data: { isDraft: false, appliedAt: now, lastActivityAt: now },
    });

    const application = await prisma.jobApplication.findFirst({
      where: { id, userId },
      include: APPLICATION_DETAIL_INCLUDE,
    });
    if (!application) return notFoundResponse();

    const autoIgnoreAfterDays = await getAutoIgnoreAfterDays(userId);
    return NextResponse.json(
      {
        changed: marked.count > 0,
        application: toApplicationDTO(toApplicationWithMeta(application, now, autoIgnoreAfterDays)),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(error);
    return serverErrorResponse();
  }
}
