import { AiAccessStatus, AiFeature, Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AiUsageReport } from "@/lib/ai/token-usage";

export type AiAccessErrorCode =
  | "AI_ACCESS_REQUIRED"
  | "AI_SUSPENDED"
  | "VACANCY_LIMIT_REACHED"
  | "HR_LIMIT_REACHED"
  | "PROFILE_LIMIT_REACHED"
  | "COVER_LETTER_LIMIT_REACHED"
  | "FIT_ANALYSIS_LIMIT_REACHED"
  | "FORM_ANSWERS_LIMIT_REACHED"
  | "TOKEN_LIMIT_REACHED";

export class AiAccessError extends Error {
  readonly code: AiAccessErrorCode;

  constructor(code: AiAccessErrorCode, message: string) {
    super(message);
    this.name = "AiAccessError";
    this.code = code;
  }
}

export function aiAccessErrorStatus(code: AiAccessErrorCode): number {
  switch (code) {
    case "AI_ACCESS_REQUIRED":
    case "AI_SUSPENDED":
      return 403;
    case "VACANCY_LIMIT_REACHED":
    case "HR_LIMIT_REACHED":
    case "PROFILE_LIMIT_REACHED":
    case "COVER_LETTER_LIMIT_REACHED":
    case "FIT_ANALYSIS_LIMIT_REACHED":
    case "FORM_ANSWERS_LIMIT_REACHED":
    case "TOKEN_LIMIT_REACHED":
      return 429;
  }
}

export type AiQuotaReservation = {
  userId: string;
  feature: AiFeature;
  date: Date;
  reservedTokens: number;
};

export function utcDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function requireAiAccessApproved(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { aiAccessStatus: true } });
  const status = user?.aiAccessStatus ?? AiAccessStatus.NOT_REQUESTED;

  if (status === AiAccessStatus.SUSPENDED) {
    throw new AiAccessError("AI_SUSPENDED", "AI access has been suspended.");
  }
  if (status !== AiAccessStatus.APPROVED) {
    throw new AiAccessError("AI_ACCESS_REQUIRED", "AI access has not been approved yet.");
  }
}

type EffectiveLimitsAndUsage = {
  vacancyLimit: number;
  hrLimit: number;
  profileLimit: number;
  coverLetterLimit: number;
  fitAnalysisLimit: number;
  formAnswersLimit: number;
  tokenLimit: number;
  vacancyUsed: number;
  hrUsed: number;
  profileUsed: number;
  coverLetterUsed: number;
  fitAnalysisUsed: number;
  formAnswersUsed: number;
  tokenUsed: number;
};

async function loadEffectiveLimitsAndUsage(userId: string, date: Date): Promise<EffectiveLimitsAndUsage> {
  const [globalLimits, userLimit, daily] = await Promise.all([
    prisma.aiGlobalLimits.upsert({ where: { id: 1 }, create: {}, update: {} }),
    prisma.aiUserLimit.findUnique({ where: { userId } }),
    prisma.aiUsageDaily.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date },
      update: {},
    }),
  ]);

  return {
    vacancyLimit:
      (userLimit?.vacancyGenerationLimit ?? globalLimits.vacancyGenerationLimit) + daily.vacancyGenerationBonus,
    hrLimit: (userLimit?.hrGenerationLimit ?? globalLimits.hrGenerationLimit) + daily.hrGenerationBonus,
    profileLimit: userLimit?.profileGenerationLimit ?? globalLimits.profileGenerationLimit,
    coverLetterLimit: userLimit?.coverLetterGenerationLimit ?? globalLimits.coverLetterGenerationLimit,
    fitAnalysisLimit: userLimit?.fitAnalysisGenerationLimit ?? globalLimits.fitAnalysisGenerationLimit,
    formAnswersLimit: userLimit?.formAnswersGenerationLimit ?? globalLimits.formAnswersGenerationLimit,
    tokenLimit: (userLimit?.tokenLimit ?? globalLimits.tokenLimit) + daily.tokenBonus,
    vacancyUsed: daily.vacancyGenerationCount,
    hrUsed: daily.hrGenerationCount,
    profileUsed: daily.profileGenerationCount,
    coverLetterUsed: daily.coverLetterGenerationCount,
    fitAnalysisUsed: daily.fitAnalysisGenerationCount,
    formAnswersUsed: daily.formAnswersGenerationCount,
    tokenUsed: daily.tokenCount,
  };
}

type DailyCounts = {
  vacancyGenerationCount: number;
  hrGenerationCount: number;
  profileGenerationCount: number;
  coverLetterGenerationCount: number;
  fitAnalysisGenerationCount: number;
  formAnswersGenerationCount: number;
};

type FeatureCounter = {
  limitOf: (limits: EffectiveLimitsAndUsage) => number;
  countOf: (daily: DailyCounts) => number;
  where: (limit: number) => Prisma.AiUsageDailyWhereInput;
  increment: Prisma.AiUsageDailyUpdateManyMutationInput;
  decrement: Prisma.AiUsageDailyUpdateManyMutationInput;
  limitError: { code: AiAccessErrorCode; message: string };
};

const FEATURE_COUNTERS: Record<AiFeature, FeatureCounter> = {
  [AiFeature.VACANCY_GENERATION]: {
    limitOf: (limits) => limits.vacancyLimit,
    countOf: (daily) => daily.vacancyGenerationCount,
    where: (limit) => ({ vacancyGenerationCount: { lt: limit } }),
    increment: { vacancyGenerationCount: { increment: 1 } },
    decrement: { vacancyGenerationCount: { decrement: 1 } },
    limitError: { code: "VACANCY_LIMIT_REACHED", message: "Daily vacancy generation limit reached." },
  },
  [AiFeature.HR_GENERATION]: {
    limitOf: (limits) => limits.hrLimit,
    countOf: (daily) => daily.hrGenerationCount,
    where: (limit) => ({ hrGenerationCount: { lt: limit } }),
    increment: { hrGenerationCount: { increment: 1 } },
    decrement: { hrGenerationCount: { decrement: 1 } },
    limitError: { code: "HR_LIMIT_REACHED", message: "Daily HR question generation limit reached." },
  },
  [AiFeature.PROFILE]: {
    limitOf: (limits) => limits.profileLimit,
    countOf: (daily) => daily.profileGenerationCount,
    where: (limit) => ({ profileGenerationCount: { lt: limit } }),
    increment: { profileGenerationCount: { increment: 1 } },
    decrement: { profileGenerationCount: { decrement: 1 } },
    limitError: { code: "PROFILE_LIMIT_REACHED", message: "Daily profile AI limit reached." },
  },
  [AiFeature.COVER_LETTER]: {
    limitOf: (limits) => limits.coverLetterLimit,
    countOf: (daily) => daily.coverLetterGenerationCount,
    where: (limit) => ({ coverLetterGenerationCount: { lt: limit } }),
    increment: { coverLetterGenerationCount: { increment: 1 } },
    decrement: { coverLetterGenerationCount: { decrement: 1 } },
    limitError: { code: "COVER_LETTER_LIMIT_REACHED", message: "Daily cover letter limit reached." },
  },
  [AiFeature.FIT_ANALYSIS]: {
    limitOf: (limits) => limits.fitAnalysisLimit,
    countOf: (daily) => daily.fitAnalysisGenerationCount,
    where: (limit) => ({ fitAnalysisGenerationCount: { lt: limit } }),
    increment: { fitAnalysisGenerationCount: { increment: 1 } },
    decrement: { fitAnalysisGenerationCount: { decrement: 1 } },
    limitError: { code: "FIT_ANALYSIS_LIMIT_REACHED", message: "Daily fit analysis limit reached." },
  },
  [AiFeature.FORM_ANSWERS]: {
    limitOf: (limits) => limits.formAnswersLimit,
    countOf: (daily) => daily.formAnswersGenerationCount,
    where: (limit) => ({ formAnswersGenerationCount: { lt: limit } }),
    increment: { formAnswersGenerationCount: { increment: 1 } },
    decrement: { formAnswersGenerationCount: { decrement: 1 } },
    limitError: { code: "FORM_ANSWERS_LIMIT_REACHED", message: "Daily form answers limit reached." },
  },
};

export type AiQuotaStatus = {
  used: number;
  limit: number;
  exhausted: boolean;
};

export type AiUsageStatus = {
  resetAt: string;
  vacancy: AiQuotaStatus;
  hr: AiQuotaStatus;
  profile: AiQuotaStatus;
  coverLetter: AiQuotaStatus;
  fitAnalysis: AiQuotaStatus;
  formAnswers: AiQuotaStatus;
  tokens: AiQuotaStatus;
};

/**
 * Reports the approved caller's current UTC-day AI usage against their
 * effective limits (global defaults, permanent per-user overrides, and
 * today's bonuses — the same precedence `reserveAiQuota` enforces). Gated by
 * `requireAiAccessApproved` so a non-approved caller gets the same
 * structured `AI_ACCESS_REQUIRED`/`AI_SUSPENDED` error real AI calls do,
 * instead of a second access-check code path.
 */
export async function getAiUsageStatus(userId: string): Promise<AiUsageStatus> {
  await requireAiAccessApproved(userId);

  const date = utcDateOnly(new Date());
  const {
    vacancyLimit,
    hrLimit,
    profileLimit,
    coverLetterLimit,
    fitAnalysisLimit,
    formAnswersLimit,
    tokenLimit,
    vacancyUsed,
    hrUsed,
    profileUsed,
    coverLetterUsed,
    fitAnalysisUsed,
    formAnswersUsed,
    tokenUsed,
  } = await loadEffectiveLimitsAndUsage(userId, date);

  const resetAt = new Date(date);
  resetAt.setUTCDate(resetAt.getUTCDate() + 1);

  return {
    resetAt: resetAt.toISOString(),
    vacancy: { used: vacancyUsed, limit: vacancyLimit, exhausted: vacancyUsed >= vacancyLimit },
    hr: { used: hrUsed, limit: hrLimit, exhausted: hrUsed >= hrLimit },
    profile: { used: profileUsed, limit: profileLimit, exhausted: profileUsed >= profileLimit },
    coverLetter: {
      used: coverLetterUsed,
      limit: coverLetterLimit,
      exhausted: coverLetterUsed >= coverLetterLimit,
    },
    fitAnalysis: {
      used: fitAnalysisUsed,
      limit: fitAnalysisLimit,
      exhausted: fitAnalysisUsed >= fitAnalysisLimit,
    },
    formAnswers: {
      used: formAnswersUsed,
      limit: formAnswersLimit,
      exhausted: formAnswersUsed >= formAnswersLimit,
    },
    tokens: { used: tokenUsed, limit: tokenLimit, exhausted: tokenUsed >= tokenLimit },
  };
}

async function throwSpecificReservationError(
  userId: string,
  date: Date,
  feature: AiFeature,
  featureLimit: number,
): Promise<never> {
  const current = await prisma.aiUsageDaily.findUnique({ where: { userId_date: { userId, date } } });
  const counter = FEATURE_COUNTERS[feature];
  const currentCount = current ? counter.countOf(current) : 0;

  if (currentCount >= featureLimit) {
    throw new AiAccessError(counter.limitError.code, counter.limitError.message);
  }

  throw new AiAccessError("TOKEN_LIMIT_REACHED", "Daily AI token limit reached.");
}

/**
 * Atomically claims quota for one AI call before the provider is invoked.
 * The guarded UPDATE (`WHERE count < limit AND tokenCount <= limit -
 * estimate`) is a single statement, so concurrent reservations for the same
 * user/day serialize through Postgres' row lock and can never jointly
 * overshoot either limit — the same atomic-claim idiom already used for the
 * core HR question set.
 */
export async function reserveAiQuota(params: {
  userId: string;
  feature: AiFeature;
  estimatedTokens: number;
}): Promise<AiQuotaReservation> {
  const { userId, feature, estimatedTokens } = params;

  await requireAiAccessApproved(userId);

  const date = utcDateOnly(new Date());
  const limits = await loadEffectiveLimitsAndUsage(userId, date);
  const counter = FEATURE_COUNTERS[feature];
  const featureLimit = counter.limitOf(limits);

  const reserved = await prisma.aiUsageDaily.updateMany({
    where: {
      userId,
      date,
      ...counter.where(featureLimit),
      tokenCount: { lte: limits.tokenLimit - estimatedTokens },
    },
    data: {
      ...counter.increment,
      tokenCount: { increment: estimatedTokens },
    },
  });

  if (reserved.count === 0) {
    await throwSpecificReservationError(userId, date, feature, featureLimit);
  }

  return { userId, feature, date, reservedTokens: estimatedTokens };
}

export async function rollbackAiReservation(reservation: AiQuotaReservation): Promise<void> {
  const { userId, date, feature, reservedTokens } = reservation;

  await prisma.aiUsageDaily.update({
    where: { userId_date: { userId, date } },
    data: { ...FEATURE_COUNTERS[feature].decrement, tokenCount: { decrement: reservedTokens } },
  });
}

export async function finalizeAiUsage(params: {
  reservation: AiQuotaReservation;
  applicationId?: string | null;
  usage: AiUsageReport;
}): Promise<void> {
  const { reservation, applicationId, usage } = params;
  const delta = usage.totalTokens - reservation.reservedTokens;

  const operations: Prisma.PrismaPromise<unknown>[] = [];
  if (delta !== 0) {
    operations.push(
      prisma.aiUsageDaily.update({
        where: { userId_date: { userId: reservation.userId, date: reservation.date } },
        data: { tokenCount: { increment: delta } },
      }),
    );
  }
  operations.push(
    prisma.aiUsageEvent.create({
      data: {
        userId: reservation.userId,
        applicationId: applicationId ?? null,
        feature: reservation.feature,
        model: usage.model,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens: usage.totalTokens,
      },
    }),
  );

  await prisma.$transaction(operations);
}

/**
 * Wraps one real AI provider call with count-then-reserve-before-call /
 * finalize-or-rollback-after-call semantics.
 *
 * `countInputTokens` must report the exact input-token count OpenAI would
 * charge for the very request `call` is about to send (built from the same
 * request-construction code, not a re-derived approximation of it) — the
 * reservation is `exactInputTokens + maxOutputTokens`, a real hard ceiling
 * on total usage rather than a guess, since `max_output_tokens` is enforced
 * server-side by the provider. Counting runs before any reservation or
 * provider call is made, so a counting failure blocks both and never
 * consumes quota.
 *
 * `call` receives a `reportUsage` callback the provider must invoke with the
 * actual token usage before resolving; if it never does, usage is finalized
 * as zero rather than guessed.
 *
 * Rollback only ever undoes a reservation for a call that never happened
 * (the provider itself threw). Once the provider call has succeeded, the
 * real-world cost has already occurred, so a failure to finalize usage
 * afterward is logged and swallowed rather than rolled back — quota stays
 * consumed (fail closed) instead of being refunded for a call that did run.
 */
export async function runGatedAiCall<T>(params: {
  userId: string;
  feature: AiFeature;
  applicationId?: string | null;
  maxOutputTokens: number;
  countInputTokens: () => Promise<number>;
  call: (reportUsage: (usage: AiUsageReport) => void) => Promise<T>;
}): Promise<T> {
  const exactInputTokens = await params.countInputTokens();

  const reservation = await reserveAiQuota({
    userId: params.userId,
    feature: params.feature,
    estimatedTokens: exactInputTokens + params.maxOutputTokens,
  });

  let usage: AiUsageReport | null = null;
  let result: T;
  try {
    result = await params.call((report) => {
      usage = report;
    });
  } catch (error) {
    const reportedUsage = usage as AiUsageReport | null;
    if (reportedUsage === null) {
      await rollbackAiReservation(reservation);
    } else {
      await finalizeUsageQuietly({ reservation, applicationId: params.applicationId, usage: reportedUsage });
    }
    throw error;
  }

  await finalizeUsageQuietly({
    reservation,
    applicationId: params.applicationId,
    usage: usage ?? { model: "unknown", inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  });

  return result;
}

async function finalizeUsageQuietly(params: {
  reservation: AiQuotaReservation;
  applicationId?: string | null;
  usage: AiUsageReport;
}): Promise<void> {
  try {
    await finalizeAiUsage(params);
  } catch (finalizeError) {
    console.error("[ai-access-control] failed to finalize AI usage after a provider call; quota stays consumed", {
      userId: params.reservation.userId,
      feature: params.reservation.feature,
      error: finalizeError,
    });
  }
}
