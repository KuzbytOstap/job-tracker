import { AppError, SignInRequiredError, TRACKER_URL, getBase64, getJson, patchJson, postJson } from "../api.js";
import { looksLikeJobPage } from "../page-heuristics.js";
import { isBlockedHost } from "./blocked-sites.js";
import { isClickable } from "./button-classifier.js";
import { buildFillPlan } from "./fill-plan.js";
import { buildFillValues } from "./profile-values.js";
import { buildSummary } from "./run-summary.js";
import { createVacancyScan } from "./vacancy-scan.js";
import { readFitEntry, vacancyKey } from "../fit-cache.js";
import { runVacancyPane, withVacancyPane } from "../vacancy-pane.js";

const MAX_STEPS = 8;
const STEP_TIMEOUT_MS = 10000;
const STEP_POLL_MS = 500;
const STEP_SETTLE_MS = 800;
const SCAN_ATTEMPTS = 10;
const SCAN_RETRY_MS = 200;
const HANDOFF_TTL_MS = 15 * 60 * 1000;
const HANDOFF_KEY = "jt-handoff";
const HANDOFF_TARGET_KEY = "jt-handoff-target";
const HANDOFF_BADGE = "→";
const TRACK_KEY_PREFIX = "jt-track:";
const STEP_FILL_DELAY_MS = 1500;
const ATTACH_SETTLE_MIN_MS = 2000;
const ATTACH_SETTLE_MAX_MS = 10000;
const ATTACH_QUIET_MS = 1500;
const PENDING_SUBMIT_MS = 60000;
const MAX_SUBMIT_TEXTS = 5;
const MAX_SUBMIT_TEXT_CHARS = 300;
const KEEP_ALIVE_MS = 20000;
const LOADER_FILE = "autofill/loader.js";
const MAX_VACANCY_CHARS = 50000;
const MIN_MAIN_TEXT_CHARS = 800;
const MIN_FRAME_TEXT_CHARS = 200;
const MAX_PAGE_TEXT_CHARS = 120000;
const MAX_JSON_LD = 5;
const CV_MIME = "application/pdf";
const CV_FALLBACK_NAME = "CV.pdf";
const KNOWN_SITES = ["djinni.co", "dou.ua"];
const MAX_QUESTIONS = 15;
const MAX_HINT_CHARS = 200;
const USABLE_CONFIDENCES = new Set(["high", "medium"]);
const AI_SKIPPED_KINDS = new Set(["cv", "coverLetter"]);
const AI_FALLBACK_REASONS = new Set(["no_value", "low_confidence"]);
const MAX_MISMATCHES = 3;
const MAX_MISMATCH_CHARS = 300;
const MAX_LABEL_TEXT_CHARS = 120;
const ANSWER_LANGUAGES = new Set(["uk", "en"]);
const QUESTION_TYPES = {
  text: "text",
  email: "text",
  tel: "text",
  textarea: "textarea",
  "select-one": "select",
  radio: "radio",
  checkbox: "radio",
  number: "number",
  url: "url",
};
const ANSWER_LIMIT_REASONS = new Set(["FORM_ANSWERS_LIMIT_REACHED", "TOKEN_LIMIT_REACHED"]);
const ORDERS = {
  fill_and_save: ["save", "letter", "fill"],
  fill: ["letter", "fill"],
  save: ["save"],
};

const activeRuns = new Map();
const stepFillTimers = new Map();

export function chooseOrder(mode) {
  return ORDERS[mode] ? [...ORDERS[mode]] : [];
}

function findClickable(scan, kind) {
  return (scan.buttons || []).find((button) => button.kind === kind && isClickable(button.kind)) || null;
}

export function nextAction({ scan, stepsTaken, permissionGranted }) {
  if (!scan) return "stop_nothing";
  if (!scan.hasApplicationForm && scan.externalApply) return "handoff";

  const kind = scan.hasApplicationForm ? "next" : "open";
  if (!findClickable(scan, kind)) return scan.hasApplicationForm ? "stop_done" : "stop_nothing";
  if (!permissionGranted) return "needs_site";
  if (stepsTaken >= MAX_STEPS) return "stop_limit";
  return scan.hasApplicationForm ? "click_next" : "click_open";
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const runKey = (tabId) => `jt-run:${tabId}`;

function trackKey(tabId) {
  return `${TRACK_KEY_PREFIX}${tabId}`;
}

async function writeTrack(tabId, application) {
  if (!application || !application.id) return;
  const current = await readSession(trackKey(tabId));
  const same = Boolean(current && current.applicationId === application.id);
  const submittedAt = same ? current.submittedAt || null : null;
  await writeSession({
    [trackKey(tabId)]: {
      ...(same ? current : {}),
      applicationId: application.id,
      company: application.company || null,
      position: application.position || null,
      draft: application.isDraft === true && !submittedAt,
      submittedAt,
    },
  });
}

async function readSession(key) {
  try {
    const stored = await chrome.storage.session.get(key);
    return stored[key] ?? null;
  } catch {
    return null;
  }
}

async function writeSession(items) {
  try {
    await chrome.storage.session.set(items);
  } catch {
    return;
  }
}

async function removeSession(keys) {
  try {
    await chrome.storage.session.remove(keys);
  } catch {
    return;
  }
}

function originOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : "";
  } catch {
    return "";
  }
}

function isKnownSite(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return KNOWN_SITES.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

async function hasSitePermission(origin) {
  if (!origin) return false;
  try {
    return await chrome.permissions.contains({ origins: [`${origin}/*`] });
  } catch {
    return false;
  }
}

async function setBadge(tabId, text) {
  try {
    await chrome.action.setBadgeText({ tabId, text });
  } catch {
    return;
  }
}

async function injectLoader(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [LOADER_FILE] });
    return true;
  } catch {
    return false;
  }
}

async function sendToTab(tabId, message) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    return response ?? null;
  } catch {
    return null;
  }
}

async function scanTab(tabId, explicit = true) {
  if (!(await injectLoader(tabId))) return null;
  for (let attempt = 0; attempt < SCAN_ATTEMPTS; attempt += 1) {
    const scan = await sendToTab(tabId, { type: "JT_SCAN", explicit });
    if (scan && Array.isArray(scan.fields)) return scan;
    await delay(SCAN_RETRY_MS);
  }
  return null;
}

function scanSignature(scan) {
  return JSON.stringify([
    scan.url,
    scan.hasApplicationForm,
    (scan.fields || []).map((field) => [field.kind, field.label, field.type]),
    (scan.buttons || []).map((button) => [button.kind, button.text]),
    scan.submit ? scan.submit.text : null,
  ]);
}

function isAllFilled(scan) {
  if (!scan.hasApplicationForm) return false;
  const recognized = scan.fields.filter((field) => field.kind !== "other" && field.confidence === "high");
  return recognized.length > 0 && recognized.every((field) => field.filled);
}

async function collectPage() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let previousLength = -1;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const length = document.body ? document.body.innerText.length : 0;
    if (length > 0 && length === previousLength) break;
    previousLength = length;
    await wait(250);
  }

  const meta = (selector) => {
    const element = document.querySelector(selector);
    const value = element ? element.getAttribute("content") : "";
    return value ? value.trim() : "";
  };

  const bodyText = document.body ? document.body.innerText : "";
  let mainText = "";
  for (const element of document.querySelectorAll("main, [role='main'], article")) {
    const text = element.innerText || "";
    if (text.length > mainText.length) mainText = text;
  }
  const titleSelectors = [
    '[data-testid="vj-job-title"]',
    '[data-testid="jobsearch-JobInfoHeader-title"]',
    ".jobsearch-JobInfoHeader-title",
  ];
  const companySelectors = [
    '[data-testid="company-info-metadata"]',
    '[data-testid="inlineHeader-companyName"]',
    '[data-company-name="true"]',
  ];
  const pick = (selectors) => selectors.map((selector) => document.querySelector(selector)).find(Boolean) || null;
  const openJob = new URL(location.href).searchParams.get("vjk");
  for (let attempt = 0; openJob && attempt < 12 && !pick(titleSelectors); attempt += 1) await wait(250);

  const selectedJob = document.querySelector('[data-testid="viewjob-main-content"]');
  const selectedTitle = pick(titleSelectors);
  const selectedCompany = pick(companySelectors);
  const jobTitle = selectedTitle ? selectedTitle.innerText.trim() : "";
  const jobCompany = selectedCompany ? (selectedCompany.innerText.split("\n")[0] || "").trim() : "";
  const selectedText = selectedJob ? selectedJob.innerText || "" : "";
  const pageText =
    selectedText.length >= 200
      ? selectedText
      : mainText.length >= 800 || mainText.length >= bodyText.length * 0.4
        ? mainText
        : bodyText;

  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => script.textContent || "")
    .filter((text) => text.includes("JobPosting"))
    .map((text) => text.slice(0, 100000))
    .slice(0, 5);

  return {
    isTop: window === window.top,
    title: jobTitle || (openJob ? "" : document.title) || "",
    siteName: jobCompany || meta('meta[property="og:site_name"]'),
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
    pageText,
    jsonLd,
  };
}

function mergeFrames(frames, tab) {
  const top = frames.find((frame) => frame.isTop);
  const subframes = frames
    .filter((frame) => !frame.isTop && frame.pageText.length >= MIN_FRAME_TEXT_CHARS)
    .sort((a, b) => b.pageText.length - a.pageText.length);

  const topText = top ? top.pageText : "";
  const pageText =
    topText.length >= MIN_MAIN_TEXT_CHARS || subframes.length === 0
      ? topText
      : [topText, ...subframes.map((frame) => frame.pageText)].filter(Boolean).join("\n\n");

  return {
    url: tab.url,
    title: ((top && top.title) || tab.title || "").slice(0, 500),
    siteName: ((top && top.siteName) || "").slice(0, 200),
    description: ((top && top.description) || "").slice(0, 2000),
    pageText: pageText.slice(0, MAX_PAGE_TEXT_CHARS),
    jsonLd: [...new Set(frames.flatMap((frame) => frame.jsonLd))].slice(0, MAX_JSON_LD),
  };
}

async function readPage(tab) {
  let results = [];
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: collectPage,
    });
  } catch {
    try {
      results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: collectPage,
      });
    } catch {
      results = [];
    }
  }

  const frames = (results || []).map((entry) => entry.result).filter(Boolean);
  if (frames.length === 0) return null;
  return withVacancyPane(mergeFrames(frames, tab), await runVacancyPane(tab.id, true));
}

async function readHandoff(tabId) {
  try {
    const stored = await chrome.storage.session.get([HANDOFF_KEY, HANDOFF_TARGET_KEY]);
    const handoff = stored[HANDOFF_KEY];
    if (!handoff || stored[HANDOFF_TARGET_KEY] !== tabId) return null;
    if (Date.now() - handoff.createdAt > HANDOFF_TTL_MS) {
      await removeSession([HANDOFF_KEY, HANDOFF_TARGET_KEY]);
      return null;
    }
    return handoff;
  } catch {
    return null;
  }
}

function createReport(cvId) {
  return {
    blocked: null,
    permissionMissing: false,
    noForm: false,
    filledCount: 0,
    totalFillable: 0,
    skipped: [],
    warnings: [],
    consentsLeft: 0,
    letter: "not_needed",
    cv: cvId ? "no_field" : "not_chosen",
    submit: { found: false, label: null },
    externalApply: null,
    stoppedReason: null,
    stepsTaken: 0,
    save: "not_requested",
    letterSaved: "not_applicable",
    onlySave: false,
    answers: "off",
    answeredCount: 0,
    mismatches: [],
  };
}

function createState(tabId, mode) {
  return {
    tabId,
    status: "running",
    phase: "scan",
    mode,
    stepsTaken: 0,
    report: null,
    summary: null,
    letter: null,
    applicationId: null,
    error: null,
  };
}

async function persist(run, patch) {
  if (run.removed) return;
  run.state = { ...run.state, ...patch };
  await writeSession({ [runKey(run.tabId)]: run.state });
}

async function setPhase(run, phase) {
  if (run.cancelled) return;
  await persist(run, { phase });
}

function errorPayload(error) {
  if (error instanceof AppError) return { key: error.key, params: error.params || {} };
  return { key: "errorGeneric", params: {} };
}

function finalReport(run) {
  const report = run.report;
  report.stepsTaken = run.stepsTaken;
  if (run.cancelled) report.stoppedReason = "cancelled";
  report.onlySave = !run.order.includes("fill");
  if (!report.blocked) report.noForm = report.onlySave ? true : !run.formSeen;
  const href = run.lastScan && run.lastScan.externalApply ? run.lastScan.externalApply.href : null;
  report.externalApply = href ? { href } : null;
  return { ...report, skipped: [...report.skipped], warnings: [...report.warnings] };
}

async function finishRun(run) {
  const report = finalReport(run);
  if (run.handoff) await setBadge(run.tabId, "");
  await persist(run, {
    status: run.cancelled ? "cancelled" : "done",
    stepsTaken: run.stepsTaken,
    report,
    summary: buildSummary(report),
    letter: run.letter,
    applicationId: run.application ? run.application.id : null,
    context: {
      cvId: run.cvId,
      company: run.company,
      position: run.position,
      vacancyText: run.vacancy.text.slice(0, MAX_VACANCY_CHARS),
      title: run.vacancy.title,
    },
  });
  if (run.formSeen && !run.cancelled) await rememberFill(run);
}

async function rememberFill(run) {
  const track = await readSession(trackKey(run.tabId));
  if (!track || track.submittedAt) return;
  let url = "";
  try {
    url = (await chrome.tabs.get(run.tabId)).url || "";
  } catch {
    return;
  }
  const formHost = hostOfUrl(url);
  if (!formHost) return;
  await writeSession({
    [trackKey(run.tabId)]: {
      ...track,
      formHost,
      lastFilledUrl: url,
      autoOptions: {
        cvId: run.cvId,
        answerQuestions: run.answerQuestions,
        answerHint: run.answerHint,
        language: run.language,
        noticeLabels: run.noticeLabels,
      },
    },
  });
}

async function fillNewStep(tabId, force) {
  stepFillTimers.delete(tabId);
  if (activeRuns.has(tabId)) return;
  const track = await readSession(trackKey(tabId));
  if (!track || track.submittedAt || !track.autoOptions || !track.formHost) return;
  let url = "";
  try {
    url = (await chrome.tabs.get(tabId)).url || "";
  } catch {
    return;
  }
  const pending = Number.isFinite(track.pendingSubmitAt) && Date.now() - track.pendingSubmitAt <= PENDING_SUBMIT_MS;
  if (hostOfUrl(url) !== track.formHost) {
    if (pending) await markSubmitted(tabId);
    return;
  }
  if (!force && !pending && url === track.lastFilledUrl) return;
  const scan = await scanTab(tabId);
  if (!scan) return;
  if (!scan.hasApplicationForm) {
    if (pending) await markSubmitted(tabId);
    return;
  }
  await writeSession({ [trackKey(tabId)]: { ...track, lastFilledUrl: url, pendingSubmitAt: null } });
  await startRun({ ...track.autoOptions, tabId, mode: "fill" });
}

async function judgeSubmitMessages(tabId, texts) {
  const track = await readSession(trackKey(tabId));
  if (!track || !track.applicationId || track.submittedAt) return { outcome: "unknown" };
  const clean = (Array.isArray(texts) ? texts : [])
    .filter((text) => typeof text === "string" && text.trim())
    .map((text) => text.trim().slice(0, MAX_SUBMIT_TEXT_CHARS))
    .slice(0, MAX_SUBMIT_TEXTS);
  if (clean.length === 0) return { outcome: "unknown" };
  let outcome = "unknown";
  try {
    const result = await postJson("/api/profile/submit-outcome", { texts: clean });
    if (result && result.status === "ok") outcome = result.outcome;
  } catch {
    return { outcome: "unknown" };
  }
  if (outcome === "sent") await markSubmitted(tabId);
  return { outcome };
}

async function markSubmitPending(tabId) {
  const track = await readSession(trackKey(tabId));
  if (!track || track.submittedAt) return false;
  await writeSession({ [trackKey(tabId)]: { ...track, pendingSubmitAt: Date.now() } });
  return true;
}

function scheduleStepFill(tabId, force = false) {
  const previous = stepFillTimers.get(tabId);
  clearTimeout(previous && previous.timer);
  const forced = force || Boolean(previous && previous.force);
  stepFillTimers.set(tabId, {
    force: forced,
    timer: setTimeout(() => fillNewStep(tabId, forced), STEP_FILL_DELAY_MS),
  });
}

async function failRun(run, error) {
  if (run.cancelled) {
    await finishRun(run);
    return;
  }
  await persist(run, { status: "error", error: errorPayload(error), stepsTaken: run.stepsTaken });
}

function vacancyLooksValid(run) {
  const text = run.vacancy.text || "";
  if (!text.trim()) return false;
  if (run.vacancy.trusted) return true;
  return looksLikeJobPage({ title: run.vacancy.title || "", pageText: text, jsonLd: [] });
}

async function withCheckedLabels(capture, url) {
  const checked = await readFitEntry(vacancyKey(url || "", capture ? capture.vacancyId : ""));
  if (!capture || !checked) return { capture, checked };
  return {
    checked,
    capture: { ...capture, title: checked.title || capture.title, siteName: checked.company || capture.siteName },
  };
}

async function saveApplication(run) {
  try {
    if (run.handoff && run.handoff.applicationId) {
      run.application = await getJson(`/api/applications/${encodeURIComponent(run.handoff.applicationId)}`);
      run.report.save = "duplicate";
    } else {
      const read =
        run.handoff && run.handoff.capture
          ? { capture: run.handoff.capture, checked: null }
          : await withCheckedLabels(await readPage(run.tab), run.tab.url);
      const { capture, checked } = read;
      if (!capture) {
        run.report.save = "failed";
        run.report.permissionMissing = !run.permissionGranted;
        return;
      }
      const response = await postJson("/api/applications/from-page", {
        ...capture,
        draft: run.order.includes("fill"),
        ...(checked && checked.analysis ? { fitAnalysis: checked.analysis } : {}),
      });
      if (response.status !== "created" && response.status !== "duplicate") {
        run.report.save = "failed";
        return;
      }
      run.application = response.application;
      run.report.save = response.status === "created" ? "saved" : "duplicate";
    }
  } catch (error) {
    if (error instanceof SignInRequiredError) throw error;
    run.application = null;
    run.report.save = "failed";
    return;
  }

  const application = run.application;
  run.company = application.company || run.company;
  run.position = application.position || run.position;
  if (application.jobPostingText) {
    run.vacancy = { text: application.jobPostingText, title: run.vacancy.title, trusted: true };
  }
  await persist(run, { applicationId: application.id });
  await writeTrack(run.tabId, application);
}

async function generateLetter(run) {
  if (!vacancyLooksValid(run)) {
    run.report.letter = "skipped_no_text";
    return;
  }
  await setPhase(run, "letter");
  const body = {
    vacancyText: run.vacancy.text.slice(0, MAX_VACANCY_CHARS),
    company: run.company,
    position: run.position,
  };
  if (run.cvId) body.cvId = run.cvId;
  try {
    const outcome = await postJson("/api/profile/cover-letter", body);
    if (outcome.status === "ok" && outcome.letter) {
      run.letter = outcome.letter;
      await persist(run, { letter: run.letter });
    } else {
      run.report.letter = "failed";
    }
  } catch (error) {
    if (error instanceof SignInRequiredError) throw error;
    run.report.letter = "failed";
  }
}

async function cvFileName(cvId) {
  try {
    const cvs = await getJson("/api/profile/cvs");
    const cv = Array.isArray(cvs) ? cvs.find((item) => item.id === cvId) : null;
    return cv && cv.fileName ? cv.fileName : CV_FALLBACK_NAME;
  } catch {
    return CV_FALLBACK_NAME;
  }
}

async function loadCv(run) {
  try {
    const base64 = await getBase64(`/api/profile/cvs/${encodeURIComponent(run.cvId)}/file`);
    run.cvFile = { name: await cvFileName(run.cvId), mime: CV_MIME, base64 };
  } catch (error) {
    if (error instanceof SignInRequiredError) throw error;
    run.report.cv = "failed";
  }
}

function hasOpenField(scan, kind) {
  return scan.fields.some((field) => field.kind === kind && field.confidence === "high" && !field.filled);
}

async function prepareAssets(run, scan) {
  let fetched = false;
  if (run.order.includes("letter") && !run.letterAttempted && hasOpenField(scan, "coverLetter")) {
    run.letterAttempted = true;
    fetched = true;
    await generateLetter(run);
  }
  if (run.cvId && !run.cvAttempted && hasOpenField(scan, "cv")) {
    run.cvAttempted = true;
    fetched = true;
    await loadCv(run);
  }
  return fetched;
}

function recordFill(run, scan, plan, files, result) {
  const report = run.report;
  const fieldsById = new Map(scan.fields.map((field) => [field.id, field]));
  const labelOf = (id) => (fieldsById.get(id) ? fieldsById.get(id).label : "");
  const kindOf = (id) => (fieldsById.get(id) ? fieldsById.get(id).kind : "other");
  const filled = new Set(result.filled || []);
  const targets = [...plan.fields.map((field) => field.id), ...files.map((file) => file.id)];
  const counted = plan.skipped.filter((item) => !fieldsById.get(item.id) || fieldsById.get(item.id).type !== "file");

  report.filledCount += targets.filter((id) => filled.has(id)).length;
  report.totalFillable += targets.length + counted.length;

  for (const item of counted) {
    report.skipped.push({ kind: item.kind, label: labelOf(item.id), reason: item.reason });
    if (AI_FALLBACK_REASONS.has(item.reason) && labelOf(item.id)) run.aiLabels.add(labelOf(item.id));
  }
  for (const item of result.failed || []) {
    if (targets.includes(item.id)) {
      report.skipped.push({ kind: kindOf(item.id), label: labelOf(item.id), reason: item.reason || "failed" });
    }
  }

  for (const field of plan.fields) {
    if (kindOf(field.id) !== "coverLetter") continue;
    if (filled.has(field.id)) report.letter = "inserted";
    else if (report.letter !== "inserted") report.letter = "failed";
  }
  for (const file of files) {
    if (filled.has(file.id)) report.cv = "attached";
    else if (report.cv !== "attached") report.cv = "failed";
  }

  for (const warning of plan.warnings) {
    if (run.warningTexts.has(warning.text)) continue;
    run.warningTexts.add(warning.text);
    report.warnings.push({ kind: warning.kind, text: warning.text });
  }
  for (const consent of scan.consents || []) {
    const left = consent.required && consent.decision !== "tick" && consent.decision !== "warn";
    const tickFailed = plan.ticks.includes(consent.id) && !filled.has(consent.id);
    if (!consent.checked && (left || tickFailed)) run.consentTexts.add(consent.text);
  }
  report.consentsLeft = run.consentTexts.size;
}

function fillSignature(scan) {
  return JSON.stringify((scan.fields || []).map((field) => [field.label, field.type, field.filled]));
}

async function waitForQuiet(run, scan) {
  const started = Date.now();
  let last = fillSignature(scan);
  let lastChange = started;
  let latest = scan;
  while (!run.cancelled && Date.now() - started < ATTACH_SETTLE_MAX_MS) {
    await delay(STEP_POLL_MS);
    const next = await scanTab(run.tabId);
    if (!next) continue;
    latest = next;
    const signature = fillSignature(next);
    if (signature !== last) {
      last = signature;
      lastChange = Date.now();
      continue;
    }
    if (Date.now() - started >= ATTACH_SETTLE_MIN_MS && Date.now() - lastChange >= ATTACH_QUIET_MS) break;
  }
  return latest;
}

async function attachCvFirst(run, scan) {
  if (!run.cvFile) return scan;
  const plan = buildFillPlan({ scan, values: run.values, letter: null, cvChosen: true });
  if (plan.files.length === 0) return scan;
  const files = plan.files.map((file) => ({ id: file.id, ...run.cvFile }));
  const response = await sendToTab(run.tabId, { type: "JT_FILL", fields: [], ticks: [], files });
  const filled = new Set((response && response.filled) || []);
  const labels = new Map(scan.fields.map((field) => [field.id, field.label]));
  const report = run.report;
  report.totalFillable += files.length;
  report.filledCount += files.filter((file) => filled.has(file.id)).length;
  if (files.some((file) => filled.has(file.id))) report.cv = "attached";
  else if (report.cv !== "attached") report.cv = "failed";
  const failed = response && Array.isArray(response.failed) ? response.failed : files.map((file) => ({ id: file.id }));
  for (const item of failed) {
    report.skipped.push({ kind: "cv", label: labels.get(item.id) || "", reason: item.reason || "no_response" });
  }
  return waitForQuiet(run, scan);
}

async function fillPass(run, scan) {
  if (!scan.hasApplicationForm) return;
  run.formSeen = true;

  const fetched = await prepareAssets(run, scan);
  if (run.cancelled) return;
  const current = fetched ? (await scanTab(run.tabId)) || scan : scan;
  if (!current.hasApplicationForm || run.cancelled) return;
  if (current !== scan && !(await staysOnStartSite(run, current))) return;

  await setPhase(run, "fill");
  const target = await attachCvFirst(run, current);
  if (run.cancelled || !target.hasApplicationForm) return;
  const plan = buildFillPlan({
    scan: target,
    values: { ...run.values, position: run.position },
    letter: run.letter,
    cvChosen: Boolean(run.cvFile),
  });
  const files = run.cvFile ? plan.files.map((file) => ({ id: file.id, ...run.cvFile })) : [];
  const fields = plan.fields.map((field) => ({ id: field.id, value: field.value }));
  const response = await sendToTab(run.tabId, { type: "JT_FILL", fields, ticks: plan.ticks, files });
  const result = response || {
    filled: [],
    failed: [...fields, ...files].map((item) => ({ id: item.id, reason: "no_response" })),
  };
  recordFill(run, target, plan, files, result);
  if (run.answerQuestions && !run.cancelled) await answerQuestions(run);
}

function isOpenQuestion(run, field) {
  if (field.filled || !field.label || !QUESTION_TYPES[field.type] || AI_SKIPPED_KINDS.has(field.kind)) return false;
  return field.kind === "other" || run.aiLabels.has(field.label);
}

function openQuestions(run, scan, limit) {
  return scan.fields
    .filter((field) => isOpenQuestion(run, field))
    .slice(0, limit)
    .map((field) => ({
      id: field.id,
      label: field.label,
      type: QUESTION_TYPES[field.type],
      options: Array.isArray(field.options) ? field.options : [],
      maxLength: field.maxLength > 0 ? field.maxLength : null,
      required: Boolean(field.required),
    }));
}

async function requestAnswers(run, questions) {
  const body = {
    questions,
    vacancyText: vacancyLooksValid(run) ? run.vacancy.text.slice(0, MAX_VACANCY_CHARS) : "",
    company: run.company,
    position: run.position,
  };
  if (run.cvId) body.cvId = run.cvId;
  if (run.application && run.application.id) body.applicationId = run.application.id;
  if (run.sourceHost) body.sourceHost = run.sourceHost;
  body.language = run.language;
  try {
    const outcome = await postJson("/api/profile/form-answers", body);
    if (outcome.status === "ok" && Array.isArray(outcome.answers)) return outcome;
    run.report.answers = ANSWER_LIMIT_REASONS.has(outcome.reason) ? "limit" : "failed";
  } catch (error) {
    if (error instanceof SignInRequiredError) throw error;
    run.report.answers = "failed";
  }
  return null;
}

function recordAnswers(run, questions, filled) {
  const report = run.report;
  const answered = questions.filter((question) => filled.has(question.id));
  report.answeredCount += answered.length;
  report.filledCount += answered.length;
  for (const question of answered) {
    const index = report.skipped.findIndex((entry) => entry.label === question.label && entry.reason === "unknown");
    if (index >= 0) report.skipped.splice(index, 1);
  }
  if (report.answers !== "failed" && report.answers !== "limit") {
    report.answers = report.answeredCount > 0 ? "answered" : "none";
  }
}

async function reportMismatches(run, mismatches) {
  const fresh = (Array.isArray(mismatches) ? mismatches : [])
    .filter((text) => typeof text === "string" && text.trim())
    .map((text) => text.trim().slice(0, MAX_MISMATCH_CHARS))
    .filter((text) => !run.report.mismatches.includes(text));
  if (fresh.length === 0) return;
  run.report.mismatches = [...run.report.mismatches, ...fresh].slice(0, MAX_MISMATCHES);
  await sendToTab(run.tabId, {
    type: "JT_NOTICE",
    title: run.noticeLabels.title,
    close: run.noticeLabels.close,
    items: run.report.mismatches,
  });
}

function answerHint(run, item) {
  const basis = typeof item.basis === "string" ? item.basis.trim().slice(0, MAX_HINT_CHARS) : "";
  return basis ? `${run.answerHint}\n${basis}` : run.answerHint;
}

async function answerQuestions(run) {
  const remaining = MAX_QUESTIONS - run.questionsAsked;
  if (remaining <= 0) return;
  const scan = await scanTab(run.tabId);
  if (!scan || !scan.hasApplicationForm || run.cancelled) return;
  const questions = openQuestions(run, scan, remaining);
  if (questions.length === 0) return;

  run.questionsAsked += questions.length;
  await setPhase(run, "answers");
  const outcome = await requestAnswers(run, questions);
  if (!outcome || run.cancelled) return;
  await reportMismatches(run, outcome.mismatches);

  const fields = outcome.answers
    .filter((item) => USABLE_CONFIDENCES.has(item.confidence) && typeof item.answer === "string" && item.answer.trim())
    .map((item) => ({ id: item.id, value: item.answer, ai: true, hint: answerHint(run, item) }));
  if (fields.length === 0) {
    recordAnswers(run, questions, new Set());
    return;
  }
  const response = await sendToTab(run.tabId, { type: "JT_FILL", fields, ticks: [], files: [] });
  recordAnswers(run, questions, new Set((response && response.filled) || []));
}

async function waitForChange(run, before) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline && !run.cancelled) {
    await delay(STEP_POLL_MS);
    const scan = await scanTab(run.tabId);
    if (scan && scanSignature(scan) !== before) {
      await delay(STEP_SETTLE_MS);
      return (await scanTab(run.tabId)) || scan;
    }
  }
  return null;
}

async function takeStep(run, scan, kind) {
  const button = findClickable(scan, kind);
  if (!button || run.cancelled) return null;

  await setPhase(run, "steps");
  const before = scanSignature(scan);
  const result = await sendToTab(run.tabId, { type: "JT_CLICK", id: button.id });
  if (result && !result.clicked) return null;

  run.stepsTaken += 1;
  run.report.stepsTaken = run.stepsTaken;
  if (!run.cancelled) await persist(run, { stepsTaken: run.stepsTaken });
  return waitForChange(run, before);
}

function applyStop(run, action, scan) {
  if (action === "stop_limit") run.report.stoppedReason = "limit";
  if (action === "needs_site") run.report.permissionMissing = true;
  if (action === "stop_done" && scan.hasStepEvidence && !scan.submit) run.report.stoppedReason = "no_next";
}

async function staysOnStartSite(run, scan) {
  let tab;
  try {
    tab = await chrome.tabs.get(run.tabId);
  } catch {
    return false;
  }
  return [tab.url || "", (scan && scan.url) || ""].every(
    (url) => originOf(url) === run.startOrigin && !isBlockedHost(url).blocked,
  );
}

async function fillAndStep(run) {
  let scan = await scanTab(run.tabId);
  if (!scan) {
    run.report.permissionMissing = !run.permissionGranted;
    return;
  }

  while (!run.cancelled) {
    if (!(await staysOnStartSite(run, scan))) {
      run.report.stoppedReason = "no_next";
      return;
    }
    run.lastScan = scan;
    await fillPass(run, scan);
    if (run.cancelled) return;

    const current = (await scanTab(run.tabId)) || scan;
    if (!(await staysOnStartSite(run, current))) {
      run.report.stoppedReason = "no_next";
      return;
    }
    run.lastScan = current;
    const action = nextAction({ scan: current, stepsTaken: run.stepsTaken, permissionGranted: run.permissionGranted });

    if (action === "click_open" || action === "click_next") {
      const next = await takeStep(run, current, action === "click_open" ? "open" : "next");
      if (!next) {
        if (!run.cancelled) run.report.stoppedReason = "no_next";
        return;
      }
      scan = next;
      continue;
    }

    applyStop(run, action, current);
    return;
  }
}

async function highlightSubmit(run) {
  if (!run.formSeen || run.cancelled) return;
  const result = await sendToTab(run.tabId, { type: "JT_HIGHLIGHT_SUBMIT" });
  if (result) run.report.submit = { found: Boolean(result.found), label: result.label ?? null };
}

async function storeLetter(run) {
  const { report, application } = run;
  if (report.letter !== "inserted" || !application) return;
  if (report.save !== "saved" && report.save !== "duplicate") return;
  if (application.coverLetterText) {
    report.letterSaved = "already_had";
    return;
  }
  try {
    await patchJson(`/api/applications/${encodeURIComponent(application.id)}`, {
      coverLetterText: run.letter,
      expectedUpdatedAt: application.updatedAt,
    });
    report.letterSaved = "saved";
  } catch {
    report.letterSaved = "failed";
  }
}

async function performRun(run) {
  run.tab = await chrome.tabs.get(run.tabId);
  const url = run.tab.url || "";
  const origin = originOf(url);
  run.startOrigin = origin;
  run.vacancy = run.handoff
    ? { text: run.handoff.vacancyText || "", title: run.handoff.title || "", trusted: false }
    : { text: "", title: run.tab.title || "", trusted: false };

  if (origin && origin === originOf(TRACKER_URL)) throw new AppError("errorOwnSite");
  if (origin) {
    const blocked = isBlockedHost(url);
    if (blocked.blocked) {
      run.report.blocked = blocked.reason;
      return;
    }
  }
  if (!origin) {
    run.report.permissionMissing = true;
    if (run.order.includes("save")) run.report.save = "failed";
    return;
  }

  run.permissionGranted = isKnownSite(url) || (await hasSitePermission(origin));

  if (run.order.includes("fill")) {
    const scan = await scanTab(run.tabId);
    if (!scan) {
      run.report.permissionMissing = !run.permissionGranted;
      if (run.order.includes("save")) run.report.save = "failed";
      return;
    }
    run.lastScan = scan;
    if (!run.handoff) run.vacancy = { text: scan.pageText || "", title: scan.title || run.vacancy.title, trusted: false };
    if (!run.sourceHost && scan.referrerHost) run.sourceHost = scan.referrerHost;

    await setPhase(run, "profile");
    run.values = buildFillValues(await getJson("/api/profile"));
  }

  if (run.order.includes("save")) {
    await setPhase(run, "save");
    await saveApplication(run);
  }
  if (run.cancelled || !run.order.includes("fill")) return;

  await fillAndStep(run);
  if (run.cancelled) return;
  await highlightSubmit(run);
  await storeLetter(run);
}

function startKeepAlive() {
  return setInterval(() => {
    try {
      Promise.resolve(chrome.runtime.getPlatformInfo()).catch(() => undefined);
    } catch {
      return;
    }
  }, KEEP_ALIVE_MS);
}

async function executeRun(run) {
  const keepAlive = startKeepAlive();
  try {
    await performRun(run);
    await finishRun(run);
  } catch (error) {
    await failRun(run, error);
  } finally {
    clearInterval(keepAlive);
    activeRuns.delete(run.tabId);
  }
}

function labelText(value) {
  return typeof value === "string" ? value.slice(0, MAX_LABEL_TEXT_CHARS) : "";
}

function hostOfUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

async function startRun({ tabId, mode, cvId, answerQuestions, answerHint, language, noticeLabels }) {
  if (!Number.isInteger(tabId)) return { ok: false, error: "invalid_tab" };
  if (!ORDERS[mode]) return { ok: false, error: "invalid_mode" };
  if (activeRuns.has(tabId)) return { ok: false, error: "already_running" };

  const chosenCv = typeof cvId === "string" && cvId ? cvId : null;
  const run = {
    tabId,
    mode,
    order: chooseOrder(mode),
    cvId: chosenCv,
    answerQuestions: answerQuestions === true,
    answerHint: typeof answerHint === "string" ? answerHint.slice(0, MAX_HINT_CHARS) : "",
    language: ANSWER_LANGUAGES.has(language) ? language : "en",
    noticeLabels: {
      title: labelText(noticeLabels && noticeLabels.title),
      close: labelText(noticeLabels && noticeLabels.close),
    },
    sourceHost: "",
    questionsAsked: 0,
    cancelled: false,
    removed: false,
    stepsTaken: 0,
    state: createState(tabId, mode),
    report: createReport(chosenCv),
    tab: null,
    startOrigin: "",
    handoff: null,
    permissionGranted: false,
    values: null,
    vacancy: { text: "", title: "", trusted: false },
    company: null,
    position: null,
    application: null,
    letter: null,
    letterAttempted: false,
    cvFile: null,
    cvAttempted: false,
    formSeen: false,
    lastScan: null,
    warningTexts: new Set(),
    consentTexts: new Set(),
    aiLabels: new Set(),
  };
  activeRuns.set(tabId, run);

  run.handoff = await readHandoff(tabId);
  if (run.handoff) {
    run.company = run.handoff.company;
    run.position = run.handoff.position;
    run.sourceHost = run.handoff.sourceHost || "";
    if (!run.cvId && run.handoff.cvId) {
      run.cvId = run.handoff.cvId;
      run.report.cv = "no_field";
    }
  }

  await persist(run, {});
  executeRun(run);
  return { ok: true };
}

async function cancelRun(tabId) {
  const run = activeRuns.get(tabId);
  if (!run) return false;
  run.cancelled = true;
  const report = finalReport(run);
  await persist(run, {
    status: "cancelled",
    stepsTaken: run.stepsTaken,
    report,
    summary: buildSummary(report),
  });
  return true;
}

async function getRun(tabId) {
  const state = await readSession(runKey(tabId));
  if (state && state.status === "running" && !activeRuns.has(tabId)) {
    const orphaned = { ...state, status: "error", error: { key: "errorGeneric", params: {} } };
    await writeSession({ [runKey(tabId)]: orphaned });
    return orphaned;
  }
  return state;
}

async function probeTab(tabId) {
  const result = {
    blocked: null,
    origin: "",
    siteGranted: false,
    isKnownSite: false,
    hasApplicationForm: false,
    allFilled: false,
    externalApply: null,
    handoff: null,
  };

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return result;
  }
  const url = tab.url || "";
  const origin = originOf(url);
  if (!origin) return result;

  result.origin = origin;
  const blocked = isBlockedHost(url);
  if (blocked.blocked) {
    result.blocked = blocked.reason;
    return result;
  }
  if (origin === originOf(TRACKER_URL)) return result;

  result.isKnownSite = isKnownSite(url);
  result.siteGranted = await hasSitePermission(origin);
  result.handoff = await readHandoff(tabId);

  const active = activeRuns.get(tabId);
  const scan = active ? active.lastScan : await scanTab(tabId, false);
  if (scan) {
    result.hasApplicationForm = Boolean(scan.hasApplicationForm);
    result.allFilled = isAllFilled(scan);
    result.externalApply = scan.externalApply && scan.externalApply.href ? { href: scan.externalApply.href } : null;
  }
  return result;
}

function safeHref(href) {
  return originOf(href) ? href : null;
}

async function applicationLabels(applicationId) {
  try {
    const application = await getJson(`/api/applications/${encodeURIComponent(applicationId)}`);
    return { company: application.company || null, position: application.position || null };
  } catch {
    return {};
  }
}

function pickAutoStart(options) {
  if (!options || typeof options !== "object") return null;
  return {
    cvId: typeof options.cvId === "string" && options.cvId ? options.cvId : null,
    answerQuestions: options.answerQuestions === true,
    answerHint: typeof options.answerHint === "string" ? options.answerHint : "",
    language: options.language,
    noticeLabels: options.noticeLabels && typeof options.noticeLabels === "object" ? options.noticeLabels : null,
  };
}

async function openExternal(tabId, autoStart) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return false;
  }
  if (!originOf(tab.url || "") || isBlockedHost(tab.url).blocked) return false;

  const scan = await scanTab(tabId, false);
  const state = await readSession(runKey(tabId));
  const stateHref = state && state.report && state.report.externalApply ? state.report.externalApply.href : null;
  const href = safeHref((scan && scan.externalApply && scan.externalApply.href) || stateHref || "");
  if (!href) return false;

  const context = (state && state.context) || {};
  const applicationId = (state && state.applicationId) || null;
  const labels =
    applicationId && (!context.company || !context.position) ? await applicationLabels(applicationId) : {};

  const handoff = {
    sourceTabId: tabId,
    vacancyText: (context.vacancyText || (scan && scan.pageText) || "").slice(0, MAX_VACANCY_CHARS),
    title: context.title || (scan && scan.title) || tab.title || "",
    applicationId,
    company: context.company || labels.company || null,
    position: context.position || labels.position || null,
    cvId: context.cvId ?? null,
    sourceHost: hostOfUrl(tab.url || ""),
    capture: applicationId ? null : (await withCheckedLabels(await readPage(tab), tab.url)).capture,
    autoStart: pickAutoStart(autoStart),
    autoStarted: false,
    createdAt: Date.now(),
  };

  let created;
  try {
    created = await chrome.tabs.create({ url: href, openerTabId: tabId, index: tab.index + 1 });
  } catch {
    return false;
  }
  const track = await readSession(trackKey(tabId));
  await writeSession({
    [HANDOFF_KEY]: handoff,
    [HANDOFF_TARGET_KEY]: created.id,
    ...(track ? { [trackKey(created.id)]: track } : {}),
  });
  await setBadge(created.id, HANDOFF_BADGE);
  return true;
}

async function markSubmitted(tabId) {
  const track = await readSession(trackKey(tabId));
  if (!track || !track.applicationId) return false;
  if (track.submittedAt) return true;
  try {
    await postJson(`/api/applications/${encodeURIComponent(track.applicationId)}/submitted`, {});
  } catch {
    return false;
  }
  await writeSession({ [trackKey(tabId)]: { ...track, draft: false, submittedAt: Date.now() } });
  return true;
}

async function revertSubmitted(tabId) {
  const track = await readSession(trackKey(tabId));
  if (!track || !track.applicationId) return false;
  try {
    const result = await postJson(`/api/applications/${encodeURIComponent(track.applicationId)}/draft`, {});
    if (!result.application || !result.application.isDraft) return false;
  } catch {
    return false;
  }
  await writeSession({ [trackKey(tabId)]: { ...track, draft: true, submittedAt: null } });
  return true;
}

async function diagnoseTab(tabId) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return { ok: false };
  }
  const page = (await injectLoader(tabId)) ? await sendToTab(tabId, { type: "JT_DIAGNOSE" }) : null;
  const state = await readSession(runKey(tabId));
  const track = await readSession(trackKey(tabId));
  return {
    ok: true,
    report: {
      version: chrome.runtime.getManifest().version,
      createdAt: new Date().toISOString(),
      url: tab.url || "",
      page,
      run: state ? { status: state.status, mode: state.mode, summary: state.summary, report: state.report } : null,
      track: track
        ? {
            draft: Boolean(track.draft),
            submitted: Boolean(track.submittedAt),
            formHost: track.formHost || null,
            pendingSubmitAt: track.pendingSubmitAt || null,
          }
        : null,
    },
  };
}

async function focusNextField(tabId) {
  if (!(await injectLoader(tabId))) return { found: false, remaining: 0 };
  return (await sendToTab(tabId, { type: "JT_FOCUS_NEXT" })) || { found: false, remaining: 0 };
}

async function autoStartHandoff(tabId) {
  if (activeRuns.has(tabId)) return;
  const handoff = await readHandoff(tabId);
  if (!handoff || !handoff.autoStart || handoff.autoStarted) return;
  await writeSession({ [HANDOFF_KEY]: { ...handoff, autoStarted: true } });
  await startRun({ ...handoff.autoStart, tabId, mode: "fill_and_save" });
}

async function canUseSite(url) {
  const origin = originOf(url);
  if (!origin || origin === originOf(TRACKER_URL)) return "failed";
  if (isBlockedHost(url).blocked) return "blocked";
  if (isKnownSite(url) || (await hasSitePermission(origin))) return "ok";
  return "needs_site";
}

const vacancyScan = createVacancyScan({
  postJson,
  readPage,
  readSession,
  writeSession,
  canUseSite,
  startKeepAlive,
});

const HANDLERS = {
  JT_PROBE: (message) => probeTab(message.tabId),
  JT_RUN_START: (message) => startRun(message),
  JT_RUN_CANCEL: async (message) => ({ ok: await cancelRun(message.tabId) }),
  JT_RUN_GET: async (message) => ({ run: await getRun(message.tabId) }),
  JT_OPEN_EXTERNAL: async (message) => ({ ok: await openExternal(message.tabId, message.autoStart) }),
  JT_MARK_SUBMITTED: async (message) => ({ ok: await markSubmitted(message.tabId) }),
  JT_REVERT_SUBMITTED: async (message) => ({ ok: await revertSubmitted(message.tabId) }),
  JT_FOCUS_NEXT: (message) => focusNextField(message.tabId),
  JT_DIAGNOSE: (message) => diagnoseTab(message.tabId),
  JT_FIT_CHECK: (message) => vacancyScan.checkFit(message.tabId),
  JT_SCAN_START: (message) => vacancyScan.start(message.tabId, message.target, false),
  JT_SCAN_NEXT: (message) => vacancyScan.nextPage(message.tabId),
  JT_SCAN_CONTINUE: (message) => vacancyScan.start(message.tabId, message.target, true),
  JT_SCAN_STOP: async (message) => ({ ok: vacancyScan.stop(message.tabId) }),
  JT_SCAN_SHOW: async (message) => ({ ok: await vacancyScan.show(message.tabId, message.jk) }),
};

const TAB_HANDLERS = {
  JT_SUBMITTED: async (_message, tabId) => ({ ok: await markSubmitted(tabId) }),
  JT_SUBMIT_PENDING: async (_message, tabId) => ({ ok: await markSubmitPending(tabId) }),
  JT_SUBMIT_TEXT: (message, tabId) => judgeSubmitMessages(tabId, message.texts),
  JT_NEXT_STEP: async (_message, tabId) => {
    scheduleStepFill(tabId, true);
    return { ok: true };
  },
};

function handleMessage(message, sender, sendResponse) {
  if (!message || typeof message.type !== "string") return false;
  if (!sender || sender.id !== chrome.runtime.id) return false;

  if (sender.tab) {
    const handler = TAB_HANDLERS[message.type];
    if (!handler || !Number.isInteger(sender.tab.id) || sender.frameId !== 0) return false;
    handler(message, sender.tab.id).then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }

  if (!HANDLERS[message.type]) return false;
  HANDLERS[message.type](message).then(sendResponse, () => sendResponse({ ok: false, error: "failed" }));
  return true;
}

async function refreshHandoffBadge(tabId) {
  if (await readHandoff(tabId)) await setBadge(tabId, HANDOFF_BADGE);
}

function handleTabUpdated(tabId, changeInfo) {
  if ((changeInfo.url || changeInfo.status === "loading") && !activeRuns.has(tabId)) removeSession(runKey(tabId));
  if (changeInfo.status === "complete") {
    refreshHandoffBadge(tabId);
    autoStartHandoff(tabId);
  }
  if (changeInfo.url || changeInfo.status === "complete") scheduleStepFill(tabId);
}

async function handleTabRemoved(tabId) {
  const scheduled = stepFillTimers.get(tabId);
  clearTimeout(scheduled && scheduled.timer);
  stepFillTimers.delete(tabId);
  const run = activeRuns.get(tabId);
  if (run) {
    run.cancelled = true;
    run.removed = true;
  }
  await removeSession([runKey(tabId), trackKey(tabId), vacancyScan.forget(tabId)]);
  const stored = await readSession(HANDOFF_TARGET_KEY);
  if (stored === tabId) await removeSession([HANDOFF_KEY, HANDOFF_TARGET_KEY]);
}

export function registerOrchestrator() {
  chrome.runtime.onMessage.addListener(handleMessage);
  chrome.tabs.onUpdated.addListener(handleTabUpdated);
  chrome.tabs.onRemoved.addListener(handleTabRemoved);
}
