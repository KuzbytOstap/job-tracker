import type { LanguageLevelValue, SalutationValue, StartAvailabilityValue } from "@/lib/api-types";

export const LANGUAGE_LEVEL_VALUES = [
  "A1",
  "A2",
  "B1",
  "B2",
  "C1",
  "C2",
  "NATIVE",
] as const satisfies readonly LanguageLevelValue[];

export const START_AVAILABILITY_VALUES = [
  "IMMEDIATELY",
  "ONE_WEEK",
  "TWO_WEEKS",
  "ONE_MONTH",
  "TWO_MONTHS",
  "THREE_MONTHS",
] as const satisfies readonly StartAvailabilityValue[];

export const SALARY_CURRENCY_OPTIONS = ["USD", "EUR", "GBP", "PLN", "UAH"] as const;

export const LANGUAGE_SUGGESTIONS = [
  "English",
  "Ukrainian",
  "Polish",
  "German",
  "French",
  "Spanish",
  "Italian",
  "Czech",
  "Dutch",
  "Portuguese",
] as const;

export const CV_LABEL_SUGGESTIONS = [
  "Frontend",
  "React",
  "React Native",
  "Mobile",
  "Full Stack",
  "Backend",
  "Node.js",
  "iOS",
  "Android",
  "QA",
  "DevOps",
  "Data",
  "UI/UX Design",
  "Product Manager",
  "Project Manager",
] as const;

export const CV_LANGUAGE_SUGGESTIONS = ["en", "uk", "pl", "de"] as const;

export const SALUTATION_VALUES = ["MR", "MRS", "MS"] as const satisfies readonly SalutationValue[];
