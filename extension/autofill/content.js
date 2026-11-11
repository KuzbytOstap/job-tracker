import {
  checkboxGroup,
  choiceLabel,
  collectForms,
  describeField,
  isFieldElement,
  isOptionGroup,
  isUsableControl,
  isVisible,
  normalizeText,
  radioGroup,
  textOf,
} from "./dom-labels.js";
import { classifyField, isDeniedField } from "./field-matcher.js";
import { classifyConsent } from "./consent-rules.js";
import { classifyButton, isClickable, isProgressAction } from "./button-classifier.js";
import { pickAnyForm, pickApplicationForm } from "./form-scope.js";

const MAX_PAGE_TEXT_CHARS = 120000;
const MAX_LABEL_CHARS = 200;
const MAX_CONSENT_TEXT_CHARS = 300;
const MAX_BUTTON_TEXT_CHARS = 120;
const MAX_OTHER_BUTTONS = 60;
const ACTION_SCOPE_LEVELS = 4;
const HIGHLIGHT_OUTLINE = "3px solid #c2410c";
const HIGHLIGHT_OFFSET = "3px";
const ANSWER_OUTLINE = "2px dashed #c2410c";
const ANSWER_OFFSET = "2px";
const BUTTON_SELECTOR = 'button, input[type="submit"], input[type="button"], [role="button"], a[href]';
const FINAL_ACTION_PATTERN = /submit|send|finish|complete|confirm|відправ|надісл|надсил|заверш|підтверд|отправ|подтверд|wyślij|prześlij|zatwierdź/i;
const STEP_TEXT_PATTERN = /(step|крок|шаг)\s*\d+\s*(of|з|із|из|\/)\s*\d+/i;
const STEP_SELECTOR =
  '[role="progressbar"], progress, [aria-current="step"], [class*="stepper"], [class*="wizard"], [class*="progress-step"]';
const PAGE_CHROME_SELECTOR =
  'header, nav, footer, [role="search"], [role="navigation"], [role="banner"], [role="contentinfo"]';
const DIAL_CODE_ONLY_PATTERN = /^\+\d{1,4}$/;
const PLACEHOLDER_OPTION_PATTERN =/^(-+|select|choose|please select|оберіть|виберіть|выберите)/i;
const SELECTIZE_INPUT_SELECTOR = ".selectize-input";
const COMBOBOX_SELECTOR =
  '[role="combobox"]:not(input):not(select):not(textarea), button[aria-haspopup="listbox"]';
const COMBOBOX_PLACEHOLDER_PATTERN =
  /^(-+\s*)?(none|select|choose|please select|loading|оберіть|виберіть|выберите|wybierz)\b/i;
const COMBOBOX_ATTEMPTS = 10;
const COMBOBOX_POLL_MS = 150;
const CONFIRM_POLL_MS = 500;
const CONFIRM_TIMEOUT_MS = 20000;
const RESET_SHARE = 0.6;
const MESSAGE_MIN_CHARS = 4;
const MESSAGE_MAX_CHARS = 300;
const MESSAGE_MAX_COUNT = 5;
const MESSAGE_SETTLE_MS = 1500;
const MAX_MESSAGE_CHECKS = 2;
const DISMISS_PATTERN =
  /cancel|close|dismiss|\bback\b|скасув|закри|назад|отмен|закры|anuluj|zamknij|wstecz|choose file|select file|browse|delete|remove|видалит|удалит|^[×x✕]$/i;
const DIAGNOSE_MAX_FIELDS = 60;
const DIAGNOSE_MAX_BUTTONS = 40;
const DIAGNOSE_TEXT_CHARS = 120;
const SELECTIZE_OPTION_SELECTOR = ".selectize-dropdown [data-selectable]";
const NATIVE_PROTOTYPES = { INPUT: "HTMLInputElement", TEXTAREA: "HTMLTextAreaElement", SELECT: "HTMLSelectElement" };
const NOTICE_ID = "jt-autofill-notice";
const MAX_NOTICE_ITEMS = 3;
const MAX_NOTICE_CHARS = 300;
const NOTICE_HOST_STYLE = "position:fixed;top:16px;right:16px;z-index:2147483647;max-width:min(420px,calc(100vw - 32px));";
const NOTICE_BOX_STYLE =
  "position:relative;font:14px/1.45 system-ui,-apple-system,sans-serif;color:#431407;background:#fff7ed;border:2px solid #c2410c;border-radius:12px;padding:12px 44px 12px 14px;box-shadow:0 8px 24px rgba(0,0,0,.18);";
const NOTICE_CLOSE_STYLE =
  "position:absolute;top:6px;right:6px;width:32px;height:32px;border:0;border-radius:8px;background:transparent;color:inherit;font-size:20px;line-height:1;cursor:pointer;";

const registry = new Map();
let nextId = 0;
let watchedScope = null;
let confirmState = null;
let lenientScope = null;
const attachedFiles = new WeakSet();
let pendingCursor = -1;

function register(role, el, kind) {
  nextId += 1;
  const id = `jt${nextId}`;
  registry.set(id, { role, el, kind });
  return id;
}

function lookup(doc, id, role) {
  const entry = registry.get(id);
  if (!entry) return { el: null, reason: "unknown_id" };
  if (entry.role !== role) return { el: null, reason: "not_allowed" };
  if (!entry.el.isConnected || entry.el.ownerDocument !== doc) return { el: null, reason: "detached" };
  return { el: entry.el, kind: entry.kind, reason: null };
}

function controlType(el) {
  return String(el.type || el.tagName).toLowerCase();
}

function fieldKind(descriptor) {
  if (descriptor.optionGroup) return { kind: "other", confidence: "low" };
  const result = classifyField(descriptor);
  const isFile = descriptor.type === "file";
  if (result.kind === "cv" && !isFile) return { kind: "other", confidence: "low" };
  if (isFile && result.kind !== "cv") return { kind: "other", confidence: result.confidence };
  return result;
}

function countRecognized(described) {
  return described.filter(
    ({ descriptor }) =>
      (descriptor.type !== "checkbox" || descriptor.optionGroup) &&
      !isDeniedField(descriptor) &&
      fieldKind(descriptor).kind !== "other",
  ).length;
}

function countQuestions(described) {
  const seenGroups = new Set();
  let count = 0;
  for (const { el, descriptor } of described) {
    if ((descriptor.type === "checkbox" && !descriptor.optionGroup) || descriptor.type === "file") continue;
    if (isDeniedField(descriptor)) continue;
    if (!(descriptor.label || descriptor.ariaLabel || descriptor.nearText)) continue;
    if (fieldKind(descriptor).kind !== "other") continue;
    if (descriptor.type === "radio" || descriptor.optionGroup) {
      const leader = groupLeader(el);
      if (seenGroups.has(leader)) continue;
      seenGroups.add(leader);
    }
    count += 1;
  }
  return count;
}

function hasProgressAction(container, win) {
  const scope = nearScope(container, ACTION_SCOPE_LEVELS);
  const root = isPageRoot(scope) ? container : scope;
  return [...root.querySelectorAll(BUTTON_SELECTOR)].some(
    (button) => isVisible(button, win) && isProgressAction(buttonText(button, win)),
  );
}

function isPageRoot(el) {
  return el.tagName === "BODY" || el.tagName === "HTML";
}

function nearScope(el, levels) {
  let scope = el;
  for (let level = 0; level < levels; level += 1) {
    const parent = scope.parentElement;
    if (!parent || isPageRoot(parent)) break;
    scope = parent;
  }
  return scope;
}

function hasSteps(container) {
  if (container.querySelectorAll("fieldset").length >= 2) return true;
  const scope = nearScope(container, 1);
  if (isPageRoot(scope)) return false;
  if (scope.querySelector(STEP_SELECTOR)) return true;
  return STEP_TEXT_PATTERN.test(scope.textContent ?? "");
}

function isLooseGroup(form) {
  return form.el.tagName !== "FORM" && form.fields.length > 0 && !form.meta.isSearch;
}

function formFacts(form, win) {
  const questionCount = countQuestions(form.described);
  return {
    ...form.meta,
    recognizedCount: countRecognized(form.described),
    questionCount,
    hasProgressAction: questionCount > 0 && hasProgressAction(form.el, win),
    fieldCount: form.described.filter(({ descriptor }) => !isDeniedField(descriptor)).length,
    inPageChrome: Boolean(form.el.closest(PAGE_CHROME_SELECTOR)),
  };
}

function pickForm(forms, win, lenient) {
  const facts = forms.map((form) => formFacts(form, win));
  const strict = pickApplicationForm(facts);
  if (Number.isInteger(strict)) return forms[strict] ?? null;
  if (lenient) {
    const any = pickAnyForm(facts);
    if (Number.isInteger(any)) return forms[any] ?? null;
  }
  if (lenientScope?.isConnected) return forms.find((form) => form.el === lenientScope) ?? null;
  return null;
}

function analyzePage(doc, { lenient = false } = {}) {
  const forms = collectForms(doc).map((form) => ({
    ...form,
    described: form.fields.map((el) => ({ el, descriptor: describeField(el) })),
  }));
  const win = doc.defaultView;
  const picked = pickForm(forms, win, lenient);
  const looseGroups = forms.filter(isLooseGroup);
  return {
    picked,
    looseGroups,
    hasApplicationForm: picked !== null,
    hasFormControls: picked !== null || looseGroups.some((group) => !group.el.closest(PAGE_CHROME_SELECTOR)),
    hasStepEvidence: picked !== null && hasSteps(picked.el),
  };
}

function groupLeader(el) {
  const type = controlType(el);
  if (type === "radio") return radioGroup(el)[0];
  if (type === "checkbox") return checkboxGroup(el)[0];
  return el;
}

function selectizeControl(el) {
  return el.closest(SELECTIZE_INPUT_SELECTOR) ? el.closest(".selectize-control") : null;
}

function isFilled(el) {
  const selectize = selectizeControl(el);
  if (selectize) return Boolean(selectize.querySelector(`${SELECTIZE_INPUT_SELECTOR} .item`));
  const type = controlType(el);
  if (type === "file") return Boolean(el.files && el.files.length > 0) || attachedFiles.has(el);
  if (type === "radio") return radioGroup(el).some((radio) => radio.checked);
  if (type === "checkbox") {
    return isOptionGroup(el) ? checkboxGroup(el).some((box) => box.checked) : Boolean(el.checked);
  }
  if (el.tagName === "SELECT") {
    const option = el.options[el.selectedIndex];
    return Boolean(option) && el.value !== "" && !PLACEHOLDER_OPTION_PATTERN.test(normalizeText(option.text));
  }
  const value = normalizeText(el.value);
  if (type === "tel" && DIAL_CODE_ONLY_PATTERN.test(value)) return false;
  return value !== "";
}

function isCombobox(el) {
  return typeof el.matches === "function" && el.matches(COMBOBOX_SELECTOR);
}

function comboboxText(el) {
  return normalizeText(el.innerText ?? el.textContent ?? "");
}

function comboboxFilled(el) {
  const text = comboboxText(el);
  return text !== "" && !COMBOBOX_PLACEHOLDER_PATTERN.test(text);
}

function labelledByText(el, win) {
  return (el.getAttribute("aria-labelledby") || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => el.ownerDocument.getElementById(id))
    .filter(Boolean)
    .map((node) => textOf(node, win))
    .join(" ");
}

function describeCombobox(el, win) {
  const name = el.getAttribute("aria-controls") || el.getAttribute("name") || "";
  let nearText = "";
  try {
    nearText = describeField(el).nearText;
  } catch {
    nearText = "";
  }
  return {
    tag: "combobox",
    type: "combobox",
    name,
    id: el.id || "",
    autocomplete: "",
    label: labelledByText(el, win) || name,
    ariaLabel: el.getAttribute("aria-label") || "",
    placeholder: "",
    nearText,
    required: el.getAttribute("aria-required") === "true",
    maxLength: 0,
    options: [],
    optionGroup: false,
  };
}

function comboboxesIn(scope, win) {
  if (!scope) return [];
  return [...scope.querySelectorAll(COMBOBOX_SELECTOR)].filter((el) => isVisible(el, win));
}

function displayLabel(descriptor) {
  const { label, ariaLabel, nearText, placeholder, name } = descriptor;
  return (label || ariaLabel || nearText || placeholder || name).slice(0, MAX_LABEL_CHARS);
}

function consentText(descriptor) {
  return descriptor.label || descriptor.ariaLabel || descriptor.nearText;
}

function describeConsent(el, descriptor) {
  const text = consentText(descriptor);
  const { decision, reason } = classifyConsent({ text, required: descriptor.required });
  return {
    id: register("consent", el, decision),
    text: text.slice(0, MAX_CONSENT_TEXT_CHARS),
    required: descriptor.required,
    decision,
    reason,
    checked: Boolean(el.checked),
  };
}

function buttonText(el, win) {
  const raw = el.tagName === "INPUT" ? el.value : textOf(el, win);
  return normalizeText(raw || el.getAttribute("aria-label") || el.getAttribute("title")).slice(0, MAX_BUTTON_TEXT_CHARS);
}

function buttonType(el) {
  if (el.tagName === "A") return "link";
  if (el.tagName === "BUTTON" || el.tagName === "INPUT") return controlType(el);
  return "button";
}

function owningForm(el) {
  return el.form ?? el.closest("form");
}

function insideFormWithVisibleInputs(el, page, win) {
  const form = owningForm(el);
  if (form) return [...form.elements].some((control) => isFieldElement(control) && isUsableControl(control, win));
  if (page.picked && page.picked.fields.length > 0 && page.picked.el.contains(el)) return true;
  return page.looseGroups.some((group) => nearScope(group.el, 2).contains(el));
}

function belongsToPicked(el, page) {
  if (!page.picked || el.tagName === "A") return false;
  const form = owningForm(el);
  if (form) return form === page.picked.el;
  return nearScope(page.picked.el, 2).contains(el);
}

function classifyElement(el, text, page, win) {
  return classifyButton({
    text,
    type: buttonType(el),
    insideFormWithVisibleInputs: insideFormWithVisibleInputs(el, page, win),
    hasApplicationForm: page.hasFormControls,
    hasStepEvidence: page.hasStepEvidence && belongsToPicked(el, page),
  });
}

function collectButtons(doc, win, page) {
  const buttons = [];
  let others = 0;
  for (const el of doc.querySelectorAll(BUTTON_SELECTOR)) {
    if (!isVisible(el, win)) continue;
    const text = buttonText(el, win);
    if (!text) continue;
    const kind = classifyElement(el, text, page, win);
    if (kind === "other") {
      if (el.tagName === "A" || others >= MAX_OTHER_BUTTONS) continue;
      others += 1;
    }
    buttons.push({ el, text, kind });
  }
  return buttons;
}

function pickSubmit(buttons, page) {
  if (!page.hasApplicationForm) return null;
  const submits = buttons.filter((button) => button.kind === "submit");
  return submits.find((button) => page.picked.el.contains(button.el)) ?? submits[0] ?? null;
}

function findExternalApply(buttons, page, win) {
  if (page.hasApplicationForm) return null;
  for (const button of buttons) {
    if (button.kind !== "open" || button.el.tagName !== "A") continue;
    let url;
    try {
      url = new URL(button.el.href);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    if (button.el.target === "_blank" || url.origin !== win.location.origin) {
      return { text: button.text, href: url.href };
    }
  }
  return null;
}

function referrerHost(doc, win) {
  try {
    const host = new URL(doc.referrer).hostname;
    return host && host !== win.location.hostname ? host : "";
  } catch {
    return "";
  }
}

function readPageText(doc) {
  const body = doc.body;
  if (!body) return "";
  const text = typeof body.innerText === "string" ? body.innerText : body.textContent;
  return (text ?? "").slice(0, MAX_PAGE_TEXT_CHARS);
}

function isApplyEntry(button) {
  const kind = classifyButton({
    text: button.text,
    type: "button",
    insideFormWithVisibleInputs: false,
    hasApplicationForm: false,
    hasStepEvidence: false,
  });
  return kind === "open";
}

function hasApplyEntry(doc, win, page, candidate) {
  return collectButtons(doc, win, page).some((button) => !candidate.contains(button.el) && isApplyEntry(button));
}

function choosePage(doc, win, explicit) {
  const page = analyzePage(doc);
  if (!explicit) return page;
  if (page.picked && page.picked.el !== lenientScope) {
    lenientScope = null;
    return page;
  }
  const lenientPage = analyzePage(doc, { lenient: true });
  const candidate = lenientPage.picked?.el ?? null;
  if (!candidate || hasApplyEntry(doc, win, page, candidate)) {
    lenientScope = null;
    return analyzePage(doc);
  }
  lenientScope = candidate;
  return lenientPage;
}

export function scan(doc, win, options = {}) {
  registry.clear();
  const page = choosePage(doc, win, options.explicit === true);
  const fields = [];
  const consents = [];
  const seenGroups = new Set();

  for (const { el, descriptor } of page.picked?.described ?? []) {
    if (isDeniedField(descriptor)) continue;
    if (descriptor.type === "checkbox" && !descriptor.optionGroup) {
      consents.push(describeConsent(el, descriptor));
      continue;
    }
    if (descriptor.type === "radio" || descriptor.optionGroup) {
      const leader = groupLeader(el);
      if (seenGroups.has(leader)) continue;
      seenGroups.add(leader);
    }
    const { kind, confidence } = fieldKind(descriptor);
    fields.push({
      id: register("field", el, kind),
      kind,
      confidence,
      label: displayLabel(descriptor),
      nearText: descriptor.nearText.slice(0, MAX_LABEL_CHARS),
      type: descriptor.type,
      required: descriptor.required,
      options: descriptor.options,
      maxLength: descriptor.maxLength,
      filled: isFilled(el),
    });
  }

  for (const box of comboboxesIn(page.picked?.el, win)) {
    const descriptor = describeCombobox(box, win);
    const { kind, confidence } = fieldKind(descriptor);
    if (kind === "other") continue;
    fields.push({
      id: register("field", box, kind),
      kind,
      confidence,
      label: displayLabel(descriptor),
      nearText: descriptor.nearText.slice(0, MAX_LABEL_CHARS),
      type: "combobox",
      required: descriptor.required,
      options: [],
      maxLength: 0,
      filled: comboboxFilled(box),
    });
  }

  const buttons = collectButtons(doc, win, page).map((button) => ({
    ...button,
    id: register("button", button.el, button.kind),
  }));
  const submit = pickSubmit(buttons, page);

  return {
    url: win.location.href,
    title: doc.title ?? "",
    hasApplicationForm: page.hasApplicationForm,
    hasStepEvidence: page.hasStepEvidence,
    fields,
    consents,
    buttons: buttons.map(({ id, text, kind }) => ({ id, text, kind })),
    submit: submit ? { id: submit.id, text: submit.text } : null,
    externalApply: findExternalApply(buttons, page, win),
    pageText: readPageText(doc),
    referrerHost: referrerHost(doc, win),
  };
}

function setNativeProperty(el, property, value, win) {
  const prototype = win[NATIVE_PROTOTYPES[el.tagName]]?.prototype;
  const setter = prototype ? Object.getOwnPropertyDescriptor(prototype, property)?.set : undefined;
  if (setter) setter.call(el, value);
  else el[property] = value;
}

function dispatchChange(el, win) {
  el.dispatchEvent(new win.Event("input", { bubbles: true }));
  el.dispatchEvent(new win.Event("change", { bubbles: true }));
}

function check(el, win) {
  if (el.checked) return true;
  el.click();
  if (el.checked) return true;
  setNativeProperty(el, "checked", true, win);
  dispatchChange(el, win);
  return Boolean(el.checked);
}

function chooseOption(el, value, win) {
  const wanted = normalizeText(value).toLowerCase();
  const options = [...el.options].filter((option) => !option.disabled);
  const textOfOption = (option) => normalizeText(option.text).toLowerCase();
  const match =
    options.find((option) => textOfOption(option) === wanted || normalizeText(option.value).toLowerCase() === wanted) ??
    options.find((option) => textOfOption(option).startsWith(wanted)) ??
    (wanted.length >= 3 ? options.find((option) => textOfOption(option).includes(wanted)) : undefined);
  if (!match) return "no_option";
  setNativeProperty(el, "value", match.value, win);
  dispatchChange(el, win);
  return el.value === match.value ? null : "rejected";
}

function chooseRadio(el, value, win) {
  const wanted = normalizeText(value).toLowerCase();
  const match = radioGroup(el)
    .filter((radio) => isUsableControl(radio, win))
    .find(
      (radio) =>
        choiceLabel(radio).toLowerCase() === wanted || normalizeText(radio.value).toLowerCase() === wanted,
    );
  if (!match) return "no_option";
  return check(match, win) ? null : "rejected";
}

function chooseCheckbox(el, value, win) {
  const wanted = normalizeText(value).toLowerCase();
  const match = checkboxGroup(el)
    .filter((box) => isUsableControl(box, win))
    .find(
      (box) =>
        normalizeText(choiceLabel(box)).toLowerCase() === wanted || normalizeText(box.value).toLowerCase() === wanted,
    );
  if (!match) return "no_option";
  return check(match, win) ? null : "rejected";
}

function pressElement(el, win) {
  el.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true }));
  el.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
}

function chooseFromSelectize(el, control, value, win) {
  const wanted = normalizeText(value).toLowerCase();
  pressElement(el, win);
  el.focus();
  const options = [...control.querySelectorAll(SELECTIZE_OPTION_SELECTOR)];
  const textOfOption = (option) => normalizeText(option.textContent).toLowerCase();
  const match =
    options.find((option) => textOfOption(option) === wanted) ??
    options.find((option) => textOfOption(option).startsWith(wanted)) ??
    options.find((option) => textOfOption(option).length >= 2 && wanted.startsWith(`${textOfOption(option)} `)) ??
    (wanted.length >= 3 ? options.find((option) => textOfOption(option).includes(wanted)) : undefined);
  if (match) pressElement(match, win);
  el.blur();
  if (!match) return "no_option";
  return control.querySelector(`${SELECTIZE_INPUT_SELECTOR} .item`) ? null : "rejected";
}

function waitFor(win, ms) {
  return new Promise((resolve) => win.setTimeout(resolve, ms));
}

function comboboxOptions(el, win) {
  const doc = el.ownerDocument;
  const listId = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
  const list = listId ? doc.getElementById(listId) : null;
  return [...(list ?? doc).querySelectorAll('[role="option"]')].filter((option) => isVisible(option, win));
}

function optionKey(text) {
  return normalizeText(text).toLowerCase().replace(/[.\s]/g, "");
}

async function chooseFromCombobox(el, value, win) {
  const wanted = value.split("|").map(optionKey).filter(Boolean);
  if (wanted.length === 0) return "no_value";
  el.click();
  for (let attempt = 0; attempt < COMBOBOX_ATTEMPTS; attempt += 1) {
    await waitFor(win, COMBOBOX_POLL_MS);
    const options = comboboxOptions(el, win);
    if (options.length === 0) continue;
    const match = wanted.map((key) => options.find((option) => optionKey(textOf(option, win)) === key)).find(Boolean);
    if (!match) {
      el.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return "no_option";
    }
    match.click();
    await waitFor(win, COMBOBOX_POLL_MS);
    return comboboxFilled(el) ? null : "rejected";
  }
  return "no_option";
}

function fillCombobox(el, value, win) {
  if (!isVisible(el, win)) return "not_fillable";
  if (comboboxFilled(el)) return "not_empty";
  return chooseFromCombobox(el, value, win);
}

function fillField(doc, win, item) {
  const { el, reason } = lookup(doc, item?.id, "field");
  if (!el) return reason;
  const value = item.value;
  if (typeof value !== "string" || !value.trim()) return "no_value";
  if (isCombobox(el)) return fillCombobox(el, value, win);
  if (!isUsableControl(el, win)) return "not_fillable";
  const descriptor = describeField(el);
  if (isDeniedField(descriptor)) return "not_allowed";
  if (isFilled(el)) return "not_empty";
  if (descriptor.optionGroup) return chooseCheckbox(el, value, win);
  const selectize = selectizeControl(el);
  if (selectize) return chooseFromSelectize(el, selectize, value, win);
  if (descriptor.type === "file" || descriptor.type === "checkbox") return "wrong_type";
  if (descriptor.type === "radio") return chooseRadio(el, value, win);
  if (el.tagName === "SELECT") return chooseOption(el, value, win);
  if (el.maxLength > 0 && value.length > el.maxLength) return "too_long";
  setNativeProperty(el, "value", value, win);
  dispatchChange(el, win);
  return normalizeText(el.value) ? null : "rejected";
}

function tickConsent(doc, win, id) {
  const { el, reason } = lookup(doc, id, "consent");
  if (!el) return reason;
  if (!isUsableControl(el, win)) return "not_fillable";
  const descriptor = describeField(el);
  if (isDeniedField(descriptor)) return "not_allowed";
  const consent = classifyConsent({ text: consentText(descriptor), required: descriptor.required });
  const masterAllowed = consent.reason === "accept_all" && otherConsentsSafe(doc, el);
  if (consent.decision !== "tick" && !masterAllowed) return "not_allowed";
  return check(el, win) ? null : "rejected";
}

function otherConsentsSafe(doc, master) {
  const others = (analyzePage(doc).picked?.described ?? []).filter(
    ({ el, descriptor }) => el !== master && descriptor.type === "checkbox" && !descriptor.optionGroup,
  );
  return (
    others.length > 0 &&
    others.every(({ el, descriptor }) => {
      if (el.checked) return true;
      const { decision, reason } = classifyConsent({ text: consentText(descriptor), required: descriptor.required });
      return decision !== "warn" && reason !== "accept_all";
    })
  );
}

function decodeBase64(base64, win) {
  const binary = win.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function acceptsFile(el, name, mime) {
  const accepted = (el.getAttribute("accept") ?? "")
    .toLowerCase()
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  if (accepted.length === 0) return true;
  const extension = name.includes(".") ? `.${name.split(".").pop().toLowerCase()}` : "";
  const type = mime.toLowerCase();
  return accepted.some(
    (token) =>
      token === "*/*" ||
      token === extension ||
      token === type ||
      (token.endsWith("/*") && type.startsWith(token.slice(0, -1))),
  );
}

function attachFile(doc, win, file) {
  const { el, reason } = lookup(doc, file?.id, "field");
  if (!el) return reason;
  if (controlType(el) !== "file") return "wrong_type";
  if (!isUsableControl(el, win)) return "not_fillable";
  if (fieldKind(describeField(el)).kind !== "cv") return "not_allowed";
  if (isFilled(el)) return "not_empty";
  if (typeof file.base64 !== "string" || !file.base64) return "no_value";
  const name = file.name || "cv.pdf";
  const mime = file.mime || "application/pdf";
  if (!acceptsFile(el, name, mime)) return "type_not_accepted";
  if (typeof win.DataTransfer !== "function" || typeof win.File !== "function") return "unsupported";
  const transfer = new win.DataTransfer();
  transfer.items.add(new win.File([decodeBase64(file.base64, win)], name, { type: mime }));
  el.files = transfer.files;
  const accepted = Boolean(el.files && el.files.length > 0);
  dispatchChange(el, win);
  if (!accepted) return "rejected";
  attachedFiles.add(el);
  return null;
}

function attempt(action) {
  try {
    return action();
  } catch {
    return "error";
  }
}

function markAnswered(doc, item) {
  const { el } = lookup(doc, item.id, "field");
  if (!el) return;
  const type = controlType(el);
  let target = el;
  if (type === "radio") target = el.closest('fieldset, [role="radiogroup"]') ?? el.parentElement ?? el;
  else if (type === "checkbox") target = el.closest('fieldset, [role="group"]') ?? el.parentElement?.parentElement ?? el;
  target.style.setProperty("outline", ANSWER_OUTLINE);
  target.style.setProperty("outline-offset", ANSWER_OFFSET);
  if (typeof item.hint === "string" && item.hint) target.title = item.hint;
}

export function fill(doc, win, payload) {
  const filled = [];
  const failed = [];
  const record = (id, reason) => {
    if (reason) failed.push({ id, reason });
    else filled.push(id);
  };
  const deferred = [];
  for (const item of payload?.fields ?? []) {
    const target = lookup(doc, item?.id, "field").el;
    if (target && isCombobox(target)) {
      deferred.push(item);
      continue;
    }
    const reason = attempt(() => fillField(doc, win, item));
    record(item?.id, reason);
    if (!reason && item?.ai) attempt(() => markAnswered(doc, item));
  }
  for (const id of payload?.ticks ?? []) record(id, attempt(() => tickConsent(doc, win, id)));
  for (const file of payload?.files ?? []) record(file?.id, attempt(() => attachFile(doc, win, file)));
  if (deferred.length === 0) return { filled, failed };
  return deferred
    .reduce(
      (chain, item) =>
        chain.then(async () => {
          let reason;
          try {
            reason = await fillField(doc, win, item);
          } catch {
            reason = "error";
          }
          record(item?.id, reason);
        }),
      Promise.resolve(),
    )
    .then(() => ({ filled, failed }));
}

function isBlockedSubmit(el, page, win) {
  const submitType = buttonType(el) === "submit";
  const stepButton = page.hasStepEvidence && belongsToPicked(el, page);
  return submitType && insideFormWithVisibleInputs(el, page, win) && !stepButton;
}

function isMisplaced(el, current, page, win) {
  if (current === "open") return page.hasFormControls || insideFormWithVisibleInputs(el, page, win);
  return !belongsToPicked(el, page);
}

export function click(doc, id) {
  const refuse = (reason) => ({ clicked: false, reason });
  const { el, kind, reason } = lookup(doc, id, "button");
  if (!el) return refuse(reason);
  const win = doc.defaultView;
  const page = analyzePage(doc);
  const text = buttonText(el, win);
  const current = classifyElement(el, text, page, win);
  if (
    !isClickable(kind) ||
    !isClickable(current) ||
    (current !== "open" && current !== "next") ||
    isMisplaced(el, current, page, win) ||
    FINAL_ACTION_PATTERN.test(text) ||
    isBlockedSubmit(el, page, win)
  ) {
    return refuse("not_allowed");
  }
  if (el.disabled || el.getAttribute("aria-disabled") === "true") return refuse("disabled");
  if (!isVisible(el, win)) return refuse("not_visible");
  el.click();
  return { clicked: true, reason: null };
}

function pendingTarget(el) {
  const type = controlType(el);
  if (type === "radio") return el.closest('fieldset, [role="radiogroup"]') ?? el.parentElement ?? el;
  if (type === "checkbox") return el.parentElement ?? el;
  return el;
}

function pendingFields(page, win, requiredOnly) {
  const seenGroups = new Set();
  const required = [];
  const optional = [];
  for (const { el, descriptor } of page.picked?.described ?? []) {
    if (isFilled(el)) continue;
    if (controlType(el) === "radio" || descriptor.optionGroup) {
      const leader = groupLeader(el);
      if (seenGroups.has(leader)) continue;
      seenGroups.add(leader);
    }
    if (requiredOnly && !descriptor.required) continue;
    const target = pendingTarget(el);
    if (!isVisible(target, win)) continue;
    (descriptor.required ? required : optional).push({ el, target });
  }
  return [...required, ...optional];
}

function firstPendingField(page, win) {
  return pendingFields(page, win, true)[0]?.target ?? null;
}

function notify(type) {
  if (typeof chrome === "undefined" || !chrome?.runtime?.sendMessage) return;
  try {
    Promise.resolve(chrome.runtime.sendMessage({ type })).catch(() => undefined);
  } catch {
    return;
  }
}

function isGone(el, win) {
  return !el.isConnected || !isVisible(el, win);
}

function scopeControls(scopeEl) {
  const controls = scopeEl.tagName === "FORM" ? [...scopeEl.elements] : [...scopeEl.querySelectorAll("input, select, textarea")];
  return controls.filter(isFieldElement);
}

function filledSnapshot(scopeEl, win) {
  return scopeControls(scopeEl).filter((el) => isUsableControl(el, win) && isFilled(el));
}

function fieldKey(el) {
  const descriptor = describeField(el);
  return [descriptor.tag, descriptor.type, descriptor.name, displayLabel(descriptor)].join("|");
}

function mostlyFilled(elements) {
  return elements.length > 0 && elements.filter((el) => isFilled(el)).length >= Math.ceil(elements.length * RESET_SHARE);
}

function formOutcome(scopeEl, snapshot, before, doc, win) {
  const present = snapshot.filter((el) => !isGone(el, win));
  const gone = isGone(scopeEl, win) || present.length === 0;
  const cleared = present.filter((el) => !isFilled(el)).length;
  const reset = present.length > 0 && cleared >= Math.ceil(present.length * RESET_SHARE);
  if (!gone && !reset) return "pending";
  const next = analyzePage(doc, { lenient: true }).picked;
  const added = next ? next.fields.filter((el) => !before.elements.has(el) && isUsableControl(el, win)) : [];
  if (added.some((el) => !before.keys.has(fieldKey(el)))) return "next";
  if (gone && mostlyFilled(added)) return "pending";
  return "sent";
}

function visibleLines(doc) {
  const text = doc.body ? (doc.body.innerText ?? doc.body.textContent ?? "") : "";
  return text
    .split("\n")
    .map((line) => normalizeText(line))
    .filter((line) => line.length >= MESSAGE_MIN_CHARS && line.length <= MESSAGE_MAX_CHARS);
}

function newLines(doc, baseline) {
  return [...new Set(visibleLines(doc).filter((line) => !baseline.has(line)))].slice(0, MESSAGE_MAX_COUNT);
}

async function askAboutMessages(texts) {
  if (typeof chrome === "undefined" || !chrome?.runtime?.sendMessage) return "unknown";
  try {
    const response = await chrome.runtime.sendMessage({ type: "JT_SUBMIT_TEXT", texts });
    return response && typeof response.outcome === "string" ? response.outcome : "unknown";
  } catch {
    return "unknown";
  }
}

function checkMessages(doc, win, baseline, messages, timer) {
  if (messages.asking || messages.checks >= MAX_MESSAGE_CHECKS) return;
  const lines = newLines(doc, baseline);
  const joined = lines.join("\n");
  if (!joined) return;
  if (joined !== messages.last) {
    messages.last = joined;
    messages.since = Date.now();
    return;
  }
  if (Date.now() - messages.since < MESSAGE_SETTLE_MS) return;
  messages.asking = true;
  messages.checks += 1;
  askAboutMessages(lines).then((outcome) => {
    messages.asking = false;
    messages.last = "";
    for (const line of lines) baseline.add(line);
    if ((outcome === "sent" || outcome === "failed") && confirmState && confirmState.timer === timer) stopConfirm(win);
  });
}

function stopConfirm(win) {
  if (!confirmState) return;
  win.clearInterval(confirmState.timer);
  win.removeEventListener("pagehide", confirmState.onLeave);
  confirmState = null;
}

function startConfirm(scopeEl, doc) {
  const win = doc.defaultView;
  const snapshot = filledSnapshot(scopeEl, win);
  if (snapshot.length === 0) return;
  const controls = scopeControls(scopeEl);
  const before = { elements: new Set(controls), keys: new Set(controls.map(fieldKey)) };
  const baseline = new Set(visibleLines(doc));
  stopConfirm(win);
  const started = Date.now();
  const messages = { last: "", since: 0, checks: 0, asking: false };
  const onLeave = () => {
    stopConfirm(win);
    notify("JT_SUBMIT_PENDING");
  };
  const timer = win.setInterval(() => {
    const outcome = formOutcome(scopeEl, snapshot, before, doc, win);
    if (outcome === "pending") {
      if (Date.now() - started > CONFIRM_TIMEOUT_MS) stopConfirm(win);
      else checkMessages(doc, win, baseline, messages, timer);
      return;
    }
    stopConfirm(win);
    if (outcome === "sent") notify("JT_SUBMITTED");
    if (outcome === "next") notify("JT_NEXT_STEP");
  }, CONFIRM_POLL_MS);
  win.addEventListener("pagehide", onLeave);
  confirmState = { timer, onLeave };
}

function isDismissButton(el, win) {
  const text = buttonText(el, win);
  if (DISMISS_PATTERN.test(text)) return true;
  return el.hasAttribute("data-dismiss") || el.hasAttribute("data-bs-dismiss");
}

function triggerButton(target, area, win) {
  const button = target instanceof win.Element ? target.closest(BUTTON_SELECTOR) : null;
  if (!button || !area.contains(button)) return null;
  if (button.tagName === "A" && button.getAttribute("role") !== "button") return null;
  if (controlType(button) === "file" || isDismissButton(button, win)) return null;
  return button;
}

function watchForm(page, doc) {
  const scopeEl = page.picked?.el;
  if (!scopeEl || watchedScope === scopeEl) return;
  watchedScope = scopeEl;
  const win = doc.defaultView;
  const near = nearScope(scopeEl, 2);
  const area = isPageRoot(near) ? scopeEl : near;
  area.addEventListener(
    "click",
    (event) => {
      if (watchedScope === scopeEl && triggerButton(event.target, area, win)) startConfirm(scopeEl, doc);
    },
    { capture: true },
  );
  if (scopeEl.tagName === "FORM") {
    scopeEl.addEventListener(
      "submit",
      () => {
        if (watchedScope === scopeEl) startConfirm(scopeEl, doc);
      },
      { capture: true },
    );
  }
}

export function focusNextPending(doc) {
  const win = doc.defaultView;
  const pending = pendingFields(analyzePage(doc), win, false);
  if (pending.length === 0) {
    pendingCursor = -1;
    return { found: false, remaining: 0 };
  }
  pendingCursor = (pendingCursor + 1) % pending.length;
  const { el, target } = pending[pendingCursor];
  scrollToElement(target, win);
  if (typeof el.focus === "function") el.focus({ preventScroll: true });
  return { found: true, remaining: pending.length };
}

function scrollToElement(el, win) {
  if (typeof el.scrollIntoView !== "function") return;
  const reduceMotion =
    typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
}

export function highlightSubmit(doc) {
  const win = doc.defaultView;
  const page = analyzePage(doc);
  const submit = pickSubmit(collectButtons(doc, win, page), page);
  const pending = firstPendingField(page, win);
  if (submit) {
    submit.el.style.setProperty("outline", HIGHLIGHT_OUTLINE);
    submit.el.style.setProperty("outline-offset", HIGHLIGHT_OFFSET);
  }
  watchForm(page, doc);
  const target = pending ?? submit?.el ?? null;
  if (target) scrollToElement(target, win);
  return submit ? { found: true, label: submit.text } : { found: false, label: null };
}

export function showNotice(doc, payload) {
  doc.getElementById(NOTICE_ID)?.remove();
  const items = (Array.isArray(payload?.items) ? payload.items : [])
    .filter((text) => typeof text === "string" && text.trim())
    .slice(0, MAX_NOTICE_ITEMS)
    .map((text) => text.trim().slice(0, MAX_NOTICE_CHARS));
  if (items.length === 0) return { shown: false };

  const host = doc.createElement("div");
  host.id = NOTICE_ID;
  host.style.cssText = NOTICE_HOST_STYLE;
  const root = typeof host.attachShadow === "function" ? host.attachShadow({ mode: "open" }) : host;
  const box = doc.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = NOTICE_BOX_STYLE;
  const title = doc.createElement("strong");
  title.textContent = typeof payload.title === "string" ? payload.title : "";
  title.style.cssText = "display:block;margin-bottom:6px;";
  const list = doc.createElement("ul");
  list.style.cssText = "margin:0;padding-left:18px;";
  for (const text of items) {
    const entry = doc.createElement("li");
    entry.textContent = text;
    list.append(entry);
  }
  const close = doc.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", typeof payload.close === "string" && payload.close ? payload.close : "Close");
  close.style.cssText = NOTICE_CLOSE_STYLE;
  close.addEventListener("click", () => host.remove());
  box.append(title, list, close);
  root.append(box);
  (doc.body ?? doc.documentElement).append(host);
  return { shown: true };
}

function scopeName(el) {
  const classes = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2) : [];
  return [el.tagName.toLowerCase(), el.id ? `#${el.id}` : "", ...classes.filter(Boolean).map((name) => `.${name}`)].join("");
}

function clip(value) {
  return String(value ?? "").slice(0, DIAGNOSE_TEXT_CHARS);
}

export function diagnose(doc) {
  const win = doc.defaultView;
  const page = analyzePage(doc);
  const forms = collectForms(doc).map((form) => ({
    scope: scopeName(form.el),
    picked: page.picked?.el === form.el,
    meta: form.meta,
    fields: form.fields.slice(0, DIAGNOSE_MAX_FIELDS).map((el) => {
      const descriptor = describeField(el);
      const { kind, confidence } = fieldKind(descriptor);
      return {
        tag: descriptor.tag,
        type: descriptor.type,
        name: clip(descriptor.name),
        id: clip(descriptor.id),
        label: clip(descriptor.label),
        ariaLabel: clip(descriptor.ariaLabel),
        placeholder: clip(descriptor.placeholder),
        nearText: clip(descriptor.nearText),
        required: descriptor.required,
        options: descriptor.options.length,
        kind,
        confidence,
        filled: isFilled(el),
      };
    }),
  }));
  const buttons = collectButtons(doc, win, page)
    .slice(0, DIAGNOSE_MAX_BUTTONS)
    .map((button) => ({ text: clip(button.text), kind: button.kind, tag: button.el.tagName.toLowerCase() }));
  return {
    url: win.location.href,
    title: clip(doc.title),
    hasApplicationForm: page.hasApplicationForm,
    lenient: Boolean(lenientScope?.isConnected),
    watching: Boolean(watchedScope?.isConnected),
    forms,
    buttons,
  };
}

function handleMessage(message) {
  switch (message?.type) {
    case "JT_SCAN":
      return scan(document, window, { explicit: message.explicit === true });
    case "JT_DIAGNOSE":
      return diagnose(document);
    case "JT_FILL":
      return fill(document, window, message);
    case "JT_CLICK":
      return click(document, message.id);
    case "JT_HIGHLIGHT_SUBMIT":
      return highlightSubmit(document);
    case "JT_NOTICE":
      return showNotice(document, message);
    case "JT_FOCUS_NEXT":
      return focusNextPending(document);
    default:
      return undefined;
  }
}

if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    let result;
    try {
      result = handleMessage(message);
    } catch {
      result = { error: "content_failed" };
    }
    if (result === undefined) return false;
    if (result && typeof result.then === "function") {
      result.then(sendResponse, () => sendResponse({ error: "content_failed" }));
      return true;
    }
    sendResponse(result);
    return false;
  });
}
