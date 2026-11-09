import {
  choiceLabel,
  collectForms,
  describeField,
  isFieldElement,
  isUsableControl,
  isVisible,
  normalizeText,
  radioGroup,
  textOf,
} from "./dom-labels.js";
import { classifyField, isDeniedField } from "./field-matcher.js";
import { classifyConsent } from "./consent-rules.js";
import { classifyButton, isClickable } from "./button-classifier.js";
import { pickApplicationForm } from "./form-scope.js";

const MAX_PAGE_TEXT_CHARS = 120000;
const MAX_LABEL_CHARS = 200;
const MAX_CONSENT_TEXT_CHARS = 300;
const MAX_BUTTON_TEXT_CHARS = 120;
const MAX_OTHER_BUTTONS = 60;
const HIGHLIGHT_OUTLINE = "3px solid #c2410c";
const HIGHLIGHT_OFFSET = "3px";
const ANSWER_OUTLINE = "2px dashed #c2410c";
const ANSWER_OFFSET = "2px";
const BUTTON_SELECTOR = 'button, input[type="submit"], input[type="button"], [role="button"], a[href]';
const FINAL_ACTION_PATTERN = /submit|send|finish|complete|confirm|відправ|надісл|надсил|заверш|підтверд|отправ|подтверд/i;
const STEP_TEXT_PATTERN = /(step|крок|шаг)\s*\d+\s*(of|з|із|из|\/)\s*\d+/i;
const STEP_SELECTOR =
  '[role="progressbar"], progress, [aria-current="step"], [class*="stepper"], [class*="wizard"], [class*="progress-step"]';
const PAGE_CHROME_SELECTOR =
  'header, nav, footer, [role="search"], [role="navigation"], [role="banner"], [role="contentinfo"]';
const DIAL_CODE_ONLY_PATTERN = /^\+\d{1,4}$/;
const PLACEHOLDER_OPTION_PATTERN =/^(-+|select|choose|please select|оберіть|виберіть|выберите)/i;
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
  const result = classifyField(descriptor);
  const isFile = descriptor.type === "file";
  if (result.kind === "cv" && !isFile) return { kind: "other", confidence: "low" };
  if (isFile && result.kind !== "cv") return { kind: "other", confidence: result.confidence };
  return result;
}

function countRecognized(described) {
  return described.filter(
    ({ descriptor }) =>
      descriptor.type !== "checkbox" && !isDeniedField(descriptor) && fieldKind(descriptor).kind !== "other",
  ).length;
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

function analyzePage(doc) {
  const forms = collectForms(doc).map((form) => ({
    ...form,
    described: form.fields.map((el) => ({ el, descriptor: describeField(el) })),
  }));
  const index = pickApplicationForm(
    forms.map((form) => ({ ...form.meta, recognizedCount: countRecognized(form.described) })),
  );
  const picked = Number.isInteger(index) ? (forms[index] ?? null) : null;
  const looseGroups = forms.filter(isLooseGroup);
  return {
    picked,
    looseGroups,
    hasApplicationForm: picked !== null,
    hasFormControls: picked !== null || looseGroups.some((group) => !group.el.closest(PAGE_CHROME_SELECTOR)),
    hasStepEvidence: picked !== null && hasSteps(picked.el),
  };
}

function isFilled(el) {
  const type = controlType(el);
  if (type === "file") return Boolean(el.files && el.files.length > 0);
  if (type === "radio") return radioGroup(el).some((radio) => radio.checked);
  if (type === "checkbox") return Boolean(el.checked);
  if (el.tagName === "SELECT") {
    const option = el.options[el.selectedIndex];
    return Boolean(option) && el.value !== "" && !PLACEHOLDER_OPTION_PATTERN.test(normalizeText(option.text));
  }
  const value = normalizeText(el.value);
  if (type === "tel" && DIAL_CODE_ONLY_PATTERN.test(value)) return false;
  return value !== "";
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

export function scan(doc, win) {
  registry.clear();
  const page = analyzePage(doc);
  const fields = [];
  const consents = [];
  const seenGroups = new Set();

  for (const { el, descriptor } of page.picked?.described ?? []) {
    if (isDeniedField(descriptor)) continue;
    if (descriptor.type === "checkbox") {
      consents.push(describeConsent(el, descriptor));
      continue;
    }
    if (descriptor.type === "radio") {
      const leader = radioGroup(el)[0];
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

function fillField(doc, win, item) {
  const { el, reason } = lookup(doc, item?.id, "field");
  if (!el) return reason;
  const value = item.value;
  if (typeof value !== "string" || !value.trim()) return "no_value";
  if (!isUsableControl(el, win)) return "not_fillable";
  const descriptor = describeField(el);
  if (isDeniedField(descriptor)) return "not_allowed";
  if (isFilled(el)) return "not_empty";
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
  const { decision } = classifyConsent({ text: consentText(descriptor), required: descriptor.required });
  if (decision !== "tick") return "not_allowed";
  return check(el, win) ? null : "rejected";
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
  dispatchChange(el, win);
  return el.files && el.files.length > 0 ? null : "rejected";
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
  const target =
    controlType(el) === "radio" ? (el.closest('fieldset, [role="radiogroup"]') ?? el.parentElement ?? el) : el;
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
  for (const item of payload?.fields ?? []) {
    const reason = attempt(() => fillField(doc, win, item));
    record(item?.id, reason);
    if (!reason && item?.ai) attempt(() => markAnswered(doc, item));
  }
  for (const id of payload?.ticks ?? []) record(id, attempt(() => tickConsent(doc, win, id)));
  for (const file of payload?.files ?? []) record(file?.id, attempt(() => attachFile(doc, win, file)));
  return { filled, failed };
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

function firstPendingField(page, win) {
  for (const { el, descriptor } of page.picked?.described ?? []) {
    if (!descriptor.required || isFilled(el)) continue;
    const target = pendingTarget(el);
    if (isVisible(target, win)) return target;
  }
  return null;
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

function handleMessage(message) {
  switch (message?.type) {
    case "JT_SCAN":
      return scan(document, window);
    case "JT_FILL":
      return fill(document, window, message);
    case "JT_CLICK":
      return click(document, message.id);
    case "JT_HIGHLIGHT_SUBMIT":
      return highlightSubmit(document);
    case "JT_NOTICE":
      return showNotice(document, message);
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
    sendResponse(result);
    return false;
  });
}
