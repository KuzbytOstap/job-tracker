import { describe, expect, it } from "vitest";
import { pickApplicationForm } from "./form-scope.js";

function form(overrides = {}) {
  return {
    hasPassword: false,
    isSearch: false,
    isReport: false,
    hasFile: false,
    hasTextarea: false,
    recognizedCount: 0,
    ...overrides,
  };
}

describe("pickApplicationForm", () => {
  it("never picks a form with a password field", () => {
    expect(pickApplicationForm([form({ hasPassword: true, hasFile: true, recognizedCount: 4 })])).toBeNull();
  });

  it("never picks a search form", () => {
    expect(pickApplicationForm([form({ isSearch: true, hasTextarea: true, recognizedCount: 3 })])).toBeNull();
  });

  it("never picks a report a problem form", () => {
    expect(pickApplicationForm([form({ isReport: true, hasTextarea: true })])).toBeNull();
  });

  it("requires a file field, a textarea or at least two recognized fields", () => {
    expect(pickApplicationForm([form({ recognizedCount: 1 })])).toBeNull();
    expect(pickApplicationForm([form({ hasFile: true })])).toBe(0);
    expect(pickApplicationForm([form({ hasTextarea: true })])).toBe(0);
    expect(pickApplicationForm([form({ recognizedCount: 2 })])).toBe(0);
  });

  it("picks a step of employer questions only when it has a continue or submit button", () => {
    expect(pickApplicationForm([form({ questionCount: 3, hasProgressAction: true })])).toBe(0);
    expect(pickApplicationForm([form({ questionCount: 3, hasProgressAction: false })])).toBeNull();
    expect(pickApplicationForm([form({ questionCount: 1, hasProgressAction: true })])).toBeNull();
    expect(pickApplicationForm([form({ questionCount: 1, recognizedCount: 1, hasProgressAction: true })])).toBe(0);
    expect(pickApplicationForm([form({ questionCount: 0, recognizedCount: 1, hasProgressAction: true })])).toBeNull();
    expect(pickApplicationForm([form({ isSearch: true, questionCount: 3, hasProgressAction: true })])).toBeNull();
  });

  it("prefers a full application form over a lone resume uploader", () => {
    const uploader = form({ hasFile: true, recognizedCount: 1, fieldCount: 1 });
    const application = form({ hasFile: true, recognizedCount: 0, fieldCount: 13 });
    expect(pickApplicationForm([application, uploader])).toBe(0);
    expect(pickApplicationForm([uploader, application])).toBe(1);
  });

  it("picks the candidate with the most recognized fields", () => {
    const forms = [
      form({ hasTextarea: true, recognizedCount: 1 }),
      form({ hasPassword: true, recognizedCount: 6 }),
      form({ hasFile: true, recognizedCount: 4 }),
      form({ recognizedCount: 2 }),
    ];
    expect(pickApplicationForm(forms)).toBe(2);
  });

  it("keeps the Djinni application form and ignores the report form", () => {
    const forms = [form({ hasTextarea: true, recognizedCount: 1 }), form({ isReport: true, hasTextarea: true })];
    expect(pickApplicationForm(forms)).toBe(0);
  });

  it("returns null when there are no candidates", () => {
    expect(pickApplicationForm([])).toBeNull();
  });

  it("returns null on DOU with only search and sign in forms", () => {
    const forms = [form({ isSearch: true, recognizedCount: 0 }), form({ hasPassword: true, recognizedCount: 2 })];
    expect(pickApplicationForm(forms)).toBeNull();
  });

  it("ignores a newsletter form with a single email field", () => {
    expect(pickApplicationForm([form({ recognizedCount: 1 })])).toBeNull();
  });

  it("never picks a subscription form even with a name and an email", () => {
    expect(pickApplicationForm([form({ isSubscribe: true, recognizedCount: 2 })])).toBeNull();
  });

  it("never picks a contact form and keeps the application form next to it", () => {
    const forms = [form({ isContact: true, hasTextarea: true, recognizedCount: 2 }), form({ hasFile: true, recognizedCount: 2 })];
    expect(pickApplicationForm(forms)).toBe(1);
  });
});
