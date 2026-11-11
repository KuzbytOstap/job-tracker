const SUBMIT_WORDS = [
  /\bsubmit/,
  /\bsend\b/,
  /\bfinish\b/,
  /\bcomplete\b/,
  /\bconfirm\b/,
  /\bpay\b/,
  /\bbuy\b/,
  /відправ/,
  /надісл/,
  /підтверд/,
  /оплат/,
  /отправ/,
  /заверш/,
  /подтверд/,
  /wyślij/,
  /prześlij/,
  /zatwierdź/,
];

const NEXT_WORDS = [
  /\bnext\b/,
  /\bcontinue\b/,
  /далі/,
  /продовжи/,
  /наступн/,
  /далее/,
  /продолжи/,
  /следующ/,
  /\bdalej\b/,
];

const OPEN_WORDS = [
  /\bapply\b/,
  /\binterested\b/,
  /подати заявку/,
  /подати резюме/,
  /відгукн/,
  /откликн/,
  /подать заявку/,
  /подать резюме/,
  /сайті компанії/,
  /сайте компании/,
  /aplikuj/,
];

const NOT_ACTION_WORDS = [
  /choose file/,
  /select file/,
  /\bbrowse\b/,
  /\bdelete\b/,
  /\bremove\b/,
  /вибрати файл/,
  /обрати файл/,
  /видалити/,
  /выбрать файл/,
  /удалить/,
];

const NOT_OPEN_WORDS = [/\bnot interested\b/, /\bno longer interested\b/, /не цікав/, /не интерес/];

function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’ʼ`´‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}

export function classifyButton({ text, type, insideFormWithVisibleInputs, hasApplicationForm, hasStepEvidence }) {
  const normalized = normalize(text);
  const submitsForm = String(type ?? "").toLowerCase() === "submit" && Boolean(insideFormWithVisibleInputs);
  if (matchesAny(normalized, NOT_ACTION_WORDS)) return "other";
  if (matchesAny(normalized, SUBMIT_WORDS)) return "submit";
  if (matchesAny(normalized, NEXT_WORDS)) {
    if (hasStepEvidence) return "next";
    return submitsForm ? "submit" : "other";
  }
  if (matchesAny(normalized, OPEN_WORDS) && !matchesAny(normalized, NOT_OPEN_WORDS)) {
    if (insideFormWithVisibleInputs) return "submit";
    return hasApplicationForm ? "other" : "open";
  }
  return submitsForm ? "submit" : "other";
}

export function isProgressAction(text) {
  const normalized = normalize(text);
  if (!normalized || matchesAny(normalized, NOT_ACTION_WORDS)) return false;
  return matchesAny(normalized, SUBMIT_WORDS) || matchesAny(normalized, NEXT_WORDS);
}

export function isClickable(kind) {
  return kind === "open" || kind === "next";
}
