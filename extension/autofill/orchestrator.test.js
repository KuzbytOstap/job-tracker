import { afterEach, describe, expect, it, vi } from "vitest";
import { TRACKER_URL } from "../api.js";
import { chooseOrder, nextAction, registerOrchestrator } from "./orchestrator.js";

const VACANCY = `
Senior Frontend Engineer at Binariks. We are looking for an experienced engineer to join our remote team.
Responsibilities: build and maintain the product UI, review code, mentor teammates and work with designers.
Requirements: 5+ years of experience with React and TypeScript, strong communication skills.
We offer a competitive salary, flexible schedule and benefits. Apply today to join our full-time team.
`;

const PROFILE = {
  firstName: "Ostap",
  lastName: "Kovalenko",
  contactEmail: "ostap@example.com",
  phone: "+380501234567",
  address: { street: null, postalCode: null, city: "Lviv", region: null, country: "Ukraine" },
  salary: { amount: 4000, currency: "USD", period: "MONTH" },
  employmentTypes: [],
  workFormats: [],
  coverLetterPrompt: null,
  defaultCoverLetterPrompt: "",
};

const APPLICATION = {
  id: "app1",
  company: "Binariks",
  position: "Senior Frontend Engineer",
  jobPostingText: VACANCY,
  coverLetterText: null,
  updatedAt: "2026-11-04T10:00:00.000Z",
};

let nextTabId = 100;

function scanOf(overrides = {}) {
  return {
    title: "Senior Frontend Engineer",
    hasApplicationForm: false,
    hasStepEvidence: false,
    fields: [],
    consents: [],
    buttons: [],
    submit: null,
    externalApply: null,
    pageText: VACANCY,
    ...overrides,
  };
}

function binariksScan() {
  return scanOf({
    hasApplicationForm: true,
    fields: [
      { id: "f1", kind: "fullName", confidence: "high", label: "Full Name", type: "text", required: true, filled: false },
      { id: "f2", kind: "coverLetter", confidence: "high", label: "Cover Letter", type: "textarea", required: false, filled: false },
      { id: "f3", kind: "other", confidence: "low", label: "Technology", type: "text", required: false, filled: false },
    ],
    consents: [
      {
        id: "c1",
        text: "Yes, I have read and agree to Binariks's Privacy Policy",
        required: false,
        decision: "tick",
        reason: "policy",
        checked: false,
      },
    ],
    buttons: [{ id: "b1", text: "Submit", kind: "submit" }],
    submit: { id: "b1", text: "Submit" },
  });
}

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

function setup({ url, scans, permission = true, routes = {} }) {
  const tabId = nextTabId;
  nextTabId += 1;
  const tab = { id: tabId, index: 0, url, title: "Senior Frontend Engineer" };
  const session = new Map();
  const listeners = {};
  const sent = [];
  let scanIndex = 0;

  const chromeStub = {
    runtime: {
      id: "ext",
      onMessage: { addListener: (fn) => (listeners.message = fn) },
      getPlatformInfo: vi.fn(async () => ({ os: "mac" })),
    },
    tabs: {
      onUpdated: { addListener: (fn) => (listeners.updated = fn) },
      onRemoved: { addListener: (fn) => (listeners.removed = fn) },
      get: vi.fn(async () => tab),
      create: vi.fn(async (props) => ({ id: 999, ...props })),
      sendMessage: vi.fn(async (_tabId, message) => {
        sent.push(message);
        if (message.type === "JT_SCAN") {
          return { url, ...scans[Math.min(scanIndex, scans.length - 1)] };
        }
        if (message.type === "JT_FILL") {
          return {
            filled: [...message.fields.map((field) => field.id), ...message.files.map((file) => file.id), ...message.ticks],
            failed: [],
          };
        }
        if (message.type === "JT_CLICK") {
          scanIndex += 1;
          return { clicked: true, reason: null };
        }
        if (message.type === "JT_HIGHLIGHT_SUBMIT") return { found: true, label: "Submit" };
        return undefined;
      }),
    },
    scripting: {
      executeScript: vi.fn(async (options) =>
        options.func
          ? [{ result: { isTop: true, title: tab.title, siteName: "", description: "", pageText: VACANCY, jsonLd: [] } }]
          : [],
      ),
    },
    storage: {
      session: {
        get: vi.fn(async (keys) => {
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter((key) => session.has(key)).map((key) => [key, session.get(key)]));
        }),
        set: vi.fn(async (items) => {
          for (const [key, value] of Object.entries(items)) session.set(key, value);
        }),
        remove: vi.fn(async (keys) => {
          for (const key of [].concat(keys)) session.delete(key);
        }),
      },
    },
    permissions: { contains: vi.fn(async () => permission) },
    action: { setBadgeText: vi.fn(async () => undefined) },
  };

  const fetchMock = vi.fn(async (requestUrl, init) => {
    const path = requestUrl.slice(TRACKER_URL.length);
    const key = `${init.method || "GET"} ${path}`;
    const handler = routes[key];
    if (!handler) return jsonResponse(404, { error: "Not found" });
    return jsonResponse(200, typeof handler === "function" ? handler(JSON.parse(init.body || "null")) : handler);
  });

  vi.stubGlobal("chrome", chromeStub);
  vi.stubGlobal("fetch", fetchMock);
  registerOrchestrator();

  const send = (message) =>
    new Promise((resolve) => {
      const keepOpen = listeners.message(message, { id: "ext" }, resolve);
      if (!keepOpen) resolve(undefined);
    });

  const finished = async () => {
    await vi.waitFor(
      () => {
        const state = session.get(`jt-run:${tabId}`);
        expect(state && state.status).not.toBe("running");
      },
      { timeout: 8000, interval: 20 },
    );
    return session.get(`jt-run:${tabId}`);
  };

  const fetchPaths = () => fetchMock.mock.calls.map(([requestUrl, init]) => `${init.method} ${requestUrl.slice(TRACKER_URL.length)}`);
  const sentTypes = () => sent.map((message) => message.type);

  return { tabId, chromeStub, listeners, session, send, finished, fetchMock, fetchPaths, sent, sentTypes };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chooseOrder", () => {
  it("saves first, then writes the letter, then fills for fill_and_save", () => {
    expect(chooseOrder("fill_and_save")).toEqual(["save", "letter", "fill"]);
  });

  it("writes the letter and fills for fill", () => {
    expect(chooseOrder("fill")).toEqual(["letter", "fill"]);
  });

  it("only saves for save", () => {
    expect(chooseOrder("save")).toEqual(["save"]);
  });
});

describe("nextAction", () => {
  const openButton = { id: "b1", text: "Відгукнутися на вакансію", kind: "open" };
  const nextButton = { id: "b2", text: "Next", kind: "next" };
  const submitButton = { id: "b3", text: "Submit Application", kind: "submit" };

  it("stops when there is no form, no open button and no external apply", () => {
    expect(nextAction({ scan: scanOf(), stepsTaken: 0, permissionGranted: true })).toBe("stop_nothing");
  });

  it("hands off when there is no form but an external apply link", () => {
    const scan = scanOf({ externalApply: { text: "Відгукнутися", href: "https://dou.ua/goto/vacancy/?id=1" }, buttons: [openButton] });
    expect(nextAction({ scan, stepsTaken: 0, permissionGranted: true })).toBe("handoff");
  });

  it("clicks the open button when there is no form and the site is granted", () => {
    const scan = scanOf({ buttons: [openButton] });
    expect(nextAction({ scan, stepsTaken: 0, permissionGranted: true })).toBe("click_open");
  });

  it("asks for the site permission before clicking the open button", () => {
    const scan = scanOf({ buttons: [openButton] });
    expect(nextAction({ scan, stepsTaken: 0, permissionGranted: false })).toBe("needs_site");
  });

  it("clicks next on a filled step form", () => {
    const scan = scanOf({ hasApplicationForm: true, hasStepEvidence: true, buttons: [nextButton] });
    expect(nextAction({ scan, stepsTaken: 1, permissionGranted: true })).toBe("click_next");
  });

  it("stops at the step limit", () => {
    const scan = scanOf({ hasApplicationForm: true, hasStepEvidence: true, buttons: [nextButton] });
    expect(nextAction({ scan, stepsTaken: 8, permissionGranted: true })).toBe("stop_limit");
  });

  it("never picks a submit button", () => {
    const scan = scanOf({ hasApplicationForm: true, buttons: [submitButton], submit: { id: "b3", text: "Submit Application" } });
    expect(nextAction({ scan, stepsTaken: 0, permissionGranted: true })).toBe("stop_done");
  });

  it("does not click open buttons when the page already has a form", () => {
    const scan = scanOf({ hasApplicationForm: true, buttons: [openButton] });
    expect(nextAction({ scan, stepsTaken: 0, permissionGranted: true })).toBe("stop_done");
  });

  it("stops when there is no scan", () => {
    expect(nextAction({ scan: null, stepsTaken: 0, permissionGranted: true })).toBe("stop_nothing");
  });
});

describe("orchestrator messages", () => {
  it("returns no run for a tab without state and refuses to cancel it", async () => {
    const harness = setup({ url: "https://djinni.co/jobs/1/", scans: [scanOf()] });

    await expect(harness.send({ type: "JT_RUN_GET", tabId: harness.tabId })).resolves.toEqual({ run: null });
    await expect(harness.send({ type: "JT_RUN_CANCEL", tabId: harness.tabId })).resolves.toEqual({ ok: false });
  });

  it("ignores messages from content scripts", () => {
    const harness = setup({ url: "https://djinni.co/jobs/1/", scans: [scanOf()] });
    const sendResponse = vi.fn();

    const keepOpen = harness.listeners.message(
      { type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null },
      { id: "ext", tab: { id: harness.tabId } },
      sendResponse,
    );

    expect(keepOpen).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it("rejects an unknown mode", async () => {
    const harness = setup({ url: "https://djinni.co/jobs/1/", scans: [scanOf()] });

    await expect(
      harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "submit", cvId: null }),
    ).resolves.toEqual({ ok: false, error: "invalid_mode" });
  });

  it("reports LinkedIn as blocked in the probe without touching the page", async () => {
    const harness = setup({ url: "https://www.linkedin.com/jobs/view/1/", scans: [scanOf()] });

    const probe = await harness.send({ type: "JT_PROBE", tabId: harness.tabId });

    expect(probe.blocked).toBe("linkedin");
    expect(harness.chromeStub.scripting.executeScript).not.toHaveBeenCalled();
  });

  it("finishes a LinkedIn run as blocked without injecting anything", async () => {
    const harness = setup({ url: "https://uk.linkedin.com/jobs/view/1/", scans: [scanOf()] });

    await expect(
      harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill_and_save", cvId: null }),
    ).resolves.toEqual({ ok: true });
    const state = await harness.finished();

    expect(state.status).toBe("done");
    expect(state.report.blocked).toBe("linkedin");
    expect(state.summary).not.toBeNull();
    expect(harness.chromeStub.scripting.executeScript).not.toHaveBeenCalled();
    expect(harness.fetchMock).not.toHaveBeenCalled();
  });

  it("fills the form, inserts the letter, highlights submit and never clicks it", async () => {
    const harness = setup({
      url: "https://www.binariks.com/careers/frontend/",
      scans: [binariksScan()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/profile/cover-letter": { status: "ok", letter: "Dear Binariks team" },
      },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(state.status).toBe("done");
    expect(harness.sentTypes()).not.toContain("JT_CLICK");
    expect(harness.sentTypes()).toContain("JT_HIGHLIGHT_SUBMIT");

    const fill = harness.sent.find((message) => message.type === "JT_FILL");
    expect(fill.fields).toContainEqual({ id: "f2", value: "Dear Binariks team" });
    expect(fill.fields.find((field) => field.id === "f1").value).toContain("Ostap");
    expect(fill.fields.map((field) => field.id)).not.toContain("f3");
    expect(fill.ticks).toEqual(["c1"]);
    expect(fill.files).toEqual([]);

    const letterCall = harness.fetchMock.mock.calls.find(([requestUrl]) => requestUrl.endsWith("/api/profile/cover-letter"));
    const letterBody = JSON.parse(letterCall[1].body);
    expect(letterBody.vacancyText).toContain("Senior Frontend Engineer");
    expect(letterBody).not.toHaveProperty("cvId");

    expect(state.letter).toBe("Dear Binariks team");
    expect(state.report.letter).toBe("inserted");
    expect(state.report.save).toBe("not_requested");
    expect(state.report.submit).toEqual({ found: true, label: "Submit" });
    expect(harness.fetchPaths()).not.toContain("POST /api/applications/from-page");
  });

  function questionsScan() {
    return scanOf({
      hasApplicationForm: true,
      fields: [
        { id: "f1", kind: "fullName", confidence: "high", label: "Full name", type: "text", required: true, filled: false },
        {
          id: "q1",
          kind: "other",
          confidence: "low",
          label: "Level of spoken and written English",
          type: "radio",
          required: true,
          filled: false,
          options: ["B2", "C1"],
          maxLength: 0,
        },
        {
          id: "q2",
          kind: "other",
          confidence: "low",
          label: "When can you start?",
          type: "textarea",
          required: false,
          filled: false,
          options: [],
          maxLength: 500,
        },
        { id: "q3", kind: "other", confidence: "low", label: "Upload photo", type: "file", required: false, filled: false },
      ],
    });
  }

  it("answers employer questions with AI and fills only confident answers", async () => {
    let asked = null;
    const harness = setup({
      url: "https://jobs.swmansion.com/o/software-engineer/c/new",
      scans: [questionsScan()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/profile/form-answers": (body) => {
          asked = body;
          return {
            status: "ok",
            answers: [
              { id: "q1", answer: "C1", basis: "CV languages", confidence: "medium" },
              { id: "q2", answer: "In two weeks", basis: "Context note", confidence: "low" },
            ],
            mismatches: ["The office needs 3 days a week, but your profile allows remote only."],
          };
        },
      },
    });

    await harness.send({
      type: "JT_RUN_START",
      tabId: harness.tabId,
      mode: "fill",
      cvId: null,
      answerQuestions: true,
      answerHint: "Check it",
      language: "uk",
      noticeLabels: { title: "Check the profile", close: "Close" },
    });
    const state = await harness.finished();

    expect(asked.questions).toEqual([
      {
        id: "q1",
        label: "Level of spoken and written English",
        type: "radio",
        options: ["B2", "C1"],
        maxLength: null,
        required: true,
      },
      { id: "q2", label: "When can you start?", type: "textarea", options: [], maxLength: 500, required: false },
    ]);
    expect(asked.applicationId).toBeUndefined();
    expect(asked.language).toBe("uk");
    expect(asked.sourceHost).toBeUndefined();
    expect(harness.sent.find((message) => message.type === "JT_NOTICE")).toEqual({
      type: "JT_NOTICE",
      title: "Check the profile",
      close: "Close",
      items: ["The office needs 3 days a week, but your profile allows remote only."],
    });
    expect(state.report.mismatches).toEqual(["The office needs 3 days a week, but your profile allows remote only."]);
    const fills = harness.sent.filter((message) => message.type === "JT_FILL");
    expect(fills[1]).toEqual({
      type: "JT_FILL",
      fields: [{ id: "q1", value: "C1", ai: true, hint: "Check it\nCV languages" }],
      ticks: [],
      files: [],
    });
    expect(state.report).toMatchObject({ answers: "answered", answeredCount: 1, filledCount: 2 });
    expect(state.report.skipped.map((entry) => entry.label)).toEqual(["When can you start?"]);
  });

  it("reports the AI answers limit and keeps the questions for the user", async () => {
    const harness = setup({
      url: "https://jobs.swmansion.com/o/software-engineer/c/new",
      scans: [questionsScan()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/profile/form-answers": { status: "skipped", reason: "FORM_ANSWERS_LIMIT_REACHED" },
      },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null, answerQuestions: true });
    const state = await harness.finished();

    expect(state.report).toMatchObject({ answers: "limit", answeredCount: 0, filledCount: 1 });
    expect(harness.sent.filter((message) => message.type === "JT_FILL")).toHaveLength(1);
  });

  it("never asks for AI answers when the toggle is off", async () => {
    const harness = setup({
      url: "https://jobs.swmansion.com/o/software-engineer/c/new",
      scans: [questionsScan()],
      routes: { "GET /api/profile": PROFILE },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(harness.fetchPaths()).not.toContain("POST /api/profile/form-answers");
    expect(state.report.answers).toBe("off");
  });

  it("saves before writing the letter and stores the letter on the new application", async () => {
    const harness = setup({
      url: "https://www.binariks.com/careers/frontend/",
      scans: [binariksScan()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/applications/from-page": { status: "created", application: APPLICATION, extraction: "ai", fallbackReason: null },
        "POST /api/profile/cover-letter": { status: "ok", letter: "Dear Binariks team" },
        "PATCH /api/applications/app1": { ...APPLICATION, coverLetterText: "Dear Binariks team" },
      },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill_and_save", cvId: null });
    const state = await harness.finished();

    const paths = harness.fetchPaths();
    expect(paths.indexOf("POST /api/applications/from-page")).toBeLessThan(paths.indexOf("POST /api/profile/cover-letter"));

    const letterCall = harness.fetchMock.mock.calls.find(([requestUrl]) => requestUrl.endsWith("/api/profile/cover-letter"));
    expect(JSON.parse(letterCall[1].body)).toMatchObject({ company: "Binariks", position: "Senior Frontend Engineer" });

    const patchCall = harness.fetchMock.mock.calls.find(([, init]) => init.method === "PATCH");
    expect(JSON.parse(patchCall[1].body)).toEqual({
      coverLetterText: "Dear Binariks team",
      expectedUpdatedAt: "2026-11-04T10:00:00.000Z",
    });
    expect(state.applicationId).toBe("app1");
    expect(state.report.save).toBe("saved");
    expect(state.report.letterSaved).toBe("saved");
  });

  it("never overwrites a letter that the saved application already has", async () => {
    const harness = setup({
      url: "https://www.binariks.com/careers/frontend/",
      scans: [binariksScan()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/applications/from-page": {
          status: "duplicate",
          application: { ...APPLICATION, coverLetterText: "Earlier letter" },
        },
        "POST /api/profile/cover-letter": { status: "ok", letter: "Dear Binariks team" },
      },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill_and_save", cvId: null });
    const state = await harness.finished();

    expect(harness.fetchMock.mock.calls.some(([, init]) => init.method === "PATCH")).toBe(false);
    expect(state.report.save).toBe("duplicate");
    expect(state.report.letterSaved).toBe("already_had");
  });

  it("skips the letter when the page does not look like a vacancy", async () => {
    const harness = setup({
      url: "https://example.com/form/",
      scans: [{ ...binariksScan(), pageText: "Contact us" }],
      routes: { "GET /api/profile": PROFILE },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(harness.fetchPaths()).not.toContain("POST /api/profile/cover-letter");
    expect(state.report.letter).toBe("skipped_no_text");
  });

  it("reports a sign in error when the profile request is unauthorized", async () => {
    const harness = setup({ url: "https://www.binariks.com/careers/frontend/", scans: [binariksScan()] });
    harness.fetchMock.mockResolvedValue(jsonResponse(401, { error: "Unauthorized" }));

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(state.status).toBe("error");
    expect(state.error).toEqual({ key: "errorSignIn", params: {} });
    expect(harness.sentTypes()).not.toContain("JT_FILL");
  });

  it("asks for the site instead of clicking the open button without permission", async () => {
    const harness = setup({
      url: "https://madiff.zohorecruit.eu/jobs/1",
      permission: false,
      scans: [scanOf({ buttons: [{ id: "b1", text: "I'm interested", kind: "open" }] })],
      routes: { "GET /api/profile": PROFILE },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(harness.sentTypes()).not.toContain("JT_CLICK");
    expect(state.report.permissionMissing).toBe(true);
    expect(state.report.noForm).toBe(true);
  });

  it("clicks the open button once and fills the form that appears", async () => {
    const harness = setup({
      url: "https://madiff.zohorecruit.eu/jobs/1",
      scans: [scanOf({ buttons: [{ id: "b1", text: "I'm interested", kind: "open" }] }), binariksScan()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/profile/cover-letter": { status: "ok", letter: "Dear team" },
      },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(harness.sent.filter((message) => message.type === "JT_CLICK")).toEqual([{ type: "JT_CLICK", id: "b1" }]);
    expect(harness.sentTypes()).toContain("JT_FILL");
    expect(state.report.stepsTaken).toBe(1);
    expect(state.report.noForm).toBe(false);
  });

  it("hands DOU off to the company site with context and a badge on the new tab", async () => {
    const href = "https://dou.ua/goto/vacancy/?id=1";
    const harness = setup({
      url: "https://jobs.dou.ua/companies/binariks/vacancies/1/",
      permission: true,
      scans: [
        scanOf({
          buttons: [{ id: "b1", text: "Відгукнутися на вакансію", kind: "open" }],
          externalApply: { text: "Відгукнутися на вакансію", href },
        }),
      ],
      routes: { "GET /api/profile": PROFILE },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: "cv1" });
    const state = await harness.finished();

    expect(harness.sentTypes()).not.toContain("JT_CLICK");
    expect(state.report.externalApply).toEqual({ href });

    await expect(harness.send({ type: "JT_OPEN_EXTERNAL", tabId: harness.tabId })).resolves.toEqual({ ok: true });
    expect(harness.chromeStub.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: href }));
    expect(harness.chromeStub.action.setBadgeText).toHaveBeenCalledWith({ tabId: 999, text: "→" });

    const handoff = harness.session.get("jt-handoff");
    expect(handoff).toMatchObject({
      sourceTabId: harness.tabId,
      cvId: "cv1",
      applicationId: null,
      sourceHost: "jobs.dou.ua",
    });
    expect(handoff.vacancyText).toContain("Senior Frontend Engineer");
    expect(handoff.capture).toMatchObject({ url: "https://jobs.dou.ua/companies/binariks/vacancies/1/", pageText: VACANCY });

    const probe = await harness.send({ type: "JT_PROBE", tabId: 999 });
    expect(probe.handoff).toMatchObject({ sourceTabId: harness.tabId });
  });

  it("saves a handed off application from the vacancy page capture, not the apply page", async () => {
    const capture = {
      url: "https://ua.indeed.com/viewjob?jk=1",
      title: "Mobile Developer",
      siteName: "",
      description: "",
      pageText: VACANCY,
      jsonLd: [],
    };
    let posted = null;
    const harness = setup({
      url: "https://smartapply.indeed.com/beta/indeedapply/form/resume-selection",
      scans: [scanOf({ pageText: "Додайте резюме" })],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/applications/from-page": (body) => {
          posted = body;
          return { status: "created", application: APPLICATION, extraction: "ai", fallbackReason: null };
        },
      },
    });
    harness.session.set("jt-handoff", {
      sourceTabId: 1,
      vacancyText: VACANCY,
      title: "Mobile Developer",
      applicationId: null,
      company: null,
      position: null,
      cvId: null,
      capture,
      createdAt: Date.now(),
    });
    harness.session.set("jt-handoff-target", harness.tabId);

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill_and_save", cvId: null });
    const state = await harness.finished();

    expect(posted).toEqual({ ...capture, draft: true });
    expect(state.report.save).toBe("saved");
    expect(state.applicationId).toBe("app1");
  });

  it("tracks the saved draft on the tab and marks it sent when the page reports Send", async () => {
    const harness = setup({
      url: "https://jobs.dou.ua/companies/binariks/vacancies/1/",
      scans: [scanOf()],
      routes: {
        "GET /api/profile": PROFILE,
        "POST /api/applications/from-page": { status: "created", application: { ...APPLICATION, isDraft: true } },
        "POST /api/applications/app1/submitted": { changed: true, application: { ...APPLICATION, isDraft: false } },
      },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill_and_save", cvId: null });
    await harness.finished();
    expect(harness.session.get(`jt-track:${harness.tabId}`)).toEqual({
      applicationId: "app1",
      company: "Binariks",
      position: "Senior Frontend Engineer",
      draft: true,
      submittedAt: null,
    });

    const response = await new Promise((resolve) => {
      const keepOpen = harness.listeners.message(
        { type: "JT_SUBMITTED" },
        { id: "ext", tab: { id: harness.tabId }, frameId: 0 },
        resolve,
      );
      expect(keepOpen).toBe(true);
    });

    expect(response).toEqual({ ok: true });
    expect(harness.fetchPaths()).toContain("POST /api/applications/app1/submitted");
    expect(harness.session.get(`jt-track:${harness.tabId}`)).toMatchObject({ draft: false, submittedAt: expect.any(Number) });
  });

  it("ignores a Send report from a frame or from a tab without a tracked application", async () => {
    const harness = setup({ url: "https://jobs.dou.ua/companies/binariks/vacancies/1/", scans: [scanOf()] });

    expect(
      harness.listeners.message({ type: "JT_SUBMITTED" }, { id: "ext", tab: { id: harness.tabId }, frameId: 2 }, vi.fn()),
    ).toBe(false);
    await expect(
      new Promise((resolve) =>
        harness.listeners.message({ type: "JT_SUBMITTED" }, { id: "ext", tab: { id: harness.tabId }, frameId: 0 }, resolve),
      ),
    ).resolves.toEqual({ ok: false });
    expect(harness.fetchPaths()).not.toContain("POST /api/applications/app1/submitted");
  });

  it("fills the next step of the same form on its own while the draft is not sent", async () => {
    const url = "https://smartapply.indeed.com/beta/indeedapply/form/questions-module/questions/1";
    const harness = setup({ url, scans: [binariksScan()], routes: { "GET /api/profile": PROFILE } });
    const track = {
      applicationId: "app1",
      company: "Royal Dirkzwager",
      position: "Senior Frontend Engineer",
      draft: true,
      submittedAt: null,
      formHost: "smartapply.indeed.com",
      lastFilledUrl: "https://smartapply.indeed.com/beta/indeedapply/form/contact-info-module",
      autoOptions: { cvId: null, answerQuestions: true, answerHint: "", language: "uk", noticeLabels: null },
    };
    harness.session.set(`jt-track:${harness.tabId}`, track);

    harness.listeners.updated(harness.tabId, { url });
    await vi.waitFor(() => expect(harness.session.get(`jt-run:${harness.tabId}`)).toBeTruthy(), { timeout: 4000 });
    const state = await harness.finished();

    expect(state.mode).toBe("fill");
    expect(harness.session.get(`jt-track:${harness.tabId}`).lastFilledUrl).toBe(url);
  });

  it("marks the application sent when the page after Send has no form to fill", async () => {
    const url = "https://axence.traffit.com/public/form/thankyou/110";
    const harness = setup({
      url,
      scans: [scanOf()],
      routes: { "POST /api/applications/app1/submitted": { changed: true, application: { ...APPLICATION, isDraft: false } } },
    });
    harness.session.set(`jt-track:${harness.tabId}`, {
      applicationId: "app1",
      draft: true,
      submittedAt: null,
      formHost: "axence.traffit.com",
      lastFilledUrl: "https://axence.traffit.com/public/form/a/110",
      pendingSubmitAt: Date.now(),
      autoOptions: { cvId: null, answerQuestions: true, answerHint: "", language: "uk", noticeLabels: null },
    });

    harness.listeners.updated(harness.tabId, { status: "complete" });
    await vi.waitFor(() => expect(harness.fetchPaths()).toContain("POST /api/applications/app1/submitted"), {
      timeout: 4000,
    });

    expect(harness.session.get(`jt-track:${harness.tabId}`)).toMatchObject({ submittedAt: expect.any(Number) });
    expect(harness.session.get(`jt-run:${harness.tabId}`)).toBeUndefined();
  });

  it("does not mark anything or start a run on a page without a form when nothing was sent", async () => {
    const harness = setup({ url: "https://axence.traffit.com/public/jobs", scans: [scanOf()] });
    harness.session.set(`jt-track:${harness.tabId}`, {
      applicationId: "app1",
      draft: true,
      submittedAt: null,
      formHost: "axence.traffit.com",
      lastFilledUrl: "https://axence.traffit.com/public/form/a/110",
      autoOptions: { cvId: null, answerQuestions: true, answerHint: "", language: "uk", noticeLabels: null },
    });

    harness.listeners.updated(harness.tabId, { url: "https://axence.traffit.com/public/jobs" });
    await new Promise((resolve) => setTimeout(resolve, 1800));

    expect(harness.fetchPaths()).not.toContain("POST /api/applications/app1/submitted");
    expect(harness.session.get(`jt-run:${harness.tabId}`)).toBeUndefined();
  });

  it("marks the application sent when AI reads a confirmation message on the page", async () => {
    const harness = setup({
      url: "https://alterpage.pl/frontend-developer-react/",
      scans: [scanOf()],
      routes: {
        "POST /api/profile/submit-outcome": { status: "ok", outcome: "sent" },
        "POST /api/applications/app1/submitted": { changed: true, application: { ...APPLICATION, isDraft: false } },
      },
    });
    harness.session.set(`jt-track:${harness.tabId}`, { applicationId: "app1", draft: true, submittedAt: null });

    const response = await new Promise((resolve) =>
      harness.listeners.message(
        { type: "JT_SUBMIT_TEXT", texts: ["Wiadomość została wysłana. Dziękujemy."] },
        { id: "ext", tab: { id: harness.tabId }, frameId: 0 },
        resolve,
      ),
    );

    expect(response).toEqual({ outcome: "sent" });
    expect(harness.fetchPaths()).toEqual(["POST /api/profile/submit-outcome", "POST /api/applications/app1/submitted"]);
    expect(harness.session.get(`jt-track:${harness.tabId}`)).toMatchObject({ submittedAt: expect.any(Number) });
  });

  it("does not mark anything when AI reads an error message", async () => {
    const harness = setup({
      url: "https://expans.io/career/react-native-developer/",
      scans: [scanOf()],
      routes: { "POST /api/profile/submit-outcome": { status: "ok", outcome: "failed" } },
    });
    harness.session.set(`jt-track:${harness.tabId}`, { applicationId: "app1", draft: true, submittedAt: null });

    const response = await new Promise((resolve) =>
      harness.listeners.message(
        { type: "JT_SUBMIT_TEXT", texts: ["Wystąpił problem z wysłaniem twojej wiadomości."] },
        { id: "ext", tab: { id: harness.tabId }, frameId: 0 },
        resolve,
      ),
    );

    expect(response).toEqual({ outcome: "failed" });
    expect(harness.fetchPaths()).not.toContain("POST /api/applications/app1/submitted");
  });

  it("remembers that Send was pressed right before the page unloaded", async () => {
    const harness = setup({ url: "https://axence.traffit.com/public/form/a/110", scans: [scanOf()] });
    harness.session.set(`jt-track:${harness.tabId}`, { applicationId: "app1", draft: true, submittedAt: null });

    const response = await new Promise((resolve) =>
      harness.listeners.message({ type: "JT_SUBMIT_PENDING" }, { id: "ext", tab: { id: harness.tabId }, frameId: 0 }, resolve),
    );

    expect(response).toEqual({ ok: true });
    expect(harness.session.get(`jt-track:${harness.tabId}`).pendingSubmitAt).toEqual(expect.any(Number));
  });

  it("does not fill a new page after the application was sent or on another site", async () => {
    const harness = setup({ url: "https://smartapply.indeed.com/thanks", scans: [scanOf()] });
    harness.session.set(`jt-track:${harness.tabId}`, {
      applicationId: "app1",
      draft: false,
      submittedAt: Date.now(),
      formHost: "smartapply.indeed.com",
      lastFilledUrl: "https://smartapply.indeed.com/review",
      autoOptions: { cvId: null, answerQuestions: true, answerHint: "", language: "uk", noticeLabels: null },
    });

    harness.listeners.updated(harness.tabId, { url: "https://smartapply.indeed.com/thanks" });
    await new Promise((resolve) => setTimeout(resolve, 1800));

    expect(harness.session.get(`jt-run:${harness.tabId}`)).toBeUndefined();
  });

  it("starts filling on its own once the company site from the handoff has loaded", async () => {
    const harness = setup({
      url: "https://jobs.swmansion.com/o/software-engineer/c/new",
      scans: [scanOf()],
      routes: { "GET /api/profile": PROFILE, "GET /api/applications/app1": APPLICATION },
    });
    harness.session.set("jt-handoff", {
      sourceTabId: 1,
      vacancyText: VACANCY,
      title: "Software Engineer",
      applicationId: "app1",
      company: "Software Mansion",
      position: "Software Engineer",
      cvId: null,
      capture: null,
      autoStart: { cvId: null, answerQuestions: false, answerHint: "", language: "uk", noticeLabels: null },
      autoStarted: false,
      createdAt: Date.now(),
    });
    harness.session.set("jt-handoff-target", harness.tabId);

    harness.listeners.updated(harness.tabId, { status: "complete" });
    await vi.waitFor(() => expect(harness.session.get(`jt-run:${harness.tabId}`)).toBeTruthy());
    const state = await harness.finished();

    expect(state.mode).toBe("fill_and_save");
    expect(harness.session.get("jt-handoff").autoStarted).toBe(true);
    expect(harness.fetchPaths()).toContain("GET /api/applications/app1");
  });

  it("stops without filling when a step leads to another site", async () => {
    const harness = setup({
      url: "https://madiff.zohorecruit.eu/jobs/1",
      scans: [
        scanOf({ buttons: [{ id: "b1", text: "I'm interested", kind: "open" }] }),
        { ...binariksScan(), url: "https://www.linkedin.com/jobs/view/1/" },
      ],
      routes: { "GET /api/profile": PROFILE },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    const state = await harness.finished();

    expect(harness.sent.filter((message) => message.type === "JT_CLICK")).toHaveLength(1);
    expect(harness.sentTypes()).not.toContain("JT_FILL");
    expect(harness.sentTypes()).not.toContain("JT_HIGHLIGHT_SUBMIT");
    expect(state.report.stoppedReason).toBe("no_next");
  });

  it("keeps the service worker alive during a run and stops afterwards", async () => {
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    try {
      const harness = setup({
        url: "https://www.binariks.com/careers/frontend/",
        scans: [binariksScan()],
        routes: {
          "GET /api/profile": PROFILE,
          "POST /api/profile/cover-letter": { status: "ok", letter: "Dear Binariks team" },
        },
      });

      await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
      await harness.finished();

      const index = setIntervalSpy.mock.calls.findIndex(([, ms]) => ms === 20000);
      expect(index).toBeGreaterThanOrEqual(0);
      setIntervalSpy.mock.calls[index][0]();
      expect(harness.chromeStub.runtime.getPlatformInfo).toHaveBeenCalled();
      await vi.waitFor(() => expect(clearIntervalSpy).toHaveBeenCalledWith(setIntervalSpy.mock.results[index].value));
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });

  it("forgets a finished run when the tab starts loading another page", async () => {
    const harness = setup({
      url: "https://www.binariks.com/careers/frontend/",
      scans: [scanOf()],
      routes: { "GET /api/profile": PROFILE },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    await harness.finished();
    harness.listeners.updated(harness.tabId, { status: "loading" });

    await vi.waitFor(() => expect(harness.session.has(`jt-run:${harness.tabId}`)).toBe(false));
  });

  it("does not rescan the page for the probe while a run is active", async () => {
    let releaseLetter;
    const letterGate = new Promise((resolve) => {
      releaseLetter = resolve;
    });
    const harness = setup({
      url: "https://www.binariks.com/careers/frontend/",
      scans: [binariksScan()],
      routes: { "GET /api/profile": PROFILE },
    });
    const baseFetch = harness.fetchMock.getMockImplementation();
    harness.fetchMock.mockImplementation(async (requestUrl, init) => {
      if (requestUrl.endsWith("/api/profile/cover-letter")) {
        await letterGate;
        return jsonResponse(200, { status: "ok", letter: "Dear Binariks team" });
      }
      return baseFetch(requestUrl, init);
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "fill", cvId: null });
    await vi.waitFor(() => expect(harness.session.get(`jt-run:${harness.tabId}`).phase).toBe("letter"));
    const scansBefore = harness.sentTypes().filter((type) => type === "JT_SCAN").length;

    const probe = await harness.send({ type: "JT_PROBE", tabId: harness.tabId });
    expect(probe.hasApplicationForm).toBe(true);
    expect(harness.sentTypes().filter((type) => type === "JT_SCAN")).toHaveLength(scansBefore);

    releaseLetter();
    const state = await harness.finished();
    expect(state.report.letter).toBe("inserted");
  });

  it("leads a save only run with a failed save instead of saying there was nothing to fill", async () => {
    const harness = setup({
      url: "https://www.binariks.com/careers/frontend/",
      scans: [binariksScan()],
      routes: { "POST /api/applications/from-page": { status: "needs_confirmation" } },
    });

    await harness.send({ type: "JT_RUN_START", tabId: harness.tabId, mode: "save", cvId: null });
    const state = await harness.finished();

    expect(state.report.save).toBe("failed");
    expect(state.summary.headline.key).toBe("run.item.saveFailed");
    expect(state.summary.tone).toBe("partial");
  });
});
