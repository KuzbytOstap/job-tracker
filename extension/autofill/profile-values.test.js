import { describe, expect, it } from "vitest";
import { buildFillValues, valueForField } from "./profile-values.js";

function profile(overrides = {}) {
  return {
    firstName: "Ostap",
    lastName: "Shevchenko",
    contactEmail: "ostap@example.com",
    phone: "+380 67 123 45 67",
    linkedinUrl: "https://www.linkedin.com/in/ostap",
    address: { street: "Khreshchatyk 1", postalCode: "01001", city: "Kyiv", region: "Kyiv region", country: "Ukraine" },
    salary: { amount: 4000, currency: "USD", period: "MONTH" },
    employmentTypes: [],
    workFormats: [],
    coverLetterPrompt: null,
    defaultCoverLetterPrompt: "",
    ...overrides,
  };
}

function descriptor(overrides = {}) {
  return {
    tag: "input",
    type: "text",
    name: "",
    id: "",
    autocomplete: "",
    label: "",
    placeholder: "",
    ariaLabel: "",
    nearText: "",
    required: false,
    maxLength: -1,
    options: [],
    ...overrides,
  };
}

describe("buildFillValues", () => {
  it("maps the profile to fill values", () => {
    expect(buildFillValues(profile())).toEqual({
      firstName: "Ostap",
      lastName: "Shevchenko",
      fullName: "Ostap Shevchenko",
      email: "ostap@example.com",
      phone: "+380 67 123 45 67",
      street: "Khreshchatyk 1",
      postalCode: "01001",
      city: "Kyiv",
      region: "Kyiv region",
      country: "Ukraine",
      location: "Kyiv, Ukraine",
      linkedin: "https://www.linkedin.com/in/ostap",
      salutation: null,
      salary: { amount: 4000, text: "4000 USD per month" },
    });
  });

  it("builds the full name from whatever name parts exist", () => {
    expect(buildFillValues(profile({ lastName: null })).fullName).toBe("Ostap");
    expect(buildFillValues(profile({ firstName: " ", lastName: null })).fullName).toBeNull();
  });

  it("uses only the city for location when the country is missing", () => {
    const values = buildFillValues(profile({ address: { street: null, postalCode: null, city: "Lviv", region: null, country: null } }));
    expect(values.location).toBe("Lviv");
  });

  it("turns empty strings into null", () => {
    const values = buildFillValues(profile({ contactEmail: "", phone: "  " }));
    expect(values.email).toBeNull();
    expect(values.phone).toBeNull();
  });

  it("handles a missing salary amount", () => {
    expect(buildFillValues(profile({ salary: { amount: null, currency: "USD", period: null } })).salary).toEqual({
      amount: null,
      text: null,
    });
  });

  it("formats a salary without currency or period", () => {
    expect(buildFillValues(profile({ salary: { amount: 3500, currency: null, period: null } })).salary.text).toBe("3500");
  });
});

describe("valueForField", () => {
  const values = buildFillValues(profile());

  it("returns plain values for the kind", () => {
    expect(valueForField("fullName", descriptor(), values)).toBe("Ostap Shevchenko");
    expect(valueForField("location", descriptor(), values)).toBe("Kyiv, Ukraine");
    expect(valueForField("email", descriptor({ type: "email" }), values)).toBe("ostap@example.com");
  });

  it("returns only the national part of the phone next to a country code", () => {
    expect(valueForField("phone", descriptor({ nearText: "(+380)" }), values)).toBe("671234567");
  });

  it("skips the phone when the country code does not match", () => {
    expect(valueForField("phone", descriptor({ nearText: "(+48)" }), values)).toBeNull();
  });

  it("returns the full phone without a country code", () => {
    expect(valueForField("phone", descriptor({ type: "tel" }), values)).toBe("+380 67 123 45 67");
  });

  it("returns only digits for a numeric salary field", () => {
    expect(valueForField("salary", descriptor({ type: "number" }), values)).toBe("4000");
  });

  it("returns the salary text for a text field", () => {
    expect(valueForField("salary", descriptor(), values)).toBe("4000 USD per month");
  });

  it("returns null when the value does not fit maxlength", () => {
    expect(valueForField("fullName", descriptor({ maxLength: 5 }), values)).toBeNull();
  });

  it("returns null for kinds without a profile value", () => {
    expect(valueForField("coverLetter", descriptor(), values)).toBeNull();
    expect(valueForField("cv", descriptor(), values)).toBeNull();
    expect(valueForField("other", descriptor(), values)).toBeNull();
  });
});

describe("salutation", () => {
  it("picks the matching option of a select in any language", () => {
    const values = buildFillValues(profile({ salutation: "MR" }));
    expect(valueForField("salutation", descriptor({ tag: "select", options: ["-None-", "Mr.", "Mrs.", "Ms."] }), values)).toBe("Mr.");
    expect(valueForField("salutation", descriptor({ tag: "select", options: ["Pan", "Pani"] }), values)).toBe("Pan");

    const ms = buildFillValues(profile({ salutation: "MS" }));
    expect(valueForField("salutation", descriptor({ tag: "select", options: ["-None-", "Mr.", "Mrs.", "Ms."] }), ms)).toBe("Ms.");
  });

  it("offers every alias when the options are not known yet and nothing when the profile has none", () => {
    expect(valueForField("salutation", descriptor({ tag: "combobox" }), buildFillValues(profile({ salutation: "MR" })))).toMatch(
      /^Mr\.\|/,
    );
    expect(valueForField("salutation", descriptor({ tag: "combobox" }), buildFillValues(profile()))).toBeNull();
  });
});
