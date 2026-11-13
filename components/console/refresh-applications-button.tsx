"use client";

import { RefreshCw } from "lucide-react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/i18n/i18n-provider";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

export function RefreshApplicationsButton() {
  const t = useT();
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: queryKeys.applications.lists() }) > 0;

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.applications.root() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.stats() });
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-touch"
      title={t("nav.refresh")}
      aria-label={t("nav.refresh")}
      aria-busy={fetching}
      disabled={fetching}
      onClick={refresh}
    >
      <RefreshCw className={cn(fetching && "motion-safe:animate-spin")} />
    </Button>
  );
}
