const CONSENT_TEXT_LIMIT = 140;

const LETTER_ITEMS = {
  inserted: "run.item.letterInserted",
  skipped_no_text: "run.item.letterSkippedNoText",
  failed: "run.item.letterFailed",
};

const CV_ITEMS = {
  attached: "run.item.cvAttached",
  no_field: "run.item.cvNoField",
  failed: "run.item.cvFailed",
};

const STEP_ITEMS = {
  no_next: "run.item.stepsStopped",
  limit: "run.item.stepLimit",
};

const ANSWER_ITEMS = {
  failed: "run.item.answersFailed",
  limit: "run.item.answersLimit",
};

const SAVE_ITEMS = {
  saved: "run.item.saved",
  duplicate: "run.item.duplicate",
  failed: "run.item.saveFailed",
};

function item(key, params = {}) {
  return { key, params };
}

function summary(tone, key, params, items, action) {
  return { tone, headline: { key, params }, items, action };
}

function shorten(text) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  return value.length > CONSENT_TEXT_LIMIT ? `${value.slice(0, CONSENT_TEXT_LIMIT - 1).trimEnd()}…` : value;
}

function saveItems(report) {
  const items = [];
  if (SAVE_ITEMS[report.save]) items.push(item(SAVE_ITEMS[report.save]));
  if (report.letterSaved === "already_had") items.push(item("run.item.letterAlreadyHad"));
  if (report.letterSaved === "failed") items.push(item("run.item.letterSaveFailed"));
  return items;
}

function saveFailed(report) {
  return report.save === "failed" || report.letterSaved === "failed";
}

function answerItems(report) {
  const items = [];
  if (report.answeredCount > 0) items.push(item("run.item.answered", { count: report.answeredCount }));
  if (ANSWER_ITEMS[report.answers]) items.push(item(ANSWER_ITEMS[report.answers]));
  return items;
}

function formItems(report) {
  const items = [
    ...answerItems(report),
    ...(report.skipped ?? []).map((entry) => item("run.item.skipped", { label: entry.label, reason: entry.reason })),
  ];
  if (report.consentsLeft > 0) items.push(item("run.item.consentLeft", { count: report.consentsLeft }));
  for (const warning of report.warnings ?? []) items.push(item("run.item.consentWarn", { text: shorten(warning.text) }));
  if (LETTER_ITEMS[report.letter]) items.push(item(LETTER_ITEMS[report.letter]));
  if (CV_ITEMS[report.cv]) items.push(item(CV_ITEMS[report.cv]));
  if (STEP_ITEMS[report.stoppedReason]) items.push(item(STEP_ITEMS[report.stoppedReason], { steps: report.stepsTaken }));
  return [...items, ...saveItems(report)];
}

function isPartial(report) {
  return (
    (report.skipped ?? []).length > 0 ||
    (report.warnings ?? []).length > 0 ||
    (report.mismatches ?? []).length > 0 ||
    report.consentsLeft > 0 ||
    report.filledCount < report.totalFillable ||
    report.letter === "failed" ||
    report.letter === "skipped_no_text" ||
    report.cv === "failed" ||
    Boolean(ANSWER_ITEMS[report.answers]) ||
    saveFailed(report) ||
    Boolean(STEP_ITEMS[report.stoppedReason])
  );
}

function saveOnlySummary(report) {
  const items = saveItems(report);
  const [headline, ...rest] = items.length > 0 ? items : [item(SAVE_ITEMS.failed)];
  const tone = saveFailed(report) ? "partial" : "done";
  return summary(tone, headline.key, headline.params, rest, "none");
}

export function buildSummary(report) {
  if (report.blocked === "linkedin") return summary("blocked", "run.blocked.linkedin", {}, [], "none");
  if (report.blocked === "private") return summary("blocked", "run.blocked.private", {}, [], "none");
  if (report.onlySave) return saveOnlySummary(report);

  if (report.noForm) {
    const items = saveItems(report);
    if (report.externalApply) return summary("handoff", "run.handoff", {}, items, "continue_on_company_site");
    if (report.permissionMissing) return summary("needs_site", "run.needsSite", {}, items, "grant_site");
    return summary("nothing", "run.nothing", {}, items, "none");
  }

  const items = formItems(report);
  if (report.permissionMissing) return summary("needs_site", "run.needsSite", {}, items, "grant_site");
  if (isPartial(report)) {
    return summary(
      "partial",
      "run.partial",
      { filled: report.filledCount, total: report.totalFillable },
      items,
      "review_and_submit",
    );
  }
  const submitLabel = report.submit?.found ? (report.submit.label ?? "") : "";
  return summary("done", "run.done", { submit: submitLabel }, items, "review_and_submit");
}
