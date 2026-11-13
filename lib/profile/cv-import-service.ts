import type { CvIdentitySuggestionsDTO, CvUploadResultDTO, ProfileLanguageDTO } from "@/lib/api-types";
import { getCv, getCvFile, setCvText } from "@/lib/profile/cv-service";
import { PROFILE_LANGUAGE_MAX_LENGTH, PROFILE_LANGUAGES_MAX_COUNT, PROFILE_URL_MAX_LENGTH } from "@/lib/profile/limits";
import { LANGUAGE_LEVEL_VALUES } from "@/lib/profile/profile-options";
import { findPdfLinks } from "@/lib/profile/pdf-links";
import { runProfileOperation, type ProfileAiSkipReason } from "@/lib/profile/run-profile-ai";

export type CvImportResult =
  | { status: "extracted"; identity: CvIdentitySuggestionsDTO }
  | { status: "skipped"; reason: ProfileAiSkipReason };

export async function importCvForUpload(userId: string, cvId: string): Promise<CvUploadResultDTO | null> {
  const imported = await importCvText(userId, cvId);
  const cv = await getCv(userId, cvId);
  if (!cv) return null;

  return {
    cv,
    textStatus: imported.status === "extracted" ? "extracted" : "missing",
    identitySuggestions: imported.status === "extracted" ? imported.identity : null,
    skippedReason: imported.status === "skipped" ? imported.reason : null,
  };
}

function emptyToNull(value: string | null): string | null {
  return value === null || value.trim() === "" ? null : value;
}

const LINKEDIN_PATTERN = /^(https?:\/\/)?([a-z]{2,3}\.)?(www\.)?linkedin\.com\/\S+$/i;

function linkedinUrl(value: string | null): string | null {
  const trimmed = value?.trim() ?? "";
  if (!LINKEDIN_PATTERN.test(trimmed)) return null;
  const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return url.length > PROFILE_URL_MAX_LENGTH ? null : url;
}

function isLanguageLevel(value: string): value is ProfileLanguageDTO["level"] {
  return (LANGUAGE_LEVEL_VALUES as readonly string[]).includes(value);
}

function cleanLanguages(languages: Array<{ language: string; level: string }>): ProfileLanguageDTO[] {
  const seen = new Set<string>();
  const result: ProfileLanguageDTO[] = [];
  for (const item of languages) {
    const language = item.language.trim();
    const key = language.toLowerCase();
    if (!language || language.length > PROFILE_LANGUAGE_MAX_LENGTH || seen.has(key) || !isLanguageLevel(item.level)) continue;
    seen.add(key);
    result.push({ language, level: item.level });
  }
  return result.slice(0, PROFILE_LANGUAGES_MAX_COUNT);
}

function linkedinFromPdf(bytes: Buffer): string | null {
  for (const link of findPdfLinks(bytes)) {
    const url = linkedinUrl(link);
    if (url) return url;
  }
  return null;
}

export async function importCvText(userId: string, cvId: string): Promise<CvImportResult> {
  const file = await getCvFile(userId, cvId);
  if (!file) {
    return { status: "skipped", reason: "CV_NOT_FOUND" };
  }

  const outcome = await runProfileOperation({
    userId,
    select: (provider) => provider.extractCv,
    input: { fileName: file.fileName, pdfBase64: file.bytes.toString("base64") },
  });
  if (!outcome.ok) {
    return { status: "skipped", reason: outcome.reason };
  }

  const saved = await setCvText(userId, cvId, outcome.result.text);
  if (!saved) {
    return { status: "skipped", reason: "CV_NOT_FOUND" };
  }

  const { identity } = outcome.result;
  return {
    status: "extracted",
    identity: {
      firstName: emptyToNull(identity.firstName),
      lastName: emptyToNull(identity.lastName),
      email: emptyToNull(identity.email),
      phone: emptyToNull(identity.phone),
      city: emptyToNull(identity.city),
      linkedin: linkedinUrl(identity.linkedin) ?? linkedinFromPdf(file.bytes),
      languages: cleanLanguages(identity.languages),
    },
  };
}
