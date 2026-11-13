// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { collectForms, describeField, isUsableControl } from "./dom-labels.js";

function render(html) {
  document.body.innerHTML = html;
}

function $(selector) {
  return document.querySelector(selector);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("describeField", () => {
  it("finds a Zoho label in the neighbouring container and reads the asterisk as required", () => {
    render(`
      <div class="rec-form">
        <div class="row">
          <div class="lbl"><span>First Name</span><span class="req">*</span></div>
          <div class="fld"><input type="text" name="rec-form_36921000000003098"></div>
        </div>
        <div class="row">
          <div class="lbl"><span>Mobile</span></div>
          <div class="fld"><div class="phone">
            <select name="rec-form_country_code"><option value="+380" selected>Ukraine</option></select>
            <span class="code">(+380)</span>
            <input type="text" name="rec-form_36921000000003104">
          </div></div>
        </div>
      </div>
    `);
    const first = describeField($('[name="rec-form_36921000000003098"]'));
    expect(first).toMatchObject({ tag: "input", type: "text", label: "", nearText: "First Name *", required: true });
    const phone = describeField($('[name="rec-form_36921000000003104"]'));
    expect(phone.nearText).toBe("Mobile (+380)");
    expect(phone.required).toBe(false);
  });

  it("uses label for, wrapper label and aria-labelledby as the explicit label", () => {
    render(`
      <form>
        <label for="message">Повідомлення</label>
        <textarea id="message" name="message"></textarea>
        <label class="checkbox"><input type="checkbox" name="privacy"><span>I agree to the Privacy Policy</span></label>
        <span id="city-label">City</span>
        <input name="town" aria-labelledby="city-label">
      </form>
    `);
    expect(describeField($("#message"))).toMatchObject({ tag: "textarea", label: "Повідомлення", name: "message" });
    expect(describeField($('[name="privacy"]')).label).toBe("I agree to the Privacy Policy");
    expect(describeField($('[name="town"]')).label).toBe("City");
  });

  it("reads a floating label inside the field wrapper before a distant heading", () => {
    render(`
      <form>
        <h2>Apply for this position</h2>
        <div class="field"><input type="text" name="name"><label>Full Name</label></div>
        <div class="field"><input type="email" name="email"><label>Email</label></div>
      </form>
    `);
    expect(describeField($('[name="name"]')).nearText).toBe("Full Name");
    expect(describeField($('[name="email"]')).nearText).toBe("Email");
  });

  it("never borrows the label of a previous field", () => {
    render(`
      <div class="form">
        <div class="row"><input name="alpha"><span>Alpha</span></div>
        <div class="row"><input name="beta"></div>
      </div>
    `);
    expect(describeField($('[name="alpha"]')).nearText).toBe("Alpha");
    expect(describeField($('[name="beta"]')).nearText).toBe("");
  });

  it("reads checkbox text that follows the box", () => {
    render(`
      <div class="row consent">
        <input type="checkbox" name="rec-form_consent">
        <div class="consent-text">Consent to the processing of personal data for purposes of current and future recruitment processes</div>
      </div>
    `);
    const consent = describeField($('[name="rec-form_consent"]'));
    expect(consent.type).toBe("checkbox");
    expect(consent.nearText).toBe(
      "Consent to the processing of personal data for purposes of current and future recruitment processes",
    );
  });

  it("collects placeholder, aria attributes, autocomplete, length limit and options", () => {
    render(`
      <form>
        <input name="given" autocomplete="Given-Name" placeholder="Your first name" aria-label="First name" aria-required="true" maxlength="40">
        <label for="country">Country</label>
        <select id="country" name="country"><option value="">Select</option><option value="ua">Ukraine</option></select>
        <input name="plain">
      </form>
    `);
    expect(describeField($('[name="given"]'))).toMatchObject({
      autocomplete: "given-name",
      placeholder: "Your first name",
      ariaLabel: "First name",
      required: true,
      maxLength: 40,
      options: [],
    });
    expect(describeField($("#country"))).toMatchObject({ tag: "select", label: "Country", options: ["Select", "Ukraine"] });
    expect(describeField($('[name="plain"]')).maxLength).toBe(0);
  });
});

describe("describeField on the current Zoho markup", () => {
  it("finds the label above several single-field wrappers", () => {
    render(`
      <form>
        <div class="row">
          <label id="crc-label-rec-form_3100"><span><span>Last Name</span><span>*</span></span></label>
          <div><crux-text-component id="rec-form_3100"><template></template><div><lyte-input id="3100"><div><input type="text" name="rec-form_3100"></div></lyte-input></div></crux-text-component></div>
        </div>
        <div class="row">
          <label id="crc-label-rec-form_3124"><span><span>Country</span><span>*</span></span></label>
          <div><crux-text-component id="rec-form_3124"><template></template><div><lyte-input id="3124"><div><input type="text" name="rec-form_3124"></div></lyte-input></div></crux-text-component></div>
        </div>
      </form>`);

    expect(describeField($('[name="rec-form_3100"]'))).toMatchObject({ nearText: "Last Name *", required: true });
    expect(describeField($('[name="rec-form_3124"]'))).toMatchObject({ nearText: "Country *", required: true });
  });
});

describe("describeField with a label that points at the field name", () => {
  it("reads labels whose for attribute matches the name of a field without an id", () => {
    render(`
      <form>
        <div><label for="phone">Numer telefonu*</label><input type="tel" name="phone"></div>
        <div><label for="content">Czemu chcesz dołączyć do ap?*</label><textarea name="content"></textarea></div>
      </form>`);

    expect(describeField($('[name="phone"]'))).toMatchObject({ label: "Numer telefonu*", required: true });
    expect(describeField($('[name="content"]'))).toMatchObject({ label: "Czemu chcesz dołączyć do ap?*", required: true });
  });
});

describe("isUsableControl", () => {
  it("skips hidden, disabled and readonly controls but keeps a styled file input", () => {
    render(`
      <form>
        <input name="visible">
        <input name="hidden-attr" hidden>
        <div style="display:none"><input name="in-hidden-box"></div>
        <input name="invisible" style="visibility:hidden">
        <input name="disabled" disabled>
        <fieldset disabled><input name="in-disabled-fieldset"></fieldset>
        <input name="readonly" readonly>
        <input type="hidden" name="token" value="x">
        <label class="upload"><input type="file" name="cv" style="display:none"><span>Attach your CV</span></label>
      </form>
    `);
    const usable = (name) => isUsableControl($(`[name="${name}"]`), window);
    expect(usable("visible")).toBe(true);
    expect(usable("hidden-attr")).toBe(false);
    expect(usable("in-hidden-box")).toBe(false);
    expect(usable("invisible")).toBe(false);
    expect(usable("disabled")).toBe(false);
    expect(usable("in-disabled-fieldset")).toBe(false);
    expect(usable("readonly")).toBe(false);
    expect(usable("token")).toBe(false);
    expect(usable("cv")).toBe(true);
  });
});

describe("collectForms", () => {
  it("marks DOU search and login forms", () => {
    render(`
      <header><form action="/search/"><input type="text" name="q" placeholder="Пошук"><button type="submit">Знайти</button></form></header>
      <form action="/login/" method="post">
        <input type="email" name="username" placeholder="Пошта">
        <input type="password" name="password" placeholder="Пароль">
        <button type="submit">Увійти</button>
      </form>
    `);
    const [search, login] = collectForms(document);
    expect(search.meta).toMatchObject({ isSearch: true, hasPassword: false });
    expect(login.meta).toMatchObject({ hasPassword: true, isSearch: false });
    expect(login.fields.map((field) => field.name)).toEqual(["username", "password"]);
  });

  it("marks the Djinni problem report form and keeps the apply form clean", () => {
    render(`
      <form id="apply_form">
        <label for="message">Повідомлення</label><textarea id="message" name="message"></textarea>
        <input type="hidden" name="csrfmiddlewaretoken" value="x">
        <button type="submit">Надіслати відгук</button>
      </form>
      <form>
        <label for="flag_msg">Повідомити про проблему</label><textarea id="flag_msg" name="flag_msg"></textarea>
        <button type="submit">Надіслати</button>
      </form>
    `);
    const [apply, report] = collectForms(document);
    expect(apply.meta).toMatchObject({ isReport: false, hasTextarea: true, hasFile: false });
    expect(apply.fields.map((field) => field.name)).toEqual(["message"]);
    expect(report.meta.isReport).toBe(true);
  });

  it("keeps the Indeed questions form even with a report a problem button inside", () => {
    render(`
      <form id="questions">
        <label for="q1">LinkedIn *</label><input id="q1" name="q_1">
        <label for="q2">Current Location</label><input id="q2" name="q_2">
        <button type="submit">Продовжити</button>
        <button type="button">Повідомити про проблему</button>
      </form>
      <form id="report">
        <input name="reason">
        <button type="submit">Report a problem</button>
      </form>
    `);
    const [questions, report] = collectForms(document);
    expect(questions.meta.isReport).toBe(false);
    expect(report.meta.isReport).toBe(true);
  });

  it("groups formless fields by their common container and keeps a header search apart", () => {
    render(`
      <header><input type="search" name="q" placeholder="Search jobs"></header>
      <div id="app">
        <div class="rec-form">
          <div class="row"><div class="lbl">First Name *</div><div class="fld"><input name="rec-form_1"></div></div>
          <div class="row"><div class="lbl">Resume *</div><div class="fld"><input type="file" name="rec-form_2"></div></div>
        </div>
      </div>
    `);
    const groups = collectForms(document);
    expect(groups).toHaveLength(2);
    const search = groups.find((group) => group.meta.isSearch);
    const application = groups.find((group) => !group.meta.isSearch);
    expect(search.fields.map((field) => field.name)).toEqual(["q"]);
    expect(application.el).toBe($(".rec-form"));
    expect(application.fields.map((field) => field.name)).toEqual(["rec-form_1", "rec-form_2"]);
    expect(application.meta).toMatchObject({ hasFile: true, hasPassword: false, isReport: false });
  });

  it("marks newsletter, footer and contact forms and keeps the application form clean", () => {
    render(`
      <form class="career-form">
        <h2>Apply for this position</h2>
        <input name="name" placeholder="Full Name"><input type="email" name="email">
        <label><input type="checkbox" name="news"> Subscribe to our newsletter</label>
        <button type="submit">Submit</button>
      </form>
      <form class="newsletter-form"><input name="name" placeholder="Your name"><input type="email" name="email"></form>
      <form><h3>Підписатися на розсилку</h3><input name="name"><input type="email" name="email"></form>
      <footer><form><input name="name"><input type="email" name="email"><button type="submit">Send</button></form></footer>
      <form><h2>Get in touch</h2><input name="name"><input type="email" name="email"><textarea name="message"></textarea></form>
    `);
    const [application, newsletter, ukrainian, footer, contact] = collectForms(document);
    expect(application.meta).toMatchObject({ isSubscribe: false, isContact: false });
    expect(newsletter.meta.isSubscribe).toBe(true);
    expect(ukrainian.meta.isSubscribe).toBe(true);
    expect(footer.meta.isSubscribe).toBe(true);
    expect(contact.meta).toMatchObject({ isContact: true, isSubscribe: false });
  });
});
