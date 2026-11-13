import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SessionCheck } from "@/lib/auth";

const checkSessionMock = vi.fn<() => Promise<SessionCheck>>();
vi.mock("@/lib/auth", () => ({
  checkSession: () => checkSessionMock(),
}));

const checkFitMock = vi.fn();
vi.mock("@/lib/fit-analysis-service", () => ({
  checkVacancyFit: (...args: unknown[]) => checkFitMock(...args),
}));

import { POST } from "./route";

const AUTHORIZED: SessionCheck = {
  status: "authorized",
  session: { user: { id: "test-user-id", email: "me@example.com" }, expires: new Date().toISOString() },
};

function post(body: unknown) {
  return new NextRequest("http://localhost/api/profile/fit-check", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  checkSessionMock.mockReset();
  checkFitMock.mockReset();
});

describe("POST /api/profile/fit-check", () => {
  it("returns 401 without calling AI when unauthenticated", async () => {
    checkSessionMock.mockResolvedValue({ status: "unauthenticated" });

    expect((await POST(post({ vacancyText: "React Native, remote" }))).status).toBe(401);
    expect(checkFitMock).not.toHaveBeenCalled();
  });

  it("checks the vacancy for the signed in user without saving it", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);
    const outcome = { status: "ok", verdict: "fit", blocking: [], analysis: { items: [], analyzedAt: "2026-11-10T12:00:00.000Z" } };
    checkFitMock.mockResolvedValue(outcome);

    const response = await POST(post({ vacancyText: "React Native, remote", company: "Madiff", position: "React Native Developer" }));

    expect(response.status).toBe(200);
    expect(checkFitMock).toHaveBeenCalledWith("test-user-id", {
      vacancyText: "React Native, remote",
      company: "Madiff",
      position: "React Native Developer",
      mode: "full",
    });
    expect(await response.json()).toEqual(outcome);
  });

  it("rejects an empty vacancy text", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);

    expect((await POST(post({ vacancyText: "   " }))).status).toBe(400);
    expect(checkFitMock).not.toHaveBeenCalled();
  });
});
