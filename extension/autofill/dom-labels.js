const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CONTROL_SELECTOR = 'input:not([type="hidden"]), select, textarea';
const EXCLUDED_INPUT_TYPES = new Set(["hidden", "submit", "button", "image", "reset"]);
const CHOICE_TYPES = new Set(["checkbox", "radio"]);
const PARENT_VISIBILITY_TYPES = new Set(["file", "checkbox", "radio"]);
const SKIPPED_TEXT_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "SELECT",
  "TEXTAREA",
  "OPTION",
  "BUTTON",
  "INPUT",
  "SVG",
]);
const FORMATTING_TAGS = new Set(["A", "ABBR", "B", "CODE", "EM", "I", "MARK", "S", "SMALL", "STRONG", "SUB", "SUP", "U"]);
const BOUNDARY_SELECTOR =
  'header, nav, footer, aside, dialog, [role="dialog"], [role="search"], [role="navigation"], [role="banner"], [role="contentinfo"]';
const SEARCH_NAME_PATTERN = /^(q|s|query|search|search_query|keywords?)$/i;
const SEARCH_ATTRIBUTE_PATTERN = /(^|[^a-z])search|пошук|поиск/i;
const REPORT_ATTRIBUTE_PATTERN = /flag|report|complain|abuse|скарг|жалоб/i;
const REPORT_FIELD_PATTERN = /(^|[_-])(flag|report|complain|abuse)([_-]|$)/i;
const REPORT_TEXT_PATTERN =
  /повідомити про проблему|поскаржитися|сообщить о проблеме|пожаловаться|report (a |an |this )?(problem|issue|job|vacancy)/i;
const SUBSCRIBE_ATTRIBUTE_PATTERN = /subscri|newsletter|mailchimp|mc4wp|mailing/i;
const SUBSCRIBE_TEXT_PATTERN = /subscri|newsletter|розсилк|підпис(ат|к)|рассылк|подпис(ат|к)/i;
const CONTACT_TEXT_PATTERN = /get in touch|contact us|зв.?яжіться|напишіть нам|свяжитесь|напишите нам/i;
const PERIPHERAL_SELECTOR = 'footer, [role="contentinfo"]';
const SCOPE_HEADING_SELECTOR = 'legend, h1, h2, h3, h4, h5, h6, button, input[type="submit"]';
const LETTER_PATTERN = /\p{L}/u;
const MAX_SEARCH_FORM_FIELDS = 3;
const MAX_LABEL_CHARS = 150;
const MAX_CHOICE_TEXT_CHARS = 1000;
const MAX_OPTIONS = 50;
const MAX_OPTION_LABEL_CHARS = 40;
const OPTION_GROUP_DEPTH = 3;
const PRECEDING = { forward: false, maxDepth: 8, maxControls: 2, maxLength: MAX_LABEL_CHARS };
const OWN_WRAPPER_PRECEDING = { forward: false, maxDepth: 1, maxControls: 1, maxLength: MAX_LABEL_CHARS };
const OWN_WRAPPER_FOLLOWING = { forward: true, maxDepth: 1, maxControls: 1, maxLength: MAX_LABEL_CHARS };
const CHOICE_FOLLOWING = { forward: true, maxDepth: 3, maxControls: 1, maxLength: MAX_CHOICE_TEXT_CHARS };

export function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function attribute(el, name) {
  return normalizeText(el.getAttribute(name));
}

function inputType(el) {
  return String(el.type || el.tagName).toLowerCase();
}

function isHiddenNode(node, win) {
  if (node.hidden) return true;
  if (!win) return false;
  const style = win.getComputedStyle(node);
  return style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse";
}

export function isVisible(el, win) {
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  }
  if (!win) return !el.closest("[hidden]");
  const own = win.getComputedStyle(el);
  if (own.visibility === "hidden" || own.visibility === "collapse") return false;
  for (let node = el; node; node = node.parentElement) {
    if (node.hidden || win.getComputedStyle(node).display === "none") return false;
  }
  return true;
}

export function isFieldElement(el) {
  if (!el || el.nodeType !== ELEMENT_NODE) return false;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return el.tagName === "INPUT" && !EXCLUDED_INPUT_TYPES.has(inputType(el));
}

function isTextEntry(el) {
  return el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !PARENT_VISIBILITY_TYPES.has(inputType(el)));
}

export function isUsableControl(el, win) {
  if (!isFieldElement(el)) return false;
  if (el.disabled || el.closest("fieldset[disabled]")) return false;
  if (isTextEntry(el) && el.readOnly) return false;
  const target = PARENT_VISIBILITY_TYPES.has(inputType(el)) && el.parentElement ? el.parentElement : el;
  return isVisible(target, win);
}

function appendText(node, win, parts) {
  if (node.nodeType === TEXT_NODE) {
    parts.push(node.nodeValue);
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;
  const tag = node.tagName.toUpperCase();
  if (SKIPPED_TEXT_TAGS.has(tag) || isHiddenNode(node, win)) return;
  if (tag === "BR") {
    parts.push(" ");
    return;
  }
  const separated = !FORMATTING_TAGS.has(tag);
  if (separated) parts.push(" ");
  for (const child of node.childNodes) appendText(child, win, parts);
  if (separated) parts.push(" ");
}

export function textOf(node, win) {
  const parts = [];
  if (node.nodeType === ELEMENT_NODE) {
    for (const child of node.childNodes) appendText(child, win, parts);
  } else {
    appendText(node, win, parts);
  }
  return normalizeText(parts.join(""));
}

function countControls(el) {
  return el.querySelectorAll(CONTROL_SELECTOR).length;
}

function containsControl(el) {
  return el.matches(CONTROL_SELECTOR) || el.querySelector(CONTROL_SELECTOR) !== null;
}

function labelsOtherControl(el, field) {
  if (el.tagName !== "LABEL" || !el.htmlFor || el.htmlFor === field.id) return false;
  const target = el.ownerDocument.getElementById(el.htmlFor);
  return Boolean(target) && target !== field;
}

function nameLabels(el) {
  const name = attribute(el, "name");
  if (!name || (el.labels && el.labels.length > 0) || el.ownerDocument.getElementById(name)) return [];
  const scope = el.form ?? el.ownerDocument;
  return [...scope.querySelectorAll("label[for]")].filter((label) => label.htmlFor === name);
}

function siblingText(sibling, win, maxLength) {
  if (sibling.nodeType === TEXT_NODE) return normalizeText(sibling.nodeValue);
  if (sibling.nodeType !== ELEMENT_NODE) return "";
  if (SKIPPED_TEXT_TAGS.has(sibling.tagName.toUpperCase()) || isHiddenNode(sibling, win)) return "";
  if ((sibling.textContent ?? "").length > maxLength * 4) return null;
  const text = textOf(sibling, win);
  return text.length > maxLength ? null : text;
}

function adjacentText(field, start, options, win) {
  const { forward, maxDepth, maxControls, maxLength } = options;
  const stop = field.form ?? null;
  let node = start;
  let collected = "";
  for (let depth = 0; depth < maxDepth; depth += 1) {
    const parent = node.parentElement;
    if (!parent) break;
    let blocked = false;
    for (
      let sibling = forward ? node.nextSibling : node.previousSibling;
      sibling;
      sibling = forward ? sibling.nextSibling : sibling.previousSibling
    ) {
      if (sibling.nodeType === ELEMENT_NODE && isHiddenNode(sibling, win)) continue;
      if (sibling.nodeType === ELEMENT_NODE && (containsControl(sibling) || labelsOtherControl(sibling, field))) {
        blocked = true;
        break;
      }
      const text = siblingText(sibling, win, maxLength);
      if (text === null) {
        blocked = true;
        break;
      }
      if (!text) continue;
      collected = normalizeText(forward ? `${collected} ${text}` : `${text} ${collected}`);
      if (LETTER_PATTERN.test(collected)) return collected;
    }
    if (blocked && !collected) break;
    if (parent === stop || parent.tagName === "BODY" || countControls(parent) > maxControls) break;
    node = parent;
  }
  return collected;
}

function explicitLabel(el, win) {
  const parts = [...(el.labels ?? []), ...nameLabels(el)].map((label) => textOf(label, win));
  for (const id of attribute(el, "aria-labelledby").split(" ").filter(Boolean)) {
    const target = el.ownerDocument.getElementById(id);
    if (target) parts.push(textOf(target, win));
  }
  return normalizeText(parts.filter(Boolean).join(" "));
}

export function choiceLabel(el) {
  const win = el.ownerDocument.defaultView;
  return explicitLabel(el, win) || attribute(el, "aria-label") || adjacentText(el, el, CHOICE_FOLLOWING, win);
}

export function radioGroup(el) {
  if (inputType(el) !== "radio" || !el.name) return [el];
  const owner = el.form ?? null;
  const scope = owner ?? el.ownerDocument;
  return [...scope.querySelectorAll('input[type="radio"]')].filter(
    (radio) => radio.name === el.name && (radio.form ?? null) === owner,
  );
}

function containerCheckboxes(el) {
  let node = el.parentElement;
  for (let depth = 0; node && depth < OPTION_GROUP_DEPTH; depth += 1, node = node.parentElement) {
    const boxes = [...node.querySelectorAll('input[type="checkbox"]')];
    if (boxes.length < 2) continue;
    const others = node.querySelectorAll(
      'input:not([type="checkbox"]):not([type="hidden"]), select, textarea',
    ).length;
    return others === 0 ? boxes : [el];
  }
  return [el];
}

export function checkboxGroup(el) {
  if (inputType(el) !== "checkbox") return [el];
  if (el.name) {
    const owner = el.form ?? null;
    const scope = owner ?? el.ownerDocument;
    const named = [...scope.querySelectorAll('input[type="checkbox"]')].filter(
      (box) => box.name === el.name && (box.form ?? null) === owner,
    );
    if (named.length >= 2) return named;
  }
  return containerCheckboxes(el);
}

export function isOptionGroup(el) {
  const group = checkboxGroup(el);
  if (group.length < 2) return false;
  return group.every((box) => {
    const label = normalizeText(choiceLabel(box));
    return label.length > 0 && label.length <= MAX_OPTION_LABEL_CHARS;
  });
}

function commonAncestor(elements) {
  let ancestor = elements[0].parentElement;
  while (ancestor && !elements.every((el) => ancestor.contains(el))) ancestor = ancestor.parentElement;
  return ancestor ?? elements[0].ownerDocument.body ?? elements[0].ownerDocument.documentElement;
}

function groupLabel(el, win, group) {
  const fieldset = el.closest("fieldset");
  const legend = fieldset?.querySelector("legend");
  if (legend) {
    const controls = fieldset.querySelectorAll('input:not([type="hidden"]), select, textarea').length;
    return controls <= group.length ? textOf(legend, win) : "";
  }
  const radiogroup = el.closest('[role="radiogroup"]');
  if (!radiogroup) return "";
  return attribute(radiogroup, "aria-label") || explicitLabel(radiogroup, win);
}

function fieldNearText(el, win) {
  const parent = el.parentElement;
  if (parent && countControls(parent) === 1) {
    const own =
      adjacentText(el, el, OWN_WRAPPER_PRECEDING, win) || adjacentText(el, el, OWN_WRAPPER_FOLLOWING, win);
    if (own) return own;
  }
  return adjacentText(el, el, PRECEDING, win);
}

export function describeField(el) {
  const win = el.ownerDocument.defaultView;
  const tag = el.tagName.toLowerCase();
  const type = inputType(el);
  const ariaLabel = attribute(el, "aria-label");
  const placeholder = attribute(el, "placeholder");
  let required = Boolean(el.required) || el.getAttribute("aria-required") === "true";
  let label = "";
  let nearText = "";
  let options = [];

  if (type === "radio") {
    const group = radioGroup(el);
    const start = group.length > 1 ? commonAncestor(group) : el;
    label = groupLabel(el, win, group);
    nearText = adjacentText(el, start, { ...PRECEDING, maxControls: group.length + 1 }, win);
    options = group.map((radio) => choiceLabel(radio)).filter(Boolean).slice(0, MAX_OPTIONS);
    required = required || group.some((radio) => radio.required);
  } else if (type === "checkbox" && isOptionGroup(el)) {
    const group = checkboxGroup(el);
    label = groupLabel(el, win, group);
    nearText = adjacentText(el, commonAncestor(group), { ...PRECEDING, maxControls: group.length + 1 }, win);
    options = group.map((box) => normalizeText(choiceLabel(box))).filter(Boolean).slice(0, MAX_OPTIONS);
    required = required || group.some((box) => box.required);
  } else if (CHOICE_TYPES.has(type)) {
    label = explicitLabel(el, win);
    nearText = adjacentText(el, el, CHOICE_FOLLOWING, win) || adjacentText(el, el, PRECEDING, win);
  } else {
    label = explicitLabel(el, win);
    nearText = fieldNearText(el, win);
    if (tag === "select") {
      options = [...el.options].map((option) => normalizeText(option.text)).filter(Boolean).slice(0, MAX_OPTIONS);
    }
  }

  required = required || /\*/.test(`${label} ${nearText} ${ariaLabel} ${placeholder}`);

  return {
    tag,
    type,
    name: attribute(el, "name"),
    id: attribute(el, "id"),
    autocomplete: attribute(el, "autocomplete").toLowerCase(),
    label,
    placeholder,
    ariaLabel,
    nearText,
    required,
    maxLength: typeof el.maxLength === "number" && el.maxLength > 0 ? el.maxLength : 0,
    options,
    optionGroup: type === "checkbox" && options.length > 0,
  };
}

function isSearchControl(el) {
  return inputType(el) === "search" || SEARCH_NAME_PATTERN.test(el.name ?? "");
}

function scopeAttributes(scope, names) {
  return names.map((name) => scope.getAttribute(name) ?? "").join(" ");
}

function isSearchScope(scope, fields) {
  if (scope.closest('[role="search"]')) return true;
  if (scope.tagName === "FORM" && SEARCH_ATTRIBUTE_PATTERN.test(scopeAttributes(scope, ["id", "name", "action", "aria-label"]))) {
    return true;
  }
  return fields.some(isSearchControl) && fields.length <= MAX_SEARCH_FORM_FIELDS;
}

function isReportScope(scope, controls, win) {
  if (controls.some((control) => REPORT_FIELD_PATTERN.test(control.name ?? "") || REPORT_FIELD_PATTERN.test(control.id ?? ""))) {
    return true;
  }
  if (scope.tagName !== "FORM") return false;
  if (REPORT_ATTRIBUTE_PATTERN.test(scopeAttributes(scope, ["id", "name", "action", "class"]))) return true;
  const headings = [...scope.querySelectorAll("legend, h1, h2, h3, h4, h5, h6, label")]
    .map((el) => textOf(el, win))
    .join(" ");
  if (REPORT_TEXT_PATTERN.test(headings)) return true;
  const buttons = [...scope.querySelectorAll("button")].map((el) => textOf(el, win)).filter(Boolean);
  return buttons.length > 0 && buttons.every((text) => REPORT_TEXT_PATTERN.test(text));
}

function scopeHeadings(scope, win) {
  return [...scope.querySelectorAll(SCOPE_HEADING_SELECTOR)]
    .map((el) => (el.tagName === "INPUT" ? normalizeText(el.value) : textOf(el, win)))
    .join(" ");
}

function isSubscribeScope(scope, hasFile, win) {
  if (!hasFile && scope.closest(PERIPHERAL_SELECTOR)) return true;
  if (scope.tagName !== "FORM") return false;
  if (SUBSCRIBE_ATTRIBUTE_PATTERN.test(scopeAttributes(scope, ["id", "name", "action", "class"]))) return true;
  return SUBSCRIBE_TEXT_PATTERN.test(scopeHeadings(scope, win));
}

function isContactScope(scope, hasFile, win) {
  if (hasFile || scope.tagName !== "FORM") return false;
  return CONTACT_TEXT_PATTERN.test(scopeHeadings(scope, win));
}

function describeScope(scope, fields, controls, win) {
  const hasFile = fields.some((field) => inputType(field) === "file");
  return {
    hasPassword: controls.some((control) => inputType(control) === "password"),
    isSearch: isSearchScope(scope, fields),
    isReport: isReportScope(scope, controls, win),
    isSubscribe: isSubscribeScope(scope, hasFile, win),
    isContact: isContactScope(scope, hasFile, win),
    hasFile,
    hasTextarea: fields.some((field) => field.tagName === "TEXTAREA"),
  };
}

export function collectForms(doc) {
  const win = doc.defaultView;
  const groups = [];

  for (const form of doc.querySelectorAll("form")) {
    const controls = [...form.elements].filter(isFieldElement);
    const fields = controls.filter((control) => isUsableControl(control, win));
    groups.push({ el: form, fields, meta: describeScope(form, fields, controls, win) });
  }

  const loose = new Map();
  for (const el of doc.querySelectorAll("input, select, textarea")) {
    if (el.form || !isUsableControl(el, win)) continue;
    const boundary = el.parentElement?.closest(BOUNDARY_SELECTOR) ?? doc.body ?? doc.documentElement;
    if (!loose.has(boundary)) loose.set(boundary, { fields: [], search: [] });
    loose.get(boundary)[isSearchControl(el) ? "search" : "fields"].push(el);
  }

  for (const bucket of loose.values()) {
    for (const fields of [bucket.fields, bucket.search]) {
      if (fields.length === 0) continue;
      const el = commonAncestor(fields);
      groups.push({ el, fields, meta: describeScope(el, fields, fields, win) });
    }
  }

  return groups;
}
