import { describe, expect, it } from "vitest";
import { classifyButton, isClickable } from "./button-classifier.js";

function button(overrides = {}) {
  return {
    text: "",
    type: "button",
    insideFormWithVisibleInputs: false,
    hasApplicationForm: false,
    hasStepEvidence: false,
    ...overrides,
  };
}

const IN_FORM = { type: "submit", insideFormWithVisibleInputs: true, hasApplicationForm: true };

describe("classifyButton final submit", () => {
  it("treats Submit Application inside a form as submit", () => {
    expect(classifyButton(button({ text: "Submit Application", ...IN_FORM }))).toBe("submit");
  });

  it("treats Надіслати відгук as submit", () => {
    expect(classifyButton(button({ text: "Надіслати відгук", ...IN_FORM }))).toBe("submit");
  });

  it("treats Submit as submit", () => {
    expect(classifyButton(button({ text: "Submit", ...IN_FORM }))).toBe("submit");
  });

  it("treats forbidden words as submit even with step evidence or outside a form", () => {
    expect(classifyButton(button({ text: "Send application", ...IN_FORM, hasStepEvidence: true }))).toBe("submit");
    expect(classifyButton(button({ text: "Відправити" }))).toBe("submit");
    expect(classifyButton(button({ text: "Завершити" }))).toBe("submit");
    expect(classifyButton(button({ text: "Finish" }))).toBe("submit");
    expect(classifyButton(button({ text: "Отправить" }))).toBe("submit");
  });

  it("never treats file picker and delete buttons as submit", () => {
    expect(classifyButton(button({ text: "Choose File", ...IN_FORM }))).toBe("other");
    expect(classifyButton(button({ text: "Delete uploaded file", ...IN_FORM }))).toBe("other");
    expect(classifyButton(button({ text: "Apply now", ...IN_FORM }))).toBe("submit");
  });

  it("treats an unnamed submit button inside a form as submit", () => {
    expect(classifyButton(button({ text: "", ...IN_FORM }))).toBe("submit");
  });
});

describe("classifyButton next steps", () => {
  it("treats Next as submit when there is no step evidence", () => {
    expect(classifyButton(button({ text: "Next", ...IN_FORM }))).toBe("submit");
  });

  it("treats Next as next when steps are evident", () => {
    expect(classifyButton(button({ text: "Next", ...IN_FORM, hasStepEvidence: true }))).toBe("next");
  });

  it("treats Далі as next when steps are evident", () => {
    expect(classifyButton(button({ text: "Далі →", ...IN_FORM, hasStepEvidence: true }))).toBe("next");
  });

  it("does not treat Continue outside a step form as next", () => {
    expect(classifyButton(button({ text: "Continue" }))).toBe("other");
  });
});

describe("classifyButton opening the form", () => {
  it("opens the DOU vacancy response when no application form is on the page", () => {
    expect(classifyButton(button({ text: "Відгукнутися на вакансію", type: "" }))).toBe("open");
  });

  it("does not open when an application form is already on the page", () => {
    expect(["other", "submit"]).toContain(
      classifyButton(button({ text: "Відгукнутися на вакансію", hasApplicationForm: true })),
    );
  });

  it("treats Apply inside a form with fields as submit", () => {
    expect(classifyButton(button({ text: "Apply", ...IN_FORM }))).toBe("submit");
  });

  it("opens with Apply Now outside a form when there is no application form", () => {
    expect(classifyButton(button({ text: "Apply Now" }))).toBe("open");
  });

  it("opens with the Indeed company site buttons", () => {
    expect(classifyButton(button({ text: "Заявка на сайті компанії", type: "" }))).toBe("open");
    expect(classifyButton(button({ text: "Aplikuj na stronie firmy", type: "" }))).toBe("open");
    expect(classifyButton(button({ text: "Подати заявку", type: "" }))).toBe("open");
  });

  it("never opens with the Indeed Not Interested button", () => {
    expect(classifyButton(button({ text: "Not Interested, Senior React Native Engineer" }))).toBe("other");
    expect(classifyButton(button({ text: "Не цікавить" }))).toBe("other");
  });

  it("opens with the Zoho I'm interested button", () => {
    expect(classifyButton(button({ text: "I'm interested" }))).toBe("open");
  });

  it("does not confuse application with apply", () => {
    expect(classifyButton(button({ text: "View application status" }))).toBe("other");
  });
});

describe("isClickable", () => {
  it("allows only open and next", () => {
    expect(isClickable("open")).toBe(true);
    expect(isClickable("next")).toBe(true);
    expect(isClickable("submit")).toBe(false);
    expect(isClickable("other")).toBe(false);
    expect(isClickable(undefined)).toBe(false);
  });
});
