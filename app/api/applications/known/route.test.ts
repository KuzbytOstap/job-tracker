import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SessionCheck } from "@/lib/auth";

const checkSessionMock = vi.fn<() => Promise<SessionCheck>>();
vi.mock("@/lib/auth", () => ({
  checkSession: () => checkSessionMock(),
}));

const findManyMock = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: { jobApplication: { findMany: (...args: unknown[]) => findManyMock(...args) } },
}));

import { POST } from "./route";

const AUTHORIZED: SessionCheck = {
  status: "authorized",
  session: { user: { id: "test-user-id", email: "me@example.com" }, expires: new Date().toISOString() },
};

function post(body: unknown) {
  return new NextRequest("http://localhost/api/applications/known", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  checkSessionMock.mockReset();
  findManyMock.mockReset();
});

describe("POST /api/applications/known", () => {
  it("returns 401 without reading applications when unauthenticated", async () => {
    checkSessionMock.mockResolvedValue({ status: "unauthenticated" });

    expect((await POST(post({ items: [{ key: "acf778a40b788969" }] }))).status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it("finds vacancies by link and by the same company and position", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);
    findManyMock.mockResolvedValue([
      { link: "https://pl.indeed.com/jobs?q=react&vjk=acf778a40b788969", sourceUrls: [], company: "Acme", position: "Dev" },
      { link: null, sourceUrls: ["https://pl.indeed.com/viewjob?jk=58eb0dfe3b19eb1f"], company: "Axence", position: "QA" },
      {
        link: "https://madiff.zohorecruit.eu/jobs/Careers/1/React-Native-Developer",
        sourceUrls: [],
        company: "MADIFF",
        position: "React Native Developer",
      },
    ]);

    const response = await POST(
      post({
        items: [
          { key: "acf778a40b788969" },
          { key: "feff4d5bfc73078d", company: "Expansio", title: "React Native Developer" },
          { key: "58eb0dfe3b19eb1f" },
          { key: "0c1d2e3f4a5b6c7d", company: "Madiff", title: "React Native Developer" },
        ],
      }),
    );

    expect(response.status).toBe(200);
    expect(findManyMock).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "test-user-id" } }));
    expect(await response.json()).toEqual({ known: ["acf778a40b788969", "58eb0dfe3b19eb1f", "0c1d2e3f4a5b6c7d"] });
  });

  it("rejects keys with unexpected characters", async () => {
    checkSessionMock.mockResolvedValue(AUTHORIZED);

    expect((await POST(post({ items: [{ key: "<script>" }] }))).status).toBe(400);
  });
});
