"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { markApplicationSubmitted } from "@/lib/api";
import { useT } from "@/components/i18n/i18n-provider";
import { getApiErrorMessage } from "@/lib/i18n/api-errors";
import { applyApplicationToCaches } from "@/lib/sync-application-caches";
import type { MarkSubmittedResponse } from "@/lib/api-types";

export function useMarkApplicationSent() {
  const queryClient = useQueryClient();
  const t = useT();

  return useMutation<MarkSubmittedResponse, unknown, string>({
    mutationFn: (id) => markApplicationSubmitted(id),
    onSuccess: (result) => {
      applyApplicationToCaches(queryClient, result.application);
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(t, error, "errors.markSentFailed"));
    },
  });
}
