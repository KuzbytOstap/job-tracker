import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCv: vi.fn(),
  getCvFile: vi.fn(),
  setCvText: vi.fn(),
  runProfileOperation: vi.fn(),
}));

vi.mock("@/lib/profile/cv-service", () => ({
  getCv: (...args: unknown[]) => mocks.getCv(...args),
  getCvFile: (...args: unknown[]) => mocks.getCvFile(...args),
  setCvText: (...args: unknown[]) => mocks.setCvText(...args),
}));

vi.mock("@/lib/profile/run-profile-ai", () => ({
  runProfileOperation: (...args: unknown[]) => mocks.runProfileOperation(...args),
}));

import { importCvForUpload, importCvText } from "@/lib/profile/cv-import-service";

const IDENTITY = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: null,
  city: "Lviv",
  linkedin: null,
  languages: [],
};

beforeEach(() => {
  mocks.getCv.mockReset();
  mocks.getCvFile.mockReset();
  mocks.setCvText.mockReset();
  mocks.runProfileOperation.mockReset();
  mocks.getCvFile.mockResolvedValue({ fileName: "cv.pdf", bytes: Buffer.from("ABC") });
  mocks.setCvText.mockResolvedValue({ id: "cv_1" });
});

describe("importCvText", () => {
  it("sends the stored PDF as base64 with its file name through the extractCv operation", async () => {
    mocks.runProfileOperation.mockResolvedValue({ ok: true, result: { text: "CV text", identity: IDENTITY } });

    await importCvText("user_1", "cv_1");

    const params = mocks.runProfileOperation.mock.calls[0][0];
    expect(params.userId).toBe("user_1");
    expect(params.input).toEqual({ fileName: "cv.pdf", pdfBase64: "QUJD" });
    expect(params.select({ extractCv: "extract-operation" })).toBe("extract-operation");
  });

  it("stores the text and returns the identity suggestions with empty strings turned into null", async () => {
    mocks.runProfileOperation.mockResolvedValue({
      ok: true,
      result: { text: "CV text", identity: { ...IDENTITY, lastName: "", phone: "  " } },
    });

    const result = await importCvText("user_1", "cv_1");

    expect(mocks.setCvText).toHaveBeenCalledWith("user_1", "cv_1", "CV text");
    expect(result).toEqual({
      status: "extracted",
      identity: { firstName: "Ada", lastName: null, email: "ada@example.com", phone: null, city: "Lviv", linkedin: null, languages: [] },
    });
  });

  it("keeps valid unique languages from the CV and drops the rest", async () => {
    mocks.runProfileOperation.mockResolvedValue({
      ok: true,
      result: {
        text: "CV text",
        identity: {
          ...IDENTITY,
          languages: [
            { language: " English ", level: "B2" },
            { language: "english", level: "C1" },
            { language: "Ukrainian", level: "NATIVE" },
            { language: "Polish", level: "fluent" },
            { language: "", level: "A2" },
          ],
        },
      },
    });

    const result = await importCvText("user_1", "cv_1");

    expect(result.status === "extracted" ? result.identity.languages : undefined).toEqual([
      { language: "English", level: "B2" },
      { language: "Ukrainian", level: "NATIVE" },
    ]);
  });

  it("takes the LinkedIn link from the PDF when the CV shows only a LinkedIn label", async () => {
    mocks.getCvFile.mockResolvedValue({
      fileName: "cv.pdf",
      bytes: Buffer.from("<</S/URI/URI(https://example.com)>> <</S/URI/URI(https://www.linkedin.com/in/ada)>>", "latin1"),
    });
    mocks.runProfileOperation.mockResolvedValue({ ok: true, result: { text: "CV text", identity: IDENTITY } });

    const result = await importCvText("user_1", "cv_1");

    expect(result.status === "extracted" ? result.identity.linkedin : undefined).toBe("https://www.linkedin.com/in/ada");
  });

  it("keeps only a LinkedIn profile link and adds https when the CV omits it", async () => {
    const cases: Array<[string | null, string | null]> = [
      ["linkedin.com/in/ada", "https://linkedin.com/in/ada"],
      ["https://www.linkedin.com/in/ada/", "https://www.linkedin.com/in/ada/"],
      ["https://pl.linkedin.com/in/ada", "https://pl.linkedin.com/in/ada"],
      ["github.com/ada", null],
      ["Ada Lovelace", null],
      [null, null],
    ];
    for (const [raw, expected] of cases) {
      mocks.runProfileOperation.mockResolvedValue({ ok: true, result: { text: "CV text", identity: { ...IDENTITY, linkedin: raw } } });
      const result = await importCvText("user_1", "cv_1");
      expect(result.status === "extracted" ? result.identity.linkedin : undefined).toBe(expected);
    }
  });

  it("returns skipped with the reason and stores nothing when AI access is missing", async () => {
    mocks.runProfileOperation.mockResolvedValue({ ok: false, reason: "AI_ACCESS_REQUIRED" });

    await expect(importCvText("user_1", "cv_1")).resolves.toEqual({
      status: "skipped",
      reason: "AI_ACCESS_REQUIRED",
    });
    expect(mocks.setCvText).not.toHaveBeenCalled();
  });

  it("returns skipped PROVIDER_FAILED when the provider fails, leaving the CV untouched", async () => {
    mocks.runProfileOperation.mockResolvedValue({ ok: false, reason: "PROVIDER_FAILED" });

    await expect(importCvText("user_1", "cv_1")).resolves.toEqual({ status: "skipped", reason: "PROVIDER_FAILED" });
    expect(mocks.setCvText).not.toHaveBeenCalled();
  });

  it("returns CV_NOT_FOUND without calling AI when the CV does not belong to the user", async () => {
    mocks.getCvFile.mockResolvedValue(null);

    await expect(importCvText("user_2", "cv_1")).resolves.toEqual({ status: "skipped", reason: "CV_NOT_FOUND" });
    expect(mocks.runProfileOperation).not.toHaveBeenCalled();
  });

  it("returns CV_NOT_FOUND when the CV disappears before the text is saved", async () => {
    mocks.runProfileOperation.mockResolvedValue({ ok: true, result: { text: "CV text", identity: IDENTITY } });
    mocks.setCvText.mockResolvedValue(null);

    await expect(importCvText("user_1", "cv_1")).resolves.toEqual({ status: "skipped", reason: "CV_NOT_FOUND" });
  });
});

describe("importCvForUpload", () => {
  const CV = { id: "cv_1", label: "RN", hasText: true };

  it("reports the extracted text status with identity suggestions and the refreshed CV", async () => {
    mocks.runProfileOperation.mockResolvedValue({ ok: true, result: { text: "CV text", identity: IDENTITY } });
    mocks.getCv.mockResolvedValue(CV);

    const result = await importCvForUpload("user_1", "cv_1");

    expect(result).toEqual({
      cv: CV,
      textStatus: "extracted",
      identitySuggestions: IDENTITY,
      skippedReason: null,
    });
  });

  it("still returns the CV with a missing text status and the reason when AI is unavailable", async () => {
    mocks.runProfileOperation.mockResolvedValue({ ok: false, reason: "PROFILE_LIMIT_REACHED" });
    mocks.getCv.mockResolvedValue({ ...CV, hasText: false });

    const result = await importCvForUpload("user_1", "cv_1");

    expect(result).toEqual({
      cv: { ...CV, hasText: false },
      textStatus: "missing",
      identitySuggestions: null,
      skippedReason: "PROFILE_LIMIT_REACHED",
    });
  });

  it("returns null when the CV no longer exists", async () => {
    mocks.getCvFile.mockResolvedValue(null);
    mocks.getCv.mockResolvedValue(null);

    await expect(importCvForUpload("user_1", "cv_1")).resolves.toBeNull();
  });
});
