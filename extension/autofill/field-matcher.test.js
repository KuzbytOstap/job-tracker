import { describe, expect, it } from "vitest";
import { FIELD_KINDS, classifyField, isDeniedField } from "./field-matcher.js";

function field(overrides = {}) {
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

function kindOf(overrides) {
  return classifyField(field(overrides)).kind;
}

describe("FIELD_KINDS", () => {
  it("lists every kind from the contract", () => {
    expect(FIELD_KINDS).toEqual([
      "firstName",
      "lastName",
      "fullName",
      "email",
      "phone",
      "street",
      "postalCode",
      "city",
      "region",
      "country",
      "location",
      "salary",
      "coverLetter",
      "cv",
      "linkedin",
      "position",
      "salutation",
      "other",
    ]);
  });
});

describe("classifyField for LinkedIn", () => {
  it("recognizes a LinkedIn field by label, name or url type", () => {
    expect(kindOf({ label: "LinkedIn *" })).toBe("linkedin");
    expect(kindOf({ name: "linkedinUrl" })).toBe("linkedin");
    expect(kindOf({ type: "url", label: "LinkedIn profile" })).toBe("linkedin");
  });

  it("leaves other links and the LinkedIn source question to AI", () => {
    expect(kindOf({ type: "url", label: "Portfolio" })).toBe("other");
    expect(kindOf({ label: "Where did you hear about us? LinkedIn" })).toBe("other");
  });
});

describe("classifyField for the salutation", () => {
  it("recognizes a select by its Mr. and Mrs. options and a listbox by its name", () => {
    expect(kindOf({ tag: "select", label: "First Name *", options: ["-None-", "Mr.", "Mrs.", "Ms."] })).toBe("salutation");
    expect(kindOf({ tag: "combobox", type: "combobox", name: "Salutation", nearText: "First Name *" })).toBe("salutation");
    expect(kindOf({ tag: "combobox", type: "combobox", name: "listbox-7", nearText: "First Name *" })).toBe("other");
    expect(kindOf({ tag: "select", label: "Country", options: ["Poland", "Ukraine"] })).toBe("country");
  });
});

describe("classifyField for the position applied for", () => {
  it("recognizes the expansio position field and leaves the current position alone", () => {
    expect(kindOf({ name: "your-subject", placeholder: "Position you apply for" })).toBe("position");
    expect(kindOf({ label: "Applying for the role" })).toBe("position");
    expect(kindOf({ label: "Current position" })).toBe("other");
    expect(kindOf({ label: "Have you applied for a job with us before" })).toBe("other");
  });
});

describe("classifyField with Polish labels", () => {
  it("recognizes Polish name, phone, salary and address labels", () => {
    expect(classifyField(field({ label: "Imię *" })).kind).toBe("firstName");
    expect(classifyField(field({ label: "Nazwisko *" })).kind).toBe("lastName");
    expect(classifyField(field({ label: "Imię i nazwisko" })).kind).toBe("fullName");
    expect(classifyField(field({ label: "Telefon komórkowy *", type: "text" })).kind).toBe("phone");
    expect(classifyField(field({ label: "Wymagania finansowe *" })).kind).toBe("salary");
    expect(classifyField(field({ label: "Kraj" })).kind).toBe("country");
    expect(classifyField(field({ label: "Miasto" })).kind).toBe("city");
  });
});

describe("classifyField by attributes", () => {
  it("trusts autocomplete tokens", () => {
    expect(classifyField(field({ autocomplete: "given-name" }))).toEqual({ kind: "firstName", confidence: "high" });
    expect(classifyField(field({ autocomplete: "section-apply family-name" }))).toEqual({
      kind: "lastName",
      confidence: "high",
    });
    expect(kindOf({ autocomplete: "postal-code" })).toBe("postalCode");
    expect(kindOf({ autocomplete: "address-level2" })).toBe("city");
    expect(kindOf({ autocomplete: "country-name" })).toBe("country");
  });

  it("recognizes a salary expectations textarea", () => {
    expect(classifyField(field({ tag: "textarea", type: "textarea", label: "Salary expectations" }))).toEqual({
      kind: "salary",
      confidence: "high",
    });
  });

  it("lets a first or last name label override a generic name autocomplete", () => {
    expect(classifyField(field({ autocomplete: "name", name: "name-2", label: "Surname *" }))).toEqual({
      kind: "lastName",
      confidence: "high",
    });
    expect(kindOf({ autocomplete: "name", name: "name-1", label: "Name *" })).toBe("fullName");
    expect(kindOf({ autocomplete: "name", label: "Ім'я та прізвище" })).toBe("fullName");
    expect(kindOf({ autocomplete: "name", label: "First name" })).toBe("firstName");
  });

  it("recognizes common name attributes", () => {
    expect(classifyField(field({ name: "email" }))).toEqual({ kind: "email", confidence: "high" });
    expect(kindOf({ name: "first_name" })).toBe("firstName");
    expect(kindOf({ name: "lastName" })).toBe("lastName");
    expect(kindOf({ id: "phoneNumber" })).toBe("phone");
    expect(kindOf({ name: "zip" })).toBe("postalCode");
    expect(kindOf({ name: "expected_salary" })).toBe("salary");
  });

  it("uses email and tel input types as signals", () => {
    expect(kindOf({ type: "email", name: "username" })).toBe("email");
    expect(kindOf({ type: "tel" })).toBe("phone");
  });

  it("does not treat a phone country code selector as the phone", () => {
    expect(kindOf({ name: "phone_country_code" })).toBe("other");
  });
});

describe("classifyField on the Binariks form", () => {
  it("reads the single name field as the full name", () => {
    expect(classifyField(field({ name: "name", nearText: "Full Name" }))).toEqual({
      kind: "fullName",
      confidence: "high",
    });
  });

  it("reads location and leaves technology unknown", () => {
    expect(classifyField(field({ name: "location", nearText: "Location" }))).toEqual({
      kind: "location",
      confidence: "high",
    });
    expect(kindOf({ name: "technology", nearText: "Technology" })).toBe("other");
  });

  it("reads the message textarea with a Cover Letter placeholder as the cover letter", () => {
    expect(classifyField(field({ tag: "textarea", type: "textarea", name: "message", placeholder: "Cover Letter" }))).toEqual({
      kind: "coverLetter",
      confidence: "high",
    });
  });

  it("treats the CV upload as the CV field", () => {
    expect(classifyField(field({ type: "file", label: "Attach your CV" }))).toEqual({ kind: "cv", confidence: "high" });
  });
});

describe("classifyField on the Zoho form", () => {
  it("reads opaque fields by the nearby label", () => {
    expect(classifyField(field({ name: "rec-form_36921000000003098", nearText: "First Name *" }))).toEqual({
      kind: "firstName",
      confidence: "high",
    });
    expect(kindOf({ name: "rec-form_36921000000003100", nearText: "Last Name *" })).toBe("lastName");
    expect(kindOf({ name: "rec-form_36921000000003102", nearText: "Email *" })).toBe("email");
  });

  it("only treats the Resume upload as the CV", () => {
    expect(kindOf({ type: "file", name: "rec-form_1", nearText: "Resume *" })).toBe("cv");
    expect(kindOf({ type: "file", name: "rec-form_2", nearText: "Autofill Application" })).toBe("other");
    expect(kindOf({ type: "file", name: "rec-form_3", nearText: "Others" })).toBe("other");
  });
});

describe("classifyField on the Djinni form", () => {
  it("reads the message textarea as the cover letter", () => {
    expect(kindOf({ tag: "textarea", type: "textarea", id: "message", name: "message", label: "Повідомлення" })).toBe(
      "coverLetter",
    );
  });

  it("leaves employer questions unknown", () => {
    expect(
      kindOf({
        tag: "textarea",
        type: "textarea",
        name: "answer_173486",
        id: "answer_173486",
        label: "Скільки років комерційного досвіду з React Native у вас є? Опишіть коротко проєкти та вашу роль",
        required: true,
      }),
    ).toBe("other");
  });

  it("leaves the report a problem textarea unknown", () => {
    expect(kindOf({ tag: "textarea", type: "textarea", name: "flag_msg", id: "id_flag_msg", label: "Повідомлення" })).toBe(
      "other",
    );
  });

  it("does not fill the saved resume select", () => {
    expect(kindOf({ tag: "select", type: "select-one", name: "cv_file_upload_id", label: "Резюме" })).toBe("other");
  });
});

describe("classifyField labels in English, Ukrainian and Russian", () => {
  it("recognizes Ukrainian labels", () => {
    expect(kindOf({ label: "Ім'я" })).toBe("firstName");
    expect(kindOf({ label: "Ім’я *" })).toBe("firstName");
    expect(kindOf({ label: "Прізвище" })).toBe("lastName");
    expect(kindOf({ label: "Ім'я та прізвище" })).toBe("fullName");
    expect(kindOf({ label: "Телефон" })).toBe("phone");
    expect(kindOf({ label: "Електронна пошта" })).toBe("email");
    expect(kindOf({ label: "Місто" })).toBe("city");
    expect(kindOf({ label: "Країна" })).toBe("country");
    expect(kindOf({ label: "Поштовий індекс" })).toBe("postalCode");
    expect(kindOf({ label: "Очікувана зарплата" })).toBe("salary");
    expect(kindOf({ tag: "textarea", type: "textarea", label: "Супровідний лист" })).toBe("coverLetter");
  });

  it("recognizes Russian labels", () => {
    expect(kindOf({ label: "Имя" })).toBe("firstName");
    expect(kindOf({ label: "Фамилия" })).toBe("lastName");
    expect(kindOf({ label: "Телефон" })).toBe("phone");
    expect(kindOf({ label: "Город" })).toBe("city");
    expect(kindOf({ tag: "textarea", type: "textarea", label: "Сопроводительное письмо" })).toBe("coverLetter");
  });

  it("recognizes English labels", () => {
    expect(kindOf({ label: "Phone number" })).toBe("phone");
    expect(kindOf({ label: "Email address" })).toBe("email");
    expect(kindOf({ label: "Street address" })).toBe("street");
    expect(kindOf({ ariaLabel: "City" })).toBe("city");
    expect(kindOf({ placeholder: "Your name" })).toBe("fullName");
  });

  it("reads a postal address as the street, not the email or the postal code", () => {
    expect(kindOf({ label: "Поштова адреса" })).toBe("street");
    expect(kindOf({ label: "Почтовый адрес" })).toBe("street");
    expect(kindOf({ label: "Postal address" })).toBe("street");
    expect(kindOf({ label: "Mailing address" })).toBe("street");
    expect(kindOf({ label: "Пошта" })).toBe("email");
  });

  it("marks a long label match as low confidence", () => {
    expect(
      classifyField(field({ label: "Please enter the city where you currently live and work" })),
    ).toEqual({ kind: "city", confidence: "low" });
  });

  it("does not guess from questions", () => {
    expect(kindOf({ label: "Which city would you like to relocate to?" })).toBe("other");
  });

  it("does not put a cover letter into a single line input", () => {
    expect(kindOf({ label: "Cover letter" })).toBe("other");
  });

  it("ignores checkboxes and radios", () => {
    expect(kindOf({ type: "checkbox", label: "Email me updates" })).toBe("other");
    expect(kindOf({ type: "radio", label: "Country" })).toBe("other");
  });
});

describe("isDeniedField", () => {
  it("denies passwords, hidden fields and buttons", () => {
    expect(isDeniedField(field({ type: "password", name: "password" }))).toBe(true);
    expect(isDeniedField(field({ type: "hidden", name: "email" }))).toBe(true);
    expect(isDeniedField(field({ type: "submit" }))).toBe(true);
    expect(isDeniedField(field({ type: "button" }))).toBe(true);
    expect(isDeniedField(field({ type: "image" }))).toBe(true);
  });

  it("denies payment, captcha and one time code fields", () => {
    expect(isDeniedField(field({ name: "card_number" }))).toBe(true);
    expect(isDeniedField(field({ autocomplete: "cc-number" }))).toBe(true);
    expect(isDeniedField(field({ name: "cvv" }))).toBe(true);
    expect(isDeniedField(field({ tag: "textarea", type: "textarea", name: "g-recaptcha-response" }))).toBe(true);
    expect(isDeniedField(field({ autocomplete: "one-time-code" }))).toBe(true);
    expect(isDeniedField(field({ name: "otp" }))).toBe(true);
  });

  it("denies search fields", () => {
    expect(isDeniedField(field({ name: "q" }))).toBe(true);
    expect(isDeniedField(field({ type: "search", name: "keywords" }))).toBe(true);
  });

  it("allows ordinary application fields", () => {
    expect(isDeniedField(field({ name: "email", type: "email" }))).toBe(false);
    expect(isDeniedField(field({ type: "file", label: "Resume" }))).toBe(false);
    expect(isDeniedField(field({ tag: "textarea", type: "textarea", name: "message" }))).toBe(false);
  });

  it("classifies denied fields as other", () => {
    expect(kindOf({ type: "password", label: "Email" })).toBe("other");
    expect(kindOf({ name: "card_number", label: "Phone" })).toBe("other");
    expect(kindOf({ type: "hidden", name: "email" })).toBe("other");
  });
});
