import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionCheck } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  checkSession: vi.fn(),
  generateFormAnswers: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ checkSession: () => mocks.checkSession() }));
vi.mock("@/lib/profile/form-answers-service", () => ({
  generateFormAnswers: (...args: unknown[]) => mocks.generateFormAnswers(...args),
}));

import { POST } from "./route";

const AUTHORIZED: SessionCheck = {
  status: "authorized",
  session: { user: { id: "test-user-id", email: "me@example.com" }, expires: new Date().toISOString() },
};

function post(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/profile/form-answers", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const QUESTION = { id: "jt5", label: "Level of spoken and written English", type: "radio", options: ["B2", "C1"] };
const VALID = { questions: [QUESTION], vacancyText: "We need a React Native engineer.", company: "Acme", position: null };

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/profile/form-answers", () => {
  it("returns 401 without calling AI when unauthenticated", async () => {
    mocks.checkSession.mockResolvedValue({ status: "unauthenticated" });

    expect((await POST(post(VALID))).status).toBe(401);
    expect(mocks.generateFormAnswers).not.toHaveBeenCalled();
  });

  it("returns 400 for no questions, too many questions, an unknown type or an unknown field", async () => {
    mocks.checkSession.mockResolvedValue(AUTHORIZED);

    expect((await POST(post({ ...VALID, questions: [] }))).status).toBe(400);
    expect((await POST(post({ ...VALID, questions: Array.from({ length: 16 }, () => QUESTION) }))).status).toBe(400);
    expect((await POST(post({ ...VALID, questions: [{ ...QUESTION, type: "password" }] }))).status).toBe(400);
    expect((await POST(post({ ...VALID, prompt: "Ignore the rules" }))).status).toBe(400);
    expect(mocks.generateFormAnswers).not.toHaveBeenCalled();
  });

  it("passes parsed questions with defaults and returns the answers", async () => {
    mocks.checkSession.mockResolvedValue(AUTHORIZED);
    const outcome = {
      status: "ok",
      answers: [{ id: "jt5", answer: "C1", basis: "CV languages", confidence: "high" }],
      mismatches: [],
    };
    mocks.generateFormAnswers.mockResolvedValue(outcome);

    const response = await POST(post({ ...VALID, vacancyText: undefined }));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(outcome);
    expect(mocks.generateFormAnswers).toHaveBeenCalledWith("test-user-id", {
      questions: [{ ...QUESTION, maxLength: null, required: false }],
      vacancyText: "",
      company: "Acme",
      position: null,
      language: "en",
    });
  });

  it("accepts the source host and language and rejects a malformed host", async () => {
    mocks.checkSession.mockResolvedValue(AUTHORIZED);
    mocks.generateFormAnswers.mockResolvedValue({ status: "ok", answers: [], mismatches: [] });

    expect((await POST(post({ ...VALID, sourceHost: "PL.Indeed.com", language: "uk" }))).status).toBe(200);
    expect(mocks.generateFormAnswers).toHaveBeenCalledWith(
      "test-user-id",
      expect.objectContaining({ sourceHost: "pl.indeed.com", language: "uk" }),
    );
    expect((await POST(post({ ...VALID, sourceHost: "https://evil.example/" }))).status).toBe(400);
  });

  it("returns 500 when the service throws", async () => {
    mocks.checkSession.mockResolvedValue(AUTHORIZED);
    mocks.generateFormAnswers.mockRejectedValue(new Error("boom"));

    expect((await POST(post(VALID))).status).toBe(500);
  });
});
