import { TRACKER_URL } from "./config.js";
import { AppError, SignInRequiredError, request } from "./api.js";
import { createTranslator, detectLanguage } from "./strings.js";
import { isPrivatePage, looksLikeJobPage } from "./page-heuristics.js";

const LANGUAGE_REQUEST_TIMEOUT_MS = 2500;
const MIN_MAIN_TEXT_CHARS = 800;
const MIN_FRAME_TEXT_CHARS = 200;
const MAX_PAGE_TEXT_CHARS = 120000;
const MAX_JSON_LD = 5;
const LOADING_STEP_MS = 2200;
const SPARK_COUNT = 12;
const LOADING_STEPS = ["loadingStep1", "loadingStep2", "loadingStep3"];
const VIEWS = ["idle", "loading", "result", "confirm", "error"];
const MAX_CVS = 5;
const RUN_KEY_PREFIX = "jt-run:";
const SUMMARY_ACTION_TEXT = {
  review_and_submit: "run.action.review",
  continue_on_company_site: "run.action.continue",
  grant_site: "run.action.grant",
};
const SUMMARY_ACTION_BUTTON = {
  continue_on_company_site: "run.cta.continueOnSite",
  grant_site: "run.cta.grantSite",
};

const $ = (id) => document.getElementById(id);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let lang = "en";
let t = createTranslator("en");
let currentTab = null;
let capture = null;
let lastConfirm = false;
let loadingTimer = null;

const model = {
  view: "idle",
  response: null,
  error: null,
  retry: true,
  undone: false,
  undoFailed: false,
  createdId: null,
  loadingStepKey: LOADING_STEPS[0],
};

const ANSWER_PREFERENCE_KEY = "jt-answer-questions";

const autofill = {
  tabId: null,
  probe: null,
  run: null,
  runFromStorage: false,
  cvs: [],
  cvId: null,
  answerQuestions: true,
  starting: false,
  cancelling: false,
  notice: null,
  announced: "",
};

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
  const pageText =
    mainText.length >= 800 || mainText.length >= bodyText.length * 0.4 ? mainText : bodyText;

  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => script.textContent || "")
    .filter((text) => text.includes("JobPosting"))
    .map((text) => text.slice(0, 100000))
    .slice(0, 5);

  return {
    isTop: window === window.top,
    title: document.title || "",
    siteName: meta('meta[property="og:site_name"]'),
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

  return mergeFrames(
    results.map((entry) => entry.result).filter(Boolean),
    tab,
  );
}

async function postCapture(payload) {
  const response = await request("/api/applications/from-page", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (response.status === 401) throw new SignInRequiredError();

  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    if (body && body.details && body.details.code === "SELF_URL") throw new AppError("errorOwnSite");
    if (body && body.details && body.details.code === "PRIVATE_PAGE") throw new AppError("errorPrivatePage");
    if (body && body.error) throw new Error(body.error);
    throw new AppError("errorRequest", { status: response.status });
  }
  return body;
}

async function deleteApplication(id) {
  const response = await request(`/api/applications/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new AppError("errorRequest", { status: response.status });
}

function stopLoadingSteps() {
  if (loadingTimer !== null) {
    clearInterval(loadingTimer);
    loadingTimer = null;
  }
}

function showLoadingStep(key) {
  model.loadingStepKey = key;
  const text = $("loading-text");
  text.classList.remove("step-in");
  void text.offsetWidth;
  text.textContent = t(key);
  text.classList.add("step-in");
}

function startLoadingSteps() {
  stopLoadingSteps();
  let index = 0;
  showLoadingStep(LOADING_STEPS[0]);
  loadingTimer = setInterval(() => {
    index = Math.min(index + 1, LOADING_STEPS.length - 1);
    showLoadingStep(LOADING_STEPS[index]);
  }, LOADING_STEP_MS);
}

function show(view, state = view) {
  model.view = view;
  for (const name of VIEWS) {
    $(`view-${name}`).hidden = name !== view;
  }
  $("app").dataset.state = state;
  if (view === "loading") {
    startLoadingSteps();
  } else {
    stopLoadingSteps();
  }
}

function setStageCard(label, host) {
  $("monogram").textContent = (label || "J").trim().charAt(0).toUpperCase() || "J";
  $("card-host").textContent = host;
}

function platformLabel(application) {
  if (application.customPlatform && application.customPlatform.name) {
    return application.customPlatform.name;
  }
  const label = t(`platform.${application.platform}`);
  return label === `platform.${application.platform}` ? application.platform : label;
}

function fallbackReasonLabel(reason) {
  const key = `fallback.${reason}`;
  const label = t(key);
  return label === key ? t("fallback.default") : label;
}

function renderReasons(application) {
  const reasons = (application.reviewReasons || [])
    .map((reason) => {
      if (reason === "platform" && application.suggestedPlatformName) {
        return t("reason.platformSuggested", { name: application.suggestedPlatformName });
      }
      const label = t(`reason.${reason}`);
      return label === `reason.${reason}` ? null : label;
    })
    .filter(Boolean);

  const list = $("result-reasons");
  list.replaceChildren();
  for (const reason of reasons) {
    const item = document.createElement("li");
    item.textContent = reason;
    list.append(item);
  }
  $("result-review").hidden = reasons.length === 0 || model.undone;
}

function renderResult() {
  const { response } = model;
  const application = response.application;
  const isDuplicate = response.status === "duplicate";

  $("result-title").textContent = `${application.company} · ${application.position}`;
  $("result-sub").textContent = [platformLabel(application), application.salaryExpectation]
    .filter(Boolean)
    .join(" · ");
  $("open-tracker").href = `${TRACKER_URL}/`;

  let status;
  if (model.undoFailed) status = t("undoFailed");
  else if (model.undone) status = t("statusRemoved");
  else if (isDuplicate) status = t("statusDuplicate");
  else if (response.extraction === "ai") status = t("statusAdded");
  else status = t("statusAddedLimited", { reason: fallbackReasonLabel(response.fallbackReason) });
  $("result-status").textContent = status;

  $("undo").hidden = isDuplicate || model.undone;
  $("undo").disabled = false;

  if (isDuplicate) {
    $("result-review").hidden = true;
  } else {
    renderReasons(application);
  }
}

function renderError() {
  const { error } = model;
  const signInRequired = error instanceof SignInRequiredError;
  $("error-message").textContent =
    error instanceof AppError ? t(error.key, error.params) : error.message || t("errorGeneric");
  $("sign-in").hidden = !signInRequired;
  $("retry").hidden = !model.retry;
}

function showError(error, retry = true) {
  model.error = error;
  model.retry = retry;
  renderError();
  show("error");
}

function handleResponse(response) {
  if (response.status === "needs_confirmation") {
    showConfirm("confirmBody");
    return;
  }

  model.response = response;
  model.undone = false;
  model.undoFailed = false;
  model.createdId = response.status === "created" ? response.application.id : null;
  setStageCard(response.application.company, hostOf(currentTab.url));
  renderResult();
  show("result", response.status === "duplicate" ? "duplicate" : "success");
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function showConfirm(bodyKey) {
  const body = $("confirm-body");
  body.dataset.i18n = bodyKey;
  body.textContent = t(bodyKey);
  show("confirm");
}

async function run(confirmNotVacancy) {
  lastConfirm = confirmNotVacancy;
  show("loading");

  try {
    if (!capture) capture = await readPage(currentTab);
    if (!confirmNotVacancy && !looksLikeJobPage(capture)) {
      showConfirm("confirmBodyLocal");
      return;
    }
    const payload = confirmNotVacancy ? { ...capture, confirmNotVacancy: true } : capture;
    handleResponse(await postCapture(payload));
  } catch (error) {
    showError(error);
  }
}

async function undo() {
  if (!model.createdId) return;

  $("undo").disabled = true;
  try {
    await deleteApplication(model.createdId);
    model.createdId = null;
    model.undone = true;
    model.undoFailed = false;
  } catch {
    model.undoFailed = true;
  }
  renderResult();
}

async function sendMessage(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    return null;
  }
}

function isRunning() {
  return Boolean(autofill.run && autofill.run.status === "running");
}

function translateKey(key, params = {}) {
  const text = t(key, params);
  return text === key ? t("errorGeneric") : text;
}

function summaryParams(params, report) {
  const merged = {
    filled: report ? report.filledCount : "",
    total: report ? report.totalFillable : "",
    steps: report ? report.stepsTaken : "",
    count: report ? report.consentsLeft : "",
    ...(params || {}),
  };
  const label =
    typeof merged.submit === "string" && merged.submit
      ? merged.submit
      : report && report.submit && report.submit.label;
  merged.submit = label ? t("run.quoted", { text: label }) : t("run.submitFallback");
  return merged;
}

function handoffTitle(handoff) {
  return [handoff.position, handoff.company].filter(Boolean).join(" · ") || handoff.title || "";
}

function renderRunSummary() {
  const { run } = autofill;
  const panel = $("run-summary");
  const headline = $("run-headline");
  const items = $("run-items");
  const actionText = $("run-action");
  const actionButton = $("run-action-button");

  const alerts = $("run-alerts");
  const alertList = $("run-alerts-list");
  alertList.replaceChildren();
  alerts.hidden = true;
  items.replaceChildren();
  items.hidden = true;
  actionText.hidden = true;
  actionButton.hidden = true;
  $("run-sign-in").hidden = true;
  $("run-letter").hidden = true;

  if (!run || run.status === "running") {
    panel.hidden = true;
    headline.textContent = "";
    return;
  }

  panel.hidden = false;

  if (run.status === "error") {
    const key = run.error && run.error.key ? run.error.key : "errorGeneric";
    panel.dataset.tone = "blocked";
    headline.textContent = translateKey(key, (run.error && run.error.params) || {});
    $("run-sign-in").hidden = key !== "errorSignIn";
    return;
  }

  const { summary, report } = run;
  const lines = [];
  const mismatches = (report && Array.isArray(report.mismatches) ? report.mismatches : []).filter(
    (text) => typeof text === "string" && text,
  );
  for (const text of mismatches) {
    const entry = document.createElement("li");
    entry.textContent = text;
    alertList.append(entry);
  }
  alerts.hidden = mismatches.length === 0;

  if (summary) {
    if (run.status === "cancelled") lines.push(t("run.cancelled"));
    panel.dataset.tone = summary.tone;
    headline.textContent = t(summary.headline.key, summaryParams(summary.headline.params, report));
    for (const item of summary.items || []) {
      lines.push(t(item.key, summaryParams(item.params, report)));
    }
    const textKey = SUMMARY_ACTION_TEXT[summary.action];
    if (textKey && summary.headline.key !== "run.done") {
      actionText.textContent = t(textKey, summaryParams({}, report));
      actionText.hidden = false;
    }
    const buttonKey = SUMMARY_ACTION_BUTTON[summary.action];
    if (buttonKey) {
      actionButton.textContent = t(buttonKey);
      actionButton.dataset.action = summary.action;
      actionButton.hidden = false;
    }
  } else {
    panel.dataset.tone = "nothing";
    headline.textContent = t(run.status === "cancelled" ? "run.cancelled" : "run.nothing");
  }

  for (const line of lines) {
    const item = document.createElement("li");
    item.textContent = line;
    items.append(item);
  }
  items.hidden = lines.length === 0;

  if (run.letter) {
    $("run-letter-text").textContent = run.letter;
    $("run-letter").hidden = false;
  }
}

function renderCvs(visible, disabled) {
  const select = $("run-cv");
  $("run-cv-field").hidden = !visible || autofill.cvs.length === 0;
  select.disabled = disabled;
  $("run-answers-field").hidden = !visible;
  $("run-answers").disabled = disabled;
  $("run-answers").checked = autofill.answerQuestions;

  const options = autofill.cvs.map((cv) => {
    const option = document.createElement("option");
    option.value = cv.id;
    option.textContent = cv.isPrimary ? t("run.cvPrimary", { label: cv.label }) : cv.label;
    return option;
  });
  const none = document.createElement("option");
  none.value = "";
  none.textContent = t("run.cvNone");
  select.replaceChildren(...options, none);
  select.value = autofill.cvId ?? "";
}

function announce(text) {
  if (text === autofill.announced) return;
  autofill.announced = text;
  $("run-live").textContent = text;
}

function renderAutofill() {
  const { probe, run } = autofill;
  if (!probe) {
    $("autofill").hidden = true;
    return;
  }
  $("autofill").hidden = false;

  const running = isRunning();
  const busy = running || autofill.starting;
  const blocked = Boolean(probe.blocked);
  const summaryAction = run && !running && run.summary ? run.summary.action : "none";
  const canHandoff = !blocked && !probe.hasApplicationForm && Boolean(probe.externalApply);
  const saveOnly = Boolean(probe.hasApplicationForm && probe.allFilled);
  const showControls = !blocked && !running;
  const showStart = showControls && !canHandoff;

  $("run-blocked").hidden = !blocked;
  $("run-blocked").textContent = blocked ? t(`run.blocked.${probe.blocked}`) : "";

  $("run-handoff").hidden = blocked || !probe.handoff;
  $("run-handoff").textContent =
    !blocked && probe.handoff ? t("run.handoffContinue", { title: handoffTitle(probe.handoff) }) : "";

  renderRunSummary();

  $("run-progress").hidden = !running;
  $("run-phase").textContent = running
    ? t(`run.phase.${run.phase}`, { steps: run.stepsTaken || 0 })
    : "";
  $("run-cancel").disabled = autofill.cancelling;

  $("run-notice").hidden = !autofill.notice;
  $("run-notice").textContent = autofill.notice ? translateKey(autofill.notice) : "";

  let hintKey = "run.hintFill";
  if (canHandoff) hintKey = "run.handoff";
  else if (saveOnly) hintKey = "run.hintAllFilled";
  else if (!probe.hasApplicationForm) hintKey = "run.hintOpenForm";
  $("run-hint").hidden = !showControls || (canHandoff && summaryAction === "continue_on_company_site");
  $("run-hint").textContent = t(hintKey);

  $("run-continue").hidden =
    !showControls || !canHandoff || summaryAction === "continue_on_company_site";

  const grantInSummary = summaryAction === "grant_site" && !probe.siteGranted;
  $("run-site").hidden = !showControls || probe.isKnownSite || grantInSummary;
  $("run-site-text").textContent = t(probe.siteGranted ? "run.siteAllowed" : "run.siteNotAllowed");
  $("run-grant").hidden = Boolean(probe.siteGranted);
  $("run-forget").hidden = !probe.siteGranted;

  $("run-start").hidden = !showStart;
  $("run-fill-save").hidden = saveOnly;
  $("run-fill").hidden = saveOnly;
  $("run-save").hidden = !saveOnly;
  for (const id of ["run-fill-save", "run-fill", "run-save"]) {
    $(id).disabled = busy;
  }

  renderCvs(showStart && !saveOnly, busy);

  if (model.view === "idle") $("app").dataset.state = running ? "loading" : "idle";

  let announcement = "";
  if (blocked) announcement = $("run-blocked").textContent;
  else if (running) announcement = $("run-phase").textContent;
  else if (run) announcement = $("run-headline").textContent;
  announce(announcement);
}

async function refreshProbe() {
  const probe = await sendMessage({ type: "JT_PROBE", tabId: autofill.tabId });
  if (probe && typeof probe.origin === "string") autofill.probe = probe;
  renderAutofill();
}

function applyRun(run) {
  const wasRunning = isRunning();
  autofill.run = run || null;
  const finished = wasRunning && !isRunning();
  if (finished) autofill.cancelling = false;
  renderAutofill();

  if (finished) {
    const active = document.activeElement;
    if (!active || active === document.body || active === $("run-cancel")) {
      $("run-headline").focus();
    }
    refreshProbe();
  }
}

function onStorageChanged(changes, area) {
  if (area !== "session" || autofill.tabId === null) return;
  const change = changes[`${RUN_KEY_PREFIX}${autofill.tabId}`];
  if (!change) return;
  autofill.runFromStorage = true;
  applyRun(change.newValue);
}

async function startRun(mode) {
  if (autofill.starting || isRunning()) return;
  autofill.starting = true;
  autofill.notice = null;
  renderAutofill();

  const response = await sendMessage({
    type: "JT_RUN_START",
    tabId: autofill.tabId,
    mode,
    cvId: mode === "save" ? null : autofill.cvId,
    answerQuestions: mode !== "save" && autofill.answerQuestions,
    answerHint: t("run.answerHint"),
    language: lang,
    noticeLabels: { title: t("run.mismatchTitle"), close: t("run.noticeClose") },
  });
  autofill.starting = false;

  if (!response || !response.ok) {
    autofill.notice = (response && response.error) || "errorGeneric";
    renderAutofill();
    return;
  }

  if (!autofill.run || autofill.run.status !== "running") {
    const current = await sendMessage({ type: "JT_RUN_GET", tabId: autofill.tabId });
    if (current && current.run) {
      applyRun(current.run);
      return;
    }
  }
  renderAutofill();
}

async function cancelRun() {
  autofill.cancelling = true;
  renderAutofill();
  const response = await sendMessage({ type: "JT_RUN_CANCEL", tabId: autofill.tabId });
  if (!response || !response.ok) {
    autofill.cancelling = false;
    renderAutofill();
  }
}

function siteOrigins() {
  return [`${autofill.probe.origin}/*`];
}

function grantSite() {
  if (!autofill.probe || !autofill.probe.origin) return;
  autofill.notice = null;
  chrome.permissions
    .request({ origins: siteOrigins() })
    .then((granted) => {
      autofill.notice = granted ? null : "run.permissionDenied";
      return refreshProbe();
    })
    .catch(() => {
      autofill.notice = "run.permissionDenied";
      renderAutofill();
    });
}

function forgetSite() {
  if (!autofill.probe || !autofill.probe.origin) return;
  autofill.notice = null;
  chrome.permissions
    .remove({ origins: siteOrigins() })
    .then(() => refreshProbe())
    .catch(() => {
      autofill.notice = "errorGeneric";
      renderAutofill();
    });
}

async function openExternal() {
  autofill.notice = null;
  const response = await sendMessage({ type: "JT_OPEN_EXTERNAL", tabId: autofill.tabId });
  if (!response || !response.ok) {
    autofill.notice = "errorGeneric";
    renderAutofill();
  }
}

function runSummaryAction() {
  if ($("run-action-button").dataset.action === "grant_site") {
    grantSite();
    return;
  }
  openExternal();
}

async function loadCvs() {
  try {
    const response = await request("/api/profile/cvs", { method: "GET" });
    if (!response.ok) return [];
    const body = await response.json();
    return Array.isArray(body) ? body.slice(0, MAX_CVS) : [];
  } catch {
    return [];
  }
}

function setupAutofill() {
  $("run-sign-in").href = `${TRACKER_URL}/sign-in`;
  $("run-fill-save").addEventListener("click", () => startRun("fill_and_save"));
  $("run-fill").addEventListener("click", () => startRun("fill"));
  $("run-save").addEventListener("click", () => startRun("save"));
  $("run-cancel").addEventListener("click", cancelRun);
  $("run-grant").addEventListener("click", grantSite);
  $("run-forget").addEventListener("click", forgetSite);
  $("run-continue").addEventListener("click", openExternal);
  $("run-action-button").addEventListener("click", runSummaryAction);
  $("run-cv").addEventListener("change", (event) => {
    autofill.cvId = event.target.value || null;
  });
  $("run-answers").addEventListener("change", (event) => {
    autofill.answerQuestions = event.target.checked;
    saveAnswerPreference(autofill.answerQuestions);
  });
}

function subscribeRunChanges() {
  try {
    chrome.storage.onChanged.addListener(onStorageChanged);
  } catch {
    return;
  }
}

async function loadAnswerPreference() {
  try {
    const stored = await chrome.storage.local.get(ANSWER_PREFERENCE_KEY);
    return stored[ANSWER_PREFERENCE_KEY] !== false;
  } catch {
    return true;
  }
}

function saveAnswerPreference(enabled) {
  try {
    Promise.resolve(chrome.storage.local.set({ [ANSWER_PREFERENCE_KEY]: enabled })).catch(() => undefined);
  } catch {
    return;
  }
}

async function initAutofill(tabId) {
  autofill.tabId = tabId;
  autofill.answerQuestions = await loadAnswerPreference();
  subscribeRunChanges();

  const [probe, current] = await Promise.all([
    sendMessage({ type: "JT_PROBE", tabId }),
    sendMessage({ type: "JT_RUN_GET", tabId }),
  ]);
  if (probe && typeof probe.origin === "string") autofill.probe = probe;
  if (!autofill.runFromStorage && current) autofill.run = current.run || null;
  renderAutofill();

  if (!autofill.probe || autofill.probe.blocked) return;

  const cvs = await loadCvs();
  const preferred = autofill.probe.handoff ? autofill.probe.handoff.cvId : null;
  const chosen =
    cvs.find((cv) => cv.id === preferred) || cvs.find((cv) => cv.isPrimary) || cvs[0] || null;
  autofill.cvs = cvs;
  autofill.cvId = chosen ? chosen.id : null;
  renderAutofill();
}

function applyStaticTranslations() {
  document.documentElement.lang = lang;
  for (const element of document.querySelectorAll("[data-i18n]")) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of document.querySelectorAll("[data-i18n-label]")) {
    element.setAttribute("aria-label", t(element.dataset.i18nLabel));
  }
  for (const button of document.querySelectorAll("[data-lang]")) {
    button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
  }
}

function setLanguage(next, persist) {
  lang = next;
  t = createTranslator(next);
  applyStaticTranslations();

  if (model.view === "result") renderResult();
  if (model.view === "error") renderError();
  if (model.view === "loading") $("loading-text").textContent = t(model.loadingStepKey);
  renderAutofill();

  if (persist) {
    saveAccountLanguage(next);
    try {
      chrome.storage.local.set({ lang: next });
    } catch {
      return;
    }
  }
}

function createSparks() {
  const sparks = $("sparks");
  for (let index = 0; index < SPARK_COUNT; index += 1) {
    const spark = document.createElement("i");
    spark.className = "spark";
    spark.style.setProperty("--a", `${index * (360 / SPARK_COUNT)}deg`);
    sparks.append(spark);
  }
}

function setupTilt() {
  if (reducedMotion.matches) return;

  const stage = $("stage");
  const deck = $("deck");
  let frame = 0;

  stage.addEventListener("pointermove", (event) => {
    const rect = stage.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      deck.style.setProperty("--ry", `${x * 18}deg`);
      deck.style.setProperty("--rx", `${-y * 14}deg`);
    });
  });

  stage.addEventListener("pointerleave", () => {
    cancelAnimationFrame(frame);
    deck.style.setProperty("--ry", "0deg");
    deck.style.setProperty("--rx", "0deg");
  });
}

async function loadAccountLanguage() {
  try {
    const response = await request("/api/settings/locale", { method: "GET" }, LANGUAGE_REQUEST_TIMEOUT_MS);
    if (!response.ok) return undefined;
    const body = await response.json();
    return body.locale === "en" || body.locale === "uk" ? body.locale : undefined;
  } catch {
    return undefined;
  }
}

async function saveAccountLanguage(locale) {
  try {
    await request("/api/settings/locale", { method: "PATCH", body: JSON.stringify({ locale }) });
  } catch {
    return;
  }
}

async function loadSavedLanguage() {
  try {
    const stored = await chrome.storage.local.get("lang");
    return stored.lang;
  } catch {
    return undefined;
  }
}

async function init() {
  const accountLanguage = await loadAccountLanguage();
  setLanguage(detectLanguage(accountLanguage ?? (await loadSavedLanguage())), false);
  createSparks();
  setupTilt();

  $("sign-in").href = `${TRACKER_URL}/sign-in`;
  $("track").addEventListener("click", () => run(false));
  $("retry").addEventListener("click", () => run(lastConfirm));
  $("confirm-add").addEventListener("click", () => run(true));
  $("confirm-cancel").addEventListener("click", () => window.close());
  $("undo").addEventListener("click", undo);
  setupAutofill();
  for (const button of document.querySelectorAll("[data-lang]")) {
    button.addEventListener("click", () => setLanguage(button.dataset.lang, true));
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !/^https?:\/\//.test(tab.url || "")) {
    showError(new AppError("errorOpenPage"), false);
    return;
  }

  if (isPrivatePage(tab.url)) {
    showError(new AppError("errorPrivatePage"), false);
    return;
  }

  if (new URL(tab.url).origin === new URL(TRACKER_URL).origin) {
    showError(new AppError("errorOwnSite"), false);
    return;
  }

  currentTab = tab;
  $("page-title").textContent = tab.title || tab.url;
  setStageCard(hostOf(tab.url), hostOf(tab.url));
  show("idle");
  initAutofill(tab.id);
}

init();
