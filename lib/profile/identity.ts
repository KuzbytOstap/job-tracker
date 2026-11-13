import type { CvIdentitySuggestionsDTO, ProfileDTO, ProfileLanguageDTO, UpdateProfilePayload } from "@/lib/api-types";

export type IdentityFieldKey = "firstName" | "lastName" | "contactEmail" | "phone" | "city" | "linkedinUrl" | "languages";

export type IdentityRow = {
  key: IdentityFieldKey;
  suggested: string;
  current: string | null;
  defaultChecked: boolean;
  languages?: ProfileLanguageDTO[];
};

function clean(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function formatLanguages(languages: ProfileLanguageDTO[]): string | null {
  if (languages.length === 0) return null;
  return languages.map(({ language, level }) => `${language} ${level}`).join(", ");
}

function languagesRow(suggestions: CvIdentitySuggestionsDTO, profile: ProfileDTO): IdentityRow[] {
  const suggested = formatLanguages(suggestions.languages);
  const current = formatLanguages(profile.languages);
  if (suggested === null || suggested.toLowerCase() === current?.toLowerCase()) return [];
  return [{ key: "languages", suggested, current, defaultChecked: current === null, languages: suggestions.languages }];
}

export function buildIdentityRows(suggestions: CvIdentitySuggestionsDTO, profile: ProfileDTO): IdentityRow[] {
  const pairs: Array<[IdentityFieldKey, string | null, string | null]> = [
    ["firstName", suggestions.firstName, profile.firstName],
    ["lastName", suggestions.lastName, profile.lastName],
    ["contactEmail", suggestions.email, profile.contactEmail],
    ["phone", suggestions.phone, profile.phone],
    ["city", suggestions.city, profile.address.city],
    ["linkedinUrl", suggestions.linkedin, profile.linkedinUrl],
  ];

  const rows = pairs.flatMap(([key, rawSuggested, rawCurrent]) => {
    const suggested = clean(rawSuggested);
    const current = clean(rawCurrent);
    if (suggested === null || suggested === current) return [];
    return [{ key, suggested, current, defaultChecked: current === null }];
  });
  return [...rows, ...languagesRow(suggestions, profile)];
}

export function identityPatch(rows: IdentityRow[], checked: Record<IdentityFieldKey, boolean>): UpdateProfilePayload {
  const patch: UpdateProfilePayload = {};

  for (const row of rows) {
    if (!checked[row.key]) continue;
    if (row.key === "city") {
      patch.address = { ...patch.address, city: row.suggested };
    } else if (row.key === "languages") {
      patch.languages = row.languages ?? [];
    } else {
      patch[row.key] = row.suggested;
    }
  }

  return patch;
}
