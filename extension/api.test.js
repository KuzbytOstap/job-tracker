import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AppError,
  SignInRequiredError,
  TRACKER_URL,
  getBase64,
  getJson,
  patchJson,
  postJson,
  request,
} from "./api.js";

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("request", () => {
  it("calls the tracker with session cookies and a JSON content type", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, {}));
    vi.stubGlobal("fetch", fetchMock);

    await request("/api/profile", { method: "GET" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${TRACKER_URL}/api/profile`);
    expect(init.credentials).toBe("include");
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("aborts after the timeout and reports errorTimeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          }),
      ),
    );

    const pending = request("/api/profile", { method: "GET" }, 1000);
    const assertion = expect(pending).rejects.toMatchObject({ key: "errorTimeout" });
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it("reports errorNetwork when fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    const error = await request("/api/profile", { method: "GET" }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error.key).toBe("errorNetwork");
  });
});

describe("JSON helpers", () => {
  it("throw SignInRequiredError on 401 for GET", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(401, { error: "Unauthorized" })));

    const error = await getJson("/api/profile").catch((caught) => caught);
    expect(error).toBeInstanceOf(SignInRequiredError);
    expect(error.key).toBe("errorSignIn");
  });

  it("throw SignInRequiredError on 401 for POST", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(401, { error: "Unauthorized" })));

    await expect(postJson("/api/applications/from-page", { url: "https://a.b" })).rejects.toBeInstanceOf(
      SignInRequiredError,
    );
  });

  it("send the body as JSON and return the parsed response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { status: "ok", letter: "Hello" }));
    vi.stubGlobal("fetch", fetchMock);

    const body = await postJson("/api/profile/cover-letter", { vacancyText: "Text" });

    expect(body).toEqual({ status: "ok", letter: "Hello" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${TRACKER_URL}/api/profile/cover-letter`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ vacancyText: "Text" });
  });

  it("send PATCH requests with the given body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { id: "a1" }));
    vi.stubGlobal("fetch", fetchMock);

    await patchJson("/api/applications/a1", { coverLetterText: "Hi" });

    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
  });

  it("map the capture error codes like the popup", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(422, { error: "Self", details: { code: "SELF_URL" } })),
    );
    await expect(postJson("/api/applications/from-page", {})).rejects.toMatchObject({ key: "errorOwnSite" });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(422, { error: "Private", details: { code: "PRIVATE_PAGE" } })),
    );
    await expect(postJson("/api/applications/from-page", {})).rejects.toMatchObject({ key: "errorPrivatePage" });
  });

  it("report errorRequest with the status when the body is empty", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(500, null)));

    await expect(getJson("/api/profile")).rejects.toMatchObject({ key: "errorRequest", params: { status: 500 } });
  });
});

describe("getBase64", () => {
  it("encodes the file bytes as base64", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(bytes.buffer) }),
    );

    await expect(getBase64("/api/profile/cvs/cv1/file")).resolves.toBe(btoa("%PDF-1.7"));
  });

  it("throws SignInRequiredError on 401", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));

    await expect(getBase64("/api/profile/cvs/cv1/file")).rejects.toBeInstanceOf(SignInRequiredError);
  });

  it("throws errorRequest when the file is missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));

    await expect(getBase64("/api/profile/cvs/cv1/file")).rejects.toMatchObject({
      key: "errorRequest",
      params: { status: 404 },
    });
  });
});
