export const FIT_CACHE_KEY = "jt-fit-cache";
export const FIT_RULES_VERSION = 2;

const FIT_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const FIT_CACHE_MAX_ENTRIES = 300;
const JOB_PARAM = /^(jk|vjk|jl|gh_jid)$|job_?id|posting_?id|vacancy_?id|offer_?id/i;

export function isIndeedHost(hostname) {
  return /(^|\.)indeed\.[a-z.]+$/i.test(hostname);
}

export function vacancyKey(rawUrl, paneId = "") {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    const jk = url.searchParams.get("vjk") || url.searchParams.get("jk");
    if (isIndeedHost(url.hostname) && jk) return `indeed:${jk}`;
    const base = `${url.origin}${url.pathname}`;
    const param = [...url.searchParams].find(([name, value]) => value && JOB_PARAM.test(name));
    if (param) return `${base}?${param[0]}=${param[1]}`;
    return paneId ? `${base}#${paneId}` : base;
  } catch {
    return "";
  }
}

export function isIndeedSearch(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return isIndeedHost(url.hostname) && url.pathname.startsWith("/jobs");
  } catch {
    return false;
  }
}

async function readAll() {
  try {
    const stored = await chrome.storage.local.get(FIT_CACHE_KEY);
    const value = stored[FIT_CACHE_KEY];
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function isFresh(entry, now) {
  return (
    Boolean(entry) &&
    entry.rules === FIT_RULES_VERSION &&
    Number.isFinite(entry.checkedAt) &&
    now - entry.checkedAt <= FIT_CACHE_TTL_MS
  );
}

export async function readFitEntry(key) {
  if (!key) return null;
  const entry = (await readAll())[key];
  return isFresh(entry, Date.now()) ? entry : null;
}

export async function writeFitEntry(key, entry) {
  if (!key) return;
  const now = Date.now();
  const kept = Object.entries(await readAll())
    .filter(([, value]) => isFresh(value, now))
    .sort(([, a], [, b]) => b.checkedAt - a.checkedAt)
    .slice(0, FIT_CACHE_MAX_ENTRIES - 1);
  try {
    await chrome.storage.local.set({ [FIT_CACHE_KEY]: { ...Object.fromEntries(kept), [key]: { ...entry, rules: FIT_RULES_VERSION, checkedAt: now } } });
  } catch {
    return;
  }
}

export function freshEntryFrom(cache, key) {
  const entry = cache && typeof cache === "object" ? cache[key] : null;
  return isFresh(entry, Date.now()) ? entry : null;
}
