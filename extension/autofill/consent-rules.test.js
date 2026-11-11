import { describe, expect, it } from "vitest";
import { classifyConsent } from "./consent-rules.js";

function decide(text, required = false) {
  return classifyConsent({ text, required }).decision;
}

describe("classifyConsent ticks ordinary consents for this application", () => {
  it("ticks the Binariks privacy policy consent even when not required", () => {
    expect(classifyConsent({ text: "Yes, I have read and agree to Binariks's Privacy Policy", required: false })).toEqual({
      decision: "tick",
      reason: "standard",
    });
  });

  it("ticks a Ukrainian terms of use consent", () => {
    expect(decide("Я ознайомлений(а) і погоджуюсь з умовами використання")).toBe("tick");
  });

  it("ticks a Russian personal data consent", () => {
    expect(decide("Я согласен на обработку персональных данных")).toBe("tick");
  });

  it("ticks a confirmation that the data is true", () => {
    expect(decide("I confirm that the information provided is true and accurate")).toBe("tick");
  });

  it("ticks a short consent label without a verb", () => {
    expect(decide("Privacy Policy *", true)).toBe("tick");
  });
});

describe("classifyConsent warns about consents beyond this application", () => {
  it("ticks the Zoho current and future recruitment consent", () => {
    expect(
      classifyConsent({
        text: "Consent to the processing of personal data for purposes of current and future recruitment processes",
        required: false,
      }),
    ).toEqual({ decision: "tick", reason: "future_recruitment" });
  });

  it("ticks the Software Mansion recruitment consent whether it is required or optional", () => {
    const text =
      "Can we process your personal data for the purpose of recruitment process? * I confirm that I have got acquainted with the Privacy Policy. I allow Software Mansion to perform the following actions regarding my personal data, in order to conduct permanent recruitment of employees: storing my personal data for a period of 60 months.";
    expect(classifyConsent({ text, required: true })).toEqual({ decision: "tick", reason: "standard" });
    expect(classifyConsent({ text, required: false })).toEqual({ decision: "tick", reason: "future_recruitment" });
  });

  it("ticks a required short recruitment question without agreement words", () => {
    expect(
      classifyConsent({
        text: "Can we process your personal data for the purpose of recruitment process? *",
        required: true,
      }),
    ).toEqual({ decision: "tick", reason: "standard" });
  });

  it("ticks the required Polish information clause and the optional future recruitment consent", () => {
    expect(
      classifyConsent({
        text: "* Informujemy, że administratorem Twoich danych w procesie rekrutacji jest Axence Sp. z o.o. Sp.j. z siedzibą w Krakowie.",
        required: true,
      }),
    ).toEqual({ decision: "tick", reason: "standard" });
    expect(
      classifyConsent({
        text: "Wyrażam zgodę na przetwarzanie moich danych osobowych na potrzeby przyszłych działań rekrutacyjnych prowadzonych przez Axence.",
        required: false,
      }),
    ).toEqual({ decision: "tick", reason: "future_recruitment" });
  });

  it("marks a short accept all box separately and keeps a long terms consent as standard", () => {
    expect(classifyConsent({ text: "Akceptuję wszystkie zgody", required: false })).toEqual({
      decision: "warn",
      reason: "accept_all",
    });
    expect(decide("Accept all")).toBe("warn");
    expect(decide("I accept all terms and conditions and the privacy policy")).toBe("tick");
  });

  it("still warns about marketing inside a required recruitment consent", () => {
    expect(
      classifyConsent({
        text: "I agree to the processing of my personal data for recruitment and to receive the newsletter",
        required: true,
      }),
    ).toEqual({ decision: "warn", reason: "marketing" });
  });

  it("warns about newsletters", () => {
    expect(classifyConsent({ text: "Subscribe to our newsletter", required: false })).toEqual({
      decision: "warn",
      reason: "marketing",
    });
  });

  it("warns about sharing with third parties", () => {
    expect(classifyConsent({ text: "I agree to share my data with third parties", required: false })).toEqual({
      decision: "warn",
      reason: "third_parties",
    });
  });

  it("warns about saving the Djinni message as a template", () => {
    expect(classifyConsent({ text: "Зберегти повідомлення як шаблон", required: false })).toEqual({
      decision: "warn",
      reason: "template",
    });
  });

  it("warns about remember me", () => {
    expect(classifyConsent({ text: "Remember me", required: false })).toEqual({ decision: "warn", reason: "remember_me" });
  });

  it("warns about Ukrainian and Russian marketing and sharing consents and ticks a future vacancies one", () => {
    expect(decide("Погоджуюсь на розсилку новин компанії")).toBe("warn");
    expect(decide("Згоден на зберігання резюме в базі кандидатів для інших вакансій")).toBe("tick");
    expect(decide("Согласен на передачу данных третьим лицам")).toBe("warn");
  });

  it("warns about promotional news bundled with the privacy policy", () => {
    expect(
      classifyConsent({ text: "I have read the Privacy Policy and agree to receive news and updates from Acme", required: false }),
    ).toEqual({ decision: "warn", reason: "marketing" });
    expect(decide("I agree to the Privacy Policy and to job alerts")).toBe("warn");
    expect(decide("I accept the terms and want to receive special offers")).toBe("warn");
    expect(decide("I agree to the privacy policy and to emails about events")).toBe("warn");
    expect(decide("Погоджуюсь з політикою конфіденційності та отримувати оновлення й акції")).toBe("warn");
    expect(decide("Согласен с политикой конфиденциальности и на получение обновлений")).toBe("warn");
  });

  it("warns about sharing with other companies of the group", () => {
    expect(
      classifyConsent({ text: "I agree that my personal data may be shared with other companies of the Acme group", required: false }),
    ).toEqual({ decision: "warn", reason: "third_parties" });
    expect(decide("I consent to processing of my personal data by Acme group companies")).toBe("warn");
    expect(decide("Погоджуюсь на передачу персональних даних іншим компаніям групи")).toBe("warn");
  });

  it("warns about anything unclear instead of ticking it", () => {
    expect(decide("I would like to be considered for the role")).toBe("warn");
    expect(decide("I agree to the processing of biometric data")).toBe("warn");
  });

  it("warns when a long policy text has no agreement", () => {
    expect(
      decide(
        "Our privacy policy describes how the company collects personal data, keeps it secure and deletes it on request.",
      ),
    ).toBe("warn");
  });
});

describe("classifyConsent skips non consents", () => {
  it("skips the Zoho information clause without a warning", () => {
    expect(
      classifyConsent({
        text: "Information Clause In accordance with art. 13 of the GDPR the Administrator inform you that your personal data will be processed",
        required: false,
      }),
    ).toEqual({ decision: "skip", reason: "informational" });
  });

  it("ticks a required information clause because the form will not send without it", () => {
    expect(
      classifyConsent({
        text: "Information Clause In accordance with art. 13 section 1 and item 2 of GDPR, Administrator inform you that the Administrator of your personal data is Madiff",
        required: true,
      }),
    ).toEqual({ decision: "tick", reason: "acknowledgement" });
  });

  it("skips a Ukrainian information clause that only mentions withdrawing consent", () => {
    expect(
      classifyConsent({
        text: "Інформаційне положення. Обробка персональних даних здійснюється для цього відбору, ви можете відкликати згоду",
        required: false,
      }),
    ).toEqual({ decision: "skip", reason: "informational" });
  });

  it("still ticks a first person Ukrainian consent", () => {
    expect(decide("Надаю згоду на обробку персональних даних")).toBe("tick");
    expect(decide("Згоден з політикою конфіденційності")).toBe("tick");
  });

  it("skips an empty text", () => {
    expect(classifyConsent({ text: "", required: false })).toEqual({ decision: "skip", reason: "empty" });
    expect(classifyConsent({ text: "   ", required: true }).decision).toBe("skip");
  });
});
