import { inflateSync } from "node:zlib";

const URI_PATTERN = /\/URI\s*\(((?:\\[\s\S]|[^\\)])*)\)/g;
const STREAM_PATTERN = /stream\r?\n([\s\S]*?)endstream/g;
const MAX_STREAM_BYTES = 2 * 1024 * 1024;

function unescapePdfString(value: string): string {
  return value.replace(/\\([\\()])/g, "$1");
}

function urisIn(text: string): string[] {
  return [...text.matchAll(URI_PATTERN)].map((match) => unescapePdfString(match[1]).trim()).filter(Boolean);
}

function inflatedStreams(text: string): string[] {
  const streams: string[] = [];
  for (const match of text.matchAll(STREAM_PATTERN)) {
    const raw = Buffer.from(match[1], "latin1");
    if (raw.length === 0 || raw.length > MAX_STREAM_BYTES) continue;
    try {
      streams.push(inflateSync(raw).toString("latin1"));
    } catch {
      continue;
    }
  }
  return streams;
}

export function findPdfLinks(bytes: Buffer): string[] {
  const text = bytes.toString("latin1");
  const direct = urisIn(text);
  if (direct.length > 0) return direct;
  return inflatedStreams(text).flatMap(urisIn);
}
