import { isPrivatePage } from "../page-heuristics.js";

const LINKEDIN_HOST = "linkedin.com";

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isBlockedHost(url) {
  const host = hostOf(url);
  if (!host) return { blocked: false, reason: null };
  if (host === LINKEDIN_HOST || host.endsWith(`.${LINKEDIN_HOST}`)) return { blocked: true, reason: "linkedin" };
  if (isPrivatePage(url)) return { blocked: true, reason: "private" };
  return { blocked: false, reason: null };
}
