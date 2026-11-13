import { TRACKER_URL } from "./config.js";
import { AppError, SignInRequiredError, request } from "./api.js";
import { createTranslator, detectLanguage } from "./strings.js";
import { isPrivatePage, looksLikeJobPage } from "./page-heuristics.js";
import { FIT_CACHE_KEY, FIT_RULES_VERSION, freshEntryFrom, isIndeedSearch, vacancyKey } from "./fit-cache.js";
import { runVacancyPane, withVacancyPane } from "./vacancy-pane.js";

const LANGUAGE_REQUEST_TIMEOUT_MS = 2500;
const MIN_MAIN_TEXT_CHARS = 800;
const MIN_FRAME_TEXT_CHARS = 200;
const MAX_PAGE_TEXT_CHARS = 120000;
const MAX_JSON_LD = 5;
const LOADING_STEP_MS = 2200;
const LOADING_STEPS = ["loadingStep1", "loadingStep2", "loadingStep3"];
const MAX_CVS = 5;
const MAX_PENDING_ITEMS = 6;
const TAB_RELOAD_DELAY_MS = 250;
const PANE_POLL_MS = 1500;
const RUN_KEY_PREFIX = "jt-run:";
const TRACK_KEY_PREFIX = "jt-track:";
const HANDOFF_KEY = "jt-handoff";
const ANSWER_PREFERENCE_KEY = "jt-answer-questions";
const SAVE_PHASES = new Set(["scan", "profile", "save"]);
const ALL_SITES = ["https://*/*", "http://*/*"];
const SCAN_KEY_PREFIX = "jt-scan:";
const FIT_ERRORS = new Set(["needs_site", "blocked", "no_text", "limit", "failed"]);
const SCAN_ERRORS = new Set(["needs_site", "not_search", "no_list", "already_running", "no_next_page"]);
const SCAN_STATUS_KEYS = {
  done: "scan.done",
  page_end: "scan.pageEnd",
  no_more: "scan.noMore",
  pages: "scan.pages",
  limit: "scan.limit",
  limit_ai: "scan.limitAi",
  stopped: "scan.stopped",
  failed: "scan.failed",
  no_list: "scan.noList",
};
const SCAN_MORE_ACTIONS = { page_end: "next", limit: "continue", pages: "continue" };

const $ = (id) => document.getElementById(id);

let lang = "en";
let t = createTranslator("en");
let loadingTimer = null;
let reloadTimer = null;

const state = {
  windowId: null,
  tabId: null,
  tab: null,
  pageError: null,
  probe: null,
  run: null,
  track: null,
  cvs: [],
  cvsLoaded: false,
  cvId: null,
  answerQuestions: true,
  starting: false,
  cancelling: false,
  notice: null,
  settingsOpen: false,
  allSites: false,
  loadToken: 0,
  announced: "",
  capture: emptyCapture(),
  fitCache: {},
  fitPending: new Set(),
  vacancyPane: null,
  fitErrors: {},
  scan: null,
  scanTarget: 2,
  scanError: null,
};

function emptyCapture() {
  return {
    view: null,
    data: null,
    response: null,
    error: null,
    retry: true,
    confirm: false,
    confirmBodyKey: "confirmBody",
    createdId: null,
    undone: false,
    undoFailed: false,
    loadingKey: LOADING_STEPS[0],
  };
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

  return withVacancyPane(
    mergeFrames(
      results.map((entry) => entry.result).filter(Boolean),
      tab,
    ),
    await runVacancyPane(tab.id, true),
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

async function sendMessage(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    return null;
  }
}

async function readLocalKey(key) {
  try {
    const stored = await chrome.storage.local.get(key);
    return stored[key] ?? null;
  } catch {
    return null;
  }
}

async function readSessionKey(key) {
  try {
    const stored = await chrome.storage.session.get(key);
    return stored[key] ?? null;
  } catch {
    return null;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function translateKey(key, params = {}) {
  const text = t(key, params);
  return text === key ? t("errorGeneric") : text;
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

function isRunning() {
  return Boolean(state.run && state.run.status === "running");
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

function pageErrorFor(tab) {
  if (!tab || !tab.id || !/^https?:\/\//.test(tab.url || "")) return "errorOpenPage";
  if (isPrivatePage(tab.url)) return "errorPrivatePage";
  if (new URL(tab.url).origin === new URL(TRACKER_URL).origin) return "errorOwnSite";
  return null;
}

function finishedReport() {
  const { run } = state;
  return run && run.status !== "running" ? run.report || null : null;
}

function pendingItems(report) {
  if (!report) return [];
  const labels = [...new Set((report.skipped || []).map((entry) => entry.label).filter(Boolean))];
  const items = labels.slice(0, MAX_PENDING_ITEMS);
  if (report.consentsLeft > 0) items.push(t("run.item.consentLeft", { count: report.consentsLeft }));
  return items;
}

function mismatchesOf(report) {
  return (report && Array.isArray(report.mismatches) ? report.mismatches : []).filter(
    (text) => typeof text === "string" && text,
  );
}

function computeView() {
  const { probe, run, track } = state;
  const running = isRunning();
  const report = finishedReport();
  const action = run && !running && run.summary ? run.summary.action : "none";
  const blocked = probe && probe.blocked ? probe.blocked : null;
  const saved = Boolean(track);
  const submitted = Boolean(track && track.submittedAt);
  const runError = Boolean(run && run.status === "error");
  const permissionNeeded = !running && action === "grant_site" && Boolean(probe) && !probe.siteGranted;
  const canHandoff = Boolean(probe) && !blocked && !probe.hasApplicationForm && Boolean(probe.externalApply);
  const handoff = !running && (action === "continue_on_company_site" || (saved && canHandoff));
  const formFilled = Boolean(report) && !report.noForm && !report.onlySave && !runError;
  const pending = formFilled ? pendingItems(report) : [];
  const mismatches = formFilled ? mismatchesOf(report) : [];

  let current = 1;
  if (submitted) current = 5;
  else if (running) current = saved || !SAVE_PHASES.has(run.phase) ? 2 : 1;
  else if (formFilled) current = pending.length > 0 || mismatches.length > 0 ? 3 : 4;
  else if (saved || handoff || permissionNeeded || runError || (run && run.summary)) current = 2;

  return {
    running,
    report,
    action,
    blocked,
    saved,
    submitted,
    runError,
    permissionNeeded,
    handoff,
    formFilled,
    pending,
    mismatches,
    current,
  };
}

function stepState(step, current) {
  if (current > step) return "done";
  if (current === step) return "now";
  return "todo";
}

function phaseText() {
  const { run } = state;
  return t(`run.phase.${run.phase}`, { steps: run.stepsTaken || 0 });
}

function setStep(step, view, title, hint) {
  const element = document.querySelector(`.step[data-step="${step}"]`);
  const stateName = stepState(step, view.current);
  element.dataset.state = stateName;
  element.querySelector(".step-mark").textContent = stateName === "done" ? "✓" : String(step);
  element.querySelector(".step-title").textContent = title;
  element.querySelector(".step-hint").textContent = hint || "";
  if (stateName === "now") element.setAttribute("aria-current", "step");
  else element.removeAttribute("aria-current");
}

function renderList(listId, items) {
  const list = $(listId);
  list.replaceChildren(
    ...items.map((text) => {
      const entry = document.createElement("li");
      entry.textContent = text;
      return entry;
    }),
  );
  list.hidden = items.length === 0;
}

function renderStepOne(view) {
  const { track } = state;
  let title = t("step.start");
  if (view.saved) title = track.draft || track.submittedAt ? t("step.saved") : t("step.savedTracker");
  let hint = "";
  if (view.current === 1) {
    if (view.blocked) hint = t(`run.blocked.${view.blocked}`);
    else if (view.running) hint = phaseText();
    else hint = t("step.startHint");
  }
  setStep(1, view, title, hint);

  const showOptions = view.current === 1 && !view.running && !view.blocked;
  $("start-options").hidden = !showOptions;
  $("cv-field").hidden = state.cvs.length === 0;
  const busy = state.starting || view.running;
  $("cv-select").disabled = busy;
  $("answers-toggle").disabled = busy;
  $("answers-toggle").checked = state.answerQuestions;
}

function renderStepTwo(view) {
  const { run, probe } = state;
  const report = view.report;
  let title = t("step.fill");
  let hint = "";

  if (view.formFilled) {
    title = t("step.filled");
    hint = t("step.filledDetail", {
      filled: report.filledCount,
      total: report.totalFillable,
      answered: report.answeredCount || 0,
    });
  } else if (view.current === 2) {
    if (view.running) hint = phaseText();
    else if (view.runError) {
      const error = run.error || {};
      hint = translateKey(error.key || "errorGeneric", error.params || {});
    }
    else if (view.permissionNeeded) hint = t("run.needsSite");
    else if (view.handoff) {
      title = t("step.companySite");
      const href =
        (probe && probe.externalApply && probe.externalApply.href) ||
        (report && report.externalApply && report.externalApply.href) ||
        "";
      hint = t("step.companySiteHint", { host: hostOf(href) || t("step.companySiteFallback") });
    } else if (run && run.summary && run.summary.headline.key === "run.nothing") hint = t("run.nothing");
    else hint = t("step.fillHere");
  }
  setStep(2, view, title, hint);

  $("fill-progress").hidden = !(view.running && view.current === 2);
  $("run-sign-in").hidden = !(view.runError && run.error && run.error.key === "errorSignIn");
}

function renderStepThree(view) {
  const { run } = state;
  let title = t("step.reviewTodo");
  if (view.current === 3) title = t("step.review", { count: view.pending.length });
  else if (view.current > 3) title = t("step.reviewDone");
  setStep(3, view, title, view.current === 3 && view.pending.length === 0 ? t("step.reviewMismatchOnly") : "");

  $("mismatches").hidden = view.mismatches.length === 0;
  renderList("mismatch-list", view.mismatches);
  renderList("pending-list", view.current === 3 ? view.pending : []);

  const summary = run && run.summary;
  const lines =
    view.formFilled && summary
      ? (summary.items || [])
          .filter((item) => item.key !== "run.item.skipped" && item.key !== "run.item.consentLeft")
          .map((item) => t(item.key, summaryParams(item.params, view.report)))
      : [];
  if (view.formFilled && run.status === "cancelled") lines.unshift(t("run.cancelled"));
  renderList("run-items", lines);
  $("run-letter").hidden = !(view.formFilled && run.letter);
  $("run-letter").textContent = view.formFilled && run.letter ? run.letter : "";
  $("run-details").hidden = lines.length === 0 && !(view.formFilled && run.letter);
}

function renderStepFour(view) {
  const report = view.report;
  const title = view.submitted ? t("step.sent") : t("step.send", summaryParams({}, report));
  const showHint = !view.submitted && view.saved && view.current >= 3;
  setStep(4, view, title, showHint ? t("step.sendHint") : "");
  $("mark-sent").hidden = !showHint;
}

function renderVacancy(view) {
  const { tab, track, probe } = state;
  const handoff = probe && probe.handoff;
  const company = (track && track.company) || (handoff && handoff.company) || "";
  const paneTitle = state.vacancyPane ? state.vacancyPane.title : "";
  const position = (track && track.position) || (handoff && handoff.position) || paneTitle || (tab && tab.title) || "";
  $("vacancy").hidden = !tab || Boolean(state.pageError);
  $("vacancy-meta").textContent = [company, tab ? hostOf(tab.url) : ""].filter(Boolean).join(" · ");
  $("vacancy-title").textContent = position;

  const chip = $("vacancy-chip");
  chip.hidden = !view.saved;
  if (view.saved) {
    chip.dataset.tone = view.submitted ? "sent" : "draft";
    if (view.submitted) chip.textContent = t("chip.sent");
    else chip.textContent = track.draft ? t("chip.draft") : t("chip.tracked");
  }
}

function currentVacancyKey() {
  return state.tab ? vacancyKey(state.tab.url || "", state.vacancyPane ? state.vacancyPane.id : "") : "";
}

function renderFit(view) {
  const key = currentVacancyKey();
  const visible = Boolean(key) && !state.pageError && !view.submitted && !(state.probe && state.probe.blocked);
  $("fit").hidden = !visible;
  if (!visible) return;

  const entry = freshEntryFrom(state.fitCache, key);
  const pending = state.fitPending.has(key);
  const error = state.fitErrors[key];
  const showResult = Boolean(entry) && !pending;
  $("fit-result").hidden = !showResult;
  if (showResult) {
    const verdict = $("fit-verdict");
    verdict.dataset.tone = entry.verdict;
    verdict.textContent = t(entry.verdict === "fit" ? "fit.fit" : "fit.notFit");
    renderList("fit-problems", entry.problems || []);
    const warnings = entry.warnings || [];
    renderList("fit-warnings", warnings);
    $("fit-warnings-box").hidden = warnings.length === 0;
    const items = entry.analysis && Array.isArray(entry.analysis.items) ? entry.analysis.items : [];
    renderList(
      "fit-items",
      items.map((item) => `${t(`fit.criterion.${item.criterion}`)}: ${t(`fit.verdict.${item.verdict}`)}. ${item.reason}`),
    );
    $("fit-items").closest("details").hidden = items.length === 0;
  }

  const status = pending ? t("fit.checking") : error ? t(`fit.error.${error}`) : "";
  $("fit-status").hidden = !status;
  $("fit-status").textContent = status;
  const button = $("fit-check");
  button.textContent = t(entry ? "fit.recheck" : "fit.check");
  button.disabled = pending;
}

function scanItem(found) {
  const entry = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "scan-item";
  const title = document.createElement("span");
  title.className = "scan-item-title";
  title.textContent = found.title || "";
  const meta = document.createElement("span");
  meta.className = "scan-item-meta";
  meta.textContent = [found.company, found.location].filter(Boolean).join(" · ");
  button.append(title, meta);
  for (const warning of found.warnings || []) {
    const line = document.createElement("span");
    line.className = "scan-item-warning";
    line.textContent = warning;
    button.append(line);
  }
  button.addEventListener("click", () => showFound(found.jk));
  entry.append(button);
  return entry;
}

function scanProgress(scan) {
  if (state.scanError) return t(`scan.error.${state.scanError}`);
  if (!scan) return "";
  const params = {
    checked: scan.checked,
    found: scan.found.length,
    target: scan.target,
    title: scan.current ? scan.current.title : "",
  };
  let text = "";
  if (scan.status === "running") text = t(scan.current ? "scan.current" : "scan.progress", params);
  else if (scan.status === "loading_page") text = t("scan.loadingPage");
  else text = t(SCAN_STATUS_KEYS[scan.status] || "scan.failed", params);
  const notes = [text];
  if (scan.known > 0) notes.push(t("scan.known", { count: scan.known }));
  if (scan.checkedBefore > 0) notes.push(t("scan.checkedBefore", { count: scan.checkedBefore }));
  return notes.join(" ");
}

function renderScan() {
  const { tab, scan } = state;
  const listed = Boolean(state.vacancyPane && state.vacancyPane.listed);
  const scanning = Boolean(scan) && (scan.status === "running" || scan.status === "loading_page");
  const visible = Boolean(tab) && !state.pageError && (isIndeedSearch(tab.url || "") || listed || scanning);
  $("scan").hidden = !visible;
  if (!visible) return;

  const busy = scanning;
  $("scan-target").disabled = busy;
  $("scan-target").value = String(busy ? scan.target : state.scanTarget);
  $("scan-start").hidden = busy;
  $("scan-stop").hidden = !busy || scan.status === "loading_page";

  const progress = scanProgress(scan);
  $("scan-progress").hidden = !progress;
  $("scan-progress").textContent = progress;

  const found = scan ? scan.found : [];
  $("scan-found").replaceChildren(...found.map(scanItem));
  $("scan-found").hidden = found.length === 0;

  const more = !busy && scan ? SCAN_MORE_ACTIONS[scan.status] : null;
  const moreButton = $("scan-more");
  moreButton.hidden = !more;
  if (more) {
    moreButton.dataset.action = more;
    moreButton.textContent = t(more === "next" ? "scan.nextPage" : "scan.continue");
  }
}

function renderDone(view) {
  $("done").hidden = !view.submitted;
  if (!view.submitted) return;
  const time = new Date(state.track.submittedAt).toLocaleTimeString(lang === "uk" ? "uk-UA" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  $("done-at").textContent = t("done.at", { time });
}

function setButton(id, label, action, disabled = false) {
  const button = $(id);
  button.hidden = !label;
  button.textContent = label || "";
  button.dataset.action = action || "";
  button.disabled = disabled;
}

function renderActions(view) {
  const busy = state.starting || view.running;
  setButton("primary", null);
  setButton("secondary", null);
  $("primary-link").hidden = true;

  if (!state.tab || state.pageError || state.capture.view) return;

  if (view.submitted) {
    $("primary-link").hidden = false;
    $("primary-link").textContent = t("openTracker");
    $("primary-link").href = `${TRACKER_URL}/`;
    return;
  }
  if (view.running) {
    setButton("secondary", t("cancel"), "cancel", state.cancelling);
    return;
  }
  if (view.current === 1) {
    if (!view.blocked) setButton("primary", t("cta.apply"), "apply", busy);
    setButton("secondary", t("cta.trackOnly"), "track", busy);
    return;
  }
  if (view.current === 2) {
    if (view.permissionNeeded) {
      setButton("primary", t("cta.allowAllSites"), "grant_all", busy);
      setButton("secondary", t("cta.allowThisSite"), "grant", busy);
    } else if (view.handoff) setButton("primary", t("cta.goToSite"), "handoff", busy);
    else if (!view.blocked) setButton("primary", t("cta.fillForm"), "apply", busy);
    return;
  }
  if (view.current === 3) setButton("primary", t("cta.nextField"), "next");
  setButton("secondary", t("cta.refill"), "refill", busy);
}

function renderSettings() {
  $("app-version").textContent = `v${chrome.runtime.getManifest().version}`;
  $("settings").hidden = !state.settingsOpen;
  $("settings-toggle").setAttribute("aria-expanded", String(state.settingsOpen));
  $("settings-answers").checked = state.answerQuestions;
  for (const button of document.querySelectorAll("[data-lang]")) {
    button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
  }
  $("settings-all-text").textContent = t(state.allSites ? "settings.allSitesOn" : "settings.allSitesOff");
  $("settings-all-grant").hidden = state.allSites;
  $("settings-all-revoke").hidden = !state.allSites;

  const { probe } = state;
  const showSite = Boolean(probe && probe.origin && !probe.blocked && !probe.isKnownSite && !state.allSites);
  $("settings-site").hidden = !showSite;
  if (showSite) {
    $("settings-site-text").textContent = t(probe.siteGranted ? "run.siteAllowed" : "run.siteNotAllowed");
    $("settings-grant").hidden = Boolean(probe.siteGranted);
    $("settings-forget").hidden = !probe.siteGranted;
  }
}

function renderCapture() {
  const { capture } = state;
  $("capture").hidden = !capture.view;
  for (const name of ["loading", "confirm", "result", "error"]) {
    $(`capture-${name}`).hidden = capture.view !== name;
  }
  if (capture.view === "loading") $("loading-text").textContent = t(capture.loadingKey);
  if (capture.view === "confirm") $("confirm-body").textContent = t(capture.confirmBodyKey);
  if (capture.view === "result") renderCaptureResult();
  if (capture.view === "error") {
    const { error } = capture;
    $("error-message").textContent =
      error instanceof AppError ? t(error.key, error.params) : (error && error.message) || t("errorGeneric");
    $("sign-in").hidden = !(error instanceof SignInRequiredError);
    $("retry").hidden = !capture.retry;
  }
}

function renderCaptureResult() {
  const { capture } = state;
  const application = capture.response.application;
  const isDuplicate = capture.response.status === "duplicate";

  let status;
  if (capture.undoFailed) status = t("undoFailed");
  else if (capture.undone) status = t("statusRemoved");
  else if (isDuplicate) status = t("statusDuplicate");
  else if (capture.response.extraction === "ai") status = t("statusAdded");
  else status = t("statusAddedLimited", { reason: fallbackReasonLabel(capture.response.fallbackReason) });
  $("result-status").textContent = status;
  $("result-sub").textContent = [
    `${application.company} · ${application.position}`,
    platformLabel(application),
    application.salaryExpectation,
  ]
    .filter(Boolean)
    .join(" · ");

  const reasons = isDuplicate || capture.undone
    ? []
    : (application.reviewReasons || [])
        .map((reason) => {
          if (reason === "platform" && application.suggestedPlatformName) {
            return t("reason.platformSuggested", { name: application.suggestedPlatformName });
          }
          const label = t(`reason.${reason}`);
          return label === `reason.${reason}` ? null : label;
        })
        .filter(Boolean);
  renderList("result-reasons", reasons);
  $("result-review").hidden = reasons.length === 0;
  $("undo").hidden = isDuplicate || capture.undone;
  $("undo").disabled = false;
}

function announce(view) {
  let text = "";
  if (state.pageError) text = t(state.pageError);
  else if (view.running) text = phaseText();
  else {
    const current = document.querySelector('.step[aria-current="step"] .step-title');
    text = view.submitted ? t("done.title") : current ? current.textContent : "";
  }
  if (text === state.announced) return;
  state.announced = text;
  $("live").textContent = text;
}

function render() {
  renderSettings();
  const view = computeView();

  $("page-error").hidden = !state.pageError;
  $("page-error").textContent = state.pageError ? t(state.pageError) : "";

  renderVacancy(view);
  renderFit(view);
  renderScan();
  renderCapture();
  renderDone(view);

  const showSteps = !state.pageError && !state.capture.view && Boolean(state.tab);
  $("steps").hidden = !showSteps;
  if (showSteps) {
    renderStepOne(view);
    renderStepTwo(view);
    renderStepThree(view);
    renderStepFour(view);
  }

  $("notice").hidden = !state.notice;
  $("notice").dataset.tone = state.notice && state.notice.tone === "info" ? "info" : "error";
  $("notice").textContent = state.notice ? (state.notice.text ?? translateKey(state.notice.key)) : "";

  renderActions(view);
  announce(view);
}

function setNotice(key) {
  state.notice = key ? { key } : null;
}

function runOptions(mode) {
  return {
    mode,
    cvId: mode === "save" ? null : state.cvId,
    answerQuestions: mode !== "save" && state.answerQuestions,
    answerHint: t("run.answerHint"),
    language: lang,
    noticeLabels: { title: t("run.mismatchTitle"), close: t("run.noticeClose") },
  };
}

async function startRun(mode) {
  if (state.starting || isRunning() || state.tabId === null) return;
  state.starting = true;
  setNotice(null);
  render();

  const response = await sendMessage({ type: "JT_RUN_START", tabId: state.tabId, ...runOptions(mode) });
  state.starting = false;

  if (!response || !response.ok) {
    setNotice((response && response.error) || "errorGeneric");
    render();
    return;
  }
  if (!isRunning()) {
    const current = await sendMessage({ type: "JT_RUN_GET", tabId: state.tabId });
    if (current && current.run) state.run = current.run;
  }
  render();
}

async function cancelRun() {
  state.cancelling = true;
  render();
  const response = await sendMessage({ type: "JT_RUN_CANCEL", tabId: state.tabId });
  if (!response || !response.ok) {
    state.cancelling = false;
    render();
  }
}

async function refreshProbe() {
  if (state.tabId === null) return;
  const probe = await sendMessage({ type: "JT_PROBE", tabId: state.tabId });
  if (probe && typeof probe.origin === "string") state.probe = probe;
  render();
}

async function loadAllSites() {
  try {
    state.allSites = await chrome.permissions.contains({ origins: ALL_SITES });
  } catch {
    state.allSites = false;
  }
}

function revokeAllSites() {
  setNotice(null);
  chrome.permissions
    .remove({ origins: ALL_SITES })
    .then(async () => {
      await loadAllSites();
      await refreshProbe();
    })
    .catch(() => {
      setNotice("errorGeneric");
      render();
    });
}

function requestSite(startAfter, allSites = false) {
  const { probe } = state;
  if (!allSites && (!probe || !probe.origin)) return;
  setNotice(null);
  chrome.permissions
    .request({ origins: allSites ? ALL_SITES : [`${probe.origin}/*`] })
    .then(async (granted) => {
      if (!granted) {
        setNotice("run.permissionDenied");
        render();
        return;
      }
      await loadAllSites();
      await refreshProbe();
      if (startAfter) startRun("fill_and_save");
    })
    .catch(() => {
      setNotice("run.permissionDenied");
      render();
    });
}

function forgetSite() {
  const { probe } = state;
  if (!probe || !probe.origin) return;
  setNotice(null);
  chrome.permissions
    .remove({ origins: [`${probe.origin}/*`] })
    .then(() => refreshProbe())
    .catch(() => {
      setNotice("errorGeneric");
      render();
    });
}

async function openExternal() {
  setNotice(null);
  const response = await sendMessage({
    type: "JT_OPEN_EXTERNAL",
    tabId: state.tabId,
    autoStart: runOptions("fill_and_save"),
  });
  if (!response || !response.ok) {
    setNotice("errorGeneric");
    render();
  }
}

async function focusNextField() {
  const result = await sendMessage({ type: "JT_FOCUS_NEXT", tabId: state.tabId });
  state.notice = result && result.found ? null : { tone: "info", text: t("panel.noMoreFields") };
  render();
}

async function copyReport() {
  const response = await sendMessage({ type: "JT_DIAGNOSE", tabId: state.tabId });
  if (!response || !response.ok) {
    setNotice("errorGeneric");
    render();
    return;
  }
  try {
    await navigator.clipboard.writeText(JSON.stringify(response.report, null, 1));
    state.notice = { tone: "info", text: t("panel.reportCopied") };
  } catch {
    setNotice("errorGeneric");
  }
  render();
}

async function checkFit() {
  const key = currentVacancyKey();
  if (!key || state.tabId === null || state.fitPending.has(key)) return;
  state.fitPending.add(key);
  delete state.fitErrors[key];
  render();
  const response = await sendMessage({ type: "JT_FIT_CHECK", tabId: state.tabId });
  state.fitPending.delete(key);
  if (response && response.ok) {
    state.fitCache = {
      ...state.fitCache,
      [response.key]: { ...response.entry, rules: FIT_RULES_VERSION, checkedAt: Date.now() },
    };
  } else {
    state.fitErrors[key] = response && FIT_ERRORS.has(response.error) ? response.error : "failed";
  }
  render();
}

async function runScanAction(action) {
  if (state.tabId === null) return;
  state.scanError = null;
  setNotice(null);
  render();
  const types = { start: "JT_SCAN_START", next: "JT_SCAN_NEXT", continue: "JT_SCAN_CONTINUE" };
  const response = await sendMessage({ type: types[action], tabId: state.tabId, target: state.scanTarget });
  if (!response || !response.ok) {
    if (response && SCAN_ERRORS.has(response.error)) state.scanError = response.error;
    else setNotice("errorGeneric");
  }
  render();
}

async function stopScan() {
  await sendMessage({ type: "JT_SCAN_STOP", tabId: state.tabId });
}

async function showFound(jk) {
  const response = await sendMessage({ type: "JT_SCAN_SHOW", tabId: state.tabId, jk });
  if (!response || !response.ok) {
    setNotice("errorGeneric");
    render();
  }
}

async function revertDraft() {
  const response = await sendMessage({ type: "JT_REVERT_SUBMITTED", tabId: state.tabId });
  if (!response || !response.ok) setNotice("errorGeneric");
  state.track = await readSessionKey(`${TRACK_KEY_PREFIX}${state.tabId}`);
  render();
}

async function markSent() {
  const response = await sendMessage({ type: "JT_MARK_SUBMITTED", tabId: state.tabId });
  if (!response || !response.ok) setNotice("errorGeneric");
  state.track = await readSessionKey(`${TRACK_KEY_PREFIX}${state.tabId}`);
  render();
}

function stopLoadingSteps() {
  if (loadingTimer !== null) {
    clearInterval(loadingTimer);
    loadingTimer = null;
  }
}

function startLoadingSteps() {
  stopLoadingSteps();
  let index = 0;
  state.capture.loadingKey = LOADING_STEPS[0];
  loadingTimer = setInterval(() => {
    index = Math.min(index + 1, LOADING_STEPS.length - 1);
    state.capture.loadingKey = LOADING_STEPS[index];
    if (state.capture.view === "loading") $("loading-text").textContent = t(state.capture.loadingKey);
  }, LOADING_STEP_MS);
}

function setCaptureView(view) {
  state.capture.view = view;
  if (view === "loading") startLoadingSteps();
  else stopLoadingSteps();
  render();
}

async function runCapture(confirmNotVacancy) {
  const tab = state.tab;
  const token = state.loadToken;
  if (!tab) return;
  state.capture.confirm = confirmNotVacancy;
  setCaptureView("loading");

  try {
    if (!state.capture.data) state.capture.data = await readPage(tab);
    if (token !== state.loadToken) return;
    if (!confirmNotVacancy && !looksLikeJobPage(state.capture.data)) {
      state.capture.confirmBodyKey = "confirmBodyLocal";
      setCaptureView("confirm");
      return;
    }
    const payload = confirmNotVacancy ? { ...state.capture.data, confirmNotVacancy: true } : state.capture.data;
    const response = await postCapture(payload);
    if (token !== state.loadToken) return;
    if (response.status === "needs_confirmation") {
      state.capture.confirmBodyKey = "confirmBody";
      setCaptureView("confirm");
      return;
    }
    state.capture.response = response;
    state.capture.createdId = response.status === "created" ? response.application.id : null;
    state.capture.undone = false;
    state.capture.undoFailed = false;
    setCaptureView("result");
  } catch (error) {
    if (token !== state.loadToken) return;
    state.capture.error = error;
    state.capture.retry = true;
    setCaptureView("error");
  }
}

async function undoCapture() {
  const { capture } = state;
  if (!capture.createdId) return;
  $("undo").disabled = true;
  try {
    await deleteApplication(capture.createdId);
    capture.createdId = null;
    capture.undone = true;
    capture.undoFailed = false;
  } catch {
    capture.undoFailed = true;
  }
  render();
}

function closeCapture() {
  const data = state.capture.data;
  state.capture = { ...emptyCapture(), data };
  stopLoadingSteps();
  render();
}

function handleAction(action) {
  switch (action) {
    case "apply":
      startRun("fill_and_save");
      return;
    case "refill":
      startRun("fill");
      return;
    case "track":
      runCapture(false);
      return;
    case "grant":
      requestSite(true);
      return;
    case "grant_all":
      requestSite(true, true);
      return;
    case "handoff":
      openExternal();
      return;
    case "next":
      focusNextField();
      return;
    case "cancel":
      cancelRun();
      return;
    default:
      return;
  }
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

function renderCvOptions() {
  const select = $("cv-select");
  const options = state.cvs.map((cv) => {
    const option = document.createElement("option");
    option.value = cv.id;
    option.textContent = cv.isPrimary ? t("run.cvPrimary", { label: cv.label }) : cv.label;
    return option;
  });
  const none = document.createElement("option");
  none.value = "";
  none.textContent = t("run.cvNone");
  select.replaceChildren(...options, none);
  select.value = state.cvId ?? "";
}

async function ensureCvs() {
  if (state.cvsLoaded) return;
  state.cvsLoaded = true;
  state.cvs = await loadCvs();
  const preferred = state.probe && state.probe.handoff ? state.probe.handoff.cvId : null;
  const chosen =
    state.cvs.find((cv) => cv.id === preferred) || state.cvs.find((cv) => cv.isPrimary) || state.cvs[0] || null;
  state.cvId = chosen ? chosen.id : null;
  renderCvOptions();
}

function resetTabState() {
  state.vacancyPane = null;
  state.scan = null;
  state.scanError = null;
  state.probe = null;
  state.run = null;
  state.track = null;
  state.notice = null;
  state.cancelling = false;
  state.capture = emptyCapture();
  stopLoadingSteps();
}

async function loadTab(tabId) {
  const token = ++state.loadToken;
  const switched = tabId !== state.tabId;
  if (switched) resetTabState();

  let tab = null;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    tab = null;
  }
  if (token !== state.loadToken) return;

  state.tabId = tabId;
  state.tab = tab;
  state.pageError = pageErrorFor(tab);
  if (state.pageError) {
    resetTabState();
    render();
    return;
  }
  render();

  const [probe, current, track, scan, fitCache, pane] = await Promise.all([
    sendMessage({ type: "JT_PROBE", tabId }),
    sendMessage({ type: "JT_RUN_GET", tabId }),
    readSessionKey(`${TRACK_KEY_PREFIX}${tabId}`),
    readSessionKey(`${SCAN_KEY_PREFIX}${tabId}`),
    readLocalKey(FIT_CACHE_KEY),
    runVacancyPane(tabId, false),
  ]);
  if (token !== state.loadToken) return;

  state.vacancyPane = pane;

  state.scan = scan;
  state.fitCache = fitCache && typeof fitCache === "object" ? fitCache : {};

  state.probe = probe && typeof probe.origin === "string" ? probe : null;
  state.run = current ? current.run || null : null;
  state.track = track;
  render();

  await ensureCvs();
  if (token === state.loadToken) render();
}

async function pollVacancyPane() {
  if (document.visibilityState !== "visible" || state.tabId === null || state.pageError) return;
  const tabId = state.tabId;
  const token = state.loadToken;
  const pane = await runVacancyPane(tabId, false);
  if (token !== state.loadToken || tabId !== state.tabId) return;
  const signature = (value) => (value ? `${value.id}|${value.listed}` : "");
  if (signature(pane) === signature(state.vacancyPane)) return;
  state.vacancyPane = pane;
  render();
}

function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    if (state.tabId !== null) loadTab(state.tabId);
  }, TAB_RELOAD_DELAY_MS);
}

function onStorageChanged(changes, area) {
  if (area === "local" && changes[FIT_CACHE_KEY]) {
    state.fitCache = changes[FIT_CACHE_KEY].newValue || {};
    render();
    return;
  }
  if (area !== "session" || state.tabId === null) return;
  const runChange = changes[`${RUN_KEY_PREFIX}${state.tabId}`];
  const trackChange = changes[`${TRACK_KEY_PREFIX}${state.tabId}`];
  const scanChange = changes[`${SCAN_KEY_PREFIX}${state.tabId}`];
  let changed = false;

  if (scanChange) {
    state.scan = scanChange.newValue || null;
    changed = true;
  }

  if (runChange) {
    const wasRunning = isRunning();
    state.run = runChange.newValue || null;
    if (wasRunning && !isRunning()) {
      state.cancelling = false;
      refreshProbe();
    }
    changed = true;
  }
  if (trackChange) {
    state.track = trackChange.newValue || null;
    changed = true;
  }
  if (changes[HANDOFF_KEY]) refreshProbe();
  if (changed) render();
}

function subscribe() {
  try {
    chrome.storage.onChanged.addListener(onStorageChanged);
    chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
      if (windowId === state.windowId) loadTab(tabId);
    });
    chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (tabId !== state.tabId) return;
      if (changeInfo.url && !state.capture.view) state.capture = emptyCapture();
      if (changeInfo.url || changeInfo.status === "complete" || changeInfo.title) scheduleReload();
    });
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

function setAnswerPreference(enabled) {
  state.answerQuestions = enabled;
  try {
    Promise.resolve(chrome.storage.local.set({ [ANSWER_PREFERENCE_KEY]: enabled })).catch(() => undefined);
  } catch {
    return;
  }
}

function applyStaticTranslations() {
  document.documentElement.lang = lang;
  for (const element of document.querySelectorAll("[data-i18n]")) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of document.querySelectorAll("[data-i18n-label]")) {
    element.setAttribute("aria-label", t(element.dataset.i18nLabel));
  }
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

function setLanguage(next, persist) {
  lang = next;
  t = createTranslator(next);
  applyStaticTranslations();
  renderCvOptions();
  render();

  if (persist) {
    saveAccountLanguage(next);
    try {
      chrome.storage.local.set({ lang: next });
    } catch {
      return;
    }
  }
}

function bindEvents() {
  $("settings-toggle").addEventListener("click", () => {
    state.settingsOpen = !state.settingsOpen;
    render();
  });
  for (const button of document.querySelectorAll("[data-lang]")) {
    button.addEventListener("click", () => setLanguage(button.dataset.lang, true));
  }
  for (const id of ["settings-answers", "answers-toggle"]) {
    $(id).addEventListener("change", (event) => {
      setAnswerPreference(event.target.checked);
      render();
    });
  }
  $("settings-grant").addEventListener("click", () => requestSite(false));
  $("settings-all-grant").addEventListener("click", () => requestSite(false, true));
  $("settings-all-revoke").addEventListener("click", revokeAllSites);
  $("settings-forget").addEventListener("click", forgetSite);
  $("cv-select").addEventListener("change", (event) => {
    state.cvId = event.target.value || null;
  });
  $("primary").addEventListener("click", (event) => handleAction(event.currentTarget.dataset.action));
  $("secondary").addEventListener("click", (event) => handleAction(event.currentTarget.dataset.action));
  $("mark-sent").addEventListener("click", markSent);
  $("fit-check").addEventListener("click", checkFit);
  $("scan-start").addEventListener("click", () => runScanAction("start"));
  $("scan-stop").addEventListener("click", stopScan);
  $("scan-more").addEventListener("click", (event) => runScanAction(event.currentTarget.dataset.action));
  $("scan-target").addEventListener("change", (event) => {
    state.scanTarget = Number(event.target.value) || 2;
  });
  $("revert-draft").addEventListener("click", revertDraft);
  $("copy-report").addEventListener("click", copyReport);
  $("confirm-add").addEventListener("click", () => runCapture(true));
  $("confirm-cancel").addEventListener("click", closeCapture);
  $("capture-close").addEventListener("click", closeCapture);
  $("error-close").addEventListener("click", closeCapture);
  $("retry").addEventListener("click", () => runCapture(state.capture.confirm));
  $("undo").addEventListener("click", undoCapture);
}

async function init() {
  $("sign-in").href = `${TRACKER_URL}/sign-in`;
  $("run-sign-in").href = `${TRACKER_URL}/sign-in`;
  bindEvents();
  setInterval(pollVacancyPane, PANE_POLL_MS);

  const accountLanguage = await loadAccountLanguage();
  setLanguage(detectLanguage(accountLanguage ?? (await loadSavedLanguage())), false);
  state.answerQuestions = await loadAnswerPreference();
  await loadAllSites();

  try {
    const current = await chrome.windows.getCurrent();
    state.windowId = current.id;
  } catch {
    state.windowId = null;
  }
  subscribe();

  let tab = null;
  try {
    const query =
      state.windowId === null ? { active: true, currentWindow: true } : { active: true, windowId: state.windowId };
    [tab] = await chrome.tabs.query(query);
  } catch {
    tab = null;
  }
  if (!tab) {
    state.pageError = "errorOpenPage";
    render();
    return;
  }
  loadTab(tab.id);
}

init();
