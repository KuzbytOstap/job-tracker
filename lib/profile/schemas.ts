import { z } from "zod";
import { FORM_QUESTION_TYPES } from "@/lib/ai/profile-provider";
import {
  COVER_LETTER_EXAMPLE_MAX_LENGTH,
  COVER_LETTER_PROMPT_MAX_LENGTH,
  COVER_LETTER_VACANCY_MAX_LENGTH,
  FORM_QUESTION_ID_MAX_LENGTH,
  FORM_QUESTION_LABEL_MAX_LENGTH,
  FORM_QUESTION_OPTION_MAX_LENGTH,
  FORM_QUESTION_OPTIONS_MAX_COUNT,
  FORM_QUESTIONS_MAX_COUNT,
  CONTEXT_ITEM_MAX_LENGTH,
  CV_LABEL_MAX_LENGTH,
  CV_LANGUAGE_MAX_LENGTH,
  CV_TEXT_MAX_LENGTH,
  PROFILE_EMAIL_MAX_LENGTH,
  PROFILE_FIELD_MAX_LENGTH,
  PROFILE_LANGUAGE_MAX_LENGTH,
  PROFILE_LANGUAGES_MAX_COUNT,
  PROFILE_PHONE_MAX_LENGTH,
  PROFILE_URL_MAX_LENGTH,
  SALARY_AMOUNT_MAX,
} from "@/lib/profile/limits";
import { LANGUAGE_LEVEL_VALUES, SALUTATION_VALUES, START_AVAILABILITY_VALUES } from "@/lib/profile/profile-options";

const SALARY_PERIODS = ["HOUR", "MONTH", "YEAR"] as const;
const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT"] as const;
const WORK_FORMATS = ["REMOTE", "ONSITE", "HYBRID"] as const;

function nullableText(max: number) {
  return z
    .union([z.string().trim().max(max).transform((value) => (value === "" ? null : value)), z.null()])
    .optional();
}

function uniqueList<T extends readonly [string, ...string[]]>(values: T) {
  return z
    .array(z.enum(values))
    .max(values.length)
    .transform((list) => [...new Set(list)])
    .optional();
}

function uniqueLanguages<T extends { language: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const key = item.language.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const contactEmail = z
  .union([
    z.literal("").transform(() => null),
    z.string().trim().max(PROFILE_EMAIL_MAX_LENGTH).pipe(z.email()),
    z.null(),
  ])
  .optional();

const linkedinUrl = z
  .union([
    z.literal("").transform(() => null),
    z
      .string()
      .trim()
      .max(PROFILE_URL_MAX_LENGTH)
      .regex(/^https?:\/\/\S+$/i),
    z.null(),
  ])
  .optional();

const salaryCurrency = z
  .union([
    z.literal("").transform(() => null),
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/),
    z.null(),
  ])
  .optional();

const addressSchema = z
  .object({
    street: nullableText(PROFILE_FIELD_MAX_LENGTH),
    postalCode: nullableText(PROFILE_FIELD_MAX_LENGTH),
    city: nullableText(PROFILE_FIELD_MAX_LENGTH),
    region: nullableText(PROFILE_FIELD_MAX_LENGTH),
    country: nullableText(PROFILE_FIELD_MAX_LENGTH),
  })
  .strict();

const salarySchema = z
  .object({
    amount: z.number().int().nonnegative().max(SALARY_AMOUNT_MAX).nullable().optional(),
    currency: salaryCurrency,
    period: z.enum(SALARY_PERIODS).nullable().optional(),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    salutation: z.enum(SALUTATION_VALUES).nullable().optional(),
    firstName: nullableText(PROFILE_FIELD_MAX_LENGTH),
    lastName: nullableText(PROFILE_FIELD_MAX_LENGTH),
    contactEmail,
    phone: nullableText(PROFILE_PHONE_MAX_LENGTH),
    linkedinUrl,
    address: addressSchema.optional(),
    salary: salarySchema.optional(),
    employmentTypes: uniqueList(EMPLOYMENT_TYPES),
    workFormats: uniqueList(WORK_FORMATS),
    languages: z
      .array(
        z
          .object({
            language: z.string().trim().min(1).max(PROFILE_LANGUAGE_MAX_LENGTH),
            level: z.enum(LANGUAGE_LEVEL_VALUES),
          })
          .strict(),
      )
      .max(PROFILE_LANGUAGES_MAX_COUNT)
      .transform(uniqueLanguages)
      .optional(),
    startAvailability: z.enum(START_AVAILABILITY_VALUES).nullable().optional(),
    needsVisaSponsorship: z.boolean().nullable().optional(),
    coverLetterPrompt: nullableText(COVER_LETTER_PROMPT_MAX_LENGTH),
  })
  .strict();

export type UpdateProfileInput = z.output<typeof updateProfileSchema>;

export const FIT_CHECK_VACANCY_MAX_LENGTH = 50_000;
export const KNOWN_VACANCY_KEYS_MAX_COUNT = 60;

export const fitCheckSchema = z
  .object({
    vacancyText: z.string().trim().min(1).max(FIT_CHECK_VACANCY_MAX_LENGTH),
    company: z.string().trim().max(200).nullable().optional(),
    position: z.string().trim().max(200).nullable().optional(),
    mode: z.enum(["full", "quick"]).optional(),
  })
  .strict();

export const knownVacanciesSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            key: z.string().trim().regex(/^[A-Za-z0-9._-]{4,64}$/),
            company: z.string().trim().max(200).optional(),
            title: z.string().trim().max(200).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(KNOWN_VACANCY_KEYS_MAX_COUNT),
  })
  .strict();

export const SUBMIT_OUTCOME_TEXT_MAX_LENGTH = 300;
export const SUBMIT_OUTCOME_TEXTS_MAX_COUNT = 5;

export const submitOutcomeSchema = z
  .object({
    texts: z
      .array(z.string().trim().min(1).max(SUBMIT_OUTCOME_TEXT_MAX_LENGTH))
      .min(1)
      .max(SUBMIT_OUTCOME_TEXTS_MAX_COUNT),
  })
  .strict();

const contextItemText = z.string().trim().min(1).max(CONTEXT_ITEM_MAX_LENGTH);

export const createContextItemSchema = z.object({ text: contextItemText }).strict();
export const updateContextItemSchema = z.object({ text: contextItemText }).strict();

export type ContextItemInput = z.output<typeof createContextItemSchema>;

const cvLabel = z.string().trim().min(1).max(CV_LABEL_MAX_LENGTH);
const cvLanguage = z
  .union([z.string().trim().max(CV_LANGUAGE_MAX_LENGTH).transform((value) => (value === "" ? null : value)), z.null()])
  .optional();

export const createCvMetaSchema = z.object({ label: cvLabel, language: cvLanguage }).strict();

export const updateCvMetaSchema = z
  .object({
    label: cvLabel.optional(),
    language: cvLanguage,
    isPrimary: z.literal(true).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "At least one field is required" });

export type UpdateCvMetaInput = z.output<typeof updateCvMetaSchema>;

export const setCvTextSchema = z
  .object({ text: z.string().trim().min(1).max(CV_TEXT_MAX_LENGTH) })
  .strict();

const exampleText = z.string().trim().min(1).max(COVER_LETTER_EXAMPLE_MAX_LENGTH);

export const createExampleSchema = z.object({ vacancyText: exampleText, letterText: exampleText }).strict();

export const updateExampleSchema = z
  .object({ vacancyText: exampleText.optional(), letterText: exampleText.optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "At least one field is required" });

const vacancyLabel = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    const label = value?.trim().slice(0, PROFILE_FIELD_MAX_LENGTH).trimEnd() ?? "";
    return label === "" ? null : label;
  });

export const generateCoverLetterSchema = z
  .object({
    vacancyText: z.string().trim().min(1).max(COVER_LETTER_VACANCY_MAX_LENGTH),
    company: vacancyLabel,
    position: vacancyLabel,
    cvId: z.string().trim().min(1).optional(),
  })
  .strict();

const formQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(FORM_QUESTION_ID_MAX_LENGTH),
    label: z
      .string()
      .trim()
      .min(1)
      .transform((value) => value.slice(0, FORM_QUESTION_LABEL_MAX_LENGTH)),
    type: z.enum(FORM_QUESTION_TYPES),
    options: z
      .array(z.string().trim().min(1).transform((value) => value.slice(0, FORM_QUESTION_OPTION_MAX_LENGTH)))
      .max(FORM_QUESTION_OPTIONS_MAX_COUNT)
      .default([]),
    maxLength: z.number().int().positive().nullable().default(null),
    required: z.boolean().default(false),
  })
  .strict();

export const generateFormAnswersSchema = z
  .object({
    questions: z.array(formQuestionSchema).min(1).max(FORM_QUESTIONS_MAX_COUNT),
    vacancyText: z.string().trim().max(COVER_LETTER_VACANCY_MAX_LENGTH).default(""),
    company: vacancyLabel,
    position: vacancyLabel,
    cvId: z.string().trim().min(1).optional(),
    applicationId: z.string().trim().min(1).max(40).optional(),
    sourceHost: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(/^[a-z0-9.-]+$/)
      .optional(),
    language: z.enum(["uk", "en"]).default("en"),
  })
  .strict();

export type GenerateCoverLetterInput = z.output<typeof generateCoverLetterSchema>;
export type GenerateFormAnswersInput = z.output<typeof generateFormAnswersSchema>;
export type CreateExampleInput = z.output<typeof createExampleSchema>;
export type UpdateExampleInput = z.output<typeof updateExampleSchema>;
