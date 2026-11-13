import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SessionCheck } from "@/lib/auth";

const checkSessionMock = vi.fn<() => Promise<SessionCheck>>();
vi.mock("@/lib/auth", () => ({
  checkSession: () => checkSessionMock(),
}));

const findFirstMock = vi.fn();
const updateManyMock = vi.fn();
vi.mock("@/lib/user-settings", () => ({
  getAutoIgnoreAfterDays: async () => 21,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    jobApplication: {
      findFirst: (...args: unknown[]) => findFirstMock(...args),
      updateMany: (...args: unknown[]) => updateManyMock(...args),
    },
  },
}));

import { POST } from "./route";

const params = Promise.resolve({ id: "app_1" });

const AUTHORIZED: SessionCheck = {
  status: "authorized",
  session: { user: { id: "test-user-id", email: "me@example.com" }, expires: new Date().toISOString() },
};

function fakeRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-07-18T12:00:00.000Z");
  return {
    id: "app_1",
    company: "Acme",
    position: "Engineer",
    platform: "DIRECT",
    link: null,
    status: "APPLIED",
    isDraft: false,
    hasTestTask: false,
    testTaskDone: false,
    salaryExpectation: null,
    notes: null,
    jobPostingText: null,
    coverLetterText: null,
    userId: "test-user-id",
    appliedAt: now,
    lastActivityAt: now,
    createdAt: now,
    updatedAt: now,
    statusChanges: [],
    ...overrides,
  };
}

function post() {
  return new NextRequest("http://localhost/api/applications/app_1/submitted", { method: "POST" });
}

beforeEach(() => {
  checkSessionMock.mockReset();
  findFirstMock.mockReset();
  updateManyMock.mockReset();
});

describe("POST /api/applications/[id]/submitted", () => {
  it("returns 401 without touching the database when unauthenticated", async () => {
    checkSessionMock.mockResolvedValue({ status: "unauthenticated" });

    expect((await POST(post(), { params })).status).toBe(401);
    expect(updateManyMock).not.toHaveBeenCalled();
  });

  it("turns only the user's own draft into a sent application", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);
    updateManyMock.mockResolvedValue({ count: 1 });
    findFirstMock.mockResolvedValue(fakeRow());

    const response = await POST(post(), { params });

    expect(response.status).toBe(200);
    expect(updateManyMock).toHaveBeenCalledWith({
      where: { id: "app_1", userId: "test-user-id", isDraft: true },
      data: { isDraft: false, appliedAt: expect.any(Date), lastActivityAt: expect.any(Date) },
    });
    const body = await response.json();
    expect(body.changed).toBe(true);
    expect(body.application.isDraft).toBe(false);
  });

  it("is idempotent for an application that was already sent", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);
    updateManyMock.mockResolvedValue({ count: 0 });
    findFirstMock.mockResolvedValue(fakeRow());

    const body = await (await POST(post(), { params })).json();

    expect(body.changed).toBe(false);
  });

  it("returns 404 for an application of another user", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);
    updateManyMock.mockResolvedValue({ count: 0 });
    findFirstMock.mockResolvedValue(null);

    expect((await POST(post(), { params })).status).toBe(404);
  });
});
