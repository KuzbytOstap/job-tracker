import { afterEach, describe, expect, it, vi } from "vitest";
import { freshEntryFrom, isIndeedSearch, readFitEntry, vacancyKey, writeFitEntry } from "./fit-cache.js";

function stubStorage() {
  const store = {};
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: vi.fn(async (key) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (items) => Object.assign(store, items)),
      },
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("vacancyKey", () => {
  it("uses the Indeed job key so the same vacancy matches across search and view pages", () => {
    expect(vacancyKey("https://pl.indeed.com/jobs?q=react+native&vjk=acf778a40b788969")).toBe("indeed:acf778a40b788969");
    expect(vacancyKey("https://pl.indeed.com/viewjob?jk=acf778a40b788969&from=serp")).toBe("indeed:acf778a40b788969");
  });

  it("uses the address without query and hash elsewhere", () => {
    expect(vacancyKey("https://alterpage.pl/frontend-developer-react/?utm_source=x#form")).toBe(
      "https://alterpage.pl/frontend-developer-react/",
    );
    expect(vacancyKey("chrome://extensions")).toBe("");
  });

  it("keeps a job id parameter so list pages tell vacancies apart", () => {
    expect(vacancyKey("https://www.glassdoor.com/Job/index.htm?jl=1009&src=GD")).toBe(
      "https://www.glassdoor.com/Job/index.htm?jl=1009",
    );
    expect(vacancyKey("https://www.linkedin.com/jobs/collections/?currentJobId=42&origin=x")).toBe(
      "https://www.linkedin.com/jobs/collections/?currentJobId=42",
    );
  });

  it("adds the opened vacancy id when the address is shared by many vacancies", () => {
    expect(vacancyKey("https://www.glassdoor.com/Job/index.htm", "abc")).toBe("https://www.glassdoor.com/Job/index.htm#abc");
    expect(vacancyKey("https://www.glassdoor.com/Job/index.htm?jl=7", "abc")).toBe(
      "https://www.glassdoor.com/Job/index.htm?jl=7",
    );
    expect(vacancyKey("https://pl.indeed.com/jobs?vjk=k1", "abc")).toBe("indeed:k1");
  });
});

describe("isIndeedSearch", () => {
  it("recognizes Indeed search result pages only", () => {
    expect(isIndeedSearch("https://pl.indeed.com/jobs?q=react+native")).toBe(true);
    expect(isIndeedSearch("https://www.indeed.com/jobs?q=react")).toBe(true);
    expect(isIndeedSearch("https://smartapply.indeed.com/beta/indeedapply/form/questions-module/questions/1")).toBe(false);
    expect(isIndeedSearch("https://example.com/jobs")).toBe(false);
  });
});

describe("fit cache", () => {
  it("returns a fresh entry and forgets one older than two weeks", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-10T12:00:00.000Z"));
    const store = stubStorage();

    await writeFitEntry("indeed:abc12345", { verdict: "fit" });
    expect(await readFitEntry("indeed:abc12345")).toMatchObject({ verdict: "fit" });
    expect(freshEntryFrom(store["jt-fit-cache"], "indeed:abc12345")).toMatchObject({ verdict: "fit" });

    vi.setSystemTime(new Date("2026-11-25T12:00:00.000Z"));
    expect(await readFitEntry("indeed:abc12345")).toBeNull();
  });
});
