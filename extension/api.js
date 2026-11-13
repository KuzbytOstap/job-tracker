import { TRACKER_URL } from "./config.js";

export { TRACKER_URL };

const REQUEST_TIMEOUT_MS = 90000;
const BASE64_CHUNK = 0x8000;

export class AppError extends Error {
  constructor(key, params = {}) {
    super(key);
    this.key = key;
    this.params = params;
  }
}

export class SignInRequiredError extends AppError {
  constructor() {
    super("errorSignIn");
  }
}

export async function request(path, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${TRACKER_URL}${path}`, {
      credentials: "include",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      ...init,
    });
  } catch (error) {
    if (error && error.name === "AbortError") throw new AppError("errorTimeout");
    throw new AppError("errorNetwork");
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response) {
  if (response.status === 401) throw new SignInRequiredError();

  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    if (body && body.details && body.details.code === "SELF_URL") throw new AppError("errorOwnSite");
    if (body && body.details && body.details.code === "PRIVATE_PAGE") throw new AppError("errorPrivatePage");
    if (body && body.error) throw new Error(body.error);
    throw new AppError("errorRequest", { status: response.status });
  }
  return body;
}

export async function getJson(path) {
  return readJson(await request(path, { method: "GET" }));
}

export async function postJson(path, body) {
  return readJson(await request(path, { method: "POST", body: JSON.stringify(body) }));
}

export async function patchJson(path, body) {
  return readJson(await request(path, { method: "PATCH", body: JSON.stringify(body) }));
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + BASE64_CHUNK));
  }
  return btoa(binary);
}

export async function getBase64(path) {
  const response = await request(path, { method: "GET" });
  if (response.status === 401) throw new SignInRequiredError();
  if (!response.ok) throw new AppError("errorRequest", { status: response.status });
  return toBase64(await response.arrayBuffer());
}
