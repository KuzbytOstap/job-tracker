import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SessionCheck } from "@/lib/auth";

const checkSessionMock = vi.fn<() => Promise<SessionCheck>>();
vi.mock("@/lib/auth", () => ({
  checkSession: () => checkSessionMock(),
}));

const classifyMock = vi.fn();
vi.mock("@/lib/profile/submit-outcome-service", () => ({
  classifySubmitOutcome: (...args: unknown[]) => classifyMock(...args),
}));

import { POST } from "./route";

const AUTHORIZED: SessionCheck = {
  status: "authorized",
  session: { user: { id: "test-user-id", email: "me@example.com" }, expires: new Date().toISOString() },
};

function post(body: unknown) {
  return new NextRequest("http://localhost/api/profile/submit-outcome", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  checkSessionMock.mockReset();
  classifyMock.mockReset();
});

describe("POST /api/profile/submit-outcome", () => {
  it("returns 401 without calling AI when unauthenticated", async () => {
    checkSessionMock.mockResolvedValue({ status: "unauthenticated" });

    expect((await POST(post({ texts: ["Dziękujemy"] }))).status).toBe(401);
    expect(classifyMock).not.toHaveBeenCalled();
  });

  it("classifies the texts for the signed in user", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);
    classifyMock.mockResolvedValue({ status: "ok", outcome: "sent" });

    const response = await POST(post({ texts: ["Wiadomość została wysłana. Dziękujemy."] }));

    expect(response.status).toBe(200);
    expect(classifyMock).toHaveBeenCalledWith("test-user-id", ["Wiadomość została wysłana. Dziękujemy."]);
    expect(await response.json()).toEqual({ status: "ok", outcome: "sent" });
  });

  it("rejects an empty or oversized list", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);

    expect((await POST(post({ texts: [] }))).status).toBe(400);
    expect((await POST(post({ texts: ["a", "b", "c", "d", "e", "f"] }))).status).toBe(400);
    expect(classifyMock).not.toHaveBeenCalled();
  });
});
