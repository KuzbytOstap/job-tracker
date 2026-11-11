import { CV_LABEL_SUGGESTIONS } from "@/lib/profile/profile-options";

const TRACKED_POSITIONS_LIMIT = 8;

export function cvLabelSuggestions(positions: string[]): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const position of positions) {
    const label = position.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { label, count: 1 });
  }

  const tracked = [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, TRACKED_POSITIONS_LIMIT)
    .map((entry) => entry.label);
  const seen = new Set(tracked.map((label) => label.toLowerCase()));
  return [...tracked, ...CV_LABEL_SUGGESTIONS.filter((label) => !seen.has(label.toLowerCase()))];
}
