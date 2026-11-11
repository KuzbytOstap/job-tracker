// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, diagnose, fill, focusNextPending, highlightSubmit, scan, showNotice } from "./content.js";

const ZOHO = `
  <div class="job-header">
    <h1>Senior Frontend Engineer</h1>
    <p>MADIFF is hiring a senior frontend engineer for a remote product team.</p>
  </div>
  <div class="rec-form">
    <div class="section">
      <div class="section-title">Basic Info</div>
      <div class="row"><div class="lbl"><span>First Name</span><span class="req">*</span></div><div class="fld"><input type="text" name="rec-form_36921000000003098"></div></div>
      <div class="row"><div class="lbl"><span>Last Name</span><span class="req">*</span></div><div class="fld"><input type="text" name="rec-form_36921000000003100"></div></div>
      <div class="row"><div class="lbl"><span>Email</span><span class="req">*</span></div><div class="fld"><input type="text" name="rec-form_36921000000003102"></div></div>
      <div class="row">
        <div class="lbl"><span>Mobile</span></div>
        <div class="fld"><div class="phone">
          <select name="rec-form_country_code"><option value="+380" selected>Ukraine</option><option value="+48">Poland</option></select>
          <span class="code">(+380)</span>
          <input type="text" name="rec-form_36921000000003104">
        </div></div>
      </div>
    </div>
    <div class="section">
      <div class="section-title">Address Information</div>
      <div class="row"><div class="lbl"><span>City</span></div><div class="fld"><input type="text" name="rec-form_36921000000003110"></div></div>
    </div>
    <div class="section">
      <div class="section-title">Attachment Information</div>
      <div class="row"><div class="lbl"><span>Autofill Application</span></div><div class="fld"><input type="file" name="rec-form_autofill"></div></div>
      <div class="row"><div class="lbl"><span>Resume</span><span class="req">*</span></div><div class="fld"><input type="file" name="rec-form_resume"></div></div>
      <div class="row"><div class="lbl"><span>Others</span></div><div class="fld"><input type="file" name="rec-form_others"></div></div>
    </div>
    <div class="section">
      <div class="row consent">
        <input type="checkbox" name="rec-form_consent">
        <div class="consent-text">Consent to the processing of personal data for purposes of current and future recruitment processes</div>
      </div>
      <div class="row consent">
        <input type="checkbox" name="rec-form_clause">
        <div class="consent-text"><strong>Information Clause</strong> In accordance with art. 13 of the GDPR, the Administrator inform you that your personal data will be processed for recruitment.</div>
      </div>
    </div>
    <div class="actions"><button type="submit">Submit Application</button></div>
  </div>
`;

const DJINNI = `
  <h1>Senior React Native Developer</h1>
  <form id="apply_form" method="post" action="/jobs/123-senior-react-native/apply">
    <input type="hidden" name="csrfmiddlewaretoken" value="token">
    <div class="form-group">
      <label for="answer_173486">Скільки років комерційного досвіду з React Native у вас є?</label>
      <textarea id="answer_173486" name="answer_173486" required></textarea>
    </div>
    <div class="form-group">
      <label for="answer_173487">Чи готові ви виконати тестове завдання?</label>
      <textarea id="answer_173487" name="answer_173487" required></textarea>
    </div>
    <div class="form-group">
      <label for="answer_173488">Коли ви можете почати?</label>
      <textarea id="answer_173488" name="answer_173488" required></textarea>
    </div>
    <div class="form-group">
      <label for="message">Повідомлення</label>
      <textarea id="message" name="message"></textarea>
    </div>
    <div class="form-check">
      <input type="checkbox" id="save_msg_template" name="save_msg_template">
      <label for="save_msg_template">Зберегти повідомлення як шаблон</label>
    </div>
    <div class="form-group">
      <label for="cv_file_upload_id">Резюме</label>
      <select id="cv_file_upload_id" name="cv_file_upload_id">
        <option value="11" selected>CV_Ostap.pdf</option>
        <option value="12">CV_old.pdf</option>
      </select>
    </div>
    <div class="form-group">
      <label for="salary_changed">Зарплатні очікування</label>
      <input type="number" id="salary_changed" name="salary_changed" value="3000">
    </div>
    <button type="submit" class="btn btn-primary">Надіслати відгук</button>
  </form>
  <form id="flag_form" method="post" action="/jobs/123-senior-react-native/flag">
    <label for="flag_msg">Повідомити про проблему</label>
    <textarea id="flag_msg" name="flag_msg"></textarea>
    <button type="submit">Надіслати</button>
  </form>
`;

const QUESTION_STEP = `
  <main>
    <h1>Дайте відповіді на ці запитання роботодавця</h1>
    <div class="questions">
      <fieldset>
        <legend>Do you speak English fluently? *</legend>
        <label><input type="radio" name="q1" value="yes"> Yes</label>
        <label><input type="radio" name="q1" value="no"> No</label>
      </fieldset>
      <fieldset>
        <legend>Will you require visa sponsorship now or in the future? *</legend>
        <label><input type="radio" name="q2" value="yes"> Yes</label>
        <label><input type="radio" name="q2" value="no"> No</label>
      </fieldset>
    </div>
    <button type="button">Продовжити</button>
  </main>
`;

const LANGUAGE_CHECKBOXES = `
  <form>
    <label for="first">Imię *</label><input id="first" type="text" name="first">
    <label for="last">Nazwisko *</label><input id="last" type="text" name="last">
    <div class="question">
      <p>Twoja znajomość j. polskiego. *</p>
      <div class="options">
        <label><input type="checkbox" name="pl" value="1"> A1</label>
        <label><input type="checkbox" name="pl" value="2"> A2</label>
        <label><input type="checkbox" name="pl" value="3"> B1</label>
        <label><input type="checkbox" name="pl" value="7"> ojczysty</label>
      </div>
    </div>
    <label><input type="checkbox" name="consent"> * Informujemy, że administratorem Twoich danych w procesie rekrutacji jest Axence Sp. z o.o.</label>
    <button type="submit">Send</button>
  </form>
`;

const TRAFFIT_QUESTIONS = `
  <form>
    <fieldset>
      <legend>Dodatkowe pytania</legend>
      <div class="form-group question">
        <label class="required">Twoja znajomość j. polskiego.</label> <span class="required-star">*</span>
        <div id="pl-levels">
          <div class="custom-control"><input type="checkbox" id="pl0" name="props[1903][]" value="a0"><label for="pl0">A1</label></div>
          <div class="custom-control"><input type="checkbox" id="pl1" name="props[1903][]" value="a1"><label for="pl1">A2</label></div>
          <div class="custom-control"><input type="checkbox" id="pl2" name="props[1903][]" value="ojczysty0"><label for="pl2">ojczysty</label></div>
        </div>
      </div>
      <div class="form-group question">
        <label class="required">Twoja znajomość j. angielskiego</label> <span class="required-star">*</span>
        <select class="selectized" name="props[1904][]" multiple style="display: none"></select>
        <div class="selectize-control multi">
          <div class="selectize-input items"><input type="text" placeholder="Kliknij, aby rozwinąć listę."></div>
          <div class="selectize-dropdown"><div class="selectize-dropdown-content">
            <div class="option" data-selectable data-value="b1">B2</div>
            <div class="option" data-selectable data-value="c0">C1</div>
          </div></div>
        </div>
      </div>
      <label for="portfolio">Link do portoflio</label><input id="portfolio" type="text">
    </fieldset>
    <button type="submit">Wyślij</button>
  </form>
`;

const DOU = `
  <header>
    <form action="/search/" class="search"><input type="text" name="q" placeholder="пошук"><button type="submit">Знайти</button></form>
  </header>
  <div class="login-popup">
    <form action="/login/" method="post">
      <input type="email" name="username" placeholder="Пошта">
      <input type="password" name="password" placeholder="Пароль">
      <button type="submit">Увійти</button>
    </form>
  </div>
  <div class="b-vacancy">
    <h1>Frontend Developer</h1>
    <div class="text">Шукаємо Frontend розробника. Вимоги: React, TypeScript. Пропонуємо віддалену роботу.</div>
    <div class="reply"><a class="replied-external" target="_blank" href="https://dou.ua/goto/vacancy/?id=1">Відгукнутися на вакансію</a></div>
  </div>
`;

const BINARIKS = `
  <nav><a href="/careers">Careers</a></nav>
  <h1>Middle Frontend Developer</h1>
  <button type="button" class="share">Share vacancy</button>
  <form class="career-form">
    <h2>Apply for this position</h2>
    <div class="field"><input type="text" name="name" required><label>Full Name</label></div>
    <div class="field"><input type="email" name="email" required><label>Email</label></div>
    <div class="field"><input type="tel" name="phone"><label>Phone</label></div>
    <div class="field"><input type="text" name="location"><label>Location</label></div>
    <div class="field"><input type="text" name="technology"><label>Technology</label></div>
    <div class="field"><textarea name="message" placeholder="Cover Letter"></textarea></div>
    <label class="upload"><input type="file" name="cv" accept=".pdf,.doc,.docx" style="display:none"><span>Attach your CV</span></label>
    <label class="checkbox"><input type="checkbox" name="privacy"><span>Yes, I have read and agree to Binariks's Privacy Policy</span></label>
    <button type="submit">Submit</button>
  </form>
  <footer>
    <form class="subscribe"><input type="email" name="subscribe_email" placeholder="Your email"><button type="submit">Subscribe</button></form>
  </footer>
`;

const WIZARD = `
  <form id="wizard">
    <div class="steps">Step 1 of 3</div>
    <label for="first">First name</label><input id="first" name="first_name" autocomplete="given-name">
    <label for="last">Last name</label><input id="last" name="last_name">
    <label for="mail">Email</label><input id="mail" type="email" name="email">
    <button type="button">Next</button>
  </form>
`;

const NEXT_WITHOUT_STEPS = `
  <form>
    <label for="mail">Email</label><input id="mail" type="email" name="email">
    <label for="letter">Cover letter</label><textarea id="letter" name="cover_letter"></textarea>
    <button type="submit">Next</button>
  </form>
`;

const SELECT_FORM = `
  <form>
    <label for="country">Country</label>
    <select id="country" name="country">
      <option value="">Select country</option>
      <option value="pl">Poland</option>
      <option value="ua">Ukraine</option>
    </select>
    <label for="letter">Cover letter</label><textarea id="letter" name="cover_letter"></textarea>
    <button type="submit">Send application</button>
  </form>
`;

const APPLY_INSIDE_FORM = `
  <form class="quick-apply">
    <label for="quick-mail">Email</label><input id="quick-mail" type="email" name="quick_email">
    <button type="submit">Apply</button>
  </form>
`;

const FORMLESS_SIGN_IN = `
  <main>
    <div class="vacancy"><h1>Frontend Developer</h1><button type="button">Apply now</button></div>
    <div class="auth">
      <div class="row"><label for="auth-mail">Email</label><input id="auth-mail" type="email" name="email"></div>
      <div class="row"><label for="auth-pass">Password</label><input id="auth-pass" type="password" name="password"></div>
      <button type="button">Sign in and apply</button>
    </div>
  </main>
`;

const FORMLESS_QUICK_APPLY = `
  <div class="vacancy"><h1>Frontend Developer</h1></div>
  <div class="quick"><input type="email" name="email" placeholder="Email"><button type="button">Відгукнутися</button></div>
`;

const NEXT_ELSEWHERE = `
  <header><form class="login"><input type="email" name="login_email" placeholder="Email"><button type="submit">Continue</button></form></header>
  <a href="/jobs/2">Next vacancy</a>
  ${WIZARD}
`;

const STEPS_OUTSIDE_FORM = `
  <div class="vacancy"><p>Hiring process: Step 1 of 3 HR call</p></div>
  <form>
    <label for="s-first">First name</label><input id="s-first" name="first_name">
    <label for="s-mail">Email</label><input id="s-mail" type="email" name="email">
    <button type="submit">Continue</button>
  </form>
`;

const NEWSLETTER_AND_CONTACT = `
  <main>
    <h1>Frontend Developer</h1>
    <p>We are hiring a frontend developer for our product team.</p>
    <button type="button">I'm interested</button>
    <form class="contact"><h2>Get in touch</h2><input name="name" placeholder="Name"><input type="email" name="email" placeholder="Email"><textarea name="message" placeholder="Message"></textarea><button type="submit">Send</button></form>
  </main>
  <footer>
    <form><input name="name" placeholder="Your name"><input type="email" name="email" placeholder="Email"><button type="submit">Subscribe</button></form>
  </footer>
`;

const PHONE_WITH_CODE = `
  <form>
    <label for="p-first">First name</label><input id="p-first" name="first_name">
    <label for="p-mail">Email</label><input id="p-mail" type="email" name="email">
    <label for="phone">Phone</label>
    <div class="phone"><select name="country_code"><option value="+380">Ukraine</option></select><span>(+380)</span><input id="phone" type="tel" name="phone"></div>
  </form>
`;

function render(html) {
  document.body.innerHTML = html;
}

function $(selector) {
  return document.querySelector(selector);
}

function byKind(result, kind) {
  return result.fields.filter((field) => field.kind === kind);
}

function byLabel(result, text) {
  return result.fields.find((field) => field.label.startsWith(text));
}

function buttonByText(result, text) {
  return result.buttons.find((button) => button.text === text);
}

function elementByText(selector, text) {
  return [...document.querySelectorAll(selector)].find((el) => el.textContent.trim() === text);
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("content script module", () => {
  it("loads without a chrome global", () => {
    expect(typeof globalThis.chrome).toBe("undefined");
    expect(typeof scan).toBe("function");
  });
});

describe("scan on real form shapes", () => {
  it("Zoho: reads labels from neighbouring containers and offers nothing to press", () => {
    render(ZOHO);
    const result = scan(document, window);

    expect(result.hasApplicationForm).toBe(true);
    expect(result.hasStepEvidence).toBe(false);
    expect(byLabel(result, "First Name")).toMatchObject({ kind: "firstName", confidence: "high", required: true, filled: false });
    expect(byLabel(result, "Last Name")).toMatchObject({ kind: "lastName", confidence: "high", required: true });
    expect(byLabel(result, "Email")).toMatchObject({ kind: "email", confidence: "high", required: true });
    expect(byKind(result, "phone")).toEqual([expect.objectContaining({ label: "Mobile (+380)" })]);

    const cvFields = byKind(result, "cv");
    expect(cvFields).toHaveLength(1);
    expect(cvFields[0]).toMatchObject({ label: "Resume *", required: true, type: "file" });

    const decisions = result.consents.map((consent) => consent.decision).sort();
    expect(decisions).toEqual(["skip", "warn"]);
    expect(result.consents.find((consent) => consent.decision === "warn").text).toContain("current and future");

    expect(result.submit).toMatchObject({ text: "Submit Application" });
    expect(result.buttons.filter((button) => button.kind === "open" || button.kind === "next")).toEqual([]);
    expect(result.externalApply).toBeNull();
  });

  it("Djinni: only the message is a letter, the report form and the saved CV stay untouched", () => {
    render(DJINNI);
    const result = scan(document, window);

    expect(result.hasApplicationForm).toBe(true);
    expect(byKind(result, "coverLetter")).toEqual([expect.objectContaining({ label: "Повідомлення", filled: false })]);

    const answers = result.fields.filter((field) => field.type === "textarea" && field.kind !== "coverLetter");
    expect(answers).toHaveLength(3);
    for (const answer of answers) expect(answer).toMatchObject({ kind: "other", required: true });

    expect(result.fields.some((field) => field.label.includes("Повідомити про проблему"))).toBe(false);
    expect(result.consents).toEqual([expect.objectContaining({ decision: "warn", checked: false })]);

    const resume = byLabel(result, "Резюме");
    expect(resume).toMatchObject({ kind: "other", filled: true });
    expect(byKind(result, "cv")).toEqual([]);

    const outcome = fill(document, window, { fields: [{ id: resume.id, value: "CV_old.pdf" }], ticks: [], files: [] });
    expect(outcome).toEqual({ filled: [], failed: [{ id: resume.id, reason: "not_empty" }] });
    expect($("#cv_file_upload_id").value).toBe("11");

    expect(result.submit).toMatchObject({ text: "Надіслати відгук" });
  });

  it("DOU: sees no application form and points to the external apply link", () => {
    render(DOU);
    const result = scan(document, window);

    expect(result).toMatchObject({ hasApplicationForm: false, fields: [], consents: [], submit: null });
    expect(result.externalApply).toEqual({
      text: "Відгукнутися на вакансію",
      href: "https://dou.ua/goto/vacancy/?id=1",
    });
    expect(buttonByText(result, "Відгукнутися на вакансію").kind).toBe("open");
  });

  it("Binariks: recognises contacts, leaves Technology alone and ticks the privacy consent", () => {
    render(BINARIKS);
    const result = scan(document, window);

    expect(result.hasApplicationForm).toBe(true);
    for (const kind of ["fullName", "email", "phone", "location"]) {
      expect(byKind(result, kind), kind).toEqual([expect.objectContaining({ confidence: "high" })]);
    }
    expect(byLabel(result, "Full Name").kind).toBe("fullName");
    expect(byLabel(result, "Technology").kind).toBe("other");
    expect(byKind(result, "coverLetter")).toHaveLength(1);
    expect(byKind(result, "cv")).toEqual([expect.objectContaining({ label: "Attach your CV" })]);
    expect(result.consents).toEqual([expect.objectContaining({ decision: "tick", checked: false })]);
    expect(result.submit).toMatchObject({ text: "Submit" });
    expect(buttonByText(result, "Share vacancy").kind).toBe("other");
  });

  it("never fills newsletter or contact forms and still offers the open button", () => {
    render(NEWSLETTER_AND_CONTACT);
    const result = scan(document, window);
    expect(result).toMatchObject({ hasApplicationForm: false, fields: [], consents: [], submit: null });
    expect(buttonByText(result, "I'm interested").kind).toBe("open");
  });

  it("keeps the nearby country code of a labelled phone field", () => {
    render(PHONE_WITH_CODE);
    const result = scan(document, window);
    const phone = byKind(result, "phone")[0];
    expect(phone.label).toBe("Phone");
    expect(phone.nearText).toContain("(+380)");
  });

  it("treats a phone field holding only a dial code as empty and replaces it", () => {
    render(BINARIKS);
    $('[name="phone"]').value = "+48";
    const result = scan(document, window);
    const phone = byKind(result, "phone")[0];
    expect(phone.filled).toBe(false);

    const outcome = fill(document, window, { fields: [{ id: phone.id, value: "+380 96 684 0451" }], ticks: [], files: [] });
    expect(outcome.filled).toEqual([phone.id]);
    expect($('[name="phone"]').value).toBe("+380 96 684 0451");
  });

  it("does not put field values into the scan", () => {
    render(BINARIKS);
    $('[name="location"]').value = "Secret Street 1";
    const result = scan(document, window);
    expect(JSON.stringify({ ...result, pageText: "" })).not.toContain("Secret Street 1");
    expect(byKind(result, "location")[0].filled).toBe(true);
  });
});

describe("employer questions", () => {
  const QUESTIONS = `
    <form>
      <label>Full name <input name="name"></label>
      <label>Email <input type="email" name="email"></label>
      <fieldset>
        <legend>Level of spoken English</legend>
        <label><input type="radio" name="english" value="b2"> B2</label>
        <label><input type="radio" name="english" value="c1"> C1</label>
      </fieldset>
      <label>When can you start? <textarea name="start" maxlength="100"></textarea></label>
      <button type="submit">Send</button>
    </form>
  `;

  it("passes choice options and length limits of unrecognized questions", () => {
    render(QUESTIONS);
    const result = scan(document, window);
    expect(result.fields.find((field) => field.type === "radio")).toMatchObject({
      kind: "other",
      label: "Level of spoken English",
      options: ["B2", "C1"],
    });
    expect(result.fields.find((field) => field.type === "textarea")).toMatchObject({ kind: "other", maxLength: 100 });
  });

  it("fills AI answers and outlines them with a hint", () => {
    render(QUESTIONS);
    const result = scan(document, window);
    const radio = result.fields.find((field) => field.type === "radio");
    const start = result.fields.find((field) => field.type === "textarea");

    const outcome = fill(document, window, {
      fields: [
        { id: radio.id, value: "C1", ai: true, hint: "Check it" },
        { id: start.id, value: "In two weeks", ai: true, hint: "Check it" },
      ],
      ticks: [],
      files: [],
    });

    expect(outcome).toEqual({ filled: [radio.id, start.id], failed: [] });
    expect($('[value="c1"]').checked).toBe(true);
    expect($("fieldset").style.outline).toContain("dashed");
    expect($("fieldset").title).toBe("Check it");
    expect($('[name="start"]').value).toBe("In two weeks");
    expect($('[name="start"]').title).toBe("Check it");
  });

  it("does not outline fields filled from the profile", () => {
    render(QUESTIONS);
    const result = scan(document, window);
    const email = byKind(result, "email")[0];
    fill(document, window, { fields: [{ id: email.id, value: "ostap@example.com" }], ticks: [], files: [] });
    expect($('[name="email"]').style.outline).toBe("");
  });
});

describe("fill", () => {
  it("writes through the native setter, fires input and change, and keeps typed values", () => {
    render(BINARIKS);
    const nameInput = $('[name="name"]');
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const instanceSetter = vi.fn((value) => native.set.call(nameInput, value));
    Object.defineProperty(nameInput, "value", {
      configurable: true,
      get() {
        return native.get.call(this);
      },
      set: instanceSetter,
    });
    const events = [];
    nameInput.addEventListener("input", () => events.push("input"));
    nameInput.addEventListener("change", () => events.push("change"));
    $('[name="location"]').value = "Lviv";

    const result = scan(document, window);
    const idOf = (kind) => byKind(result, kind)[0].id;
    const outcome = fill(document, window, {
      fields: [
        { id: idOf("fullName"), value: "Ostap Test" },
        { id: idOf("email"), value: "ostap@example.com" },
        { id: idOf("location"), value: "Kyiv, Ukraine" },
      ],
      ticks: [],
      files: [],
    });

    expect(outcome.filled).toEqual([idOf("fullName"), idOf("email")]);
    expect(outcome.failed).toEqual([{ id: idOf("location"), reason: "not_empty" }]);
    expect(nameInput.value).toBe("Ostap Test");
    expect(instanceSetter).not.toHaveBeenCalled();
    expect(events).toEqual(["input", "change"]);
    expect($('[name="email"]').value).toBe("ostap@example.com");
    expect($('[name="location"]').value).toBe("Lviv");
  });

  it("ticks an ordinary consent and refuses consents beyond the application", () => {
    render(BINARIKS);
    const binariks = scan(document, window);
    const privacy = binariks.consents[0];
    expect(fill(document, window, { fields: [], ticks: [privacy.id], files: [] })).toEqual({
      filled: [privacy.id],
      failed: [],
    });
    expect($('[name="privacy"]').checked).toBe(true);

    render(ZOHO);
    const zoho = scan(document, window);
    const ids = zoho.consents.map((consent) => consent.id);
    expect(fill(document, window, { fields: [], ticks: ids, files: [] })).toEqual({
      filled: [],
      failed: ids.map((id) => ({ id, reason: "not_allowed" })),
    });
    expect($('[name="rec-form_consent"]').checked).toBe(false);
    expect($('[name="rec-form_clause"]').checked).toBe(false);
  });

  it("picks a select option by its label", () => {
    render(SELECT_FORM);
    const changes = vi.fn();
    $("#country").addEventListener("change", changes);
    const result = scan(document, window);
    const country = byLabel(result, "Country");
    expect(country.filled).toBe(false);

    expect(fill(document, window, { fields: [{ id: country.id, value: "Atlantis" }], ticks: [], files: [] })).toEqual({
      filled: [],
      failed: [{ id: country.id, reason: "no_option" }],
    });
    expect(fill(document, window, { fields: [{ id: country.id, value: "Ukraine" }], ticks: [], files: [] })).toEqual({
      filled: [country.id],
      failed: [],
    });
    expect($("#country").value).toBe("ua");
    expect(changes).toHaveBeenCalledTimes(1);
  });

  it("attaches the CV through DataTransfer only to the CV field", () => {
    render(ZOHO);
    const resumeInput = $('[name="rec-form_resume"]');
    const autofillInput = $('[name="rec-form_autofill"]');
    let assigned = [];
    Object.defineProperty(resumeInput, "files", {
      configurable: true,
      get: () => assigned,
      set: (value) => {
        assigned = value;
      },
    });
    class FakeDataTransfer {
      constructor() {
        const files = [];
        this.files = files;
        this.items = { add: (file) => files.push(file) };
      }
    }
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    const changes = vi.fn();
    resumeInput.addEventListener("change", changes);

    const result = scan(document, window);
    const resume = byKind(result, "cv")[0];
    const autofill = result.fields.find((field) => field.label === "Autofill Application");
    const base64 = btoa("%PDF-1.4 test");
    const outcome = fill(document, window, {
      fields: [],
      ticks: [],
      files: [
        { id: resume.id, name: "cv.pdf", mime: "application/pdf", base64 },
        { id: autofill.id, name: "cv.pdf", mime: "application/pdf", base64 },
      ],
    });
    vi.unstubAllGlobals();

    expect(outcome).toEqual({ filled: [resume.id], failed: [{ id: autofill.id, reason: "not_allowed" }] });
    expect(resumeInput.files).toHaveLength(1);
    expect(resumeInput.files[0].name).toBe("cv.pdf");
    expect(resumeInput.files[0].type).toBe("application/pdf");
    expect(changes).toHaveBeenCalledTimes(1);
    expect(autofillInput.files).toHaveLength(0);
  });

  it("counts the CV as attached when the site takes the file and clears its input", () => {
    render(`
      <form>
        <div>
          <div><input type="file" name="file" id="file"></div>
          <p>Plik z CV</p>
          <label for="file"><div>Dodaj plik</div></label>
        </div>
        <button type="submit">Wyślij</button>
      </form>`);
    const input = $('[name="file"]');
    let assigned = [];
    Object.defineProperty(input, "files", {
      configurable: true,
      get: () => assigned,
      set: (value) => {
        assigned = value;
      },
    });
    input.addEventListener("change", () => {
      assigned = [];
    });
    class FakeDataTransfer {
      constructor() {
        const files = [];
        this.files = files;
        this.items = { add: (file) => files.push(file) };
      }
    }
    vi.stubGlobal("DataTransfer", FakeDataTransfer);

    const cv = byKind(scan(document, window), "cv")[0];
    const outcome = fill(document, window, {
      fields: [],
      ticks: [],
      files: [{ id: cv.id, name: "cv.pdf", mime: "application/pdf", base64: btoa("%PDF-1.4 test") }],
    });
    vi.unstubAllGlobals();

    expect(outcome).toEqual({ filled: [cv.id], failed: [] });
    expect(byKind(scan(document, window), "cv")[0].filled).toBe(true);
  });

  it("reports ids it does not know", () => {
    render(BINARIKS);
    scan(document, window);
    expect(fill(document, window, { fields: [{ id: "jt-missing", value: "x" }], ticks: [], files: [] })).toEqual({
      filled: [],
      failed: [{ id: "jt-missing", reason: "unknown_id" }],
    });
  });
});

describe("click", () => {
  it("presses a next button on a multi step form", () => {
    render(WIZARD);
    const result = scan(document, window);
    expect(result.hasStepEvidence).toBe(true);
    const next = buttonByText(result, "Next");
    expect(next.kind).toBe("next");
    const spy = vi.spyOn(elementByText("button", "Next"), "click");
    expect(click(document, next.id)).toEqual({ clicked: true, reason: null });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("presses the open link when the page has no application form", () => {
    render(DOU);
    const result = scan(document, window);
    const open = buttonByText(result, "Відгукнутися на вакансію");
    const spy = vi.spyOn(elementByText("a", "Відгукнутися на вакансію"), "click").mockImplementation(() => {});
    expect(click(document, open.id)).toEqual({ clicked: true, reason: null });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("refuses submit and other buttons even when their id is passed explicitly", () => {
    render(BINARIKS);
    const result = scan(document, window);
    const submitSpy = vi.spyOn(elementByText("button", "Submit"), "click");
    const shareSpy = vi.spyOn(elementByText("button", "Share vacancy"), "click");

    expect(click(document, result.submit.id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(click(document, buttonByText(result, "Share vacancy").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(click(document, result.fields[0].id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(click(document, "jt-missing")).toEqual({ clicked: false, reason: "unknown_id" });
    expect(submitSpy).not.toHaveBeenCalled();
    expect(shareSpy).not.toHaveBeenCalled();
  });

  it("treats a submit typed Next without step evidence as the final submit", () => {
    render(NEXT_WITHOUT_STEPS);
    const result = scan(document, window);
    const next = buttonByText(result, "Next");
    expect(next.kind).toBe("submit");
    const spy = vi.spyOn(elementByText("button", "Next"), "click");
    expect(click(document, next.id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("never treats an apply button next to formless sign in fields as an open button", () => {
    render(FORMLESS_SIGN_IN);
    const result = scan(document, window);
    expect(result.hasApplicationForm).toBe(false);
    expect(result.buttons.filter((button) => button.kind === "open")).toEqual([]);

    const signInSpy = vi.spyOn(elementByText("button", "Sign in and apply"), "click");
    const applySpy = vi.spyOn(elementByText("button", "Apply now"), "click");
    expect(click(document, buttonByText(result, "Sign in and apply").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(click(document, buttonByText(result, "Apply now").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(signInSpy).not.toHaveBeenCalled();
    expect(applySpy).not.toHaveBeenCalled();
  });

  it("never presses a formless quick apply button with a single email field", () => {
    render(FORMLESS_QUICK_APPLY);
    const result = scan(document, window);
    const apply = buttonByText(result, "Відгукнутися");
    expect(apply.kind).toBe("submit");
    const spy = vi.spyOn(elementByText("button", "Відгукнутися"), "click");
    expect(click(document, apply.id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("only offers next buttons that belong to the application form", () => {
    render(NEXT_ELSEWHERE);
    const result = scan(document, window);
    expect(result.hasStepEvidence).toBe(true);
    expect(result.buttons.filter((button) => button.kind === "next").map((button) => button.text)).toEqual(["Next"]);
    expect(buttonByText(result, "Continue").kind).toBe("submit");
    expect(buttonByText(result, "Next vacancy")).toBeUndefined();

    const spy = vi.spyOn(elementByText("button", "Continue"), "click");
    expect(click(document, buttonByText(result, "Continue").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("ignores step text outside the application form", () => {
    render(STEPS_OUTSIDE_FORM);
    const result = scan(document, window);
    expect(result.hasApplicationForm).toBe(true);
    expect(result.hasStepEvidence).toBe(false);
    const next = buttonByText(result, "Continue");
    expect(next.kind).toBe("submit");
    const spy = vi.spyOn(elementByText("button", "Continue"), "click");
    expect(click(document, next.id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("checks the page again at click time", () => {
    render(WIZARD);
    const result = scan(document, window);
    $(".steps").remove();
    const spy = vi.spyOn(elementByText("button", "Next"), "click");
    expect(click(document, buttonByText(result, "Next").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("click with a classifier that allows everything", () => {
  afterEach(() => {
    vi.doUnmock("./button-classifier.js");
    vi.resetModules();
  });

  it("still refuses final submit buttons on its own", async () => {
    vi.resetModules();
    vi.doMock("./button-classifier.js", () => ({ classifyButton: () => "next", isClickable: () => true, isProgressAction: () => false }));
    const content = await import("./content.js");
    render(BINARIKS + APPLY_INSIDE_FORM);
    $(".career-form").prepend($(".share"));
    const result = content.scan(document, window);
    const submitSpy = vi.spyOn(elementByText("button", "Submit"), "click");
    const applySpy = vi.spyOn(elementByText("button", "Apply"), "click");
    const shareSpy = vi.spyOn(elementByText("button", "Share vacancy"), "click");

    expect(content.click(document, buttonByText(result, "Submit").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(content.click(document, buttonByText(result, "Apply").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(content.click(document, buttonByText(result, "Share vacancy").id)).toEqual({ clicked: true, reason: null });
    expect(submitSpy).not.toHaveBeenCalled();
    expect(applySpy).not.toHaveBeenCalled();
    expect(shareSpy).toHaveBeenCalledTimes(1);
  });

  it("refuses next buttons outside the application form and open buttons next to form controls", async () => {
    vi.resetModules();
    vi.doMock("./button-classifier.js", () => ({ classifyButton: () => "next", isClickable: () => true, isProgressAction: () => false }));
    const content = await import("./content.js");
    render(BINARIKS);
    const result = content.scan(document, window);
    const shareSpy = vi.spyOn(elementByText("button", "Share vacancy"), "click");
    expect(content.click(document, buttonByText(result, "Share vacancy").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(shareSpy).not.toHaveBeenCalled();

    vi.resetModules();
    vi.doMock("./button-classifier.js", () => ({ classifyButton: () => "open", isClickable: () => true, isProgressAction: () => false }));
    const openContent = await import("./content.js");
    render(FORMLESS_SIGN_IN);
    const formless = openContent.scan(document, window);
    const applySpy = vi.spyOn(elementByText("button", "Apply now"), "click");
    expect(openContent.click(document, buttonByText(formless, "Apply now").id)).toEqual({ clicked: false, reason: "not_allowed" });
    expect(applySpy).not.toHaveBeenCalled();
  });
});

describe("highlightSubmit", () => {
  it("outlines the submit button and scrolls to the first required empty field", () => {
    render(ZOHO);
    const button = elementByText("button", "Submit Application");
    const firstName = $('input[name="rec-form_36921000000003098"]');
    button.scrollIntoView = vi.fn();
    firstName.scrollIntoView = vi.fn();

    expect(highlightSubmit(document)).toEqual({ found: true, label: "Submit Application" });
    expect(firstName.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(button.scrollIntoView).not.toHaveBeenCalled();
    expect(button.style.cssText).toContain("outline");
  });

  it("outlines and scrolls to the submit button without pressing it when nothing required is left", () => {
    render(ZOHO);
    document.querySelectorAll(".req").forEach((el) => el.remove());
    const button = elementByText("button", "Submit Application");
    const clickSpy = vi.spyOn(button, "click");
    const clicks = vi.fn();
    document.addEventListener("click", clicks, true);
    button.scrollIntoView = vi.fn();

    expect(highlightSubmit(document)).toEqual({ found: true, label: "Submit Application" });
    expect(button.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(button.style.cssText).toContain("outline");
    expect(clickSpy).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
    document.removeEventListener("click", clicks, true);
  });

  it("finds nothing on a page without an application form", () => {
    render(DOU);
    expect(highlightSubmit(document)).toEqual({ found: false, label: null });
  });
});

describe("Traffit style questions", () => {
  it("names a checkbox group by its own question, not by the section legend", () => {
    render(TRAFFIT_QUESTIONS);
    const question = scan(document, window).fields.find((field) => field.type === "checkbox");

    expect(question.label).toContain("Twoja znajomość j. polskiego");
    expect(question.label).not.toContain("Dodatkowe pytania");
  });

  it("picks an option in a selectize list instead of typing into its search box", () => {
    render(TRAFFIT_QUESTIONS);
    const control = document.querySelector(".selectize-control");
    control.querySelector('[data-value="b1"]').addEventListener("click", () => {
      const item = document.createElement("div");
      item.className = "item";
      item.textContent = "B2";
      control.querySelector(".selectize-input").prepend(item);
    });
    const result = scan(document, window);
    const english = result.fields.find((field) => field.label.includes("angielskiego"));

    expect(fill(document, window, { fields: [{ id: english.id, value: "B2" }], ticks: [], files: [] })).toEqual({
      filled: [english.id],
      failed: [],
    });
    expect(control.querySelector(".selectize-input input").value).toBe("");
    expect(scan(document, window).fields.find((field) => field.label.includes("angielskiego")).filled).toBe(true);
  });
});

describe("checkbox option groups", () => {
  it("asks a group of short checkboxes as one question and keeps a consent apart", () => {
    render(LANGUAGE_CHECKBOXES);
    const result = scan(document, window);
    const question = result.fields.find((field) => field.type === "checkbox");

    expect(result.fields.filter((field) => field.type === "checkbox")).toHaveLength(1);
    expect(question).toMatchObject({ kind: "other", options: ["A1", "A2", "B1", "ojczysty"], filled: false });
    expect(result.consents).toHaveLength(1);
    expect(result.consents[0].decision).toBe("tick");
  });

  it("ticks the chosen option of the group", () => {
    render(LANGUAGE_CHECKBOXES);
    const result = scan(document, window);
    const question = result.fields.find((field) => field.type === "checkbox");

    expect(fill(document, window, { fields: [{ id: question.id, value: "A2" }], ticks: [], files: [] })).toEqual({
      filled: [question.id],
      failed: [],
    });
    expect($('input[name="pl"][value="2"]').checked).toBe(true);
    expect($('input[name="pl"][value="1"]').checked).toBe(false);
  });
});

describe("employer question steps", () => {
  it("treats a step with only employer questions and a continue button as a form", () => {
    render(QUESTION_STEP);
    const result = scan(document, window);

    expect(result.hasApplicationForm).toBe(true);
    expect(result.fields.filter((field) => field.kind === "other" && field.type === "radio")).toHaveLength(2);
  });

  it("ignores the same questions without a continue or submit button", () => {
    render(QUESTION_STEP.replace('<button type="button">Продовжити</button>', ""));

    expect(scan(document, window).hasApplicationForm).toBe(false);
  });
});

describe("submit watch", () => {
  function startWatch({ wrapInForm = false } = {}) {
    vi.useFakeTimers();
    const sendMessage = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("chrome", { runtime: { sendMessage } });
    render(ZOHO);
    const container = document.querySelector(".rec-form");
    let form = null;
    if (wrapInForm) {
      form = document.createElement("form");
      container.replaceWith(form);
      form.append(container);
    }
    $('input[name="rec-form_36921000000003098"]').value = "Ostap";
    $('input[name="rec-form_36921000000003100"]').value = "Kuzbyt";
    $('input[name="rec-form_36921000000003102"]').value = "ostap@example.com";
    const button = elementByText("button", "Submit Application");
    button.scrollIntoView = vi.fn();
    highlightSubmit(document);
    return { sendMessage, container, form, button };
  }

  function finish() {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }

  it("reports Send once the filled form is gone and no new form took its place", () => {
    const { sendMessage, container, button } = startWatch();

    button.click();
    vi.advanceTimersByTime(1000);
    expect(sendMessage).not.toHaveBeenCalled();

    container.remove();
    vi.advanceTimersByTime(600);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({ type: "JT_SUBMITTED" });
    finish();
  });

  it("does not report Send while the form keeps its values and reports it once the site clears them", () => {
    const { sendMessage, form } = startWatch({ wrapInForm: true });

    form.dispatchEvent(new Event("submit", { cancelable: true }));
    vi.advanceTimersByTime(25000);
    expect(sendMessage).not.toHaveBeenCalled();

    form.dispatchEvent(new Event("submit", { cancelable: true }));
    for (const input of form.querySelectorAll('input[type="text"]')) input.value = "";
    vi.advanceTimersByTime(600);

    expect(sendMessage).toHaveBeenCalledWith({ type: "JT_SUBMITTED" });
    finish();
  });

  it("reports the next step when new fields replace the filled ones", () => {
    const { sendMessage, container, button } = startWatch();

    button.click();
    container.innerHTML = `
      <div class="row"><label for="q1">LinkedIn *</label><input id="q1" name="q_1"></div>
      <div class="row"><label for="q2">Current Location</label><input id="q2" name="q_2"></div>
      <button type="button">Продовжити</button>`;
    vi.advanceTimersByTime(600);

    expect(sendMessage).toHaveBeenCalledWith({ type: "JT_NEXT_STEP" });
    expect(sendMessage).not.toHaveBeenCalledWith({ type: "JT_SUBMITTED" });
    finish();
  });

  it("leaves the decision to the background when the page unloads after Send", () => {
    const { sendMessage, form } = startWatch({ wrapInForm: true });

    form.dispatchEvent(new Event("submit", { cancelable: true }));
    window.dispatchEvent(new Event("pagehide"));

    expect(sendMessage).toHaveBeenCalledWith({ type: "JT_SUBMIT_PENDING" });
    expect(sendMessage).not.toHaveBeenCalledWith({ type: "JT_SUBMITTED" });
    finish();
  });

  it("treats the same form drawn again empty as sent, not as a next step", () => {
    const { sendMessage, container, button } = startWatch();
    const html = container.innerHTML;

    button.click();
    container.innerHTML = html;
    vi.advanceTimersByTime(600);

    expect(sendMessage).toHaveBeenCalledWith({ type: "JT_SUBMITTED" });
    expect(sendMessage).not.toHaveBeenCalledWith({ type: "JT_NEXT_STEP" });
    finish();
  });

  it("asks AI about a message that appears while the form stays filled", async () => {
    const { sendMessage, button } = startWatch();
    let lines = ["Senior Frontend Engineer", "Submit Application"];
    Object.defineProperty(document.body, "innerText", { configurable: true, get: () => lines.join("\n") });

    button.click();
    lines = [...lines, "Wiadomość została wysłana. Dziękujemy."];
    vi.advanceTimersByTime(2600);

    expect(sendMessage).toHaveBeenCalledWith({
      type: "JT_SUBMIT_TEXT",
      texts: ["Wiadomość została wysłana. Dziękujemy."],
    });
    expect(sendMessage).not.toHaveBeenCalledWith({ type: "JT_SUBMITTED" });
    delete document.body.innerText;
    vi.advanceTimersByTime(25000);
    finish();
  });

  it("ignores a cancel button even when it closes the form", () => {
    const { sendMessage, container } = startWatch();
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    container.querySelector(".actions").append(cancel);

    cancel.click();
    container.remove();
    vi.advanceTimersByTime(25000);

    expect(sendMessage).not.toHaveBeenCalled();
    finish();
  });
});

describe("ARIA listbox fields", () => {
  const ZOHO_SALUTATION = `
    <form>
      <div class="row">
        <label><span>First Name</span><span>*</span></label>
        <div>
          <div role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="Salutation" tabindex="0">-None-</div>
          <div id="Salutation" role="listbox" hidden>
            <div role="option">-None-</div><div role="option">Mr.</div><div role="option">Mrs.</div><div role="option">Ms.</div>
          </div>
          <input type="text" name="first_name">
        </div>
      </div>
      <div class="row"><label for="email">Email</label><input id="email" type="email" name="email"></div>
      <div class="row"><label for="cv">Resume</label><input id="cv" type="file" name="cv"></div>
    </form>`;

  function wireListbox() {
    const combo = $('[role="combobox"]');
    const list = $("#Salutation");
    combo.addEventListener("click", () => {
      list.hidden = false;
      combo.setAttribute("aria-expanded", "true");
    });
    for (const option of list.querySelectorAll('[role="option"]')) {
      option.addEventListener("click", () => {
        combo.textContent = option.textContent;
        list.hidden = true;
      });
    }
    return combo;
  }

  it("lists the salutation box as a field and picks the option from the profile", async () => {
    render(ZOHO_SALUTATION);
    const combo = wireListbox();

    const result = scan(document, window);
    const salutation = result.fields.find((field) => field.kind === "salutation");
    expect(salutation).toMatchObject({ type: "combobox", filled: false, label: "Salutation" });

    const outcome = await fill(document, window, {
      fields: [{ id: salutation.id, value: "Mr.|Mr|Pan" }],
      ticks: [],
      files: [],
    });

    expect(outcome).toEqual({ filled: [salutation.id], failed: [] });
    expect(combo.textContent).toBe("Mr.");
  });

  it("reports a missing option without leaving a wrong choice", async () => {
    render(ZOHO_SALUTATION);
    const combo = wireListbox();
    const salutation = scan(document, window).fields.find((field) => field.kind === "salutation");

    const outcome = await fill(document, window, { fields: [{ id: salutation.id, value: "Herr" }], ticks: [], files: [] });

    expect(outcome).toEqual({ filled: [], failed: [{ id: salutation.id, reason: "no_option" }] });
    expect(combo.textContent).toBe("-None-");
  });
});

describe("explicit scan", () => {
  it("fills a small form the strict rules would skip when the user asked for it", () => {
    render(`
      <main>
        <div class="questions">
          <label for="q1">Portfolio</label><input id="q1" name="q_1">
        </div>
      </main>`);

    expect(scan(document, window).hasApplicationForm).toBe(false);
    const result = scan(document, window, { explicit: true });

    expect(result.hasApplicationForm).toBe(true);
    expect(result.fields.map((field) => field.label)).toEqual(["Portfolio"]);
  });

  it("keeps the apply button flow instead of grabbing a stray form", () => {
    render(`
      <main>
        <p>Senior Engineer at Acme</p>
        <button type="button">Apply</button>
        <div class="filters"><label for="f1">Sort by</label><select id="f1"><option>Newest</option></select></div>
      </main>`);

    expect(scan(document, window, { explicit: true }).hasApplicationForm).toBe(false);
  });
});

describe("diagnose", () => {
  it("describes forms, fields and buttons without field values", () => {
    render(ZOHO);
    $('input[name="rec-form_36921000000003098"]').value = "Ostap";

    const report = diagnose(document);

    expect(report.hasApplicationForm).toBe(true);
    const first = report.forms.flatMap((form) => form.fields).find((field) => field.name === "rec-form_36921000000003098");
    expect(first).toMatchObject({ kind: "firstName", filled: true });
    expect(JSON.stringify(report)).not.toContain("Ostap");
    expect(report.buttons.some((button) => button.text === "Submit Application")).toBe(true);
  });
});

describe("focusNextPending", () => {
  it("walks through the empty required fields one by one", () => {
    render(ZOHO);
    const firstName = $('input[name="rec-form_36921000000003098"]');
    const lastName = $('input[name="rec-form_36921000000003100"]');
    firstName.scrollIntoView = vi.fn();
    lastName.scrollIntoView = vi.fn();

    expect(focusNextPending(document)).toMatchObject({ found: true });
    expect(document.activeElement).toBe(firstName);
    focusNextPending(document);
    expect(document.activeElement).toBe(lastName);
  });

  it("finds nothing on a page without a form", () => {
    render(DOU);
    expect(focusNextPending(document)).toEqual({ found: false, remaining: 0 });
  });
});

describe("showNotice", () => {
  it("shows the mismatches as plain text and closes on click", () => {
    expect(
      showNotice(document, { title: "Check this", close: "Close", items: ["Office 3 days a week", "<b>x</b>", ""] }),
    ).toEqual({ shown: true });
    const host = document.getElementById("jt-autofill-notice");
    const items = [...host.shadowRoot.querySelectorAll("li")].map((item) => item.textContent);
    expect(items).toEqual(["Office 3 days a week", "<b>x</b>"]);
    expect(host.shadowRoot.querySelector("b")).toBeNull();
    expect(host.shadowRoot.querySelector('[role="alert"] strong').textContent).toBe("Check this");

    host.shadowRoot.querySelector("button").click();
    expect(document.getElementById("jt-autofill-notice")).toBeNull();
  });

  it("shows nothing without items", () => {
    expect(showNotice(document, { title: "Check this", items: [] })).toEqual({ shown: false });
    expect(document.getElementById("jt-autofill-notice")).toBeNull();
  });
});
