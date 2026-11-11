import { z } from "zod";
import { fitItemsSchema } from "@/lib/fit-analysis";
import { CV_TEXT_MAX_LENGTH } from "@/lib/profile/limits";
import type { AiUsageReport } from "@/lib/ai/token-usage";

const identityField = z.string().trim().max(200).nullable();

export const cvExtractionResultSchema = z
  .object({
    text: z.string().trim().min(1).max(CV_TEXT_MAX_LENGTH),
    identity: z
      .object({
        firstName: identityField,
        lastName: identityField,
        email: identityField,
        phone: identityField,
        city: identityField,
        linkedin: z.string().trim().max(300).nullable(),
        languages: z.array(z.object({ language: z.string(), level: z.string() }).strict()),
      })
      .strict(),
  })
  .strict();

export const SUBMIT_OUTCOMES = ["sent", "failed", "unknown"] as const;

export const submitOutcomeResultSchema = z.object({ outcome: z.enum(SUBMIT_OUTCOMES) }).strict();

export const contextScoreResultSchema = z
  .object({
    weight: z.enum(["COVERED", "SUBSTANTIAL", "MINOR"]),
    impact: z.number().int().min(1).max(5).nullable(),
  })
  .strict()
  .refine((value) => (value.weight === "SUBSTANTIAL" ? value.impact !== null : value.impact === null), {
    message: "impact is required for SUBSTANTIAL items and must be null otherwise",
  });

export const cvSuggestionsResultSchema = z
  .object({
    suggestions: z
      .array(z.object({ itemId: z.string().trim().min(1), bullet: z.string().trim().min(1).max(300) }).strict())
      .max(20),
  })
  .strict();

export const coverLetterResultSchema = z
  .object({
    letter: z.string().trim().min(1).max(8000),
  })
  .strict();

export const fitAnalysisResultSchema = z.object({ items: fitItemsSchema }).strict();

export const quickFitResultSchema = z
  .object({
    verdict: z.enum(["fit", "not_fit"]),
    problems: z.array(z.string().trim().min(1).max(300)).max(3),
    warnings: z.array(z.string().trim().min(1).max(300)).max(2),
  })
  .strict();

export const FORM_QUESTION_TYPES = ["text", "textarea", "select", "radio", "number", "url"] as const;
export const FORM_ANSWER_CONFIDENCES = ["high", "medium", "low"] as const;

export const formAnswersResultSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(40),
            answer: z.string().trim().min(1).max(4000).nullable(),
            basis: z.string().trim().max(400).nullable(),
            confidence: z.enum(FORM_ANSWER_CONFIDENCES),
          })
          .strict(),
      )
      .max(15),
    mismatches: z.array(z.string().trim().min(1).max(400)).max(3),
  })
  .strict();

export type CvExtractionInput = { fileName: string; pdfBase64: string };
export type CvExtractionResult = z.infer<typeof cvExtractionResultSchema>;

export type ContextScoreInput = { cvText: string; itemText: string };
export type SubmitOutcomeInput = { texts: string[] };
export type SubmitOutcomeResult = z.infer<typeof submitOutcomeResultSchema>;
export type ContextScoreResult = z.infer<typeof contextScoreResultSchema>;

export type CvSuggestionsInput = { cvText: string; items: { id: string; text: string }[] };
export type CvSuggestionsResult = z.infer<typeof cvSuggestionsResultSchema>;

export type CoverLetterInput = {
  basePrompt: string;
  cvText: string;
  contextItems: string[];
  examples: { vacancyText: string; letterText: string }[];
  signatureName: string | null;
  vacancyText: string;
  company: string | null;
  position: string | null;
};
export type CoverLetterResult = z.infer<typeof coverLetterResultSchema>;

export type FitAnalysisInput = {
  vacancyText: string;
  cvText: string;
  contextItems: string[];
  searchPreferences: {
    salaryAmount: number | null;
    salaryCurrency: string | null;
    salaryPeriod: string | null;
    employmentTypes: string[];
    workFormats: string[];
  };
  company: string | null;
  position: string | null;
  reasonLanguage?: "uk" | "en" | null;
  languages?: Array<{ language: string; level: string }>;
};
export type FitAnalysisResult = z.infer<typeof fitAnalysisResultSchema>;
export type QuickFitResult = z.infer<typeof quickFitResultSchema>;

export type FormQuestionType = (typeof FORM_QUESTION_TYPES)[number];
export type FormQuestion = {
  id: string;
  label: string;
  type: FormQuestionType;
  options: string[];
  maxLength: number | null;
  required: boolean;
};
export type FormAnswersInput = {
  questions: FormQuestion[];
  vacancyText: string;
  cvText: string;
  contextItems: string[];
  candidate: {
    city: string | null;
    country: string | null;
    salaryAmount: number | null;
    salaryCurrency: string | null;
    salaryPeriod: string | null;
    employmentTypes: string[];
    workFormats: string[];
    languages: Array<{ language: string; level: string }>;
    startAvailability: string | null;
    needsVisaSponsorship: boolean | null;
    linkedinUrl: string | null;
  };
  history: {
    foundVia: string | null;
    previousApplications: number | null;
    hadInterview: boolean;
  };
  company: string | null;
  position: string | null;
  reasonLanguage: "uk" | "en";
};
export type FormAnswersResult = z.infer<typeof formAnswersResultSchema>;

export type ProfileAiOperation<I, O> = {
  readonly maxOutputTokens: number;
  countInputTokens(input: I): Promise<number>;
  run(input: I, options?: { onUsage?: (usage: AiUsageReport) => void }): Promise<O>;
};

export interface ProfileAiProvider {
  readonly name: "mock" | "openai";
  readonly extractCv: ProfileAiOperation<CvExtractionInput, CvExtractionResult>;
  readonly scoreContextItem: ProfileAiOperation<ContextScoreInput, ContextScoreResult>;
  readonly suggestCvUpdates: ProfileAiOperation<CvSuggestionsInput, CvSuggestionsResult>;
  readonly generateCoverLetter: ProfileAiOperation<CoverLetterInput, CoverLetterResult>;
  readonly analyzeFit: ProfileAiOperation<FitAnalysisInput, FitAnalysisResult>;
  readonly quickFitCheck: ProfileAiOperation<FitAnalysisInput, QuickFitResult>;
  readonly answerFormQuestions: ProfileAiOperation<FormAnswersInput, FormAnswersResult>;
  readonly classifySubmitOutcome: ProfileAiOperation<SubmitOutcomeInput, SubmitOutcomeResult>;
}

export type ProfileAiProviderErrorKind =
  | "configuration"
  | "rate_limit"
  | "timeout"
  | "network"
  | "invalid_result";

export class ProfileAiProviderError extends Error {
  readonly kind: ProfileAiProviderErrorKind;

  constructor(message: string, kind: ProfileAiProviderErrorKind = "invalid_result") {
    super(message);
    this.name = "ProfileAiProviderError";
    this.kind = kind;
  }
}
