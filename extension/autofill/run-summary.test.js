import { describe, expect, it } from "vitest";
import { buildSummary } from "./run-summary.js";

const CONTRACT_KEYS = [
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
  "run.action.review",
  "run.action.continue",
  "run.action.grant",
  "run.cta.continueOnSite",
  "run.cta.grantSite",
  "run.cta.forgetSite",
];

function report(overrides = {}) {
  return {
    blocked: null,
    permissionMissing: false,
    noForm: false,
    filledCount: 5,
    totalFillable: 5,
    skipped: [],
    warnings: [],
    consentsLeft: 0,
    letter: "inserted",
    cv: "attached",
    submit: { found: true, label: "Submit Application" },
    externalApply: null,
    stoppedReason: null,
    stepsTaken: 0,
    save: "not_requested",
    letterSaved: "not_applicable",
    ...overrides,
  };
}

function keysOf(summary) {
  return [summary.headline.key, ...summary.items.map((item) => item.key)];
}

describe("buildSummary", () => {
  it("lists AI answers first and keeps a full run done", () => {
    const summary = buildSummary(report({ answers: "answered", answeredCount: 3 }));
    expect(summary.tone).toBe("done");
    expect(summary.items[0]).toEqual({ key: "run.item.answered", params: { count: 3 } });
  });

  it("treats failed or limited AI answers as partial with a reason", () => {
    expect(keysOf(buildSummary(report({ answers: "failed" })))).toContain("run.item.answersFailed");
    const limited = buildSummary(report({ answers: "limit" }));
    expect(limited.tone).toBe("partial");
    expect(keysOf(limited)).toContain("run.item.answersLimit");
  });

  it("treats a vacancy that contradicts the profile as partial", () => {
    expect(buildSummary(report({ mismatches: ["The office needs 3 days a week."] })).tone).toBe("partial");
  });

  it("reports full success with one review action", () => {
    const summary = buildSummary(report());
    expect(summary.tone).toBe("done");
    expect(summary.action).toBe("review_and_submit");
    expect(summary.headline).toEqual({ key: "run.done", params: { submit: "Submit Application" } });
    expect(summary.items.map((item) => item.key)).toEqual(["run.item.letterInserted", "run.item.cvAttached"]);
  });

  it("reports a partial fill with an item for every gap", () => {
    const summary = buildSummary(
      report({
        filledCount: 3,
        totalFillable: 5,
        skipped: [
          { kind: "other", label: "Technology", reason: "unknown" },
          { kind: "other", label: "Years of React Native", reason: "unknown" },
        ],
        warnings: [{ kind: "consent", text: "Consent to current and future recruitment processes" }],
        consentsLeft: 1,
      }),
    );
    expect(summary.tone).toBe("partial");
    expect(summary.action).toBe("review_and_submit");
    expect(summary.headline).toEqual({ key: "run.partial", params: { filled: 3, total: 5 } });
    expect(summary.items).toEqual([
      { key: "run.item.skipped", params: { label: "Technology", reason: "unknown" } },
      { key: "run.item.skipped", params: { label: "Years of React Native", reason: "unknown" } },
      { key: "run.item.consentLeft", params: { count: 1 } },
      { key: "run.item.consentWarn", params: { text: "Consent to current and future recruitment processes" } },
      { key: "run.item.letterInserted", params: {} },
      { key: "run.item.cvAttached", params: {} },
    ]);
  });

  it("treats a failed letter or CV as partial", () => {
    expect(buildSummary(report({ letter: "failed" })).tone).toBe("partial");
    expect(buildSummary(report({ cv: "failed" })).tone).toBe("partial");
    expect(buildSummary(report({ letter: "skipped_no_text" })).tone).toBe("partial");
  });

  it("reports stopped steps as partial", () => {
    const noNext = buildSummary(report({ stoppedReason: "no_next", stepsTaken: 2 }));
    expect(noNext.tone).toBe("partial");
    expect(noNext.items).toContainEqual({ key: "run.item.stepsStopped", params: { steps: 2 } });
    const limit = buildSummary(report({ stoppedReason: "limit", stepsTaken: 8 }));
    expect(limit.items).toContainEqual({ key: "run.item.stepLimit", params: { steps: 8 } });
  });

  it("hands off to the company site when there is no form but an external apply link", () => {
    const summary = buildSummary(
      report({ noForm: true, filledCount: 0, totalFillable: 0, letter: "not_needed", cv: "not_chosen", externalApply: { href: "https://dou.ua/goto/vacancy/?id=1" } }),
    );
    expect(summary.tone).toBe("handoff");
    expect(summary.action).toBe("continue_on_company_site");
    expect(summary.headline.key).toBe("run.handoff");
  });

  it("blocks LinkedIn and private sites without an action", () => {
    expect(buildSummary(report({ blocked: "linkedin" }))).toEqual({
      tone: "blocked",
      headline: { key: "run.blocked.linkedin", params: {} },
      items: [],
      action: "none",
    });
    expect(buildSummary(report({ blocked: "private" })).headline.key).toBe("run.blocked.private");
  });

  it("asks for the site permission when it is missing and there is no form", () => {
    const summary = buildSummary(report({ noForm: true, permissionMissing: true, letter: "not_needed", cv: "not_chosen" }));
    expect(summary.tone).toBe("needs_site");
    expect(summary.action).toBe("grant_site");
    expect(summary.headline.key).toBe("run.needsSite");
  });

  it("says there is nothing to do when there is no form and no way forward", () => {
    const summary = buildSummary(report({ noForm: true, letter: "not_needed", cv: "not_chosen" }));
    expect(summary.tone).toBe("nothing");
    expect(summary.action).toBe("none");
  });

  it("reports saving results", () => {
    expect(buildSummary(report({ save: "saved", letterSaved: "saved" })).items).toContainEqual({
      key: "run.item.saved",
      params: {},
    });
    const duplicate = buildSummary(report({ save: "duplicate", letterSaved: "already_had" }));
    expect(duplicate.items).toContainEqual({ key: "run.item.duplicate", params: {} });
    expect(duplicate.items).toContainEqual({ key: "run.item.letterAlreadyHad", params: {} });
  });

  it("reports a failed save or letter save as partial", () => {
    const failedSave = buildSummary(report({ save: "failed" }));
    expect(failedSave.tone).toBe("partial");
    expect(failedSave.items).toContainEqual({ key: "run.item.saveFailed", params: {} });
    const failedLetter = buildSummary(report({ save: "saved", letterSaved: "failed" }));
    expect(failedLetter.tone).toBe("partial");
    expect(failedLetter.items).toContainEqual({ key: "run.item.letterSaveFailed", params: {} });
  });

  it("leads a save only run with the save result", () => {
    const only = { onlySave: true, noForm: true, letter: "not_needed", cv: "not_chosen" };
    expect(buildSummary(report({ ...only, save: "saved" }))).toEqual({
      tone: "done",
      headline: { key: "run.item.saved", params: {} },
      items: [],
      action: "none",
    });
    expect(buildSummary(report({ ...only, save: "duplicate" })).headline.key).toBe("run.item.duplicate");
    const failed = buildSummary(report({ ...only, save: "failed", permissionMissing: true }));
    expect(failed.tone).toBe("partial");
    expect(failed.headline.key).toBe("run.item.saveFailed");
  });

  it("asks for the site when steps remain on a form without permission", () => {
    const summary = buildSummary(report({ permissionMissing: true }));
    expect(summary.tone).toBe("needs_site");
    expect(summary.action).toBe("grant_site");
    expect(summary.headline.key).toBe("run.needsSite");
    expect(summary.items.map((item) => item.key)).toEqual(["run.item.letterInserted", "run.item.cvAttached"]);
  });

  it("only uses keys from the contract", () => {
    const reports = [
      report(),
      report({ blocked: "linkedin" }),
      report({ blocked: "private" }),
      report({ noForm: true, externalApply: { href: "https://example.com" }, save: "saved" }),
      report({ noForm: true, permissionMissing: true }),
      report({ noForm: true }),
      report({
        filledCount: 1,
        totalFillable: 4,
        skipped: [{ kind: "other", label: "Technology", reason: "unknown" }],
        warnings: [{ kind: "consent", text: "Subscribe to our newsletter" }],
        consentsLeft: 1,
        letter: "skipped_no_text",
        cv: "no_field",
        stoppedReason: "no_next",
        stepsTaken: 1,
        save: "duplicate",
        letterSaved: "already_had",
      }),
      report({ letter: "failed", cv: "failed", stoppedReason: "limit", stepsTaken: 8, save: "saved" }),
      report({ submit: { found: false, label: null } }),
      report({ save: "failed", letterSaved: "failed" }),
      report({ onlySave: true, noForm: true, save: "saved" }),
      report({ onlySave: true, noForm: true, save: "failed" }),
      report({ permissionMissing: true }),
    ];
    for (const item of reports) {
      for (const key of keysOf(buildSummary(item))) {
        expect(CONTRACT_KEYS).toContain(key);
      }
    }
  });
});
