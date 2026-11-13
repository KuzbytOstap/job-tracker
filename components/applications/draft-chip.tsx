"use client";

import { Badge } from "@/components/ui/badge";
import { useT } from "@/components/i18n/i18n-provider";
import { cn } from "@/lib/utils";

export function DraftChip({ className }: { className?: string }) {
  const t = useT();

  return (
    <Badge
      variant="outline"
      className={cn(
        "border-dashed border-[var(--gh-border-strong,var(--border))] bg-[var(--gh-surface-subtle,var(--muted))] text-[var(--gh-text-secondary,var(--muted-foreground))]",
        className,
      )}
    >
      {t("detail.draft.chip")}
    </Badge>
  );
}
