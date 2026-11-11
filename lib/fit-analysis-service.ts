import { AiFeature, type Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  APPLICATION_DETAIL_INCLUDE,
  toApplicationDTO,
  toApplicationWithMeta,
} from "@/lib/applications";
import type { FitAnalysisDTO, FitAnalysisOutcomeDTO, FitItemDTO } from "@/lib/api-types";
import { countFitMismatches, normalizeFitResult } from "@/lib/fit-analysis";
import { listContextItems } from "@/lib/profile/context-items-service";
import { resolveCvText } from "@/lib/profile/cv-service";
import { getProfile } from "@/lib/profile/profile-service";
import { runProfileOperation } from "@/lib/profile/run-profile-ai";
import { getAutoIgnoreAfterDays, getUserLocale } from "@/lib/user-settings";

const STORE_ATTEMPTS = 3;

export class ApplicationNotFoundError extends Error {
  constructor() {
    super("Application not found");
    this.name = "ApplicationNotFoundError";
  }
}

export class FitAnalysisStoreConflictError extends Error {
  constructor() {
    super("Application kept changing while the fit analysis was stored");
    this.name = "FitAnalysisStoreConflictError";
  }
}

async function storeFitAnalysis(
  userId: string,
  applicationId: string,
  analysis: FitAnalysisDTO,
  analyzedAt: Date,
): Promise<void> {
  for (let attempt = 0; attempt < STORE_ATTEMPTS; attempt += 1) {
    const current = await prisma.jobApplication.findFirst({
      where: { id: applicationId, userId },
      select: { updatedAt: true, lastActivityAt: true },
    });
    if (!current) {
      throw new ApplicationNotFoundError();
    }

    const stored = await prisma.jobApplication.updateMany({
      where: { id: applicationId, userId, updatedAt: current.updatedAt },
      data: {
        fitAnalysis: analysis as unknown as Prisma.InputJsonValue,
        fitAnalyzedAt: analyzedAt,
        fitMismatchCount: countFitMismatches(analysis.items),
        updatedAt: current.updatedAt,
        lastActivityAt: current.lastActivityAt,
      },
    });
    if (stored.count > 0) return;
  }

  throw new FitAnalysisStoreConflictError();
}

type FitRunInput = { vacancyText: string; company: string | null; position: string | null };

type FitCheckInput = FitRunInput & { mode?: "full" | "quick" };

type FitRunOutcome = { status: "ok"; analysis: FitAnalysisDTO } | { status: "skipped"; reason: string };

const BLOCKING_CRITERIA = new Set<FitItemDTO["criterion"]>(["WORK_FORMAT", "EMPLOYMENT_TYPE", "TECHNOLOGIES"]);

export type VacancyFitCheckDTO =
  | {
      status: "ok";
      verdict: "fit" | "not_fit";
      blocking: FitItemDTO["criterion"][];
      analysis: FitAnalysisDTO | null;
      problems?: string[];
      warnings?: string[];
    }
  | { status: "skipped"; reason: string };

async function fitInput(userId: string, input: FitRunInput) {
  const cv = await resolveCvText(userId);
  if (cv.status === "missing") return { status: "skipped" as const, reason: cv.reason };

  const [profile, contextItems, locale] = await Promise.all([
    getProfile(userId),
    listContextItems(userId),
    getUserLocale(userId),
  ]);

  return {
    status: "ok" as const,
    input: {
      vacancyText: input.vacancyText,
      cvText: cv.text,
      contextItems: contextItems.map((item) => item.text),
      searchPreferences: {
        salaryAmount: profile.salary.amount,
        salaryCurrency: profile.salary.currency,
        salaryPeriod: profile.salary.period,
        employmentTypes: profile.employmentTypes,
        workFormats: profile.workFormats,
      },
      company: input.company,
      position: input.position,
      reasonLanguage: locale,
      languages: profile.languages,
    },
  };
}

async function runFitAnalysis(userId: string, input: FitRunInput): Promise<FitRunOutcome> {
  const prepared = await fitInput(userId, input);
  if (prepared.status !== "ok") return prepared;

  const outcome = await runProfileOperation({
    userId,
    feature: AiFeature.FIT_ANALYSIS,
    select: (provider) => provider.analyzeFit,
    input: prepared.input,
  });

  if (!outcome.ok) {
    return { status: "skipped", reason: outcome.reason };
  }

  const analysis = normalizeFitResult(outcome.result, new Date());
  if (!analysis) {
    return { status: "skipped", reason: "PROVIDER_FAILED" };
  }
  return { status: "ok", analysis };
}

async function quickFitCheck(userId: string, input: FitRunInput): Promise<VacancyFitCheckDTO> {
  const prepared = await fitInput(userId, input);
  if (prepared.status !== "ok") return prepared;
  const outcome = await runProfileOperation({
    userId,
    feature: AiFeature.FIT_ANALYSIS,
    select: (provider) => provider.quickFitCheck,
    input: prepared.input,
  });
  if (!outcome.ok) return { status: "skipped", reason: outcome.reason };
  return {
    status: "ok",
    verdict: outcome.result.verdict,
    blocking: [],
    analysis: null,
    problems: outcome.result.verdict === "fit" ? [] : outcome.result.problems,
    warnings: outcome.result.warnings,
  };
}

export async function checkVacancyFit(userId: string, input: FitCheckInput): Promise<VacancyFitCheckDTO> {
  const vacancyText = input.vacancyText.trim();
  if (!vacancyText) return { status: "skipped", reason: "NO_VACANCY_TEXT" };
  const run = { vacancyText, company: input.company, position: input.position };
  if (input.mode === "quick") return quickFitCheck(userId, run);
  const outcome = await runFitAnalysis(userId, run);
  if (outcome.status !== "ok") return outcome;
  const blocking = outcome.analysis.items
    .filter((item) => item.verdict === "MISMATCH" && BLOCKING_CRITERIA.has(item.criterion))
    .map((item) => item.criterion);
  return { status: "ok", verdict: blocking.length > 0 ? "not_fit" : "fit", blocking, analysis: outcome.analysis };
}

export async function analyzeApplicationFit(userId: string, applicationId: string): Promise<FitAnalysisOutcomeDTO> {
  const application = await prisma.jobApplication.findFirst({
    where: { id: applicationId, userId },
    select: { company: true, position: true, jobPostingText: true },
  });
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const vacancyText = application.jobPostingText?.trim();
  if (!vacancyText) {
    return { status: "skipped", reason: "NO_VACANCY_TEXT" };
  }

  const outcome = await runFitAnalysis(userId, {
    vacancyText,
    company: application.company,
    position: application.position,
  });
  if (outcome.status !== "ok") return outcome;

  const { analysis } = outcome;
  await storeFitAnalysis(userId, applicationId, analysis, new Date(analysis.analyzedAt));

  const [stored, autoIgnoreAfterDays] = await Promise.all([
    prisma.jobApplication.findFirst({
      where: { id: applicationId, userId },
      include: APPLICATION_DETAIL_INCLUDE,
    }),
    getAutoIgnoreAfterDays(userId),
  ]);
  if (!stored) {
    throw new ApplicationNotFoundError();
  }

  return {
    status: "ok",
    application: toApplicationDTO(toApplicationWithMeta(stored, new Date(), autoIgnoreAfterDays)),
  };
}
