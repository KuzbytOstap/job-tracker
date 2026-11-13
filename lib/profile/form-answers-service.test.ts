import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/profile/context-items-service", () => ({ listContextItems: vi.fn() }));
vi.mock("@/lib/profile/cv-service", () => ({ resolveCvText: vi.fn() }));
vi.mock("@/lib/profile/profile-service", () => ({ getProfile: vi.fn() }));
vi.mock("@/lib/profile/run-profile-ai", () => ({ runProfileOperation: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { Platform } from "@/app/generated/prisma/enums";
import type { FormQuestion } from "@/lib/ai/profile-provider";
import { describeFoundVia, sanitizeFormAnswers, sanitizeMismatches } from "./form-answers-service";

function question(overrides: Partial<FormQuestion>): FormQuestion {
  return { id: "q", label: "Question", type: "text", options: [], maxLength: null, required: false, ...overrides };
}

describe("sanitizeFormAnswers", () => {
  it("keeps a valid answer and returns one item per question in order", () => {
    const questions = [question({ id: "a" }), question({ id: "b" })];
    const result = sanitizeFormAnswers(questions, {
      answers: [{ id: "a", answer: "React Native", basis: "CV skills", confidence: "high" }],
    });
    expect(result).toEqual([
      { id: "a", answer: "React Native", basis: "CV skills", confidence: "high" },
      { id: "b", answer: null, basis: null, confidence: "low" },
    ]);
  });

  it("maps a choice to the exact option text and drops answers outside the options", () => {
    const questions = [
      question({ id: "a", type: "radio", options: ["Yes", "No"] }),
      question({ id: "b", type: "select", options: ["B2", "C1"] }),
    ];
    const result = sanitizeFormAnswers(questions, {
      answers: [
        { id: "a", answer: "yes", basis: "x", confidence: "high" },
        { id: "b", answer: "Fluent", basis: "x", confidence: "high" },
      ],
    });
    expect(result.map((item) => item.answer)).toEqual(["Yes", null]);
  });

  it("drops answers that are too long, non numeric numbers and invented links", () => {
    const questions = [
      question({ id: "a", maxLength: 5 }),
      question({ id: "b", type: "number" }),
      question({ id: "c", type: "url" }),
    ];
    const result = sanitizeFormAnswers(questions, {
      answers: [
        { id: "a", answer: "Too long answer", basis: "x", confidence: "high" },
        { id: "b", answer: "about five", basis: "x", confidence: "high" },
        { id: "c", answer: "my github", basis: "x", confidence: "high" },
      ],
    });
    expect(result.every((item) => item.answer === null)).toBe(true);
  });

  it("ignores answers for ids that were not asked", () => {
    const result = sanitizeFormAnswers([question({ id: "a" })], {
      answers: [{ id: "zzz", answer: "Injected", basis: "x", confidence: "high" }],
    });
    expect(result).toEqual([{ id: "a", answer: null, basis: null, confidence: "low" }]);
  });

  it("keeps medium confidence answers", () => {
    const result = sanitizeFormAnswers([question({ id: "a", type: "radio", options: ["B2", "C1"] })], {
      answers: [{ id: "a", answer: "B2", basis: "CV in English", confidence: "medium" }],
    });
    expect(result).toEqual([{ id: "a", answer: "B2", basis: "CV in English", confidence: "medium" }]);
  });
});

describe("describeFoundVia", () => {
  const base = { suggestedPlatformName: null, link: null, sourceUrls: [], customPlatform: null };

  it("names the custom platform, then the built in platform, then the suggested name or source host", () => {
    expect(describeFoundVia({ ...base, platform: Platform.OTHER, customPlatform: { name: "Indeed" } })).toBe("Indeed");
    expect(describeFoundVia({ ...base, platform: Platform.LINKEDIN })).toBe("LinkedIn");
    expect(describeFoundVia({ ...base, platform: Platform.OTHER, suggestedPlatformName: "Indeed" })).toBe("Indeed");
    expect(
      describeFoundVia({ ...base, platform: Platform.OTHER, sourceUrls: ["https://www.pl.indeed.com/jobs?vjk=1"] }),
    ).toBe("pl.indeed.com");
  });

  it("prefers a named platform, then the page the candidate came from", () => {
    expect(describeFoundVia({ ...base, platform: Platform.LINKEDIN }, "pl.indeed.com")).toBe("LinkedIn");
    expect(describeFoundVia({ ...base, platform: Platform.OTHER, link: "https://x.com/1" }, "www.pl.indeed.com")).toBe(
      "pl.indeed.com",
    );
    expect(describeFoundVia(null, "pl.indeed.com")).toBe("pl.indeed.com");
  });

  it("returns null without an application or any source", () => {
    expect(describeFoundVia(null)).toBeNull();
    expect(describeFoundVia({ ...base, platform: Platform.DIRECT })).toBeNull();
  });
});

describe("sanitizeMismatches", () => {
  it("trims, removes repeats and keeps at most three", () => {
    expect(sanitizeMismatches(["  Office  3 days ", "Office 3 days", "", "B", "C", "D"])).toEqual(["Office 3 days", "B", "C"]);
  });
});
