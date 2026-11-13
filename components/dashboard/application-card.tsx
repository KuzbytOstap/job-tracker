"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";
import { ChevronRight, ExternalLink } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { PlatformBadge } from "@/components/dashboard/platform-badge";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { TestTaskChip } from "@/components/applications/test-task-chip";
import { DraftChip } from "@/components/applications/draft-chip";
import { ReviewChip } from "@/components/applications/review-chip";
import { FitMismatchChip } from "@/components/applications/fit-mismatch-chip";
import { useAutoIgnoreDays } from "@/components/applications/auto-ignore-days-context";
import { useI18n } from "@/components/i18n/i18n-provider";
import { getVisibleReviewReasons } from "@/lib/review-reasons";
import { cn } from "@/lib/utils";
import { formatExactDateTime, formatRelativeDate } from "@/lib/relative-date";
import type { ApplicationListItemDTO } from "@/lib/api-types";

type ApplicationCardProps = {
  application: ApplicationListItemDTO;
  onSelect: (application: ApplicationListItemDTO) => void;
  dragHandle?: ReactNode;
  visualVariant?: "default" | "gameHub";
};

function getCompanyMonogram(company: string): string {
  const words = company.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function ApplicationCard({
  application,
  onSelect,
  dragHandle,
  visualVariant = "default",
}: ApplicationCardProps) {
  const isIgnored = application.effectiveStatus === "IGNORED";
  const isGameHub = visualVariant === "gameHub";
  const { t, locale } = useI18n();
  const autoIgnoreDays = useAutoIgnoreDays();
  const relative = (value: string) => formatRelativeDate(value, new Date(), t);
  const exact = (value: string) => formatExactDateTime(value, { t, locale });

  return (
    <motion.div
      layoutId={application.id}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.985, y: -1 }}
      transition={{
        opacity: { duration: 0.18, ease: [0.4, 0, 0.2, 1] },
        y: { duration: 0.18, ease: [0.4, 0, 0.2, 1] },
        scale: { duration: 0.11, ease: [0.4, 0, 0.2, 1] },
      }}
    >
      <Card
        role="button"
        tabIndex={0}
        data-status={isGameHub ? application.effectiveStatus : undefined}
        data-auto-ignored={isGameHub && application.isAutoIgnored ? "true" : undefined}
        onClick={() => onSelect(application)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect(application);
          }
        }}
        className={cn(
          "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          isIgnored && "opacity-60",
          isGameHub
            ? "kanban-card focus-visible:ring-[var(--gh-accent)] focus-visible:ring-offset-[var(--gh-surface)]"
            : "transition-shadow hover:shadow-md",
        )}
      >
        <CardContent className={cn("flex flex-col gap-2.5", isGameHub && "kanban-card-content")}>
          <div className="flex items-start justify-between gap-2">
            {dragHandle}
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {isGameHub && (
                <span className="kanban-card-monogram" aria-hidden>
                  {getCompanyMonogram(application.company)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="kanban-card-company truncate font-heading text-base leading-tight font-semibold">
                  {application.company}
                </p>
                <p className="kanban-card-position truncate text-sm text-muted-foreground">{application.position}</p>
              </div>
            </div>
            <ChevronRight className="kanban-card-chevron mt-0.5 size-4 shrink-0 text-muted-foreground/50" />
          </div>

          <div className="kanban-card-badges flex flex-wrap items-center gap-1.5">
            <PlatformBadge platform={application.platform} customPlatform={application.customPlatform} />
            <StatusBadge status={application.effectiveStatus} className="kanban-card-status-badge" />
            {application.isDraft && <DraftChip />}
            {application.hasTestTask && <TestTaskChip done={application.testTaskDone} />}
            <ReviewChip reasons={getVisibleReviewReasons(application)} />
            <FitMismatchChip count={application.fitMismatchCount} />
          </div>

          <div className="kanban-card-meta flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span title={exact(application.appliedAt)}>
              {t("card.appliedWhen", { when: relative(application.appliedAt) })}
            </span>
            <span title={exact(application.lastActivityAt)}>
              {t("card.lastActivityWhen", { when: relative(application.lastActivityAt) })}
            </span>
          </div>
          <p
            className="kanban-card-meta-compact hidden truncate text-[0.7rem] text-muted-foreground"
            title={application.isAutoIgnored ? undefined : exact(application.lastActivityAt)}
          >
            {application.isAutoIgnored
              ? t("card.autoIgnoredCompact", { days: autoIgnoreDays })
              : t("card.activeWhen", { when: relative(application.lastActivityAt) })}
          </p>

          {application.isAutoIgnored && (
            <p className="kanban-card-auto-ignored-note text-xs text-muted-foreground italic">
              {t("card.autoIgnoredNote", { count: autoIgnoreDays })}
            </p>
          )}

          {(application.salaryExpectation || application.link) && (
            <div className="kanban-card-footer flex items-center justify-between gap-2 pt-0.5">
              <span className="truncate text-xs text-muted-foreground/80">
                {application.salaryExpectation ?? ""}
              </span>
              {application.link && (
                <a
                  href={application.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => event.stopPropagation()}
                  aria-label={t("card.openPosting")}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink className="size-4" />
                </a>
              )}
            </div>
          )}
          {application.link && (
            <div className="kanban-card-footer-compact hidden items-center justify-end">
              <a
                href={application.link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
                aria-label={t("card.openPosting")}
                className="inline-flex shrink-0 items-center gap-1 rounded-md p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
