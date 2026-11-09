import type { LanguageLevelValue, StartAvailabilityValue } from "@/lib/api-types";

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
