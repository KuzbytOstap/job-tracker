import { isIndeedSearch, readFitEntry, vacancyKey, writeFitEntry } from "../fit-cache.js";
import { readVacancyPane } from "../vacancy-pane.js";

export const SCAN_KEY_PREFIX = "jt-scan:";
export const MAX_SCAN_CHECKS = 15;
export const MAX_SCAN_PAGES = 5;
export const SCAN_CONCURRENCY = 3;
export const SCAN_TARGETS = [1, 2, 3, 5];

const MAX_VACANCY_CHARS = 50000;
const MIN_VACANCY_CHARS = 200;
const MAX_LABEL_CHARS = 200;
const MAX_WARNINGS = 2;
const PANE_ATTEMPTS = 24;
const PANE_POLL_MS = 350;
const PAGE_LOAD_TIMEOUT_MS = 15000;
const PAGE_SETTLE_MS = 1500;
const LIMIT_REASON_PATTERN = /LIMIT_REACHED$/;
const MAX_LIST_MISSES = 3;
const MIN_LIST_CARDS = 2;

const scanKey = (tabId) => `${SCAN_KEY_PREFIX}${tabId}`;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function listIndeedCards() {
  return [...document.querySelectorAll("a[data-jk]")]
    .filter((link) => link.closest(".job_seen_beacon"))
    .map((link) => {
      const card = link.closest(".job_seen_beacon");
      const text = (selector) => (card.querySelector(selector)?.innerText || "").trim();
      return {
        jk: link.dataset.jk,
        title: (link.innerText || "").trim(),
        company: text('[data-testid="company-name"]'),
        location: text('[data-testid="text-location"]'),
      };
    })
    .filter((card, index, all) => card.jk && all.findIndex((other) => other.jk === card.jk) === index);
}

function listListCards(paneTitle) {
  const normalize = (value) => (value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const clean = (value) => (value || "").replace(/\s+/g, " ").trim();
  const target = normalize(paneTitle);
  if (!target || !document.body) return [];

  const candidates = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = normalize(node.nodeValue);
    if (!text || !target.includes(text)) continue;
    let element = node.parentElement;
    for (let depth = 0; element && depth < 3; depth += 1, element = element.parentElement) {
      const full = normalize(element.textContent);
      if (full === target) {
        candidates.add(element);
        break;
      }
      if (full.length > target.length) break;
    }
  }

  const signature = (element) =>
    element.tagName.toLowerCase() +
    [...element.classList]
      .slice(0, 2)
      .map((name) => `.${CSS.escape(name)}`)
      .join("");
  let best = null;
  for (const element of candidates) {
    const sig = signature(element);
    let node = element;
    while (node.parentElement && node.parentElement !== document.body) {
      const parent = node.parentElement;
      const peers = [...parent.children].filter(
        (child) => child.tagName === node.tagName && (child.matches(sig) || child.querySelector(sig)),
      );
      if (peers.length >= 3) {
        if (!best || peers.length > best.peers.length) best = { peers, sig };
        break;
      }
      node = parent;
    }
  }
  if (!best) return [];

  const hashOf = (source) => {
    let hash = 5381;
    for (let index = 0; index < source.length; index += 1) hash = ((hash * 33) ^ source.charCodeAt(index)) >>> 0;
    return `jtcard-${hash.toString(36)}`;
  };
  const ids = new Set();
  return best.peers.flatMap((card) => {
    const titleElement = card.matches(best.sig) ? card : card.querySelector(best.sig);
    const title = clean(titleElement ? titleElement.innerText : "");
    if (!title) return [];
    const link = card.matches("a[href]") ? card : card.querySelector("a[href]");
    const lines = (card.innerText || "").split("\n").map(clean).filter(Boolean);
    const company = lines.find((line) => line !== title && /\p{L}{3}/u.test(line)) || "";
    const id = hashOf(link ? link.href.split("#")[0] : `${company}|${title}`);
    if (ids.has(id)) return [];
    ids.add(id);
    card.dataset.jtCard = id;
    return [{ jk: id, title: title.slice(0, 200), company: company.slice(0, 200), location: "", sig: best.sig }];
  });
}

function openCard(kind, id, sig, title) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reveal = (element) => element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
  if (kind !== "list") {
    const link = document.querySelector(`a[data-jk="${CSS.escape(id)}"]`);
    if (!link) return false;
    reveal(link.closest(".job_seen_beacon") || link);
    link.click();
    return true;
  }

  const normalize = (value) => (value || "").replace(/\s+/g, " ").trim().toLowerCase();
  let card = document.querySelector(`[data-jt-card="${CSS.escape(id)}"]`);
  let target = card && sig ? (card.matches(sig) ? card : card.querySelector(sig)) : null;
  if (!card && title) {
    const wanted = normalize(title);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && !card; node = walker.nextNode()) {
      if (normalize(node.nodeValue) === wanted && node.parentElement) card = node.parentElement;
    }
    target = card;
  }
  if (!card) return false;
  reveal(card);
  const clickTarget = target || card.querySelector("a[href]") || card;
  const keepPage = (event) => {
    if (!event.defaultPrevented) event.preventDefault();
  };
  window.addEventListener("click", keepPage, { once: true });
  clickTarget.click();
  window.removeEventListener("click", keepPage);
  return true;
}

function readIndeedPane(jk, previous) {
  const current = new URL(location.href).searchParams.get("vjk");
  const main = document.querySelector('[data-testid="viewjob-main-content"]');
  const text = main ? (main.innerText || "").trim() : "";
  if (current !== jk || text.length === 0) return { ready: false };
  if (previous && text.slice(0, 300) === previous) return { ready: false };
  const title = (document.querySelector('[data-testid="vj-job-title"]')?.innerText || "").trim();
  const company = ((document.querySelector('[data-testid="company-info-metadata"]')?.innerText || "").split("\n")[0] || "").trim();
  return { ready: true, text, title, company };
}

function markCard(kind, jk, verdict) {
  let box = null;
  if (kind === "list") {
    box = document.querySelector(`[data-jt-card="${CSS.escape(jk)}"]`);
  } else {
    const link = document.querySelector(`a[data-jk="${CSS.escape(jk)}"]`);
    const card = link && link.closest(".job_seen_beacon");
    box = card ? card.closest("li") || card : null;
  }
  if (!box) return false;
  box.style.removeProperty("opacity");
  box.style.removeProperty("outline");
  box.style.removeProperty("outline-offset");
  box.style.removeProperty("border-radius");
  if (verdict === "fit") {
    box.style.setProperty("outline", "3px solid #15803d");
    box.style.setProperty("outline-offset", "2px");
    box.style.setProperty("border-radius", "12px");
  } else {
    box.style.setProperty("opacity", "0.45");
  }
  return true;
}

function clickIndeedNext() {
  const next = document.querySelector('[data-testid="pagination-page-next"]');
  if (!next) return false;
  next.click();
  return true;
}

function clickListNext() {
  const NEXT =
    /^(next|next page|show more|show more jobs|load more|load more jobs|more jobs|see more jobs|następna|dalej|pokaż więcej|więcej ofert|далі|наступна|показати більше|weiter|mehr anzeigen|suivant)$/i;
  const shown = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const enabled = (element) => !element.disabled && element.getAttribute("aria-disabled") !== "true";
  const controls = [...document.querySelectorAll("a[href], button, [role='button']")].filter(
    (element) => shown(element) && enabled(element),
  );
  const labelOf = (element) =>
    (element.innerText || element.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  const next =
    controls.find((element) => element.matches("a[rel~='next']")) ||
    controls.find((element) => NEXT.test(labelOf(element)) || NEXT.test((element.getAttribute("aria-label") || "").trim()));
  if (!next) return false;
  next.click();
  return true;
}

function sameTitle(a, b) {
  const normalize = (value) =>
    (value || "")
      .toLowerCase()
      .replace(/(…|\.\.\.)$/u, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const left = normalize(a);
  const right = normalize(b);
  return Boolean(left && right) && (left === right || left.startsWith(right) || right.startsWith(left));
}

async function runInTab(tabId, func, args = []) {
  try {
    const [entry] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return entry ? entry.result : null;
  } catch {
    return null;
  }
}

function clip(value) {
  return typeof value === "string" ? value.trim().slice(0, MAX_LABEL_CHARS) : "";
}

function texts(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim()) : null;
}

export function fitEntryFrom(outcome, labels) {
  const items = Array.isArray(outcome.analysis && outcome.analysis.items) ? outcome.analysis.items : [];
  const blocking = Array.isArray(outcome.blocking) ? outcome.blocking : [];
  return {
    verdict: outcome.verdict === "fit" ? "fit" : "not_fit",
    blocking,
    analysis: outcome.analysis || null,
    title: clip(labels.title),
    company: clip(labels.company),
    problems:
      texts(outcome.problems) ??
      items.filter((item) => item.verdict === "MISMATCH" && blocking.includes(item.criterion)).map((item) => item.reason),
    warnings:
      texts(outcome.warnings) ??
      items.filter((item) => item.verdict === "MISMATCH" && !blocking.includes(item.criterion)).map((item) => item.reason),
  };
}

function failureFrom(outcome) {
  const reason = outcome && typeof outcome.reason === "string" ? outcome.reason : "";
  return LIMIT_REASON_PATTERN.test(reason) ? "limit" : "failed";
}

export function createVacancyScan(deps) {
  const { postJson, readPage, readSession, writeSession, canUseSite, startKeepAlive } = deps;
  const active = new Map();

  async function analyze(vacancyText, labels, mode = "full") {
    const outcome = await postJson("/api/profile/fit-check", {
      vacancyText: vacancyText.slice(0, MAX_VACANCY_CHARS),
      company: clip(labels.company) || null,
      position: clip(labels.title) || null,
      mode,
    });
    if (!outcome || outcome.status !== "ok") return { error: failureFrom(outcome) };
    return { entry: fitEntryFrom(outcome, labels) };
  }

  async function checkFit(tabId) {
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      return { ok: false, error: "failed" };
    }
    const access = await canUseSite(tab.url || "");
    if (access !== "ok") return { ok: false, error: access };
    const page = await readPage(tab);
    const key = vacancyKey(tab.url || "", page ? page.vacancyId : "");
    if (!page || (page.pageText || "").trim().length < MIN_VACANCY_CHARS) return { ok: false, error: "no_text" };
    try {
      const result = await analyze(page.pageText, { title: page.title, company: page.siteName });
      if (result.error) return { ok: false, error: result.error };
      await writeFitEntry(key, result.entry);
      return { ok: true, key, entry: result.entry };
    } catch {
      return { ok: false, error: "failed" };
    }
  }

  async function persist(tabId, state) {
    await writeSession({ [scanKey(tabId)]: { ...state, updatedAt: Date.now() } });
  }

  async function knownKeys(cards) {
    if (cards.length === 0) return new Set();
    try {
      const items = cards.slice(0, 60).map((card) => ({
        key: card.jk,
        company: clip(card.company) || undefined,
        title: clip(card.title) || undefined,
      }));
      const response = await postJson("/api/applications/known", { items });
      return new Set(Array.isArray(response.known) ? response.known : []);
    } catch {
      return new Set();
    }
  }

  async function listCards(tabId, mode) {
    if (mode !== "list") return (await runInTab(tabId, listIndeedCards)) || [];
    const pane = await runInTab(tabId, readVacancyPane, [false]);
    if (!pane || !pane.title) return [];
    return (await runInTab(tabId, listListCards, [pane.title])) || [];
  }

  async function tabUrl(tabId) {
    try {
      return (await chrome.tabs.get(tabId)).url || "";
    } catch {
      return "";
    }
  }

  async function waitForListPane(tabId, card, previousId) {
    for (let attempt = 0; attempt < PANE_ATTEMPTS; attempt += 1) {
      await delay(PANE_POLL_MS);
      const pane = await runInTab(tabId, readVacancyPane, [true]);
      if (!pane || (pane.text || "").length < MIN_VACANCY_CHARS) continue;
      if (sameTitle(pane.title, card.title) && (pane.id !== previousId || !previousId)) return pane;
    }
    return null;
  }

  async function waitForPane(tabId, jk, previous) {
    for (let attempt = 0; attempt < PANE_ATTEMPTS; attempt += 1) {
      await delay(PANE_POLL_MS);
      const pane = await runInTab(tabId, readIndeedPane, [jk, previous]);
      if (pane && pane.ready) return pane;
    }
    return null;
  }

  async function readCard(tabId, card, state) {
    state.current = { title: card.title, company: card.company };
    await persist(tabId, state);
    if (!(await runInTab(tabId, openCard, [state.mode, card.jk, card.sig || "", card.title]))) return null;
    if (state.mode === "list") {
      const listPane = await waitForListPane(tabId, card, state.lastPaneId || "");
      if (!listPane) return null;
      state.lastPaneId = listPane.id;
      return { text: listPane.text, title: listPane.title, company: card.company, paneId: listPane.id };
    }
    const pane = await waitForPane(tabId, card.jk, state.lastPaneStart || "");
    if (!pane || pane.text.length < MIN_VACANCY_CHARS) return null;
    state.lastPaneStart = pane.text.slice(0, 300);
    return pane;
  }

  async function judgeCard(tabId, card, pane, state, keys) {
    let result;
    try {
      result = await analyze(pane.text, { title: pane.title || card.title, company: pane.company || card.company }, "quick");
    } catch {
      result = { error: "failed" };
    }
    if (result.error) {
      state.failure = state.failure || (result.error === "limit" ? "limit_ai" : "failed");
      return;
    }
    for (const key of keys) await writeFitEntry(key, result.entry);
    state.checked += 1;
    await runInTab(tabId, markCard, [state.mode, card.jk, result.entry.verdict]);
    if (result.entry.verdict === "fit" && state.found.length < state.target) {
      state.found.push({
        jk: card.jk,
        title: card.title || result.entry.title,
        company: card.company || result.entry.company,
        location: card.location,
        warnings: result.entry.warnings.slice(0, MAX_WARNINGS),
        ...(card.sig ? { sig: card.sig } : {}),
      });
    }
    await persist(tabId, state);
  }

  async function scanPage(tabId, state, control) {
    const cards = await listCards(tabId, state.mode);
    const known = await knownKeys(cards);
    const pageUrl = state.mode === "list" ? await tabUrl(tabId) : "";
    const cardKey = (card) => (state.mode === "list" ? `list:${card.jk}` : `indeed:${card.jk}`);
    let misses = 0;
    const inflight = new Set();
    const enough = () => state.found.length >= state.target;
    const allowed = () => Math.min(SCAN_CONCURRENCY, Math.max(1, state.target - state.found.length));
    const halted = () => control.cancelled || enough() || Boolean(state.failure);
    let limited = false;

    for (const card of cards) {
      if (halted()) break;
      if (state.seen.includes(card.jk)) continue;
      state.seen.push(card.jk);
      if (known.has(card.jk)) {
        state.known += 1;
        await runInTab(tabId, markCard, [state.mode, card.jk, "known"]);
        continue;
      }
      const cached = await readFitEntry(cardKey(card));
      if (cached) {
        state.checkedBefore += 1;
        await runInTab(tabId, markCard, [state.mode, card.jk, cached.verdict]);
        continue;
      }
      while (inflight.size >= allowed()) await Promise.race(inflight);
      if (halted()) {
        state.seen.pop();
        break;
      }
      if (state.aiChecks >= MAX_SCAN_CHECKS) {
        state.seen.pop();
        limited = true;
        break;
      }
      const pane = await readCard(tabId, card, state);
      state.current = null;
      if (!pane) {
        misses += 1;
        if (state.mode === "list" && misses >= MAX_LIST_MISSES) state.failure = "no_list";
        continue;
      }
      misses = 0;
      const keys = [cardKey(card)];
      if (pane.paneId) {
        const paneKey = vacancyKey(pageUrl, pane.paneId);
        const checkedPane = await readFitEntry(paneKey);
        if (checkedPane) {
          state.checkedBefore += 1;
          await writeFitEntry(keys[0], checkedPane);
          await runInTab(tabId, markCard, [state.mode, card.jk, checkedPane.verdict]);
          continue;
        }
        if (paneKey) keys.push(paneKey);
      }
      state.aiChecks += 1;
      const task = judgeCard(tabId, card, pane, state, keys).finally(() => inflight.delete(task));
      inflight.add(task);
    }
    await Promise.all(inflight);

    if (state.failure) return state.failure;
    if (enough()) return "done";
    if (control.cancelled) return "stopped";
    if (limited) return "limit";
    return "page_end";
  }

  async function waitForMoreCards(tabId, state) {
    const deadline = Date.now() + PAGE_LOAD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await delay(PANE_POLL_MS * 2);
      const cards = await listCards(tabId, "list");
      if (cards.some((card) => !state.seen.includes(card.jk))) return true;
    }
    return false;
  }

  async function goToNextPage(tabId, state) {
    if (state.mode === "list") {
      if (!(await runInTab(tabId, clickListNext))) return false;
      state.status = "loading_page";
      await persist(tabId, state);
      if (!(await waitForMoreCards(tabId, state))) return false;
      state.status = "running";
      state.pages += 1;
      state.lastPaneId = "";
      await persist(tabId, state);
      return true;
    }
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      return false;
    }
    if (!(await runInTab(tabId, clickIndeedNext))) return false;
    state.status = "loading_page";
    await persist(tabId, state);
    if (!(await waitForNewPage(tabId, tab.url))) return false;
    state.status = "running";
    state.pages += 1;
    state.lastPaneStart = "";
    await persist(tabId, state);
    return true;
  }

  async function scanPages(tabId, state, control) {
    for (;;) {
      const outcome = await scanPage(tabId, state, control);
      if (outcome !== "page_end") return outcome;
      if (control.cancelled) return "stopped";
      if (state.pages >= MAX_SCAN_PAGES) return "pages";
      if (!(await goToNextPage(tabId, state))) return "no_more";
    }
  }

  async function execute(tabId, state, control) {
    const keepAlive = startKeepAlive();
    try {
      state.status = await scanPages(tabId, state, control);
    } catch {
      state.status = "failed";
    } finally {
      clearInterval(keepAlive);
      active.delete(tabId);
      state.current = null;
      await persist(tabId, state);
    }
  }

  async function start(tabId, target, resume) {
    if (!Number.isInteger(tabId)) return { ok: false, error: "failed" };
    if (active.has(tabId)) return { ok: false, error: "already_running" };
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      return { ok: false, error: "failed" };
    }
    const access = await canUseSite(tab.url || "");
    if (access !== "ok") return { ok: false, error: access };
    const mode = isIndeedSearch(tab.url || "") ? "indeed" : "list";
    if (mode === "list" && (await listCards(tabId, mode)).length < MIN_LIST_CARDS) return { ok: false, error: "no_list" };

    const previous = resume ? await readSession(scanKey(tabId)) : null;
    const state = {
      mode,
      status: "running",
      target: previous ? previous.target : SCAN_TARGETS.includes(target) ? target : 2,
      checked: previous ? previous.checked : 0,
      aiChecks: 0,
      pages: 1,
      checkedBefore: previous ? previous.checkedBefore || 0 : 0,
      known: previous ? previous.known : 0,
      found: previous ? previous.found : [],
      seen: previous ? previous.seen : [],
      current: null,
      lastPaneStart: "",
      lastPaneId: "",
      failure: null,
    };
    const control = { cancelled: false };
    active.set(tabId, control);
    await persist(tabId, state);
    execute(tabId, state, control);
    return { ok: true };
  }

  async function waitForNewPage(tabId, previousUrl) {
    const deadline = Date.now() + PAGE_LOAD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await delay(PANE_POLL_MS);
      let tab;
      try {
        tab = await chrome.tabs.get(tabId);
      } catch {
        return false;
      }
      if (tab.url !== previousUrl && tab.status === "complete") {
        await delay(PAGE_SETTLE_MS);
        return true;
      }
    }
    return false;
  }

  async function nextPage(tabId) {
    if (active.has(tabId)) return { ok: false, error: "already_running" };
    const state = await readSession(scanKey(tabId));
    if (!state) return { ok: false, error: "failed" };
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      return { ok: false, error: "failed" };
    }
    const list = state.mode === "list";
    if (!(await runInTab(tabId, list ? clickListNext : clickIndeedNext))) return { ok: false, error: "no_next_page" };
    await persist(tabId, { ...state, status: "loading_page" });
    if (!(list ? await waitForMoreCards(tabId, state) : await waitForNewPage(tabId, tab.url))) {
      await persist(tabId, { ...state, status: "failed" });
      return { ok: false, error: "failed" };
    }
    return start(tabId, state.target, true);
  }

  function stop(tabId) {
    const control = active.get(tabId);
    if (!control) return false;
    control.cancelled = true;
    return true;
  }

  async function show(tabId, jk) {
    if (typeof jk !== "string" || !jk) return false;
    const state = await readSession(scanKey(tabId));
    const mode = state && state.mode === "list" ? "list" : "indeed";
    const found = state && Array.isArray(state.found) ? state.found.find((item) => item.jk === jk) : null;
    return Boolean(await runInTab(tabId, openCard, [mode, jk, (found && found.sig) || "", (found && found.title) || ""]));
  }

  function forget(tabId) {
    stop(tabId);
    return scanKey(tabId);
  }

  return { checkFit, start, nextPage, stop, show, forget };
}
