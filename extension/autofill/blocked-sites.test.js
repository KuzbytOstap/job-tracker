import { describe, expect, it } from "vitest";
import { isBlockedHost } from "./blocked-sites.js";

describe("isBlockedHost", () => {
  it("blocks LinkedIn and its subdomains", () => {
    expect(isBlockedHost("https://www.linkedin.com/jobs/")).toEqual({ blocked: true, reason: "linkedin" });
    expect(isBlockedHost("https://uk.linkedin.com/")).toEqual({ blocked: true, reason: "linkedin" });
    expect(isBlockedHost("https://linkedin.com/feed")).toEqual({ blocked: true, reason: "linkedin" });
  });

  it("does not block hosts that only look like LinkedIn", () => {
    expect(isBlockedHost("https://notlinkedin.com/")).toEqual({ blocked: false, reason: null });
  });

  it("blocks private sites from the existing list", () => {
    expect(isBlockedHost("https://mail.google.com/")).toEqual({ blocked: true, reason: "private" });
    expect(isBlockedHost("https://web.telegram.org/k/")).toEqual({ blocked: true, reason: "private" });
  });

  it("allows job sites", () => {
    expect(isBlockedHost("https://djinni.co/")).toEqual({ blocked: false, reason: null });
    expect(isBlockedHost("https://jobs.dou.ua/companies/x/vacancies/1/")).toEqual({ blocked: false, reason: null });
    expect(isBlockedHost("https://madiff.zohorecruit.eu/jobs/Careers")).toEqual({ blocked: false, reason: null });
  });

  it("does not throw on an invalid url", () => {
    expect(isBlockedHost("not a url")).toEqual({ blocked: false, reason: null });
  });
});
