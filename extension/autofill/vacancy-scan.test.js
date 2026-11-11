// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVacancyScan, fitEntryFrom } from "./vacancy-scan.js";
import { FIT_RULES_VERSION } from "../fit-cache.js";

const LONG = "React Native developer. ".repeat(20);

const SEARCH = `
  <ul>
    <li><div class="job_seen_beacon"><a class="jcs-JobTitle" data-jk="job1">Office React Native</a>
      <span data-testid="company-name">Acme</span><span data-testid="text-location">Warszawa</span></div></li>
    <li><div class="job_seen_beacon"><a class="jcs-JobTitle" data-jk="job2">Remote React Native</a>
      <span data-testid="company-name">Madiff</span><span data-testid="text-location">Zdalnie</span></div></li>
    <li><div class="job_seen_beacon"><a class="jcs-JobTitle" data-jk="job3">Applied before</a>
      <span data-testid="company-name">Expansio</span><span data-testid="text-location">Poznań</span></div></li>
  </ul>
  <div data-testid="viewjob-main-content"><h2 data-testid="vj-job-title"></h2><div class="body"></div></div>`;

function analysis(verdict) {
  return {
    items: [
      { criterion: "WORK_FORMAT", verdict, vacancyValue: null, yourValue: null, reason: `Work format ${verdict}` },
      { criterion: "SALARY", verdict: "MISMATCH", vacancyValue: null, yourValue: null, reason: "Salary below" },
    ],
    analyzedAt: "2026-11-10T12:00:00.000Z",
  };
}

function setup(initialStore = {}) {
  document.body.innerHTML = SEARCH;
  window.history.replaceState(null, "", "/jobs?q=react+native");
  for (const link of document.querySelectorAll("a[data-jk]")) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const jk = link.dataset.jk;
      window.history.replaceState(null, "", `/jobs?q=react+native&vjk=${jk}`);
      document.querySelector('[data-testid="vj-job-title"]').textContent = link.textContent;
      document.querySelector(".body").textContent = `${jk} ${LONG}`;
    });
  }
  const store = { ...initialStore };
  const session = new Map();
  vi.stubGlobal("chrome", {
    tabs: { get: vi.fn(async () => ({ id: 7, url: "https://pl.indeed.com/jobs?q=react+native", status: "complete" })) },
    scripting: { executeScript: vi.fn(async ({ func, args }) => [{ result: func(...(args || [])) }]) },
    storage: {
      local: {
        get: vi.fn(async (key) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (items) => Object.assign(store, items)),
      },
    },
  });
  const postJson = vi.fn(async (path, body) => {
    if (path === "/api/applications/known") return { known: ["job3"] };
    const office = body.vacancyText.includes("job1 ");
    return office
      ? { status: "ok", verdict: "not_fit", blocking: ["WORK_FORMAT"], analysis: analysis("MISMATCH") }
      : { status: "ok", verdict: "fit", blocking: [], analysis: analysis("MATCH") };
  });
  const scan = createVacancyScan({
    postJson,
    readPage: vi.fn(),
    readSession: async (key) => session.get(key) ?? null,
    writeSession: async (items) => {
      for (const [key, value] of Object.entries(items)) session.set(key, value);
    },
    canUseSite: async () => "ok",
    startKeepAlive: () => setInterval(() => undefined, 60000),
  });
  return { scan, session, postJson };
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get() {
      return this.textContent;
    },
  });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  window.matchMedia = vi.fn(() => ({ matches: true }));
  if (!globalThis.CSS) globalThis.CSS = { escape: (value) => value };
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("fitEntryFrom", () => {
  it("splits blocking mismatches from the softer ones", () => {
    const entry = fitEntryFrom(
      { verdict: "not_fit", blocking: ["WORK_FORMAT"], analysis: analysis("MISMATCH") },
      { title: "React Native", company: "Acme" },
    );
    expect(entry).toMatchObject({
      verdict: "not_fit",
      problems: ["Work format MISMATCH"],
      warnings: ["Salary below"],
      title: "React Native",
      company: "Acme",
    });
  });
});

describe("vacancy scan on an Indeed search page", () => {
  it("skips known vacancies, checks the rest and stops when enough fit", async () => {
    const { scan, session, postJson } = setup();

    expect(await scan.start(7, 1, false)).toEqual({ ok: true });
    await vi.waitFor(() => expect(session.get("jt-scan:7").status).toBe("done"), { timeout: 10000 });

    const state = session.get("jt-scan:7");
    expect(state.known).toBe(0);
    expect(state.checked).toBe(2);
    expect(state.found).toEqual([
      expect.objectContaining({ jk: "job2", title: "Remote React Native", company: "Madiff", warnings: ["Salary below"] }),
    ]);
    const checks = postJson.mock.calls.filter(([path]) => path === "/api/profile/fit-check");
    expect(checks).toHaveLength(2);
    expect(checks.every(([, body]) => body.mode === "quick")).toBe(true);
    const office = document.querySelector('a[data-jk="job1"]').closest("li");
    const remote = document.querySelector('a[data-jk="job2"]').closest("li");
    expect(office.style.opacity).toBe("0.45");
    expect(remote.style.outline).toContain("solid");
  });

  it("reports the end of the search and marks vacancies already in the tracker", async () => {
    const { scan, session } = setup();

    await scan.start(7, 5, false);
    await vi.waitFor(() => expect(session.get("jt-scan:7").status).toBe("no_more"), { timeout: 10000 });

    const state = session.get("jt-scan:7");
    expect(state.known).toBe(1);
    expect(state.found).toHaveLength(1);
    expect(document.querySelector('a[data-jk="job3"]').closest("li").style.opacity).toBe("0.45");
  });

  it("skips vacancies checked before without asking AI again", async () => {
    const cache = {
      "jt-fit-cache": {
        "indeed:job1": { verdict: "not_fit", problems: [], warnings: [], rules: FIT_RULES_VERSION, checkedAt: Date.now() },
        "indeed:job2": { verdict: "fit", problems: [], warnings: [], rules: FIT_RULES_VERSION, checkedAt: Date.now() },
      },
    };
    const { scan, session, postJson } = setup(cache);

    await scan.start(7, 2, false);
    await vi.waitFor(() => expect(session.get("jt-scan:7").status).toBe("no_more"), { timeout: 10000 });

    const state = session.get("jt-scan:7");
    expect(state.checkedBefore).toBe(2);
    expect(state.found).toEqual([]);
    expect(postJson.mock.calls.filter(([path]) => path === "/api/profile/fit-check")).toHaveLength(0);
    expect(document.querySelector('a[data-jk="job2"]').closest("li").style.outline).toContain("solid");
  });

  it("sends the company and title so applications made on the company site are recognized", async () => {
    const { scan, session, postJson } = setup();

    await scan.start(7, 1, false);
    await vi.waitFor(() => expect(session.get("jt-scan:7").status).toBe("done"), { timeout: 10000 });

    const known = postJson.mock.calls.find(([path]) => path === "/api/applications/known");
    expect(known[1].items[0]).toEqual({ key: "job1", company: "Acme", title: "Office React Native" });
  });

  it("checks one vacancy at a time when only one is needed so it never finds more than asked", async () => {
    const { scan, session, postJson } = setup();
    let running = 0;
    let peak = 0;
    const base = postJson.getMockImplementation();
    postJson.mockImplementation(async (path, body) => {
      if (path !== "/api/profile/fit-check") return base(path, body);
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 50));
      running -= 1;
      return base(path, body);
    });

    await scan.start(7, 1, false);
    await vi.waitFor(() => expect(session.get("jt-scan:7").status).toBe("done"), { timeout: 10000 });

    expect(peak).toBe(1);
    expect(session.get("jt-scan:7").found).toHaveLength(1);
  });

  it("ignores results saved under older rules", async () => {
    const cache = {
      "jt-fit-cache": {
        "indeed:job1": { verdict: "fit", problems: [], warnings: [], checkedAt: Date.now() },
      },
    };
    const { scan, session, postJson } = setup(cache);

    await scan.start(7, 1, false);
    await vi.waitFor(() => expect(session.get("jt-scan:7").status).toBe("done"), { timeout: 10000 });

    expect(session.get("jt-scan:7").checkedBefore).toBe(0);
    expect(postJson.mock.calls.some(([path, body]) => path === "/api/profile/fit-check" && body.vacancyText.includes("job1 "))).toBe(
      true,
    );
  });
});

const LIST = `
  <div class="layout">
    <ul class="jobs">
      <li><div class="employer">Acme</div><a class="job-title" href="/job-listing/1">Office React Native</a></li>
      <li><div class="employer">Madiff</div><a class="job-title" href="/job-listing/2">Remote React Native</a></li>
      <li><div class="employer">Expansio</div><a class="job-title" href="/job-listing/3">Hybrid React Native</a></li>
    </ul>
    <div class="pane">
      <div class="header"><div class="pane-company">Acme</div><h1>Office React Native</h1><button>Apply on employer site</button></div>
      <div class="pane-body">job1 ${"React Native developer. ".repeat(30)}</div>
    </div>
  </div>
  <footer>${"Footer links and other site text. ".repeat(15)}</footer>`;

function setupList() {
  document.body.innerHTML = LIST;
  HTMLElement.prototype.getBoundingClientRect = function rect() {
    return { width: this.closest(".pane") ? 500 : 1000, height: 20 };
  };
  document.querySelectorAll("a.job-title").forEach((link, index) => {
    link.addEventListener("click", () => {
      document.querySelector(".pane h1").textContent = link.textContent;
      document.querySelector(".pane-company").textContent = link.previousElementSibling.textContent;
      document.querySelector(".pane-body").textContent = `job${index + 1} ${"React Native developer. ".repeat(30)}`;
    });
  });
  const store = {};
  const session = new Map();
  vi.stubGlobal("chrome", {
    tabs: { get: vi.fn(async () => ({ id: 9, url: "https://www.glassdoor.com/Job/index.htm", status: "complete" })) },
    scripting: { executeScript: vi.fn(async ({ func, args }) => [{ result: func(...(args || [])) }]) },
    storage: {
      local: {
        get: vi.fn(async (key) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (items) => Object.assign(store, items)),
      },
    },
  });
  const postJson = vi.fn(async (path, body) => {
    if (path === "/api/applications/known") return { known: [] };
    return body.vacancyText.includes("job2 ")
      ? { status: "ok", verdict: "fit", blocking: [], analysis: analysis("MATCH") }
      : { status: "ok", verdict: "not_fit", blocking: ["WORK_FORMAT"], analysis: analysis("MISMATCH") };
  });
  const scan = createVacancyScan({
    postJson,
    readPage: vi.fn(),
    readSession: async (key) => session.get(key) ?? null,
    writeSession: async (items) => {
      for (const [key, value] of Object.entries(items)) session.set(key, value);
    },
    canUseSite: async () => "ok",
    startKeepAlive: () => setInterval(() => undefined, 60000),
  });
  return { scan, session, postJson, store };
}

describe("vacancy scan on any list with an opened vacancy next to it", () => {
  it("finds the cards from the opened vacancy, opens them one by one and keeps results per vacancy", async () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    try {
      const { scan, session, postJson, store } = setupList();

      expect(await scan.start(9, 1, false)).toEqual({ ok: true });
      await vi.waitFor(() => expect(session.get("jt-scan:9").status).toBe("done"), { timeout: 15000 });

      const state = session.get("jt-scan:9");
      expect(state.mode).toBe("list");
      expect(state.found).toEqual([expect.objectContaining({ title: "Remote React Native", company: "Madiff" })]);
      const checks = postJson.mock.calls.filter(([path]) => path === "/api/profile/fit-check");
      expect(checks).toHaveLength(2);
      const keys = Object.keys(store["jt-fit-cache"]);
      expect(keys.filter((key) => key.startsWith("list:jtcard-"))).toHaveLength(2);
      expect(keys.filter((key) => key.startsWith("https://www.glassdoor.com/Job/index.htm#"))).toHaveLength(2);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });

  it("refuses to start when there is no list next to the opened vacancy", async () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    try {
      const { scan } = setupList();
      document.querySelector(".jobs").remove();
      expect(await scan.start(9, 1, false)).toEqual({ ok: false, error: "no_list" });
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });
});
