import type { SubmitOutcomeResult } from "@/lib/ai/profile-provider";
import { runProfileOperation, type ProfileAiSkipReason } from "@/lib/profile/run-profile-ai";

export type SubmitOutcome =
  | { status: "ok"; outcome: SubmitOutcomeResult["outcome"] }
  | { status: "skipped"; reason: ProfileAiSkipReason };

export async function classifySubmitOutcome(userId: string, texts: string[]): Promise<SubmitOutcome> {
  const outcome = await runProfileOperation({
    userId,
    select: (provider) => provider.classifySubmitOutcome,
    input: { texts },
  });
  if (!outcome.ok) return { status: "skipped", reason: outcome.reason };
  return { status: "ok", outcome: outcome.result.outcome };
}
