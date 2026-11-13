import { describe, expect, it } from "vitest";
import { buildFillPlan } from "./fill-plan.js";
import { buildFillValues } from "./profile-values.js";

const VALUES = buildFillValues({
  firstName: "Ostap",
  lastName: "Shevchenko",
  contactEmail: "ostap@example.com",
  phone: "+380 67 123 45 67",
  address: { street: null, postalCode: null, city: "Kyiv", region: null, country: "Ukraine" },
  salary: { amount: 4000, currency: "USD", period: "MONTH" },
});

const LETTER = "Dear team, I would like to apply.";

function field(id, kind, overrides = {}) {
  return { id, kind, confidence: "high", label: id, type: "text", required: false, filled: false, ...overrides };
}

function consent(id, decision, overrides = {}) {
  return { id, text: `${id} text`, required: false, decision, reason: decision === "tick" ? "standard" : "unclear", checked: false, ...overrides };
}

function scan(overrides = {}) {
  return {
    url: "https://example.com/jobs/1",
    title: "Job",
    hasApplicationForm: true,
    hasStepEvidence: false,
    fields: [],
    consents: [],
    buttons: [],
    submit: null,
    externalApply: null,
    pageText: "",
    ...overrides,
  };
}

function plan(overrides = {}, letter = LETTER, cvChosen = true) {
  return buildFillPlan({ scan: scan(overrides), values: VALUES, letter, cvChosen });
}

describe("buildFillPlan fields", () => {
  it("fills high confidence fields from the profile", () => {
    const result = plan({
      fields: [field("f1", "fullName"), field("f2", "email", { type: "email" }), field("f3", "location")],
    });
    expect(result.fields).toEqual([
      { id: "f1", value: "Ostap Shevchenko" },
      { id: "f2", value: "ostap@example.com" },
      { id: "f3", value: "Kyiv, Ukraine" },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it("puts only the first name into a Name field that sits next to a Surname field", () => {
    const result = plan({ fields: [field("f1", "fullName"), field("f2", "lastName")] });
    expect(result.fields).toEqual([
      { id: "f1", value: "Ostap" },
      { id: "f2", value: "Shevchenko" },
    ]);
  });

  it("never touches fields that are already filled", () => {
    const result = plan({ fields: [field("f1", "email", { filled: true }), field("f2", "coverLetter", { filled: true })] });
    expect(result.fields).toEqual([]);
    expect(result.skipped.map((item) => item.id)).not.toContain("f1");
    expect(result.skipped.map((item) => item.id)).not.toContain("f2");
  });

  it("does not fill low confidence fields", () => {
    const result = plan({ fields: [field("f1", "city", { confidence: "low" })] });
    expect(result.fields).toEqual([]);
    expect(result.skipped).toEqual([{ id: "f1", kind: "city", reason: "low_confidence" }]);
  });

  it("skips unknown fields and fields without a profile value", () => {
    const result = plan({ fields: [field("f1", "other"), field("f2", "street")] });
    expect(result.fields).toEqual([]);
    expect(result.skipped).toEqual([
      { id: "f1", kind: "other", reason: "unknown" },
      { id: "f2", kind: "street", reason: "no_value" },
    ]);
  });

  it("writes only digits into a numeric salary field", () => {
    const result = plan({ fields: [field("f1", "salary", { type: "number" })] });
    expect(result.fields).toEqual([{ id: "f1", value: "4000" }]);
  });

  it("writes the national phone part next to a country code", () => {
    const result = plan({ fields: [field("f1", "phone", { type: "tel", label: "(+380)" })] });
    expect(result.fields).toEqual([{ id: "f1", value: "671234567" }]);
  });

  it("reads the country code from the nearby text of a labelled phone field", () => {
    const result = plan({ fields: [field("f1", "phone", { type: "tel", label: "Phone", nearText: "Phone (+380)" })] });
    expect(result.fields).toEqual([{ id: "f1", value: "671234567" }]);
  });
});

describe("buildFillPlan cover letter", () => {
  it("puts the letter only into the cover letter field", () => {
    const result = plan({ fields: [field("f1", "coverLetter"), field("f2", "other")] });
    expect(result.fields).toEqual([{ id: "f1", value: LETTER }]);
  });

  it("puts the letter only into the first cover letter field", () => {
    const result = plan({ fields: [field("f1", "coverLetter"), field("f2", "coverLetter")] });
    expect(result.fields).toEqual([{ id: "f1", value: LETTER }]);
    expect(result.skipped).toEqual([{ id: "f2", kind: "coverLetter", reason: "extra_letter" }]);
  });

  it("skips the cover letter field when there is no letter", () => {
    const result = plan({ fields: [field("f1", "coverLetter")] }, null);
    expect(result.fields).toEqual([]);
    expect(result.skipped).toEqual([{ id: "f1", kind: "coverLetter", reason: "no_letter" }]);
  });
});

describe("buildFillPlan CV", () => {
  it("attaches the CV to exactly one field and prefers the required one", () => {
    const result = plan({
      fields: [field("f1", "cv", { type: "file" }), field("f2", "cv", { type: "file", required: true })],
    });
    expect(result.files).toEqual([{ id: "f2" }]);
    expect(result.skipped).toEqual([{ id: "f1", kind: "cv", reason: "extra_cv" }]);
  });

  it("falls back to the first CV field", () => {
    const result = plan({ fields: [field("f1", "cv", { type: "file" }), field("f2", "cv", { type: "file" })] });
    expect(result.files).toEqual([{ id: "f1" }]);
  });

  it("does not attach a CV when none was chosen", () => {
    const result = plan({ fields: [field("f1", "cv", { type: "file" })] }, LETTER, false);
    expect(result.files).toEqual([]);
    expect(result.skipped).toEqual([{ id: "f1", kind: "cv", reason: "cv_not_chosen" }]);
  });

  it("does not attach a CV when a file is already attached", () => {
    const result = plan({ fields: [field("f1", "cv", { type: "file", filled: true }), field("f2", "cv", { type: "file" })] });
    expect(result.files).toEqual([]);
  });

  it("never attaches the CV to a low confidence field", () => {
    const result = plan({ fields: [field("f1", "cv", { type: "file", confidence: "low" })] });
    expect(result.files).toEqual([]);
  });
});

describe("buildFillPlan consents", () => {
  it("ticks only unchecked tick consents and warns about warn consents", () => {
    const result = plan({
      consents: [
        consent("c1", "tick"),
        consent("c2", "tick", { checked: true }),
        consent("c3", "warn", { reason: "future_use" }),
        consent("c4", "skip", { reason: "informational" }),
      ],
    });
    expect(result.ticks).toEqual(["c1"]);
    expect(result.warnings).toEqual([{ kind: "consent", text: "c3 text", reason: "future_use" }]);
  });

  it("ticks an accept all box first when every other consent is safe", () => {
    const result = plan({
      consents: [
        consent("c1", "tick"),
        consent("c2", "tick", { reason: "future_recruitment" }),
        consent("all", "warn", { reason: "accept_all" }),
      ],
    });
    expect(result.ticks).toEqual(["all", "c1", "c2"]);
    expect(result.warnings).toEqual([]);
  });

  it("leaves an accept all box alone when another consent goes beyond the application", () => {
    const result = plan({
      consents: [
        consent("c1", "tick"),
        consent("c2", "warn", { reason: "marketing" }),
        consent("all", "warn", { reason: "accept_all" }),
      ],
    });
    expect(result.ticks).toEqual(["c1"]);
    expect(result.warnings.map((warning) => warning.reason)).toEqual(["marketing", "accept_all"]);
  });

  it("does not warn about a warn consent the user already checked", () => {
    const result = plan({ consents: [consent("c1", "warn", { checked: true })] });
    expect(result.ticks).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});
