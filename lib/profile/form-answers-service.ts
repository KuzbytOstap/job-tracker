import { AiFeature } from "@/app/generated/prisma/client";
import { Platform, Status } from "@/app/generated/prisma/enums";
import type { FormAnswersInput, FormAnswersResult, FormQuestion } from "@/lib/ai/profile-provider";
import { PLATFORM_LABELS } from "@/lib/labels";
import { prisma } from "@/lib/prisma";
import { listContextItems } from "@/lib/profile/context-items-service";
import { resolveCvText } from "@/lib/profile/cv-service";
import { getProfile } from "@/lib/profile/profile-service";
import { runProfileOperation, type ProfileAiSkipReason } from "@/lib/profile/run-profile-ai";

export type FormAnswersRequest = {
  questions: FormQuestion[];
  vacancyText: string;
  company: string | null;
  position: string | null;
  cvId?: string;
  applicationId?: string;
  sourceHost?: string;
  language: "uk" | "en";
};

export type FormAnswer = {
  id: string;
  answer: string | null;
  basis: string | null;
  confidence: "high" | "medium" | "low";
};

export type FormAnswersOutcome =
  | { status: "ok"; answers: FormAnswer[]; mismatches: string[] }
  | { status: "skipped"; reason: ProfileAiSkipReason };

const NUMBER_PATTERN = /^\d+([.,]\d+)?$/;
const URL_PATTERN = /^https?:\/\/\S+$/i;
const INTERVIEW_STATUSES = new Set<Status>([Status.HR_CALL, Status.TECH_INTERVIEW, Status.TEST_TASK, Status.OFFER]);
const PREVIOUS_APPLICATIONS_LIMIT = 20;
const MISMATCH_MAX_CHARS = 300;

function unanswered(id: string): FormAnswer {
  return { id, answer: null, basis: null, confidence: "low" };
}

function fitAnswer(question: FormQuestion, answer: string): string | null {
  if (question.maxLength && answer.length > question.maxLength) return null;
  if (question.options.length > 0) {
    const wanted = answer.toLowerCase();
    return question.options.find((option) => option.toLowerCase() === wanted) ?? null;
  }
  if (question.type === "number") return NUMBER_PATTERN.test(answer) ? answer : null;
  if (question.type === "url") return URL_PATTERN.test(answer) ? answer : null;
  return answer;
}

export function sanitizeFormAnswers(
  questions: FormQuestion[],
  result: Pick<FormAnswersResult, "answers">,
): FormAnswer[] {
  const byId = new Map(result.answers.map((item) => [item.id, item]));
  return questions.map((question) => {
    const item = byId.get(question.id);
    if (!item || item.answer === null) return unanswered(question.id);
    const answer = fitAnswer(question, item.answer);
    if (answer === null) return unanswered(question.id);
    return { id: question.id, answer, basis: item.basis, confidence: item.confidence };
  });
}

export function sanitizeMismatches(mismatches: string[]): string[] {
  const unique = new Set(mismatches.map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean));
  return [...unique].slice(0, 3).map((item) => item.slice(0, MISMATCH_MAX_CHARS));
}

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

type CurrentApplication = {
  platform: Platform;
  suggestedPlatformName: string | null;
  link: string | null;
  sourceUrls: string[];
  customPlatform: { name: string } | null;
};

export function describeFoundVia(application: CurrentApplication | null, sourceHost?: string): string | null {
  if (application?.customPlatform) return application.customPlatform.name;
  if (application && application.platform !== Platform.OTHER && application.platform !== Platform.DIRECT) {
    return PLATFORM_LABELS[application.platform];
  }
  if (sourceHost) return sourceHost.replace(/^www\./, "");
  if (!application) return null;
  return application.suggestedPlatformName ?? hostOf(application.sourceUrls[0]) ?? hostOf(application.link);
}

async function loadHistory(userId: string, request: FormAnswersRequest): Promise<FormAnswersInput["history"]> {
  const current = request.applicationId
    ? await prisma.jobApplication.findFirst({
        where: { id: request.applicationId, userId },
        select: {
          platform: true,
          suggestedPlatformName: true,
          link: true,
          sourceUrls: true,
          customPlatform: { select: { name: true } },
        },
      })
    : null;

  const company = request.company?.trim();
  const foundVia = describeFoundVia(current, request.sourceHost);
  if (!company) return { foundVia, previousApplications: null, hadInterview: false };

  const previous = await prisma.jobApplication.findMany({
    where: {
      userId,
      company: { equals: company, mode: "insensitive" },
      ...(request.applicationId ? { id: { not: request.applicationId } } : {}),
    },
    select: { status: true, statusChanges: { select: { toStatus: true } } },
    take: PREVIOUS_APPLICATIONS_LIMIT,
  });

  return {
    foundVia,
    previousApplications: previous.length,
    hadInterview: previous.some(
      (item) =>
        INTERVIEW_STATUSES.has(item.status) || item.statusChanges.some((change) => INTERVIEW_STATUSES.has(change.toStatus)),
    ),
  };
}

export async function generateFormAnswers(userId: string, request: FormAnswersRequest): Promise<FormAnswersOutcome> {
  const cv = await resolveCvText(userId, request.cvId);
  if (cv.status === "missing") {
    return { status: "skipped", reason: cv.reason };
  }

  const [profile, contextItems, history] = await Promise.all([
    getProfile(userId),
    listContextItems(userId),
    loadHistory(userId, request),
  ]);

  const outcome = await runProfileOperation({
    userId,
    feature: AiFeature.FORM_ANSWERS,
    select: (provider) => provider.answerFormQuestions,
    input: {
      questions: request.questions,
      vacancyText: request.vacancyText,
      cvText: cv.text,
      contextItems: contextItems.map((item) => item.text),
      candidate: {
        city: profile.address.city,
        country: profile.address.country,
        salaryAmount: profile.salary.amount,
        salaryCurrency: profile.salary.currency,
        salaryPeriod: profile.salary.period,
        employmentTypes: profile.employmentTypes,
        workFormats: profile.workFormats,
        languages: profile.languages,
        startAvailability: profile.startAvailability,
        needsVisaSponsorship: profile.needsVisaSponsorship,
        linkedinUrl: profile.linkedinUrl,
      },
      history,
      company: request.company,
      position: request.position,
      reasonLanguage: request.language,
    },
  });

  if (!outcome.ok) {
    return { status: "skipped", reason: outcome.reason };
  }
  return {
    status: "ok",
    answers: sanitizeFormAnswers(request.questions, outcome.result),
    mismatches: sanitizeMismatches(outcome.result.mismatches),
  };
}
