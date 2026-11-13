import { describe, expect, it } from "vitest";
import { STRINGS, createTranslator } from "./strings.js";

const RUN_CONTRACT_KEYS = [
  "run.done",
  "run.partial",
  "run.handoff",
  "run.blocked.linkedin",
  "run.blocked.private",
  "run.needsSite",
  "run.nothing",
  "run.item.skipped",
  "run.item.consentWarn",
  "run.item.consentLeft",
  "run.item.letterInserted",
  "run.item.letterSkippedNoText",
  "run.item.letterFailed",
  "run.item.cvAttached",
  "run.item.cvNoField",
  "run.item.cvFailed",
  "run.item.stepsStopped",
  "run.item.stepLimit",
  "run.item.saved",
  "run.item.duplicate",
  "run.item.letterAlreadyHad",
  "run.item.saveFailed",
  "run.item.letterSaveFailed",
  "run.item.answered",
  "run.item.answersFailed",
  "run.item.answersLimit",
  "run.phase.answers",
  "run.answersToggle",
  "run.answerHint",
  "run.mismatchTitle",
  "run.noticeClose",
  "run.action.review",
  "run.action.continue",
  "run.action.grant",
  "run.cta.continueOnSite",
  "run.cta.grantSite",
  "run.cta.forgetSite",
];

const RUN_PHASES = ["scan", "profile", "save", "letter", "fill", "steps"];

function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

describe("extension strings", () => {
  it("define the same keys in English and Ukrainian", () => {
    expect(Object.keys(STRINGS.uk).sort()).toEqual(Object.keys(STRINGS.en).sort());
  });

  it("use the same placeholders in both languages", () => {
    for (const key of Object.keys(STRINGS.en)) {
      expect(placeholders(STRINGS.uk[key]), key).toEqual(placeholders(STRINGS.en[key]));
    }
  });

  it("have no empty values", () => {
    for (const lang of ["en", "uk"]) {
      for (const [key, value] of Object.entries(STRINGS[lang])) {
        expect(value.trim().length, `${lang}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("define every autofill summary key from the contract in both languages", () => {
    for (const lang of ["en", "uk"]) {
      for (const key of RUN_CONTRACT_KEYS) {
        expect(STRINGS[lang][key], `${lang}:${key}`).toBeTruthy();
      }
    }
  });

  it("define a label for every autofill run phase", () => {
    for (const lang of ["en", "uk"]) {
      for (const phase of RUN_PHASES) {
        expect(STRINGS[lang][`run.phase.${phase}`], `${lang}:${phase}`).toBeTruthy();
      }
    }
  });

  it("keep long and short dashes out of Ukrainian strings", () => {
    for (const [key, value] of Object.entries(STRINGS.uk)) {
      expect(value, key).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe("createTranslator", () => {
  it("translates and interpolates", () => {
    expect(createTranslator("en")("errorRequest", { status: 500 })).toBe("Request failed (500)");
    expect(createTranslator("uk")("errorRequest", { status: 500 })).toBe("Помилка запиту (500)");
  });

  it("falls back to English for an unknown language and to the key for unknown keys", () => {
    expect(createTranslator("de")("cancel")).toBe("Cancel");
    expect(createTranslator("en")("no.such.key")).toBe("no.such.key");
  });

  it("interpolates autofill summary params", () => {
    expect(createTranslator("en")("run.partial", { filled: 3, total: 5 })).toBe(
      "Filled 3 of 5. A few things need you.",
    );
    expect(createTranslator("uk")("run.partial", { filled: 3, total: 5 })).toBe(
      "Заповнено 3 із 5. Дещо потребує вас.",
    );
  });

  it("renders a missing param as an empty string", () => {
    expect(createTranslator("en")("errorRequest")).toBe("Request failed ()");
  });
});
